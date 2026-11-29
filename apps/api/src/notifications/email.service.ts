import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export type TeacherEmail = {
  kind: "visit" | "feedback";
  subject: string;
  heading: string;
  greeting: string;
  /** Plain text; escaped before it goes into HTML. */
  lines: string[];
  highlight?: { label: string; value: string };
  quote?: { author: string; text: string };
};

const escapeHtml = (value: string) => value
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Teacher email alerts through Resend's HTTPS API (Render's free plan blocks SMTP ports).
 * Disabled until RESEND_API_KEY and TEACHER_EMAIL are set.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly apiKey?: string;
  private readonly to?: string;
  private readonly from: string;
  private readonly siteUrl: string;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>("RESEND_API_KEY")?.trim() || undefined;
    this.to = config.get<string>("TEACHER_EMAIL")?.trim() || undefined;
    this.from = config.get<string>("EMAIL_FROM")?.trim() || "بصمة فن <onboarding@resend.dev>";
    const origins = (config.get<string>("WEB_ORIGIN") ?? "").split(",").map((origin) => origin.trim());
    this.siteUrl = (config.get<string>("SITE_URL")?.trim() || origins.find((origin) => origin.startsWith("https://")) || origins[0] || "").replace(/\/$/, "");
    if (!this.apiKey || !this.to) this.logger.warn("Email alerts are disabled: set RESEND_API_KEY and TEACHER_EMAIL.");
  }

  get enabled() {
    return Boolean(this.apiKey && this.to);
  }

  async send(message: TeacherEmail) {
    if (!this.apiKey || !this.to) return;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: this.from,
        to: [this.to],
        subject: message.subject,
        html: this.render(message),
        text: [message.greeting, ...message.lines, message.quote ? `«${message.quote.text}» — ${message.quote.author}` : "", `${this.siteUrl}/admin`].filter(Boolean).join("\n\n"),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      this.logger.warn(`Email alert failed (${response.status}): ${(await response.text().catch(() => "")).slice(0, 300)}`);
    }
  }

  private render(message: TeacherEmail) {
    const accent = message.kind === "visit" ? "#0f9aa8" : "#6d35c9";
    const icon = message.kind === "visit" ? "🎨" : "💬";
    const lines = message.lines.map((line) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.8;color:#3b3550;">${escapeHtml(line)}</p>`).join("");
    const highlight = message.highlight ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px;">
        <tr><td align="center" style="padding:18px;border-radius:18px;background:#f1fbfb;border:1px solid #c9eef0;">
          <div style="font-size:14px;color:#5b6f78;font-weight:700;">${escapeHtml(message.highlight.label)}</div>
          <div style="font-size:42px;line-height:1.2;font-weight:900;color:${accent};">${escapeHtml(message.highlight.value)}</div>
        </td></tr>
      </table>` : "";
    const quote = message.quote ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px;">
        <tr><td style="padding:18px 20px;border-radius:18px;background:#f6f1ff;border-right:5px solid #6d35c9;">
          <div style="font-size:17px;line-height:1.9;color:#2f2150;font-weight:700;">«${escapeHtml(message.quote.text)}»</div>
          <div style="margin-top:8px;font-size:14px;color:#6d35c9;font-weight:800;">— ${escapeHtml(message.quote.author)}</div>
        </td></tr>
      </table>` : "";
    const button = this.siteUrl ? `
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px auto 0;">
        <tr><td align="center" style="border-radius:14px;background:${accent};">
          <a href="${escapeHtml(this.siteUrl)}/admin" style="display:inline-block;padding:13px 28px;font-size:16px;font-weight:800;color:#ffffff;text-decoration:none;">فتح لوحة المعلم</a>
        </td></tr>
      </table>` : "";
    return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(message.subject)}</title></head>
<body style="margin:0;padding:0;background:#eef6f7;font-family:Tahoma,Arial,sans-serif;direction:rtl;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef6f7;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:24px;overflow:hidden;box-shadow:0 10px 30px rgba(20,60,80,.12);">
        <tr><td align="center" style="padding:28px 24px 22px;background:${accent};background-image:linear-gradient(150deg,${accent},#2d2a8c);">
          <div style="font-size:44px;line-height:1;">${icon}</div>
          <div style="margin-top:10px;font-size:22px;font-weight:900;color:#ffffff;">${escapeHtml(message.heading)}</div>
          <div style="margin-top:4px;font-size:13px;color:#e4f7ff;">بصمة فن · مدارس الابتكارية</div>
        </td></tr>
        <tr><td style="padding:26px 26px 30px;text-align:right;">
          <p style="margin:0 0 14px;font-size:18px;font-weight:900;color:#20283a;">${escapeHtml(message.greeting)}</p>
          ${lines}${highlight}${quote}${button}
        </td></tr>
        <tr><td align="center" style="padding:14px 20px 22px;font-size:12px;color:#8a93a3;border-top:1px solid #eef1f4;">
          تصلك هذه الرسالة لأنك معلم المعرض في بصمة فن.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  }
}
