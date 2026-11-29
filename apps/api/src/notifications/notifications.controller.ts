import { Body, Controller, Delete, Get, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsString, IsUrl, MaxLength, ValidateNested } from "class-validator";
import type { Request } from "express";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import type { AdminIdentity } from "../auth/jwt-auth.guard";
import { PushService } from "./push.service";
import { RealtimeService } from "./realtime.service";

class PushKeysDto {
  @IsString() @MaxLength(200) p256dh!: string;
  @IsString() @MaxLength(100) auth!: string;
}

class PushSubscriptionDto {
  @IsUrl({ protocols: ["https"], require_protocol: true, require_tld: false }) @MaxLength(1000) endpoint!: string;
  @ValidateNested() @Type(() => PushKeysDto) keys!: PushKeysDto;
}

class PushEndpointDto {
  @IsString() @MaxLength(1000) endpoint!: string;
}

type AuthedRequest = Request & { user: AdminIdentity };

@ApiTags("teacher notifications")
@UseGuards(JwtAuthGuard)
@Controller("admin/notifications")
export class NotificationsController {
  constructor(private readonly realtime: RealtimeService, private readonly push: PushService) {}

  /** Single-use, 30-second ticket for opening the teacher WebSocket. */
  @Post("ticket")
  @HttpCode(200)
  ticket(@Req() request: AuthedRequest) {
    return this.realtime.issueTicket(request.user.sub);
  }

  @Get("push-key")
  pushKey() {
    return { publicKey: this.push.publicKey };
  }

  @Post("push-subscription")
  @HttpCode(204)
  async subscribe(@Req() request: AuthedRequest, @Body() body: PushSubscriptionDto) {
    await this.push.subscribe(request.user.sub, { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth });
  }

  @Delete("push-subscription")
  @HttpCode(204)
  async unsubscribe(@Req() request: AuthedRequest, @Body() body: PushEndpointDto) {
    await this.push.unsubscribe(request.user.sub, body.endpoint);
  }
}
