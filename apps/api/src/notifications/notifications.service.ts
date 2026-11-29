import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { EmailService, type TeacherEmail } from "./email.service";
import { PushService } from "./push.service";
import { RealtimeService } from "./realtime.service";

const TEACHER_URL = "/admin";
const GREETING = "مرحباً أستاذ غيلان،";
/** Keep the history table bounded; older alerts beyond this are pruned occasionally. */
const KEEP_NOTIFICATIONS = 2000;

type SavedKind = "visit" | "feedback";

/** Builds the Arabic teacher alerts, saves them for the history list, and sends them over WebSocket, Web Push and email. */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly push: PushService,
    private readonly email: EmailService,
  ) {}

  /** Fire-and-forget: never delays or fails the visitor's request. */
  visit(count: number) {
    const title = "زيارة جديدة للمعرض 🎨";
    const body = `${GREETING} لديك زيارة جديدة لمعرض بصمة فن. عدد الزوار الآن: ${count}`;
    void this.handle(
      { type: "visit", title, body, count },
      { title, body, tag: "visit", url: TEACHER_URL, renotify: true },
      {
        kind: "visit",
        subject: `🎨 زيارة جديدة لمعرض بصمة فن — عدد الزوار: ${count}`,
        heading: "زيارة جديدة للمعرض",
        greeting: GREETING,
        lines: ["لديك زيارة جديدة لمعرض بصمة فن الرقمي."],
        highlight: { label: "عدد الزوار الآن", value: String(count) },
      },
      "visits",
    );
  }

  feedback(name: string, message: string) {
    const title = "رأي جديد من زائر 💬";
    const text = message.length > 140 ? `${message.slice(0, 140)}…` : message;
    const body = `${GREETING} كتب ${name} رأياً جديداً: «${text}»`;
    void this.handle(
      { type: "feedback", title, body },
      { title, body, tag: `feedback-${Date.now()}`, url: TEACHER_URL },
      {
        kind: "feedback",
        subject: `💬 رأي جديد من زائر: ${name}`,
        heading: "رأي جديد من زائر",
        greeting: GREETING,
        lines: ["كتب أحد زوار المعرض رأياً جديداً:"],
        quote: { author: name, text: message },
      },
    );
  }

  /** Reads the saved history for the teacher's infinite-scroll list (cursor-based, newest first). */
  async history(cursor: string | undefined, limit: number) {
    const take = Math.min(50, Math.max(1, limit));
    const rows = await this.prisma.teacherNotification.findMany({
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, type: true, title: true, body: true, count: true, createdAt: true },
    });
    const hasMore = rows.length > take;
    if (hasMore) rows.pop();
    return { items: rows, nextCursor: hasMore ? rows[rows.length - 1].id : null };
  }

  private async handle(
    event: { type: SavedKind; title: string; body: string; count?: number },
    push: { title: string; body: string; tag: string; url: string; renotify?: boolean },
    email: TeacherEmail,
    topic?: string,
  ) {
    let id: string | undefined;
    let at = new Date();
    try {
      const saved = await this.prisma.teacherNotification.create({
        data: { type: event.type, title: event.title, body: event.body, count: event.count ?? null },
        select: { id: true, createdAt: true },
      });
      id = saved.id;
      at = saved.createdAt;
      if (Math.random() < 0.05) void this.prune();
    } catch (error) {
      this.logger.warn(`Saving the notification failed: ${(error as Error).message}`);
    }

    this.realtime.broadcast({ ...event, id, at: at.toISOString() });
    void this.push.sendToAll(push, topic).catch((error: unknown) => {
      this.logger.warn(`Push dispatch failed: ${(error as Error).message}`);
    });
    void this.email.send(email).catch((error: unknown) => {
      this.logger.warn(`Email dispatch failed: ${(error as Error).message}`);
    });
  }

  private async prune() {
    try {
      const marker = await this.prisma.teacherNotification.findMany({
        skip: KEEP_NOTIFICATIONS - 1,
        take: 1,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { createdAt: true },
      });
      const cutoff = marker[0]?.createdAt;
      if (cutoff) await this.prisma.teacherNotification.deleteMany({ where: { createdAt: { lt: cutoff } } });
    } catch (error) {
      this.logger.warn(`Pruning old notifications failed: ${(error as Error).message}`);
    }
  }
}
