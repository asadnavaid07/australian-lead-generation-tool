import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function verify() {
  const leads = await prisma.lead.count();
  const businesses = await prisma.leadBusiness.count();
  const evidence = await prisma.evidence.count();
  const users = await prisma.user.count();
  
  console.log("==========================================");
  console.log("       NEON POSTGRESQL VERIFICATION       ");
  console.log("==========================================");
  console.log(`✓ Leads count:           ${leads}`);
  console.log(`✓ Leads Business count:  ${businesses}`);
  console.log(`✓ Evidence count:        ${evidence}`);
  console.log(`✓ Team Users count:      ${users}`);
  console.log("==========================================");
}

verify()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
