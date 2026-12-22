import { env } from '../config/env.js';
import { calculateRunRate, formatOvers } from './scorecard.js';

const ABUSIVE_PATTERNS = [
  /\b(f+u+c+k+(?:ing|er|ed|s)?|sh+i+t+(?:ty|ting|s)?|b+i+t+c+h+(?:es|ing)?|a+s+s+h+o+l+e+s?|b+a+s+t+a+r+d+s?|d+i+c+k+(?:head|s)?|c+u+n+t+s?|w+h+o+r+e+s?|s+l+u+t+s?|d+u+m+b+a+s+s+)\b/i,
  /\b(you\s+are|u\s+r|ur)\s+(an?\s+)?(idiot|moron|loser|scum|trash|pathetic|stupid)\b/i,
  /\b(idiot|moron|loser|scum|trash|pathetic)\b.*\b(die|kill|hate|stupid)\b/i,
  /\b(kill\s+yourself|kys|go\s+die|death\s+threat)\b/i,
  /\b(chutiya|madarchod|behenchod|bhosdike|harami|kamina|randi|gandu)\b/i,
  /\b(nigger|faggot|retard|spastic)\b/i,
];

function getActiveLLMConfig() {
  if (env.llmProvider === 'gemini' && env.geminiApiKey) {
    return { provider: 'gemini', apiKey: env.geminiApiKey, model: env.llmModel || 'gemini-flash-lite-latest' };
  }
  if (env.llmProvider === 'groq' && env.groqApiKey) {
    return { provider: 'groq', apiKey: env.groqApiKey, model: env.llmModel || 'llama-3.1-8b-instant' };
  }
  if (env.llmProvider === 'openrouter' && env.openrouterApiKey) {
    return { provider: 'openrouter', apiKey: env.openrouterApiKey, model: env.llmModel || 'google/gemini-2.0-flash-001' };
  }
  if (env.llmProvider === 'openai' && env.openaiApiKey) {
    return { provider: 'openai', apiKey: env.openaiApiKey, model: env.llmModel || 'gpt-4o-mini' };
  }
  // Auto-detect if LLM_PROVIDER wasn't explicitly set
  if (env.geminiApiKey) {
    return { provider: 'gemini', apiKey: env.geminiApiKey, model: env.llmModel || 'gemini-flash-lite-latest' };
  }
  if (env.groqApiKey) {
    return { provider: 'groq', apiKey: env.groqApiKey, model: env.llmModel || 'llama-3.1-8b-instant' };
  }
  if (env.openrouterApiKey) {
    return { provider: 'openrouter', apiKey: env.openrouterApiKey, model: env.llmModel || 'google/gemini-2.0-flash-001' };
  }
  if (env.openaiApiKey) {
    return { provider: 'openai', apiKey: env.openaiApiKey, model: env.llmModel || 'gpt-4o-mini' };
  }
  return null;
}

