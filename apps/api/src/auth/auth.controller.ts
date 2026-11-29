import { Body, Controller, ForbiddenException, Get, HttpCode, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { timingSafeEqual } from "node:crypto";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsEmail, IsString, Matches, MinLength } from "class-validator";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import type { Request } from "express";
import { AuthService, SESSION_DAYS } from "./auth.service";
import { JwtAuthGuard } from "./jwt-auth.guard";
import type { AdminIdentity } from "./jwt-auth.guard";

class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(12)
  password!: string;
}

class UnlockDto {
  @IsString()
  @Matches(/^\d{4,8}$/)
  pin!: string;
}

@ApiTags("authentication")
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly config: ConfigService) {}

  @Post("login")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Sign in an existing administrator" })
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.login(body.email, body.password);
    response.cookie("basmat_admin", result.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
      path: "/",
    });
    return { admin: result.admin, expiresIn: result.expiresIn };
  }

  @Post("logout")
  @ApiOperation({ summary: "End the current administrator session" })
  logout(@Res({ passthrough: true }) response: Response) {
    response.clearCookie("basmat_admin", {
      path: "/",
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    });
    return { loggedOut: true };
  }

  /** Quick access when the teacher reopens the app: requires the saved session and the code. */
  @Post("unlock")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  unlock(@Body() body: UnlockDto, @Req() request: Request & { user?: AdminIdentity }) {
    const expected = Buffer.from(this.config.get<string>("ADMIN_QUICK_PIN") ?? "2026");
    const given = Buffer.from(body.pin);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new ForbiddenException("Quick access code is incorrect");
    }
    return { admin: request.user };
  }

  @Get("session")
  @UseGuards(JwtAuthGuard)
  session(@Req() request: Request & { user?: AdminIdentity }) {
    return { admin: request.user };
  }
}
