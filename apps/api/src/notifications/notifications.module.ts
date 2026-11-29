import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";
import { PushService } from "./push.service";
import { RealtimeService } from "./realtime.service";

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [RealtimeService, PushService, NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