async function callLLM({ systemPrompt, userPrompt, temperature = 0.2, maxTokens = 180, timeoutMs = 4500 }) {
  const cfg = getActiveLLMConfig();
  if (!cfg) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (cfg.provider === 'gemini') {
      const candidateModels = [...new Set([cfg.model, 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite-preview', 'gemini-flash-latest'])];
      for (const modelName of candidateModels) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${cfg.apiKey}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: { temperature, maxOutputTokens: maxTokens },
          }),
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) return text.trim();
        }
        if (![404, 429, 503].includes(res.status)) break;
      }
      return null;
    }

    const endpointMap = {
      groq: 'https://api.groq.com/openai/v1/chat/completions',
      openrouter: 'https://openrouter.ai/api/v1/chat/completions',
      openai: 'https://api.openai.com/v1/chat/completions',
    };

    const res = await fetch(endpointMap[cfg.provider], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    return text ? text.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function moderateChatMessage(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }

  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(cleaned)) {
      return {
        allowed: false,
        reason: 'Message blocked by moderation: abusive or hateful language is not allowed.',
      };
    }
  }

  // Excessive shouting / spam repetition check
  if (/(.)\1{12,}/.test(cleaned)) {
    return {
      allowed: false,
      reason: 'Message blocked by moderation: repetitive spam detected.',
    };
  }

  // Optional LLM secondary moderation when an API key is configured
  const llmReply = await callLLM({
    systemPrompt:
      'You are a strict live sports chat moderator. Reply ONLY with valid JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}. Block hate speech, slurs, profanity, harassment, threats, or personal abuse. Allow normal sports banter and excitement.',
    userPrompt: `Moderate this fan chat message: ${JSON.stringify(cleaned)}`,
    temperature: 0,
    maxTokens: 60,
    timeoutMs: 2500,
  });

  if (llmReply) {
    try {
      const jsonMatch = llmReply.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.allowed === false) {
          return {
            allowed: false,
            reason: parsed.reason || 'Message blocked by AI moderation.',
          };
        }
      }
    } catch {
      // Ignore malformed LLM output; deterministic filter already passed
    }
  }

  return { allowed: true, reason: '' };
}

export function buildDeterministicBallCommentary(ball) {
  const snap = ball.scorecardSnapshot || {};
  const scoreStr =
    snap.battingTeam && snap.runs != null
      ? ` (${snap.battingTeam} ${snap.runs}/${snap.wickets})`
      : '';

  if (ball.isWicket) {
    const dismissalMap = {
      caught: `caught! ${ball.dismissedBatter || ball.batter} has to walk back`,
      bowled: `clean bowled! ${ball.bowler} shatters the stumps of ${ball.dismissedBatter || ball.batter}`,
      lbw: `plumb LBW! ${ball.bowler} traps ${ball.dismissedBatter || ball.batter} in front`,
      stumped: `stumped! Quick glovework sends ${ball.dismissedBatter || ball.batter} back`,
      run_out: `run out! Miscommunication costs ${ball.dismissedBatter || ball.batter} their wicket`,
    };
    const detail = dismissalMap[ball.wicketType] || `${ball.dismissedBatter || ball.batter} is OUT`;
    return `${ball.overLabel}: WICKET! ${ball.bowler} to ${ball.batter}, ${detail}${scoreStr}.`;
  }

  if (ball.extraType === 'wide') {
    return `${ball.overLabel}: Wide down the leg side from ${ball.bowler}, ${ball.totalRuns} extra${ball.totalRuns > 1 ? 's' : ''} added${scoreStr}.`;
  }
  if (ball.extraType === 'no_ball') {
    return `${ball.overLabel}: No-ball by ${ball.bowler}! ${ball.batter} takes ${ball.batterRuns} off it, ${ball.totalRuns} total runs${scoreStr}.`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'leg_bye') {
    const label = ball.extraType === 'bye' ? 'Byes' : 'Leg byes';
    return `${ball.overLabel}: ${label}! ${ball.totalRuns} run${ball.totalRuns > 1 ? 's' : ''} sneaked off ${ball.bowler}${scoreStr}.`;
  }

  if (ball.batterRuns === 6) {
    return `${ball.overLabel}: SIX! ${ball.batter} launches ${ball.bowler} high over the boundary${scoreStr}!`;
  }
  if (ball.batterRuns === 4) {
    return `${ball.overLabel}: FOUR! Crisp boundary by ${ball.batter} off ${ball.bowler}${scoreStr}.`;
  }
  if (ball.batterRuns === 0) {
    return `${ball.overLabel}: Dot ball — tight line from ${ball.bowler} to ${ball.batter}${scoreStr}.`;
  }
  return `${ball.overLabel}: ${ball.batter} works ${ball.bowler} for ${ball.batterRuns} run${ball.batterRuns > 1 ? 's' : ''}${scoreStr}.`;
}

