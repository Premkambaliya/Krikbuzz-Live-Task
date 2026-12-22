import bcrypt from 'bcryptjs';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { User } from '../models/User.js';
import { env } from '../config/env.js';
import { wsHub, formatBallWsMessage } from '../realtime/wsHub.js';
import {
  calculateRunRate,
  formatOvers,
  getBucketForRuns,
  getInningsSummaryView,
  scorePredictionBucket,
} from './scorecard.js';
import {
  buildDeterministicBallCommentary,
  generateBallCommentary,
  generateInningsSummary,
} from './aiService.js';

const matchLocks = new Map();

function withMatchLock(matchId, fn) {
  const prev = matchLocks.get(matchId) || Promise.resolve();
  const next = prev.then(fn, fn);
  matchLocks.set(
    matchId,
    next.finally(() => {
      if (matchLocks.get(matchId) === next) {
        matchLocks.delete(matchId);
      }
    })
  );
  return next;
}

export const DEFAULT_TEAMS = {
  home: {
    name: 'India Legends',
    shortName: 'IND',
    color: '#2563eb',
    players: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
  },
  away: {
    name: 'Australia Strikers',
    shortName: 'AUS',
    color: '#eab308',
    players: [
      'Travis Head',
      'Mitchell Marsh',
      'Steve Smith',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Josh Inglis',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
  },
};

function createInitialInnings(inningsNumber, battingTeam, bowlingTeam) {
  const striker = battingTeam.players[0];
  const nonStriker = battingTeam.players[1];
  // Open bowling from the tail / specialist bowlers (index 10 backwards or 7+)
  const bowler = bowlingTeam.players[bowlingTeam.players.length - 1];
  return {
    inningsNumber,
    battingTeam: battingTeam.shortName,
    bowlingTeam: bowlingTeam.shortName,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    striker,
    nonStriker,
    currentBowler: bowler,
    nextBatterIndex: 2,
    nextBowlerIndex: bowlingTeam.players.length - 2,
    batters: [
      { name: striker, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: '' },
      { name: nonStriker, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: '' },
    ],
    bowlers: [{ name: bowler, legalBalls: 0, runsConceded: 0, wickets: 0 }],
    summary: { generated: false, highlights: [], generatedAt: null },
  };
}

export async function ensureAdminUser() {
  const email = env.adminEmail.toLowerCase();
  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
    }
    return existing;
  }
  const passwordHash = await bcrypt.hash(env.adminPassword, 10);
  return User.create({
    email,
    passwordHash,
    name: env.adminName,
    role: 'admin',
  });
}

export async function ensureDemoMatch() {
  let match = await Match.findById('demo');
  if (match) return match;

  match = await Match.create({
    _id: 'demo',
    title: 'India Legends vs Australia Strikers',
    venue: 'Wankhede Stadium, Mumbai',
    format: `T${env.demoOversPerInnings}`,
    oversPerInnings: env.demoOversPerInnings,
    status: 'live',
    edition: 1,
    nextSeq: 0,
    currentInnings: 1,
    target: null,
    result: '',
    simulatorRunning: env.demoSimulatorEnabled,
    teams: DEFAULT_TEAMS,
    innings: [
      createInitialInnings(1, DEFAULT_TEAMS.home, DEFAULT_TEAMS.away),
      createInitialInnings(2, DEFAULT_TEAMS.away, DEFAULT_TEAMS.home),
    ],
  });
  return match;
}

export async function createCustomMatch({
  id,
  title,
  venue,
  oversPerInnings = 10,
  homeTeam = DEFAULT_TEAMS.home,
  awayTeam = DEFAULT_TEAMS.away,
  simulatorRunning = false,
}) {
  const matchId = id || `match-${Date.now()}`;
  return Match.create({
    _id: matchId,
    title: title || `${homeTeam.name} vs ${awayTeam.name}`,
    venue: venue || 'M. Chinnaswamy Stadium, Bengaluru',
    format: `T${oversPerInnings}`,
    oversPerInnings,
    status: 'live',
    edition: 1,
    nextSeq: 0,
    currentInnings: 1,
    target: null,
    result: '',
    simulatorRunning,
    teams: { home: homeTeam, away: awayTeam },
    innings: [
      createInitialInnings(1, homeTeam, awayTeam),
      createInitialInnings(2, awayTeam, homeTeam),
    ],
  });
}

