import mongoose from 'mongoose';

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    edition: { type: Number, default: 1, index: true },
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
  },
  { timestamps: true }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, edition: 1, innings: 1, over: 1 });

export const Ball = mongoose.models.Ball || mongoose.model('Ball', ballSchema);