export async function generateBallCommentary(ball) {
  const ballPayload = {
    overLabel: ball.overLabel,
    innings: ball.innings,
    batter: ball.batter,
    bowler: ball.bowler,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    score: ball.scorecardSnapshot
      ? `${ball.scorecardSnapshot.battingTeam} ${ball.scorecardSnapshot.runs}/${ball.scorecardSnapshot.wickets}`
      : undefined,
  };

  const llmText = await callLLM({
    systemPrompt:
      'You are a live cricket commentator. Write ONE crisp sentence (max 22 words) describing ONLY the provided delivery JSON. Never invent shot zones, speeds, weather, or numbers not in the JSON.',
    userPrompt: JSON.stringify(ballPayload),
    temperature: 0.4,
    maxTokens: 60,
    timeoutMs: 3500,
  });

  if (llmText) {
    return llmText.replace(/\s+/g, ' ').trim();
  }
  return buildDeterministicBallCommentary(ball);
}

export function buildMatchFacts(match, balls) {
  const editionBalls = balls.filter((b) => b.edition === match.edition);

  const batterMap = new Map();
  const bowlerMap = new Map();
  const overMap = new Map();
  let totalFours = 0;
  let totalSixes = 0;

  for (const b of editionBalls) {
    const batKey = `${b.innings}:${b.batter}`;
    if (!batterMap.has(batKey)) {
      batterMap.set(batKey, {
        innings: b.innings,
        name: b.batter,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
      });
    }
    const bat = batterMap.get(batKey);
    bat.runs += b.batterRuns;
    if (b.extraType !== 'wide') {
      bat.balls += 1;
    }
    if (b.batterRuns === 4) {
      bat.fours += 1;
      totalFours += 1;
    }
    if (b.batterRuns === 6) {
      bat.sixes += 1;
      totalSixes += 1;
    }
    if (b.isWicket && b.dismissedBatter) {
      const outKey = `${b.innings}:${b.dismissedBatter}`;
      if (batterMap.has(outKey)) {
        batterMap.get(outKey).out = true;
      }
    }

    const bowlKey = `${b.innings}:${b.bowler}`;
    if (!bowlerMap.has(bowlKey)) {
      bowlerMap.set(bowlKey, {
        innings: b.innings,
        name: b.bowler,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
      });
    }
    const bowl = bowlerMap.get(bowlKey);
    if (b.isLegal) bowl.legalBalls += 1;
    if (b.extraType !== 'bye' && b.extraType !== 'leg_bye') {
      bowl.runsConceded += b.totalRuns;
    }
    if (b.isWicket && b.wicketType !== 'run_out') {
      bowl.wickets += 1;
    }

    const overKey = `${b.innings}.${b.over}`;
    if (!overMap.has(overKey)) {
      overMap.set(overKey, { innings: b.innings, over: b.over, runs: 0, wickets: 0, balls: 0 });
    }
    const ov = overMap.get(overKey);
    ov.runs += b.totalRuns;
    if (b.isWicket) ov.wickets += 1;
    ov.balls += 1;
  }

  const batters = [...batterMap.values()].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const bowlers = [...bowlerMap.values()]
    .map((bw) => ({
      ...bw,
      overs: formatOvers(bw.legalBalls),
      economy: calculateRunRate(bw.runsConceded, bw.legalBalls),
    }))
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);

  const inningsSummary = (match.innings || []).map((inn) => ({
    inningsNumber: inn.inningsNumber,
    battingTeam: inn.battingTeam,
    bowlingTeam: inn.bowlingTeam,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: formatOvers(inn.legalBalls),
    legalBalls: inn.legalBalls,
    runRate: calculateRunRate(inn.runs, inn.legalBalls),
    striker: inn.striker,
    nonStriker: inn.nonStriker,
    currentBowler: inn.currentBowler,
    extras: inn.extras,
  }));

  const currentInn = inningsSummary.find((i) => i.inningsNumber === match.currentInnings) || inningsSummary[0] || null;
  const oversList = [...overMap.values()].sort((a, b) => b.runs - a.runs);

  return {
    matchId: match._id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    oversPerInnings: match.oversPerInnings,
    status: match.status,
    currentInnings: match.currentInnings,
    target: match.target,
    result: match.result || null,
    totalDeliveriesRecorded: editionBalls.length,
    totalFours,
    totalSixes,
    currentInningsState: currentInn,
    innings: inningsSummary,
    topScorer: batters[0] || null,
    topWicketTaker: bowlers[0] || null,
    batters,
    bowlers,
    highestScoringOver: oversList[0] || null,
    recentBalls: editionBalls.slice(-6).map((b) => ({
      seq: b.seq,
      overLabel: b.overLabel,
      batter: b.batter,
      bowler: b.bowler,
      totalRuns: b.totalRuns,
      isWicket: b.isWicket,
      extraType: b.extraType,
    })),
  };
}

