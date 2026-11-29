import { Injectable, Logger } from "@nestjs/common";
import { EmailService, type TeacherEmail } from "./email.service";
import { PushService } from "./push.service";
import { RealtimeService } from "./realtime.service";

const TEACHER_URL = "/admin";
const GREETING = "مرحباً أستاذ غيلان،";

/** Builds the Arabic teacher notifications and sends them over WebSocket, Web Push and email. */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly realtime: RealtimeService,
    private readonly push: PushService,
    private readonly email: EmailService,
  ) {}

  /** Fire-and-forget: never delays or fails the visitor's request. */
  visit(count: number) {
    const title = "زيارة جديدة للمعرض 🎨";
    const body = `${GREETING} لديك زيارة جديدة لمعرض بصمة فن. عدد الزوار الآن: ${count}`;
    this.dispatch(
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
    this.dispatch(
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

  private dispatch(
    event: { type: "visit" | "feedback"; title: string; body: string; count?: number },
    push: { title: string; body: string; tag: string; url: string; renotify?: boolean },
    email: TeacherEmail,
    topic?: string,
  ) {
    this.realtime.broadcast({ ...event, at: new Date().toISOString() });
    void this.push.sendToAll(push, topic).catch((error: unknown) => {
      this.logger.warn(`Push dispatch failed: ${(error as Error).message}`);
    });
    void this.email.send(email).catch((error: unknown) => {
      this.logger.warn(`Email dispatch failed: ${(error as Error).message}`);
    });
  }
}
