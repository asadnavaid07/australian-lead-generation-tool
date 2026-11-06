import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function run() {
  const marcus = await prisma.user.upsert({
    where: { id: "user_marcus" },
    update: {
      name: "Marcus Vance",
      email: "marcus.v@ausleads.com.au",
      role: "manager",
      avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=256&q=80",
      status: "active",
      teamName: "NSW Commercial Trade Team",
      quotaLowUsed: 12,
      quotaLowTotal: 200,
      quotaStdUsed: 6,
      quotaStdTotal: 40,
      quotaPremUsed: 3,
      quotaPremTotal: 15,
    },
    create: {
      id: "user_marcus",
      name: "Marcus Vance",
      email: "marcus.v@ausleads.com.au",
      role: "manager",
      avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=256&q=80",
      status: "active",
      teamName: "NSW Commercial Trade Team",
      quotaLowUsed: 12,
      quotaLowTotal: 200,
      quotaStdUsed: 6,
      quotaStdTotal: 40,
      quotaPremUsed: 3,
      quotaPremTotal: 15,
    },
  });
  console.log("Upserted manager:", marcus.name, `(${marcus.role})`);

  await prisma.user.updateMany({
    where: { id: { in: ["user_sarah", "user_david", "user_elena"] } },
    data: {
      teamName: "NSW Commercial Trade Team",
      managerId: "user_marcus",
    },
  });
  console.log("Updated team members with teamName and managerId user_marcus.");
}

run()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