const UNANSWERABLE_TOPIC_RE =
  /\b(weather|temperature|rain|humidity|forecast|pitch\s+report|toss|umpire|referee|ticket|price|salary|net\s+worth|wife|age|birthday|height|auction|who\s+will\s+win|predict\s+winner|next\s+match|schedule|world\s+cup\s+19|olympic|president|stock|bitcoin)\b/i;

function answerFromFactsDeterministic(facts, question) {
  const q = question.toLowerCase();

  if (UNANSWERABLE_TOPIC_RE.test(q)) {
    return {
      refused: true,
      answer:
        'I cannot answer that from the stored match data. I only have verified ball-by-ball records, team scores, batter/bowler stats, overs, extras, and wickets for this match.',
    };
  }

  if (facts.totalDeliveriesRecorded === 0) {
    return {
      refused: true,
      answer:
        'No deliveries have been bowled yet in the current edition of this match, so there are no player or scoring stats to report yet.',
    };
  }

  // Specific player lookup
  for (const bat of facts.batters) {
    const last = bat.name.split(' ').pop().toLowerCase();
    if (q.includes(bat.name.toLowerCase()) || (last.length > 3 && q.includes(last))) {
      const matchedBowler = facts.bowlers.find(
        (bw) => bw.name.toLowerCase() === bat.name.toLowerCase()
      );
      let msg = `${bat.name} (Innings ${bat.innings}) has scored ${bat.runs} runs off ${bat.balls} balls (${bat.fours} fours, ${bat.sixes} sixes${bat.out ? ', out' : ', not out'}).`;
      if (matchedBowler) {
        msg += ` With the ball: ${matchedBowler.wickets} wickets for ${matchedBowler.runsConceded} runs in ${matchedBowler.overs} overs.`;
      }
      return { refused: false, answer: msg };
    }
  }
  for (const bw of facts.bowlers) {
    const last = bw.name.split(' ').pop().toLowerCase();
    if (q.includes(bw.name.toLowerCase()) || (last.length > 3 && q.includes(last))) {
      return {
        refused: false,
        answer: `${bw.name} (Innings ${bw.innings}) has bowled ${bw.overs} overs, conceding ${bw.runsConceded} runs and taking ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} (economy ${bw.economy}).`,
      };
    }
  }

  if (/(top\s*scorer|highest\s*scorer|most\s*runs|leading\s*run|best\s*batter|who\s*scored\s*most)/.test(q)) {
    const top = facts.topScorer;
    if (!top) {
      return { refused: true, answer: 'No batting data is recorded yet.' };
    }
    return {
      refused: false,
      answer: `${top.name} is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes) in Innings ${top.innings}.`,
    };
  }

  if (/(top\s*wicket|most\s*wickets|leading\s*wicket|best\s*bowler|highest\s*wickets)/.test(q)) {
    const topBw = facts.topWicketTaker;
    if (!topBw) {
      return { refused: true, answer: 'No bowling data is recorded yet.' };
    }
    return {
      refused: false,
      answer: `${topBw.name} leads the bowling with ${topBw.wickets} wicket${topBw.wickets === 1 ? '' : 's'} for ${topBw.runsConceded} runs in ${topBw.overs} overs (economy ${topBw.economy}).`,
    };
  }

  if (/(extra|wide|no.?ball|leg.?bye|bye)/.test(q)) {
    const inn = facts.currentInningsState;
    const ex = inn?.extras || { wides: 0, noBalls: 0, byes: 0, legByes: 0 };
    const totalEx = (ex.wides || 0) + (ex.noBalls || 0) + (ex.byes || 0) + (ex.legByes || 0);
    return {
      refused: false,
      answer: `${inn?.battingTeam || 'Current innings'} extras total ${totalEx}: ${ex.wides || 0} wides, ${ex.noBalls || 0} no-balls, ${ex.byes || 0} byes, and ${ex.legByes || 0} leg-byes.`,
    };
  }

  if (/(econom|best\s*bowler|bowled\s*best)/.test(q) && facts.bowlers.length > 0) {
    const eco = [...facts.bowlers]
      .filter((b) => b.legalBalls > 0)
      .sort((a, b) => a.economy - b.economy || b.wickets - a.wickets)[0];
    if (eco) {
      return {
        refused: false,
        answer: `${eco.name} has the best economy rate at ${eco.economy} (${eco.runsConceded} runs in ${eco.overs} overs, ${eco.wickets} wicket${eco.wickets === 1 ? '' : 's'}).`,
      };
    }
  }

  if (/(score|runs|wickets|overs|run\s*rate|target|chase|status|result|balls\s*left|balls\s*remaining|needed)/.test(q)) {
    const inn = facts.currentInningsState;
    if (!inn) {
      return { refused: true, answer: 'Match innings data is not available yet.' };
    }
    const innParts = facts.innings
      .filter((i) => i.legalBalls > 0 || i.runs > 0 || i.inningsNumber === facts.currentInnings)
      .map((i) => `${i.battingTeam}: ${i.runs}/${i.wickets} (${i.overs} ov, RR ${i.runRate})`);
    let msg = innParts.join(' | ');
    if (facts.target != null && inn.inningsNumber === 2) {
      const needed = Math.max(0, facts.target - inn.runs);
      const ballsLeft = Math.max(0, facts.oversPerInnings * 6 - inn.legalBalls);
      msg += `. Target is ${facts.target} (${needed} more runs needed from ${ballsLeft} balls).`;
    }
    if (facts.result) {
      msg += ` Result: ${facts.result}.`;
    }
    return { refused: false, answer: msg };
  }

  if (/(crease|batting\s*now|striker|bowler\s*now|currently\s*bowling|who\s*is\s*batting|who\s*is\s*bowling)/.test(q)) {
    const inn = facts.currentInningsState;
    if (!inn) return { refused: true, answer: 'No active innings data found.' };
    return {
      refused: false,
      answer: `Currently at the crease for ${inn.battingTeam}: ${inn.striker} (striker) and ${inn.nonStriker} (non-striker), facing bowler ${inn.currentBowler}.`,
    };
  }

  if (/(most\s*six|highest\s*six|who\s*hit.*six)/.test(q)) {
    const topSix = [...facts.batters].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0];
    if (!topSix || topSix.sixes === 0) {
      return { refused: false, answer: 'No sixes have been hit so far in this match.' };
    }
    return {
      refused: false,
      answer: `${topSix.name} has hit the most sixes (${topSix.sixes}) in Innings ${topSix.innings}, scoring ${topSix.runs} runs off ${topSix.balls} balls.`,
    };
  }

  if (/(most\s*four|highest\s*four|who\s*hit.*four)/.test(q)) {
    const topFour = [...facts.batters].sort((a, b) => b.fours - a.fours || b.runs - a.runs)[0];
    if (!topFour || topFour.fours === 0) {
      return { refused: false, answer: 'No fours have been hit so far in this match.' };
    }
    return {
      refused: false,
      answer: `${topFour.name} has hit the most fours (${topFour.fours}) in Innings ${topFour.innings}, scoring ${topFour.runs} runs off ${topFour.balls} balls.`,
    };
  }

  if (/(who\s*(is|are|got)\s*out|dismiss|wickets?\s*fell|fall\s*of\s*wicket)/.test(q)) {
    const outBatters = facts.batters.filter((b) => b.out);
    if (outBatters.length === 0) {
      return { refused: false, answer: 'No wickets have fallen yet in this match.' };
    }
    const list = outBatters.map((b) => `${b.name} (${b.runs} off ${b.balls})`).join(', ');
    return {
      refused: false,
      answer: `Dismissed batters so far: ${list}.`,
    };
  }

  if (/(strike\s*rate|fastest|quickest)/.test(q) && facts.batters.length > 0) {
    const withBalls = facts.batters
      .filter((b) => b.balls > 0)
      .map((b) => ({ ...b, sr: Number(((b.runs * 100) / b.balls).toFixed(1)) }))
      .sort((a, b) => b.sr - a.sr || b.runs - a.runs)[0];
    if (withBalls) {
      return {
        refused: false,
        answer: `${withBalls.name} has the highest strike rate at ${withBalls.sr} (${withBalls.runs} runs off ${withBalls.balls} balls).`,
      };
    }
  }

  if (/(four|six|boundar)/.test(q)) {
    return {
      refused: false,
      answer: `So far in this match, there have been ${facts.totalFours} fours and ${facts.totalSixes} sixes across ${facts.totalDeliveriesRecorded} recorded deliveries.`,
    };
  }

  if (/(highest\s*over|biggest\s*over|most\s*expensive\s*over)/.test(q) && facts.highestScoringOver) {
    const ho = facts.highestScoringOver;
    return {
      refused: false,
      answer: `The highest-scoring over so far is Innings ${ho.innings}, Over ${ho.over} with ${ho.runs} runs and ${ho.wickets} wicket${ho.wickets === 1 ? '' : 's'}.`,
    };
  }

  if (/(last\s*ball|recent|last\s*6)/.test(q) && facts.recentBalls.length > 0) {
    const summary = facts.recentBalls
      .map((b) => `${b.overLabel}: ${b.isWicket ? 'W' : b.totalRuns}`)
      .join(', ');
    return {
      refused: false,
      answer: `Recent deliveries: ${summary}.`,
    };
  }

  return {
    refused: true,
    answer:
      'I can only answer questions directly supported by the stored match scorecard and ball-by-ball stats (scores, run rate, top scorer, top wicket-taker, boundaries, overs, and current players). That question cannot be verified from the stored match data.',
  };
}

