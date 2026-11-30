import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcrypt";
import "dotenv/config";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});

const prisma = new PrismaClient({
  adapter,
});

export async function main() {
  const email = process.env.SEED_ADMIN_EMAIL || "admin@saloonneo.com";
  const rawPassword = process.env.SEED_ADMIN_PASSWORD || "Admin@12345";
  const password = await bcrypt.hash(rawPassword, 12);

  const userData: Prisma.UserCreateInput[] = [
    {
      email,
      password,
      firstName: "System",
      lastName: "Admin",
      role: "ADMIN",
      status: "ACTIVE",
      emailVerified: true,
    },
  ];

  for (const u of userData) {
    await prisma.user.upsert({
      where: {
        email: u.email,
      },
      update: {
        password: u.password,
        firstName: u.firstName,
        lastName: u.lastName,
        role: "ADMIN",
        status: "ACTIVE",
        emailVerified: true,
      },
      create: u,
    });
  }

  console.log("✅ Admin user created successfully");
  console.log(`📧 Email: ${email}`);
  console.log(`🔑 Password: ${rawPassword}`);
}

main()
  .catch((error) => {
    console.error("❌ Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });