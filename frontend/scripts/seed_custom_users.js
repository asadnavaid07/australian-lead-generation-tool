const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const admin = await prisma.user.upsert({
    where: { email: 'daniyal@ausleads.com.au' },
    update: {
      name: 'daniyal',
      role: 'admin',
      status: 'active',
      passwordHash: 'daniyal123',
    },
    create: {
      id: 'usr_daniyal',
      name: 'daniyal',
      email: 'daniyal@ausleads.com.au',
      passwordHash: 'daniyal123',
      role: 'admin',
      status: 'active',
      avatar: 'https://api.dicebear.com/7.x/initials/svg?seed=daniyal&backgroundColor=18181b&textColor=ffffff',
    },
  });
  console.log('Admin user upserted:', admin.name, admin.email, admin.role);

  const manager = await prisma.user.upsert({
    where: { email: 'manager@ausleads.com.au' },
    update: {
      name: 'manager',
      role: 'manager',
      status: 'active',
      passwordHash: 'manager123',
    },
    create: {
      id: 'usr_manager',
      name: 'manager',
      email: 'manager@ausleads.com.au',
      passwordHash: 'manager123',
      role: 'manager',
      status: 'active',
      avatar: 'https://api.dicebear.com/7.x/initials/svg?seed=manager&backgroundColor=2563eb&textColor=ffffff',
    },
  });
  console.log('Manager user upserted:', manager.name, manager.email, manager.role);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
