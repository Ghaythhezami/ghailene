import dotenv from "dotenv";
import * as argon2 from "argon2";
import { PrismaClient } from "@prisma/client";

dotenv.config({ path: process.env.ENV_FILE || "../../.env" });
const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) {
    throw new Error("Set ADMIN_EMAIL and an ADMIN_PASSWORD with at least 12 characters before seeding.");
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await prisma.adminUser.upsert({
    where: { email: email.toLowerCase() },
    update: {},
    create: { email: email.toLowerCase(), passwordHash, role: "ADMIN" },
  });

  const initialCategories = [
    ["مرسم الحضور", "onsite"],
    ["مرسم عن بُعد", "remote"],
    ["معرض الإبداع", "creativity"],
    ["نبض الفن", "pulse"],
  ];
  for (const [index, [name, slug]] of initialCategories.entries()) {
    await prisma.category.upsert({
      where: { slug },
      update: {},
      create: { name, slug, sortOrder: index },
    });
  }
  await prisma.websiteSettings.upsert({ where: { id: "main" }, update: {}, create: { id: "main" } });
}

main()
  .catch((error: unknown) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
