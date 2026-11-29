import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpAdapterHost } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { PrismaService } from "../prisma.service";

export const REALTIME_PATH = "/api/realtime";
const TICKET_TTL_SECONDS = 30;
const HEARTBEAT_MS = 30_000;

type TicketClaims = { sub: string; purpose: "realtime"; jti: string };
type TrackedSocket = WebSocket & { isAlive?: boolean; adminId?: string };
export type RealtimeEvent = { type: "visit" | "feedback" | "hello"; id?: string; title?: string; body?: string; count?: number; at: string };

/**
 * Teacher-only WebSocket channel at /api/realtime.
 * - Browsers cannot send the HttpOnly session cookie cross-site (Vercel → Render), so the
 *   client first asks for a short-lived, single-use ticket over the authenticated HTTP API.
 * - The upgrade is refused unless the Origin is allowed and the ticket is valid and unused.
 * - Ping/pong heartbeats drop dead connections; clients reconnect with backoff.
 */
@Injectable()
export class RealtimeService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  private readonly usedTickets = new Map<string, number>();
  private heartbeat?: NodeJS.Timeout;
  private readonly allowedOrigins: string[];

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.allowedOrigins = (config.get<string>("WEB_ORIGIN") ?? "http://localhost:3000").split(",").map((origin) => origin.trim());
  }

  onApplicationBootstrap() {
    const server = this.adapterHost.httpAdapter.getHttpServer() as Server;
    server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname !== REALTIME_PATH) return;
      void this.handleUpgrade(request, socket, head, url.searchParams.get("ticket") ?? "");
    });

    this.wss.on("connection", (socket: TrackedSocket) => {
      socket.isAlive = true;
      socket.on("pong", () => { socket.isAlive = true; });
      socket.on("message", () => { /* server → client only; ignore input */ });
      socket.on("error", (error) => this.logger.warn(`Realtime socket error: ${error.message}`));
      this.send(socket, { type: "hello", at: new Date().toISOString() });
    });

    this.heartbeat = setInterval(() => {
      for (const client of this.wss.clients as Set<TrackedSocket>) {
        if (!client.isAlive) { client.terminate(); continue; }
        client.isAlive = false;
        client.ping();
      }
      const now = Date.now();
      for (const [jti, expires] of this.usedTickets) if (expires < now) this.usedTickets.delete(jti);
    }, HEARTBEAT_MS);
  }

  onModuleDestroy() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const client of this.wss.clients) client.close(1001, "Server shutting down");
    this.wss.close();
  }

  async issueTicket(adminId: string) {
    const claims: TicketClaims = { sub: adminId, purpose: "realtime", jti: randomUUID() };
    return { ticket: await this.jwt.signAsync(claims, { expiresIn: TICKET_TTL_SECONDS }), expiresIn: TICKET_TTL_SECONDS };
  }

  broadcast(event: RealtimeEvent) {
    for (const client of this.wss.clients) this.send(client, event);
  }

  get connectedClients() {
    return this.wss.clients.size;
  }

  private send(socket: WebSocket, event: RealtimeEvent) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
  }

  private async handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer, ticket: string) {
    const reject = (status: number, reason: string) => {
      socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    };
    const origin = request.headers.origin;
    if (!origin || !this.allowedOrigins.includes(origin)) return reject(403, "Forbidden");

    let claims: TicketClaims;
    try {
      claims = await this.jwt.verifyAsync<TicketClaims>(ticket);
    } catch {
      return reject(401, "Unauthorized");
    }
    if (claims.purpose !== "realtime" || !claims.jti || this.usedTickets.has(claims.jti)) return reject(401, "Unauthorized");
    this.usedTickets.set(claims.jti, Date.now() + TICKET_TTL_SECONDS * 1000);

    const admin = await this.prisma.adminUser.findUnique({ where: { id: claims.sub }, select: { active: true } });
    if (!admin?.active) return reject(401, "Unauthorized");

    this.wss.handleUpgrade(request, socket, head, (client: TrackedSocket) => {
      client.adminId = claims.sub;
      this.wss.emit("connection", client, request);
    });
  }
}
