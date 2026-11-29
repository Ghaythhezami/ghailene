import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as webpush from "web-push";
import { PrismaService } from "../prisma.service";

export type PushMessage = { title: string; body: string; tag: string; url: string; renotify?: boolean; force?: boolean };

/** Web Push (VAPID) delivery to every signed-in teacher device. */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  readonly publicKey: string | null;

  constructor(config: ConfigService, private readonly prisma: PrismaService) {
    const publicKey = config.get<string>("VAPID_PUBLIC_KEY")?.trim();
    const privateKey = config.get<string>("VAPID_PRIVATE_KEY")?.trim();
    const contactEmail = config.get<string>("TEACHER_EMAIL")?.trim() || config.get<string>("ADMIN_EMAIL")?.trim();
    const subject = config.get<string>("VAPID_SUBJECT")?.trim() || (contactEmail ? `mailto:${contactEmail}` : "");
    let configured = false;
    if (publicKey && privateKey && subject) {
      try {
        webpush.setVapidDetails(subject, publicKey, privateKey);
        configured = true;
      } catch (error) {
        this.logger.error(`Web Push is disabled: invalid VAPID settings (${(error as Error).message}).`);
      }
    }
    if (configured) {
      this.publicKey = publicKey!;
    } else {
      this.publicKey = null;
      this.logger.warn("Web Push is disabled: set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (or TEACHER_EMAIL).");
    }
  }

  async subscribe(adminUserId: string, subscription: { endpoint: string; p256dh: string; auth: string }) {
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: subscription.endpoint },
      create: { ...subscription, adminUserId },
      update: { p256dh: subscription.p256dh, auth: subscription.auth, adminUserId },
    });
  }

  async unsubscribe(adminUserId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint, adminUserId } });
  }

  async sendToAll(message: PushMessage, topic?: string) {
    return this.deliver({ adminUser: { active: true } }, message, topic);
  }

  /** Sends only to one teacher's devices; returns how many devices accepted it. */
  async sendToAdmin(adminUserId: string, message: PushMessage) {
    return this.deliver({ adminUserId, adminUser: { active: true } }, message);
  }

  private async deliver(where: { adminUserId?: string; adminUser: { active: boolean } }, message: PushMessage, topic?: string) {
    if (!this.publicKey) return 0;
    let delivered = 0;
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where,
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    const payload = JSON.stringify(message);
    await Promise.all(subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          payload,
          { TTL: 60 * 60, urgency: "normal", ...(topic ? { topic } : {}) },
        );
        delivered += 1;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await this.prisma.pushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
        } else {
          this.logger.warn(`Push delivery failed (${status ?? "network"}): ${(error as Error).message}`);
        }
      }
    }));
    return delivered;
  }
}
