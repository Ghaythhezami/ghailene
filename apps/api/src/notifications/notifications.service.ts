import { Injectable, Logger } from "@nestjs/common";
import { PushService } from "./push.service";
import { RealtimeService } from "./realtime.service";

const TEACHER_URL = "/admin";

/** Builds the Arabic teacher notifications and sends them over WebSocket and Web Push. */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly realtime: RealtimeService, private readonly push: PushService) {}

  /** Fire-and-forget: never delays or fails the visitor's request. */
  visit(count: number) {
    const title = "زيارة جديدة للمعرض 🎨";
    const body = `مرحباً أستاذ غيلان، لديك زيارة جديدة لمعرض بصمة فن. عدد الزوار الآن: ${count}`;
    this.dispatch({ type: "visit", title, body, count }, { title, body, tag: "visit", url: TEACHER_URL, renotify: true }, "visits");
  }

  feedback(name: string, message: string) {
    const title = "رأي جديد من زائر 💬";
    const text = message.length > 140 ? `${message.slice(0, 140)}…` : message;
    const body = `مرحباً أستاذ غيلان، كتب ${name} رأياً جديداً: «${text}»`;
    this.dispatch({ type: "feedback", title, body }, { title, body, tag: `feedback-${Date.now()}`, url: TEACHER_URL });
  }

  private dispatch(
    event: { type: "visit" | "feedback"; title: string; body: string; count?: number },
    push: { title: string; body: string; tag: string; url: string; renotify?: boolean },
    topic?: string,
  ) {
    this.realtime.broadcast({ ...event, at: new Date().toISOString() });
    void this.push.sendToAll(push, topic).catch((error: unknown) => {
      this.logger.warn(`Push dispatch failed: ${(error as Error).message}`);
    });
  }
}
