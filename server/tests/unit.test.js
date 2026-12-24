import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  getBucketForRuns,
  scorePredictionBucket,
} from '../src/services/scorecard.js';
import {
  answerMatchQuestion,
  buildDeterministicBallCommentary,
  moderateChatMessage,
} from '../src/services/aiService.js';
import { computeSummaryFromBalls } from '../src/models/MatchBalls.js';
import {
  TEAMS,
  TOURNAMENT_SCHEDULE,
  getFixtureForEdition,
} from '../src/services/teams.js';

test('scorecard overs and run rate calculations', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(19), '3.1');
  assert.equal(calculateRunRate(36, 24), 9);
  assert.equal(calculateRunRate(10, 0), 0);
  assert.equal(calculateRequiredRunRate(30, 12), 15);
  assert.equal(calculateRequiredRunRate(0, 12), 0);
});

test('prediction bucket mapping and scoring (10 exact, 3 adjacent, 0 far)', () => {
  assert.equal(getBucketForRuns(0), '0-5');
  assert.equal(getBucketForRuns(5), '0-5');
  assert.equal(getBucketForRuns(6), '6-10');
  assert.equal(getBucketForRuns(10), '6-10');
  assert.equal(getBucketForRuns(11), '11+');

  assert.equal(scorePredictionBucket('6-10', '6-10'), 10);
  assert.equal(scorePredictionBucket('0-5', '6-10'), 3);
  assert.equal(scorePredictionBucket('11+', '6-10'), 3);
  assert.equal(scorePredictionBucket('0-5', '11+'), 0);
});

test('chat moderation allows banter and blocks abuse', async () => {
  const ok = await moderateChatMessage('What a cracking six by Kohli!');
  assert.equal(ok.allowed, true);

  const bad = await moderateChatMessage('You are a fucking idiot');
  assert.equal(bad.allowed, false);
});

test('deterministic ball commentary stays grounded in delivery payload', () => {
  const line = buildDeterministicBallCommentary({
    overLabel: '1.3',
    batter: 'Virat Kohli',
    bowler: 'Mitchell Starc',
    batterRuns: 4,
    totalRuns: 4,
    extraType: 'none',
    isWicket: false,
    scorecardSnapshot: { battingTeam: 'IND', runs: 18, wickets: 1 },
  });
  assert.match(line, /Virat Kohli/);
  assert.match(line, /Mitchell Starc/);
  assert.match(line, /FOUR/);
  assert.match(line, /IND 18\/1/);
});

test('Ask the Match answers from stored balls and refuses unanswerable questions', async () => {
  const match = {
    _id: 'demo',
    title: 'IND vs AUS',
    venue: 'Wankhede',
    format: 'T10',
    oversPerInnings: 10,
    status: 'live',
    edition: 1,
    currentInnings: 1,
    target: null,
    innings: [
      {
        inningsNumber: 1,
        battingTeam: 'IND',
        bowlingTeam: 'AUS',
        runs: 15,
        wickets: 1,
        legalBalls: 4,
        striker: 'Virat Kohli',
        nonStriker: 'Rohit Sharma',
        currentBowler: 'Mitchell Starc',
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
      },
    ],
  };

  const balls = [
    {
      edition: 1,
      seq: 1,
      innings: 1,
      over: 1,
      overLabel: '0.1',
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      batterRuns: 4,
      extras: 0,
      totalRuns: 4,
      extraType: 'none',
      isLegal: true,
      isWicket: false,
    },
    {
      edition: 1,
      seq: 2,
      innings: 1,
      over: 1,
      overLabel: '0.2',
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      batterRuns: 6,
      extras: 0,
      totalRuns: 6,
      extraType: 'none',
      isLegal: true,
      isWicket: false,
    },
    {
      edition: 1,
      seq: 3,
      innings: 1,
      over: 1,
      overLabel: '0.3',
      batter: 'Virat Kohli',
      bowler: 'Mitchell Starc',
      batterRuns: 5,
      extras: 0,
      totalRuns: 5,
      extraType: 'none',
      isLegal: true,
      isWicket: false,
    },
    {
      edition: 1,
      seq: 4,
      innings: 1,
      over: 1,
      overLabel: '0.4',
      batter: 'Virat Kohli',
      bowler: 'Mitchell Starc',
      batterRuns: 0,
      extras: 0,
      totalRuns: 0,
      extraType: 'none',
      isLegal: true,
      isWicket: true,
      wicketType: 'bowled',
      dismissedBatter: 'Virat Kohli',
    },
  ];

  const topScorerRes = await answerMatchQuestion(match, balls, 'Who is the top scorer?');
  assert.equal(topScorerRes.refused, false);
  assert.match(topScorerRes.answer, /Rohit Sharma/);
  assert.match(topScorerRes.answer, /10 runs/);

  const extrasRes = await answerMatchQuestion(match, balls, 'How many extras so far?');
  assert.equal(extrasRes.refused, false);
  assert.match(extrasRes.answer, /extras total 0/i);

  const weatherRes = await answerMatchQuestion(match, balls, 'What is the weather forecast today?');
  assert.equal(weatherRes.refused, true);
  assert.match(weatherRes.answer, /cannot answer/i);
});

test('MatchBalls summary computes run distribution across dots, runs, extras, and wickets', () => {
  const summary = computeSummaryFromBalls([
    { batterRuns: 0, extras: 0, totalRuns: 0, extraType: 'none', isWicket: false },
    { batterRuns: 1, extras: 0, totalRuns: 1, extraType: 'none', isWicket: false },
    { batterRuns: 4, extras: 0, totalRuns: 4, extraType: 'none', isWicket: false },
    { batterRuns: 6, extras: 0, totalRuns: 6, extraType: 'none', isWicket: false },
    { batterRuns: 0, extras: 1, totalRuns: 1, extraType: 'wide', isWicket: false },
    { batterRuns: 0, extras: 0, totalRuns: 0, extraType: 'none', isWicket: true },
  ]);
  assert.equal(summary.totalBalls, 6);
  assert.equal(summary.totalRuns, 12);
  assert.equal(summary.totalWickets, 1);
  assert.equal(summary.fours, 1);
  assert.equal(summary.sixes, 1);
  assert.equal(summary.runsBreakdown.dot, 1);
  assert.equal(summary.runsBreakdown.one, 1);
  assert.equal(summary.runsBreakdown.four, 1);
  assert.equal(summary.runsBreakdown.six, 1);
  assert.equal(summary.runsBreakdown.extra, 1);
  assert.equal(summary.runsBreakdown.wicket, 1);
});

test('8-team round-robin schedule has 28 unique distinct matchups and wraps cleanly', () => {
  assert.equal(TEAMS.length, 8);
  assert.equal(TOURNAMENT_SCHEDULE.length, 28);

  const pairKeys = new Set();
  for (const f of TOURNAMENT_SCHEDULE) {
    assert.notEqual(f.home.shortName, f.away.shortName, 'Same team cannot play itself');
    const key = [f.home.shortName, f.away.shortName].sort().join('-vs-');
    pairKeys.add(key);
  }
  assert.equal(pairKeys.size, 28, 'All 28 pairings must be unique');

  const first = getFixtureForEdition(1);
  const wrapped = getFixtureForEdition(29);
  assert.equal(wrapped.home.shortName, first.home.shortName);
  assert.equal(wrapped.away.shortName, first.away.shortName);
});
