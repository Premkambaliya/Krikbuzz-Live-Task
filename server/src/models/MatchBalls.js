import mongoose from 'mongoose';

const ballItemSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    edition: { type: Number, default: 1 },
    seq: { type: Number, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    ballInOver: { type: Number, required: true },
    overLabel: { type: String, required: true },
    batter: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    batterRuns: { type: Number, default: 0 },
    extras: { type: Number, default: 0 },
    totalRuns: { type: Number, required: true },
    extraType: {
      type: String,
      enum: ['none', 'wide', 'no_ball', 'bye', 'leg_bye'],
      default: 'none',
    },
    isLegal: { type: Boolean, required: true },
    isBoundary: { type: Boolean, default: false },
    isWicket: { type: Boolean, default: false },
    wicketType: {
      type: String,
      enum: ['none', 'caught', 'bowled', 'lbw', 'run_out', 'stumped'],
      default: 'none',
    },
    dismissedBatter: { type: String, default: '' },
    commentary: { type: String, default: '' },
    commentaryStatus: {
      type: String,
      enum: ['pending', 'ready'],
      default: 'pending',
    },
    scorecardSnapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const summarySchema = new mongoose.Schema(
  {
    totalBalls: { type: Number, default: 0 },
    totalRuns: { type: Number, default: 0 },
    totalWickets: { type: Number, default: 0 },
    fours: { type: Number, default: 0 },
    sixes: { type: Number, default: 0 },
    extras: { type: Number, default: 0 },
    runsBreakdown: {
      dot: { type: Number, default: 0 },
      one: { type: Number, default: 0 },
      two: { type: Number, default: 0 },
      three: { type: Number, default: 0 },
      four: { type: Number, default: 0 },
      six: { type: Number, default: 0 },
      extra: { type: Number, default: 0 },
      wicket: { type: Number, default: 0 },
    },
  },
  { _id: false }
);

const matchBallsSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    edition: { type: Number, required: true, default: 1 },
    status: { type: String, enum: ['live', 'completed'], default: 'live' },
    result: { type: String, default: '' },
    latestSeq: { type: Number, default: 0 },
    summary: { type: summarySchema, default: () => ({}) },
    balls: { type: [ballItemSchema], default: [] },
  },
  { timestamps: true, collection: 'matchballs' }
);

// One document per (matchId, edition) so old and new matches are all preserved
matchBallsSchema.index({ matchId: 1, edition: 1 }, { unique: true });
matchBallsSchema.index({ matchId: 1, 'balls.seq': 1 });

const MAX_STORED_BALLS = 500;

function buildSummaryIncrements(ball) {
  const inc = {
    'summary.totalBalls': 1,
    'summary.totalRuns': ball.totalRuns || 0,
    'summary.totalWickets': ball.isWicket ? 1 : 0,
    'summary.fours': ball.batterRuns === 4 ? 1 : 0,
    'summary.sixes': ball.batterRuns === 6 ? 1 : 0,
    'summary.extras': ball.extras || 0,
  };

  if (ball.isWicket) {
    inc['summary.runsBreakdown.wicket'] = 1;
  } else if (ball.extraType && ball.extraType !== 'none') {
    inc['summary.runsBreakdown.extra'] = 1;
  } else if (ball.batterRuns === 0) {
    inc['summary.runsBreakdown.dot'] = 1;
  } else if (ball.batterRuns === 1) {
    inc['summary.runsBreakdown.one'] = 1;
  } else if (ball.batterRuns === 2) {
    inc['summary.runsBreakdown.two'] = 1;
  } else if (ball.batterRuns === 3) {
    inc['summary.runsBreakdown.three'] = 1;
  } else if (ball.batterRuns === 4) {
    inc['summary.runsBreakdown.four'] = 1;
  } else if (ball.batterRuns === 6) {
    inc['summary.runsBreakdown.six'] = 1;
  }

  return inc;
}

