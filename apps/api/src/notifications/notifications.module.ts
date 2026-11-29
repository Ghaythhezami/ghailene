import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { NotificationsController } from "./notifications.controller";
import { EmailService } from "./email.service";
import { NotificationsService } from "./notifications.service";
import { PushService } from "./push.service";
import { RealtimeService } from "./realtime.service";

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [RealtimeService, PushService, EmailService, NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
