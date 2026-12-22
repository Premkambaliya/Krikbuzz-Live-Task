import { Router } from 'express';
import { Match } from '../models/Match.js';
import { MatchBalls } from '../models/MatchBalls.js';
import { Prediction } from '../models/Prediction.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { optionalAuth, requireAdmin, requireAuth } from '../middleware/auth.js';
import { BUCKETS } from '../services/scorecard.js';
import { answerMatchQuestion, moderateChatMessage } from '../services/aiService.js';
import {
  createCustomMatch,
  ensureDemoMatch,
  formatMatchView,
  recordBall,
  resetMatchForNewEdition,
} from '../services/matchEngine.js';
import { demoSimulator, generateRealisticDelivery } from '../services/simulator.js';
import { wsHub } from '../realtime/wsHub.js';
import { pubsub } from '../realtime/pubsub.js';

export const matchesRouter = Router();

// Per-user sliding window for chat rate limiting: max 5 messages per 10 seconds
const CHAT_WINDOW_MS = 10_000;
const CHAT_MAX_MESSAGES = 5;
const localChatRateMap = new Map();

async function checkChatRateLimit(userId, { record = false } = {}) {
  const now = Date.now();
  const cutoff = now - CHAT_WINDOW_MS;

  if (pubsub.mode === 'redis' && pubsub.pub) {
    const key = `krikbuzz:ratelimit:chat:${userId}`;
    const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
    const pipeline = pubsub.pub.multi();
    pipeline.zremrangebyscore(key, 0, cutoff);
    pipeline.zcard(key);
    const results = await pipeline.exec();
    const count = results?.[1]?.[1] || 0;
    if (count >= CHAT_MAX_MESSAGES) {
      return { allowed: false, retryAfterMs: CHAT_WINDOW_MS };
    }
    if (record) {
      await pubsub.pub.zadd(key, now, member);
      await pubsub.pub.pexpire(key, CHAT_WINDOW_MS);
    }
    return { allowed: true };
  }

  const timestamps = (localChatRateMap.get(userId) || []).filter((ts) => ts > cutoff);
  if (timestamps.length >= CHAT_MAX_MESSAGES) {
    const retryAfterMs = Math.max(500, timestamps[0] + CHAT_WINDOW_MS - now);
    localChatRateMap.set(userId, timestamps);
    return { allowed: false, retryAfterMs };
  }
  if (record) {
    timestamps.push(now);
  }
  localChatRateMap.set(userId, timestamps);
  return { allowed: true };
}

matchesRouter.get('/', async (_req, res, next) => {
  try {
    await ensureDemoMatch();
    const matches = await Match.find({}).sort({ createdAt: 1 });
    const views = await Promise.all(matches.map((m) => formatMatchView(m)));
    res.json({ matches: views });
  } catch (err) {
    next(err);
  }
});

matchesRouter.post('/', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { id, title, venue, oversPerInnings, homeTeam, awayTeam, simulatorRunning } = req.body || {};
    const match = await createCustomMatch({
      id,
      title,
      venue,
      oversPerInnings: Number(oversPerInnings || 10),
      homeTeam,
      awayTeam,
      simulatorRunning: Boolean(simulatorRunning),
    });
    res.status(201).json({ match: await formatMatchView(match) });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get('/:id', async (req, res, next) => {
  try {
    const match =
      req.params.id === 'demo'
        ? await ensureDemoMatch()
        : await Match.findById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    return res.json({ match: await formatMatchView(match) });
  } catch (err) {
    return next(err);
  }
});

matchesRouter.get('/:id/balls', async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const sinceRaw = req.query.since;
    const since = sinceRaw !== undefined ? Number(sinceRaw) : 0;
    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: 'Query param "since" must be a non-negative integer' });
    }

    const targetMatchId = match.archiveOf?.matchId || req.params.id;
    const targetEdition = match.archiveOf?.edition ?? null;
    const balls = await MatchBalls.getBallsSince(targetMatchId, Math.floor(since), targetEdition);

    return res.json({ balls });
  } catch (err) {
    return next(err);
  }
});

matchesRouter.get('/:id/predictions', optionalAuth, async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    if (!req.user) {
      return res.json({ predictions: [] });
    }
    const predictions = await Prediction.find({
      matchId: req.params.id,
      edition: match.edition,
      userId: req.user.id,
    })
      .sort({ innings: -1, over: -1 })
      .lean();
    return res.json({ predictions });
  } catch (err) {
    return next(err);
  }
});

matchesRouter.post('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || '');

    if (![1, 2].includes(innings)) {
      return res.status(400).json({ error: 'innings must be 1 or 2' });
    }
    if (!Number.isInteger(over) || over < 1 || over > match.oversPerInnings) {
      return res
        .status(400)
        .json({ error: `over must be an integer between 1 and ${match.oversPerInnings}` });
    }
    if (!BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: 'bucket must be one of "0-5", "6-10", "11+"' });
    }

    if (match.status === 'completed') {
      return res.status(409).json({ error: 'Match has already completed' });
    }
    if (innings < match.currentInnings) {
      return res.status(409).json({ error: `Innings ${innings} has already ended` });
    }

    if (innings === match.currentInnings) {
      const inn = match.innings.find((i) => i.inningsNumber === innings);
      const currentOver = Math.floor((inn?.legalBalls || 0) / 6) + 1;
      if (over < currentOver) {
        return res.status(409).json({ error: `Over ${over} has already finished` });
      }
      if (over === currentOver) {
        const overStarted = await MatchBalls.hasOverStarted(match._id, match.edition, innings, over);
        if (overStarted) {
          return res
            .status(409)
            .json({ error: `Predictions for over ${over} are locked because the over has started` });
        }
      }
    }

    const prediction = await Prediction.create({
      matchId: match._id,
      edition: match.edition,
      userId: req.user.id,
      userName: req.user.name,
      innings,
      over,
      bucket,
      status: 'pending',
    });

    return res.status(201).json({ prediction });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'You have already predicted for this over' });
    }
    return next(err);
  }
});

