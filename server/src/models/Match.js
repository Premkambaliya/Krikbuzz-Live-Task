import mongoose from 'mongoose';

const batterStatSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    runs: { type: Number, default: 0 },
    balls: { type: Number, default: 0 },
    fours: { type: Number, default: 0 },
    sixes: { type: Number, default: 0 },
    out: { type: Boolean, default: false },
    dismissal: { type: String, default: '' },
  },
  { _id: false }
);

const bowlerStatSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    legalBalls: { type: Number, default: 0 },
    runsConceded: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
  },
  { _id: false }
);

const inningsSchema = new mongoose.Schema(
  {
    inningsNumber: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runs: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
    legalBalls: { type: Number, default: 0 },
    extras: {
      wides: { type: Number, default: 0 },
      noBalls: { type: Number, default: 0 },
      byes: { type: Number, default: 0 },
      legByes: { type: Number, default: 0 },
    },
    striker: { type: String, default: '' },
    nonStriker: { type: String, default: '' },
    currentBowler: { type: String, default: '' },
    nextBatterIndex: { type: Number, default: 2 },
    nextBowlerIndex: { type: Number, default: 1 },
    batters: { type: [batterStatSchema], default: [] },
    bowlers: { type: [bowlerStatSchema], default: [] },
    summary: {
      generated: { type: Boolean, default: false },
      highlights: { type: [String], default: [] },
      generatedAt: { type: Date, default: null },
    },
  },
  { _id: false }
);

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    shortName: { type: String, required: true },
    color: { type: String, default: '#10b981' },
    players: { type: [String], default: [] },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    title: { type: String, required: true },
    venue: { type: String, default: 'Wankhede Stadium, Mumbai' },
    format: { type: String, default: 'T10' },
    oversPerInnings: { type: Number, default: 10 },
    status: {
      type: String,
      enum: ['upcoming', 'live', 'innings_break', 'completed'],
      default: 'live',
    },
    edition: { type: Number, default: 1 },
    nextSeq: { type: Number, default: 0 },
    currentInnings: { type: Number, default: 1 },
    target: { type: Number, default: null },
    result: { type: String, default: '' },
    simulatorRunning: { type: Boolean, default: true },
    archiveOf: {
      matchId: { type: String, default: null },
      edition: { type: Number, default: null },
    },
    teams: {
      home: { type: teamSchema, required: true },
      away: { type: teamSchema, required: true },
    },
    innings: { type: [inningsSchema], default: [] },
  },
  { timestamps: true }
);

export const Match = mongoose.models.Match || mongoose.model('Match', matchSchema);