export async function resetMatchForNewEdition(matchId, { preserveSeq = true } = {}) {
  return withMatchLock(matchId, async () => {
    const match = await Match.findById(matchId);
    if (!match) return null;

    const nextEdition = (match.edition || 1) + 1;
    const nextSeq = preserveSeq ? match.nextSeq : 0;

    if (!preserveSeq) {
      await Ball.deleteMany({ matchId });
      await Prediction.deleteMany({ matchId });
    }

    match.edition = nextEdition;
    match.nextSeq = nextSeq;
    match.status = 'live';
    match.currentInnings = 1;
    match.target = null;
    match.result = '';
    match.innings = [
      createInitialInnings(1, match.teams.home, match.teams.away),
      createInitialInnings(2, match.teams.away, match.teams.home),
    ];
    await match.save();

    await wsHub.broadcast(matchId, {
      type: 'match_reset',
      matchId,
      edition: match.edition,
      nextSeq: match.nextSeq,
    });

    return match;
  });
}

export async function getPredictionWindow(match) {
  if (!match || match.status === 'completed') {
    return {
      isOpen: false,
      innings: match?.currentInnings || 1,
      nextOver: null,
      lockedCurrentOver: true,
    };
  }

  const inn = match.innings.find((i) => i.inningsNumber === match.currentInnings);
  if (!inn) {
    return { isOpen: false, innings: match.currentInnings, nextOver: null, lockedCurrentOver: true };
  }

  const currentOverNumber = Math.floor(inn.legalBalls / 6) + 1;
  if (currentOverNumber > match.oversPerInnings) {
    return { isOpen: false, innings: match.currentInnings, nextOver: null, lockedCurrentOver: true };
  }

  const currentOverStarted = Boolean(
    await Ball.exists({
      matchId: match._id,
      edition: match.edition,
      innings: match.currentInnings,
      over: currentOverNumber,
    })
  );

  if (!currentOverStarted) {
    return {
      isOpen: true,
      innings: match.currentInnings,
      nextOver: currentOverNumber,
      lockedCurrentOver: false,
    };
  }

  if (currentOverNumber < match.oversPerInnings) {
    return {
      isOpen: true,
      innings: match.currentInnings,
      nextOver: currentOverNumber + 1,
      lockedCurrentOver: true,
    };
  }

  if (match.currentInnings === 1) {
    return {
      isOpen: true,
      innings: 2,
      nextOver: 1,
      lockedCurrentOver: true,
    };
  }

  return {
    isOpen: false,
    innings: match.currentInnings,
    nextOver: null,
    lockedCurrentOver: true,
  };
}

export async function formatMatchView(match) {
  const predictionWindow = await getPredictionWindow(match);
  const inningsViews = (match.innings || []).map((inn) => getInningsSummaryView(match, inn));
  const currentInningsView =
    inningsViews.find((i) => i.inningsNumber === match.currentInnings) || inningsViews[0] || null;

  return {
    id: match._id,
    _id: match._id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    oversPerInnings: match.oversPerInnings,
    status: match.status,
    edition: match.edition,
    nextSeq: match.nextSeq,
    currentInnings: match.currentInnings,
    target: match.target,
    result: match.result,
    simulatorRunning: match.simulatorRunning,
    teams: match.teams,
    currentScorecard: currentInningsView,
    innings: inningsViews,
    predictionWindow,
    updatedAt: match.updatedAt,
  };
}

async function scoreOverPredictions(matchId, edition, innings, over) {
  const overBalls = await Ball.find({ matchId, edition, innings, over }).lean();
  const actualRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
  const actualBucket = getBucketForRuns(actualRuns);

  const pending = await Prediction.find({
    matchId,
    edition,
    innings,
    over,
    status: 'pending',
  });

  if (pending.length === 0) {
    return { scoredCount: 0, actualRuns, actualBucket };
  }

  for (const pred of pending) {
    pred.actualRuns = actualRuns;
    pred.actualBucket = actualBucket;
    pred.pointsAwarded = scorePredictionBucket(pred.bucket, actualBucket);
    pred.status = 'scored';
    await pred.save();
  }

  await wsHub.broadcast(matchId, {
    type: 'prediction_scored',
    matchId,
    edition,
    innings,
    over,
    actualRuns,
    actualBucket,
    scoredCount: pending.length,
  });

  return { scoredCount: pending.length, actualRuns, actualBucket };
}

function generateAndBroadcastCommentaryAsync(ballDoc) {
  setImmediate(async () => {
    try {
      const commentary = await generateBallCommentary(ballDoc);
      await Ball.updateOne(
        { _id: ballDoc._id },
        { $set: { commentary, commentaryStatus: 'ready' } }
      );
      await wsHub.broadcast(ballDoc.matchId, {
        type: 'commentary',
        matchId: ballDoc.matchId,
        seq: ballDoc.seq,
        commentary,
      });
    } catch (err) {
      const fallback = buildDeterministicBallCommentary(ballDoc);
      await Ball.updateOne(
        { _id: ballDoc._id },
        { $set: { commentary: fallback, commentaryStatus: 'ready' } }
      ).catch(() => {});
    }
  });
}

