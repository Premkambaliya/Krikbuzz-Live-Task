import { Match } from '../models/Match.js';
import { MatchBalls } from '../models/MatchBalls.js';
import { Prediction } from '../models/Prediction.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { env } from '../config/env.js';

/**
 * Sliding 2h-3h retention window:
 * Accumulates match history until oldest record reaches `maxHours` (default 3h),
 * then prunes records older than `keepHours` (default 2h), leaving ~2h of data.
 * Never deletes active matches or their current live edition.
 */
export async function pruneExpiredMatchData({
  now = new Date(),
  maxHours = env.retentionMaxHours,
  keepHours = env.retentionKeepHours,
  enabled = env.retentionEnabled,
} = {}) {
  if (!enabled || maxHours <= 0 || keepHours <= 0 || keepHours >= maxHours) {
    return { pruned: false, reason: 'disabled_or_invalid_window' };
  }

  const nowMs = now.getTime();
  const maxAgeMs = maxHours * 60 * 60 * 1000;
  const keepAgeMs = keepHours * 60 * 60 * 1000;

  const [oldestArchive, oldestBalls, oldestChat] = await Promise.all([
    Match.findOne({ 'archiveOf.matchId': { $ne: null } }, { createdAt: 1 })
      .sort({ createdAt: 1 })
      .lean(),
    MatchBalls.findOne({ status: 'completed' }, { createdAt: 1, updatedAt: 1 })
      .sort({ createdAt: 1 })
      .lean(),
    ChatMessage.findOne({}, { createdAt: 1 }).sort({ createdAt: 1 }).lean(),
  ]);

  const timestamps = [
    oldestArchive?.createdAt?.getTime(),
    oldestBalls?.createdAt?.getTime(),
    oldestChat?.createdAt?.getTime(),
  ].filter((t) => Number.isFinite(t));

  if (timestamps.length === 0) {
    return { pruned: false, reason: 'no_expired_candidates' };
  }

  const oldestMs = Math.min(...timestamps);
  if (nowMs - oldestMs < maxAgeMs) {
    return { pruned: false, reason: 'below_max_window', ageMs: nowMs - oldestMs };
  }

  const cutoffDate = new Date(nowMs - keepAgeMs);

  // Protect active matches and their current editions
  const activeMatches = await Match.find(
    { 'archiveOf.matchId': null },
    { _id: 1, edition: 1 }
  ).lean();

  const activeFilters = activeMatches.map((m) => ({
    matchId: m._id,
    edition: m.edition,
  }));
  const norActive = activeFilters.length > 0 ? { $nor: activeFilters } : {};

  const [matchRes, ballsRes, predRes, chatRes] = await Promise.all([
    Match.deleteMany({
      'archiveOf.matchId': { $ne: null },
      createdAt: { $lt: cutoffDate },
    }),
    MatchBalls.deleteMany({
      status: 'completed',
      updatedAt: { $lt: cutoffDate },
      ...norActive,
    }),
    Prediction.deleteMany({
      createdAt: { $lt: cutoffDate },
      ...norActive,
    }),
    ChatMessage.deleteMany({
      createdAt: { $lt: cutoffDate },
    }),
  ]);

  const deleted = {
    matches: matchRes.deletedCount || 0,
    matchBalls: ballsRes.deletedCount || 0,
    predictions: predRes.deletedCount || 0,
    chatMessages: chatRes.deletedCount || 0,
  };

  if (
    deleted.matches + deleted.matchBalls + deleted.predictions + deleted.chatMessages >
    0
  ) {
    console.log(
      `[retention] Pruned data older than ${keepHours}h (cutoff ${cutoffDate.toISOString()}):`,
      deleted
    );
  }

  return { pruned: true, cutoffDate, deleted };
}