matchesRouter.get('/:id/leaderboard', async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const rows = await Prediction.aggregate([
      { $match: { matchId: req.params.id, edition: match.edition } },
      {
        $group: {
          _id: '$userId',
          userName: { $last: '$userName' },
          points: { $sum: '$pointsAwarded' },
          totalPredictions: { $sum: 1 },
          scoredPredictions: {
            $sum: { $cond: [{ $eq: ['$status', 'scored'] }, 1, 0] },
          },
          exactHits: {
            $sum: { $cond: [{ $eq: ['$pointsAwarded', 10] }, 1, 0] },
          },
          adjacentHits: {
            $sum: { $cond: [{ $eq: ['$pointsAwarded', 3] }, 1, 0] },
          },
        },
      },
      { $sort: { points: -1, exactHits: -1, adjacentHits: -1, userName: 1 } },
      { $limit: 50 },
    ]);

    const leaderboard = rows.map((row, idx) => ({
      rank: idx + 1,
      userId: String(row._id),
      userName: row.userName,
      points: row.points,
      totalPredictions: row.totalPredictions,
      scoredPredictions: row.scoredPredictions,
      exactHits: row.exactHits,
      adjacentHits: row.adjacentHits,
    }));

    return res.json({ leaderboard });
  } catch (err) {
    return next(err);
  }
});

matchesRouter.get('/:id/chat', async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const messages = await ChatMessage.find({ matchId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.json({ messages: messages.reverse() });
  } catch (err) {
    return next(err);
  }
});

matchesRouter.post('/:id/chat', requireAuth, async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Chat message text is required' });
    }
    if (text.length > 400) {
      return res.status(400).json({ error: 'Chat message cannot exceed 400 characters' });
    }

    const ratePre = await checkChatRateLimit(req.user.id, { record: false });
    if (!ratePre.allowed) {
      return res.status(429).json({
        error: 'Rate limit exceeded: maximum 5 messages per 10 seconds',
        retryAfterMs: ratePre.retryAfterMs,
      });
    }

    const mod = await moderateChatMessage(text);
    if (!mod.allowed) {
      return res.status(422).json({ error: mod.reason });
    }

    const ratePost = await checkChatRateLimit(req.user.id, { record: true });
    if (!ratePost.allowed) {
      return res.status(429).json({
        error: 'Rate limit exceeded: maximum 5 messages per 10 seconds',
        retryAfterMs: ratePost.retryAfterMs,
      });
    }

    const messageDoc = await ChatMessage.create({
      matchId: req.params.id,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text,
    });

    const message = {
      id: String(messageDoc._id),
      matchId: messageDoc.matchId,
      userId: String(messageDoc.userId),
      userName: messageDoc.userName,
      userRole: messageDoc.userRole,
      text: messageDoc.text,
      createdAt: messageDoc.createdAt,
    };

    await wsHub.broadcast(req.params.id, {
      type: 'chat',
      matchId: req.params.id,
      message,
    });

    return res.status(201).json({ message });
  } catch (err) {
    return next(err);
  }
});

matchesRouter.post('/:id/ask', optionalAuth, async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.id).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'Question is required' });
    }

    const targetMatchId = match.archiveOf?.matchId || req.params.id;
    const targetEdition = match.archiveOf?.edition ?? match.edition;
    const balls = await MatchBalls.getEditionBalls(targetMatchId, targetEdition);

    const result = await answerMatchQuestion(match, balls, question);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

matchesRouter.post('/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const action = req.body?.action || 'step';

    if (action === 'start') {
      if (match.status === 'completed') {
        await resetMatchForNewEdition(matchId, { preserveSeq: true });
      }
      await demoSimulator.setRunning(matchId, true);
      const updated = await Match.findById(matchId);
      return res.json({ status: 'started', match: await formatMatchView(updated) });
    }

    if (action === 'stop') {
      await demoSimulator.setRunning(matchId, false);
      const updated = await Match.findById(matchId);
      return res.json({ status: 'stopped', match: await formatMatchView(updated) });
    }

    if (action === 'reset') {
      const updated = await resetMatchForNewEdition(matchId, { preserveSeq: true });
      return res.json({ status: 'reset', match: await formatMatchView(updated) });
    }

    const hasCustomDelivery =
      req.body &&
      (req.body.batterRuns !== undefined ||
        req.body.runs !== undefined ||
        req.body.extras !== undefined ||
        req.body.extraType !== undefined ||
        req.body.isWicket !== undefined);

    const delivery = hasCustomDelivery
      ? {
          batterRuns: Number(req.body.batterRuns ?? req.body.runs ?? 0),
          extras: Number(req.body.extras ?? 0),
          extraType: req.body.extraType || 'none',
          isWicket: Boolean(req.body.isWicket),
          wicketType: req.body.wicketType || 'caught',
        }
      : generateRealisticDelivery();

    const result = await recordBall(matchId, delivery, {
      autoLoopOnComplete: matchId === 'demo',
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});