function generateAndBroadcastInningsSummaryAsync(matchId, edition, inningsNumber) {
  setImmediate(async () => {
    try {
      const match = await Match.findById(matchId);
      if (!match || match.edition !== edition) return;
      const inningsBalls = await Ball.find({ matchId, edition, innings: inningsNumber })
        .sort({ seq: 1 })
        .lean();
      const highlights = await generateInningsSummary(match, inningsNumber, inningsBalls);
      const innIdx = match.innings.findIndex((i) => i.inningsNumber === inningsNumber);
      if (innIdx === -1) return;

      match.innings[innIdx].summary = {
        generated: true,
        highlights,
        generatedAt: new Date(),
      };
      await match.save();

      await wsHub.broadcast(matchId, {
        type: 'innings_summary',
        matchId,
        edition,
        inningsNumber,
        highlights,
      });
    } catch (err) {
      console.error('[engine] Innings summary error:', err.message);
    }
  });
}

function getTeamForShortName(match, shortName) {
  return match.teams.home.shortName === shortName ? match.teams.home : match.teams.away;
}

export async function recordBall(matchId, input = {}, { autoLoopOnComplete = false } = {}) {
  return withMatchLock(matchId, async () => {
    let match = await Match.findById(matchId);
    if (!match) {
      const err = new Error(`Match ${matchId} not found`);
      err.status = 404;
      throw err;
    }

    if (match.status === 'completed') {
      if (autoLoopOnComplete) {
        // Loop forever for demo match while keeping seq strictly increasing
        match.edition = (match.edition || 1) + 1;
        match.status = 'live';
        match.currentInnings = 1;
        match.target = null;
        match.result = '';
        match.innings = [
          createInitialInnings(1, match.teams.home, match.teams.away),
          createInitialInnings(2, match.teams.away, match.teams.home),
        ];
        await match.save();
        await wsHub.broadcast(matchId, {
          type: 'match_reset',
          matchId,
          edition: match.edition,
          nextSeq: match.nextSeq,
        });
      } else {
        const err = new Error('Match is already completed');
        err.status = 409;
        throw err;
      }
    }

    const inningsNumber = match.currentInnings;
    const innIdx = match.innings.findIndex((i) => i.inningsNumber === inningsNumber);
    const inn = match.innings[innIdx];

    const extraType = input.extraType || 'none';
    const isLegal = extraType !== 'wide' && extraType !== 'no_ball';
    const batterRuns = Number(input.batterRuns ?? input.runs ?? 0);
    let extras = Number(input.extras ?? 0);
    if (extraType === 'wide' || extraType === 'no_ball') {
      extras = Math.max(1, extras || 1);
    } else if (extraType === 'bye' || extraType === 'leg_bye') {
      extras = Math.max(1, extras || 1);
    }
    const totalRuns = batterRuns + extras;
    const isWicket = Boolean(input.isWicket);
    const wicketType = isWicket ? input.wicketType || 'caught' : 'none';

    const currentOver = Math.floor(inn.legalBalls / 6) + 1;
    const prevLegalInOver = inn.legalBalls % 6;

    const strikerName = inn.striker;
    const nonStrikerName = inn.nonStriker;
    const bowlerName = inn.currentBowler;

    // Update innings totals
    inn.runs += totalRuns;
    if (extraType === 'wide') inn.extras.wides += extras;
    if (extraType === 'no_ball') inn.extras.noBalls += extras;
    if (extraType === 'bye') inn.extras.byes += extras;
    if (extraType === 'leg_bye') inn.extras.legByes += extras;

    if (isLegal) {
      inn.legalBalls += 1;
    }

    // Update batter stats
    let batterStat = inn.batters.find((b) => b.name === strikerName);
    if (!batterStat) {
      batterStat = { name: strikerName, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: '' };
      inn.batters.push(batterStat);
    }
    batterStat.runs += batterRuns;
    if (extraType !== 'wide') {
      batterStat.balls += 1;
    }
    if (batterRuns === 4) batterStat.fours += 1;
    if (batterRuns === 6) batterStat.sixes += 1;

    // Update bowler stats
    let bowlerStat = inn.bowlers.find((b) => b.name === bowlerName);
    if (!bowlerStat) {
      bowlerStat = { name: bowlerName, legalBalls: 0, runsConceded: 0, wickets: 0 };
      inn.bowlers.push(bowlerStat);
    }
    if (isLegal) {
      bowlerStat.legalBalls += 1;
    }
    if (extraType !== 'bye' && extraType !== 'leg_bye') {
      bowlerStat.runsConceded += totalRuns;
    }
    if (isWicket && wicketType !== 'run_out') {
      bowlerStat.wickets += 1;
    }

    let dismissedBatter = '';
    const battingTeam = getTeamForShortName(match, inn.battingTeam);
    const bowlingTeam = getTeamForShortName(match, inn.bowlingTeam);

    if (isWicket) {
      inn.wickets += 1;
      dismissedBatter = strikerName;
      batterStat.out = true;
      batterStat.dismissal = `${wicketType} b ${bowlerName}`;

      if (inn.wickets < 10 && inn.nextBatterIndex < battingTeam.players.length) {
        const nextBatter = battingTeam.players[inn.nextBatterIndex];
        inn.nextBatterIndex += 1;
        inn.striker = nextBatter;
        inn.batters.push({
          name: nextBatter,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          out: false,
          dismissal: '',
        });
      }
    } else {
      // Rotate strike on odd runs off the bat (or byes/leg-byes)
      const runningRuns = extraType === 'wide' ? Math.max(0, extras - 1) : batterRuns + (extraType === 'bye' || extraType === 'leg_bye' ? extras : 0);
      if (runningRuns % 2 === 1) {
        const temp = inn.striker;
        inn.striker = inn.nonStriker;
        inn.nonStriker = temp;
      }
    }

    const ballInOver = isLegal ? (prevLegalInOver + 1) : prevLegalInOver;
    const overLabel = `${currentOver - 1}.${ballInOver}`;
    const overCompleted = isLegal && inn.legalBalls % 6 === 0;

    // Check innings end conditions
    const maxLegalBalls = match.oversPerInnings * 6;
    const chasedTarget = inningsNumber === 2 && match.target != null && inn.runs >= match.target;
    const inningsEnded = inn.wickets >= 10 || inn.legalBalls >= maxLegalBalls || chasedTarget;

    if (overCompleted && !inningsEnded) {
      // Swap strike at end of over and rotate bowler
      const temp = inn.striker;
      inn.striker = inn.nonStriker;
      inn.nonStriker = temp;

      const bowlingPool = bowlingTeam.players.slice(6); // 5 specialist bowlers
      const currentIdx = bowlingPool.indexOf(bowlerName);
      const nextBowler = bowlingPool[(currentIdx + 1 + bowlingPool.length) % bowlingPool.length] || bowlingTeam.players[bowlingTeam.players.length - 1];
      inn.currentBowler = nextBowler;
      if (!inn.bowlers.some((b) => b.name === nextBowler)) {
        inn.bowlers.push({ name: nextBowler, legalBalls: 0, runsConceded: 0, wickets: 0 });
      }
    }

    // Build scorecard snapshot BEFORE switching innings so this ball reflects the delivery's innings score
    const scorecardSnapshot = {
      innings: inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      overs: formatOvers(inn.legalBalls),
      runRate: calculateRunRate(inn.runs, inn.legalBalls),
      target: match.target,
      striker: inn.striker,
      nonStriker: inn.nonStriker,
      currentBowler: inn.currentBowler,
    };

    if (inningsEnded) {
      if (inningsNumber === 1) {
        match.target = inn.runs + 1;
        match.currentInnings = 2;
        match.status = 'live';
      } else {
        match.status = 'completed';
        const inn1 = match.innings[0];
        if (inn.runs >= (match.target || inn1.runs + 1)) {
          const wicketsLeft = 10 - inn.wickets;
          match.result = `${inn.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
        } else if (inn.runs === inn1.runs) {
          match.result = 'Match Tied';
        } else {
          const margin = inn1.runs - inn.runs;
          match.result = `${inn1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
        }
      }
    }

    match.nextSeq = (match.nextSeq || 0) + 1;
    const seq = match.nextSeq;

    const ball = await Ball.create({
      matchId: match._id,
      edition: match.edition,
      seq,
      innings: inningsNumber,
      over: currentOver,
      ballInOver,
      overLabel,
      batter: strikerName,
      nonStriker: nonStrikerName,
      bowler: bowlerName,
      batterRuns,
      extras,
      totalRuns,
      extraType,
      isLegal,
      isBoundary: batterRuns === 4 || batterRuns === 6,
      isWicket,
      wicketType,
      dismissedBatter,
      commentary: '',
      commentaryStatus: 'pending',
      scorecardSnapshot,
    });

    await match.save();

    // Immediately broadcast the ball over WebSocket (non-blocking w.r.t. AI commentary)
    await wsHub.broadcast(matchId, formatBallWsMessage(ball));

    // Async non-blocking AI commentary (M6a)
    generateAndBroadcastCommentaryAsync(ball);

    // Score predictions when an over completes (M4)
    if (overCompleted || inningsEnded) {
      await scoreOverPredictions(matchId, match.edition, inningsNumber, currentOver);
    }

    // Async 3-highlight AI innings summary when innings ends (G2)
    if (inningsEnded) {
      generateAndBroadcastInningsSummaryAsync(matchId, match.edition, inningsNumber);
    }

    return { ball, match: await formatMatchView(match) };
  });
}
