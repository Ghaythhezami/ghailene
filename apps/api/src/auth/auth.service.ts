import { Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { verify } from "argon2";
import { PrismaService } from "../prisma.service";

/** Teachers stay signed in on their device; the quick-access code guards reopening the app. */
export const SESSION_DAYS = 180;

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async login(email: string, password: string) {
    const user = await this.prisma.adminUser.findUnique({ where: { email: email.toLowerCase() } });
    if (!user || !user.active || !(await verify(user.passwordHash, password))) {
      throw new UnauthorizedException("Invalid email or password");
    }

    const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role, email: user.email }, { expiresIn: `${SESSION_DAYS}d` });
    return {
      accessToken,
      tokenType: "Bearer",
      expiresIn: SESSION_DAYS * 24 * 60 * 60,
      admin: { id: user.id, email: user.email, role: user.role },
    };
  }
}
