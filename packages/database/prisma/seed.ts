import { PrismaClient, RoleCode } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  for (const code of Object.values(RoleCode)) {
    await prisma.role.upsert({
      where: { code },
      update: {},
      create: { code, name: code.replace(/_/g, " ") },
    });
  }
  console.log("Roles seeded");
}

main().finally(() => prisma.$disconnect());
