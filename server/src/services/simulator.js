import { env } from '../config/env.js';
import { Match } from '../models/Match.js';
import { ensureDemoMatch, recordBall } from './matchEngine.js';
import { pruneExpiredMatchData } from './retention.js';

export function generateRealisticDelivery() {
  const r = Math.random();
  if (r < 0.045) {
    const types = ['caught', 'bowled', 'lbw', 'caught', 'run_out', 'stumped'];
    return {
      batterRuns: 0,
      extras: 0,
      extraType: 'none',
      isWicket: true,
      wicketType: types[Math.floor(Math.random() * types.length)],
    };
  }
  if (r < 0.075) {
    return { batterRuns: 0, extras: 1, extraType: 'wide', isWicket: false };
  }
  if (r < 0.09) {
    const nbRuns = Math.random() < 0.3 ? 4 : 1;
    return { batterRuns: nbRuns, extras: 1, extraType: 'no_ball', isWicket: false };
  }
  if (r < 0.11) {
    return { batterRuns: 0, extras: 1, extraType: 'leg_bye', isWicket: false };
  }
  if (r < 0.38) {
    return { batterRuns: 0, extras: 0, extraType: 'none', isWicket: false };
  }
  if (r < 0.69) {
    return { batterRuns: 1, extras: 0, extraType: 'none', isWicket: false };
  }
  if (r < 0.79) {
    return { batterRuns: 2, extras: 0, extraType: 'none', isWicket: false };
  }
  if (r < 0.81) {
    return { batterRuns: 3, extras: 0, extraType: 'none', isWicket: false };
  }
  if (r < 0.93) {
    return { batterRuns: 4, extras: 0, extraType: 'none', isWicket: false };
  }
  return { batterRuns: 6, extras: 0, extraType: 'none', isWicket: false };
}

class DemoSimulator {
  constructor() {
    this.timer = null;
    this.isTicking = false;
    this.cooldownTicks = 0;
    this.lastRetentionCheckAt = 0;
  }

  start() {
    if (this.timer) return;
    const interval = Math.max(500, Math.min(2800, env.demoBallIntervalMs));
    this.timer = setInterval(() => {
      this.tick().catch((err) => {
        console.error('[simulator] Tick error:', err.message);
      });
    }, interval);
    this.timer.unref?.();
    console.log(`[simulator] Demo match loop started (interval: ${interval}ms)`);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick() {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const match = await ensureDemoMatch();
      if (!match.simulatorRunning) return;

      if (match.status === 'completed') {
        if (!env.demoAutoLoop) {
          // Stop simulator once match ends when DEMO_AUTO_LOOP=false; admin starts next match manually
          await Match.updateOne({ _id: 'demo' }, { $set: { simulatorRunning: false } });
          return;
        }
        // Brief pause (~5s) so fans can view match result & summary before archiving & starting next match
        if (this.cooldownTicks < 2) {
          this.cooldownTicks += 1;
          return;
        }
        this.cooldownTicks = 0;
      }

      const delivery = generateRealisticDelivery();
      await recordBall('demo', delivery, { autoLoopOnComplete: env.demoAutoLoop });

      // Check sliding 2h-3h data retention every 60 seconds
      const nowMs = Date.now();
      if (nowMs - this.lastRetentionCheckAt >= 60_000) {
        this.lastRetentionCheckAt = nowMs;
        pruneExpiredMatchData().catch((err) => {
          console.error('[retention] Cleanup error:', err.message);
        });
      }
    } finally {
      this.isTicking = false;
    }
  }

  async setRunning(matchId, running) {
    await Match.updateOne({ _id: matchId }, { $set: { simulatorRunning: running } });
    if (matchId === 'demo' && running && !this.timer) {
      this.start();
    }
  }
}

export const demoSimulator = new DemoSimulator();
