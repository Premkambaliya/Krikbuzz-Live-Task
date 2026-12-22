import { connectDB, disconnectDB } from './config/db.js';
import { ensureAdminUser, ensureDemoMatch, recordBall } from './services/matchEngine.js';
import { generateRealisticDelivery } from './services/simulator.js';

async function seed() {
  await connectDB();
  const admin = await ensureAdminUser();
  const demo = await ensureDemoMatch();

  if (demo.nextSeq === 0) {
    for (let i = 0; i < 6; i += 1) {
      await recordBall('demo', generateRealisticDelivery(), { autoLoopOnComplete: true });
    }
    console.log('[seed] Seeded 6 initial deliveries for demo match.');
  }

  console.log(`[seed] Admin user ready: ${admin.email} (role: ${admin.role})`);
  console.log(`[seed] Demo match ready: ${demo._id} (${demo.title})`);
  await disconnectDB();
}

seed().catch((err) => {
  console.error('[seed] Failed:', err);
  process.exit(1);
});