export function computeSummaryFromBalls(balls) {
  const summary = {
    totalBalls: 0,
    totalRuns: 0,
    totalWickets: 0,
    fours: 0,
    sixes: 0,
    extras: 0,
    runsBreakdown: {
      dot: 0,
      one: 0,
      two: 0,
      three: 0,
      four: 0,
      six: 0,
      extra: 0,
      wicket: 0,
    },
  };

  for (const b of balls) {
    summary.totalBalls += 1;
    summary.totalRuns += b.totalRuns || 0;
    if (b.isWicket) summary.totalWickets += 1;
    if (b.batterRuns === 4) summary.fours += 1;
    if (b.batterRuns === 6) summary.sixes += 1;
    summary.extras += b.extras || 0;

    if (b.isWicket) summary.runsBreakdown.wicket += 1;
    else if (b.extraType && b.extraType !== 'none') summary.runsBreakdown.extra += 1;
    else if (b.batterRuns === 0) summary.runsBreakdown.dot += 1;
    else if (b.batterRuns === 1) summary.runsBreakdown.one += 1;
    else if (b.batterRuns === 2) summary.runsBreakdown.two += 1;
    else if (b.batterRuns === 3) summary.runsBreakdown.three += 1;
    else if (b.batterRuns === 4) summary.runsBreakdown.four += 1;
    else if (b.batterRuns === 6) summary.runsBreakdown.six += 1;
  }

  return summary;
}

matchBallsSchema.statics.appendBall = async function appendBall(ballPayload) {
  const entry = {
    ...ballPayload,
    createdAt: ballPayload.createdAt || new Date(),
  };

  await this.findOneAndUpdate(
    { matchId: entry.matchId, edition: entry.edition },
    {
      $set: {
        latestSeq: entry.seq,
      },
      $setOnInsert: {
        status: 'live',
        result: '',
      },
      $inc: buildSummaryIncrements(entry),
      $push: {
        balls: {
          $each: [entry],
          $slice: -MAX_STORED_BALLS,
        },
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  return entry;
};

matchBallsSchema.statics.startNewEdition = async function startNewEdition(
  matchId,
  edition,
  latestSeq = 0
) {
  await this.findOneAndUpdate(
    { matchId, edition },
    {
      $setOnInsert: {
        matchId,
        edition,
        status: 'live',
        result: '',
        latestSeq,
        summary: computeSummaryFromBalls([]),
        balls: [],
      },
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
};

matchBallsSchema.statics.markEditionCompleted = async function markEditionCompleted(
  matchId,
  edition,
  result = ''
) {
  await this.updateOne(
    { matchId, edition },
    {
      $set: {
        status: 'completed',
        result,
      },
    }
  );
};

matchBallsSchema.statics.clearMatchBalls = async function clearMatchBalls(matchId) {
  await this.deleteMany({ matchId });
};

matchBallsSchema.statics.getBallsSince = async function getBallsSince(
  matchId,
  since = 0,
  edition = null
) {
  const query = edition != null ? { matchId, edition } : { matchId };
  const docs = await this.find(query, { balls: 1 }).sort({ edition: 1 }).lean();
  if (!docs || docs.length === 0) return [];
  const results = [];
  for (const doc of docs) {
    if (!Array.isArray(doc.balls)) continue;
    for (const b of doc.balls) {
      if (b.seq > since) results.push(b);
    }
  }
  return results.sort((a, b) => a.seq - b.seq);
};

matchBallsSchema.statics.getEditionBalls = async function getEditionBalls(
  matchId,
  edition,
  { innings, over } = {}
) {
  const doc = await this.findOne({ matchId, edition }, { balls: 1 }).lean();
  if (!doc || !Array.isArray(doc.balls)) return [];
  return doc.balls
    .filter((b) => {
      if (innings !== undefined && b.innings !== innings) return false;
      if (over !== undefined && b.over !== over) return false;
      return true;
    })
    .sort((a, b) => a.seq - b.seq);
};

matchBallsSchema.statics.hasOverStarted = async function hasOverStarted(
  matchId,
  edition,
  innings,
  over
) {
  const doc = await this.findOne({ matchId, edition }, { balls: 1 }).lean();
  if (!doc || !Array.isArray(doc.balls)) return false;
  return doc.balls.some(
    (b) => b.innings === innings && b.over === over
  );
};

matchBallsSchema.statics.updateCommentary = async function updateCommentary(
  matchId,
  seq,
  commentary
) {
  await this.updateOne(
    { matchId, 'balls.seq': seq },
    {
      $set: {
        'balls.$.commentary': commentary,
        'balls.$.commentaryStatus': 'ready',
      },
    }
  );
};

export const MatchBalls =
  mongoose.models.MatchBalls || mongoose.model('MatchBalls', matchBallsSchema);