export async function answerMatchQuestion(match, balls, question) {
  const trimmedQ = String(question || '').trim();
  if (!trimmedQ) {
    return {
      answer: 'Please enter a question about the match.',
      refused: true,
      provider: 'validation',
      groundedStats: null,
    };
  }

  const facts = buildMatchFacts(match, balls);

  // Enforce refusal for clearly out-of-scope questions before even calling an LLM
  if (UNANSWERABLE_TOPIC_RE.test(trimmedQ)) {
    const det = answerFromFactsDeterministic(facts, trimmedQ);
    return {
      answer: det.answer,
      refused: true,
      provider: 'guardrail',
      groundedStats: {
        totalDeliveriesRecorded: facts.totalDeliveriesRecorded,
        currentInningsState: facts.currentInningsState,
      },
    };
  }

  const llmAnswer = await callLLM({
    systemPrompt: `You are Krikbuzz Match Analyst.
STRICT RULES:
1. Answer ONLY using the exact JSON data in MATCH_DATA below.
2. NEVER invent, guess, or extrapolate any number, player name, date, weather, toss result, or external stat.
3. If MATCH_DATA does not contain enough information to answer the question, explicitly refuse by stating it cannot be answered from the stored match data.
4. Keep your answer concise (1-3 sentences) and cite exact figures from MATCH_DATA.`,
    userPrompt: `MATCH_DATA:\n${JSON.stringify(facts)}\n\nQUESTION: ${trimmedQ}`,
    temperature: 0,
    maxTokens: 200,
    timeoutMs: 5000,
  });

  if (llmAnswer) {
    const refused = /cannot answer|not available|no .* data|not present|cannot be verified/i.test(llmAnswer);
    return {
      answer: llmAnswer,
      refused,
      provider: 'llm',
      groundedStats: {
        totalDeliveriesRecorded: facts.totalDeliveriesRecorded,
        topScorer: facts.topScorer,
        topWicketTaker: facts.topWicketTaker,
        currentInningsState: facts.currentInningsState,
      },
    };
  }

  const det = answerFromFactsDeterministic(facts, trimmedQ);
  return {
    answer: det.answer,
    refused: det.refused,
    provider: 'grounded-engine',
    groundedStats: {
      totalDeliveriesRecorded: facts.totalDeliveriesRecorded,
      topScorer: facts.topScorer,
      topWicketTaker: facts.topWicketTaker,
      currentInningsState: facts.currentInningsState,
    },
  };
}

