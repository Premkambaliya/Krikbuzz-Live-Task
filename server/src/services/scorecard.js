export const BUCKETS = ['0-5', '6-10', '11+'];

export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls || 0));
  const completed = Math.floor(safeBalls / 6);
  const rem = safeBalls % 6;
  return `${completed}.${rem}`;
}

export function calculateRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function calculateRequiredRunRate(runsRemaining, ballsRemaining) {
  if (runsRemaining <= 0) return 0;
  if (!ballsRemaining || ballsRemaining <= 0) return null;
  return Number(((runsRemaining * 6) / ballsRemaining).toFixed(2));
}

export function getBucketForRuns(runs) {
  const n = Number(runs || 0);
  if (n <= 5) return '0-5';
  if (n <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(predictedBucket, actualBucket) {
  const predIdx = BUCKETS.indexOf(predictedBucket);
  const actualIdx = BUCKETS.indexOf(actualBucket);
  if (predIdx === -1 || actualIdx === -1) return 0;
  const diff = Math.abs(predIdx - actualIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function getInningsSummaryView(match, inningsObj) {
  if (!inningsObj) return null;
  const overs = formatOvers(inningsObj.legalBalls);
  const runRate = calculateRunRate(inningsObj.runs, inningsObj.legalBalls);
  const totalBalls = match.oversPerInnings * 6;
  const ballsRemaining = Math.max(0, totalBalls - inningsObj.legalBalls);
  const runsNeeded =
    inningsObj.inningsNumber === 2 && match.target != null
      ? Math.max(0, match.target - inningsObj.runs)
      : null;
  const requiredRunRate =
    runsNeeded != null ? calculateRequiredRunRate(runsNeeded, ballsRemaining) : null;

  return {
    inningsNumber: inningsObj.inningsNumber,
    battingTeam: inningsObj.battingTeam,
    bowlingTeam: inningsObj.bowlingTeam,
    runs: inningsObj.runs,
    wickets: inningsObj.wickets,
    legalBalls: inningsObj.legalBalls,
    overs,
    runRate,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    extras: inningsObj.extras,
    striker: inningsObj.striker,
    nonStriker: inningsObj.nonStriker,
    currentBowler: inningsObj.currentBowler,
    batters: inningsObj.batters,
    bowlers: inningsObj.bowlers,
    summary: inningsObj.summary,
  };
}
