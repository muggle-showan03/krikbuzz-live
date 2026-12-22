import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const adminEmail = 'admin@krikbuzz.live';
  const passwordHash = await bcrypt.hash('AdminPass123!', 10);

  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      name: 'Match Admin',
      email: adminEmail,
      passwordHash,
      role: 'admin',
    },
  });

  await prisma.match.upsert({
    where: { id: 'demo' },
    update: {},
    create: {
      id: 'demo',
      title: 'DEMO MATCH · T20',
      battingTeam: 'India',
      bowlingTeam: 'Australia',
    },
  });

  console.log('Seeded admin user and demo match.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