export async function generateInningsSummary(match, inningsNumber, inningsBalls) {
  const inn = (match.innings || []).find((i) => i.inningsNumber === inningsNumber);
  if (!inn) return [];

  const facts = buildMatchFacts(match, inningsBalls);
  const innBatters = facts.batters.filter((b) => b.innings === inningsNumber);
  const innBowlers = facts.bowlers.filter((b) => b.innings === inningsNumber);
  const topBat = innBatters[0];
  const topBowl = innBowlers[0];
  const oversForInn = {};
  for (const b of inningsBalls) {
    oversForInn[b.over] = (oversForInn[b.over] || 0) + b.totalRuns;
  }
  const bestOverEntry = Object.entries(oversForInn).sort((a, b) => b[1] - a[1])[0];

  const deterministicHighlights = [
    `${inn.battingTeam} posted ${inn.runs}/${inn.wickets} in ${formatOvers(inn.legalBalls)} overs at a run rate of ${calculateRunRate(inn.runs, inn.legalBalls)}.`,
    topBat
      ? `Top batter: ${topBat.name} scored ${topBat.runs} off ${topBat.balls} balls (${topBat.fours} fours, ${topBat.sixes} sixes).`
      : `Team batting shared runs across the lineup.`,
    topBowl && topBowl.wickets > 0
      ? `Pick of the bowlers: ${topBowl.name} took ${topBowl.wickets} wicket${topBowl.wickets > 1 ? 's' : ''} for ${topBowl.runsConceded} runs${bestOverEntry ? `; biggest over was Over ${bestOverEntry[0]} (${bestOverEntry[1]} runs)` : ''}.`
      : bestOverEntry
      ? `Momentum spike came in Over ${bestOverEntry[0]}, yielding ${bestOverEntry[1]} runs.`
      : `Disciplined bowling kept boundaries in check throughout the innings.`,
  ];

  const llmReply = await callLLM({
    systemPrompt:
      'Summarize the completed cricket innings into EXACTLY 3 short bullet highlights (JSON array of 3 strings) using ONLY the provided stats. Never invent numbers.',
    userPrompt: JSON.stringify({
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: formatOvers(inn.legalBalls),
      topBat,
      topBowl,
      bestOver: bestOverEntry ? { over: Number(bestOverEntry[0]), runs: bestOverEntry[1] } : null,
    }),
    temperature: 0.2,
    maxTokens: 200,
    timeoutMs: 4000,
  });

  if (llmReply) {
    try {
      const matchArr = llmReply.match(/\[[\s\S]*\]/);
      if (matchArr) {
        const parsed = JSON.parse(matchArr[0]);
        if (Array.isArray(parsed) && parsed.length === 3 && parsed.every((s) => typeof s === 'string')) {
          return parsed;
        }
      }
    } catch {
      // Fallback to deterministic highlights
    }
  }

  return deterministicHighlights;
}
