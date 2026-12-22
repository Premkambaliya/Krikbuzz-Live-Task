import React from 'react';
import { Flame, Sparkles, Trophy, Zap } from 'lucide-react';

function BallPill({ ball }) {
  let cls = 'pill-dot';
  let label = String(ball.totalRuns);

  if (ball.isWicket) {
    cls = 'pill-wicket';
    label = 'W';
  } else if (ball.extraType === 'wide') {
    cls = 'pill-extra';
    label = `${ball.totalRuns}wd`;
  } else if (ball.extraType === 'no_ball') {
    cls = 'pill-extra';
    label = `${ball.totalRuns}nb`;
  } else if (ball.batterRuns === 6) {
    cls = 'pill-six';
    label = '6';
  } else if (ball.batterRuns === 4) {
    cls = 'pill-four';
    label = '4';
  }

  return (
    <span className={`ball-pill ${cls}`} title={`${ball.overLabel}: ${ball.commentary || label}`}>
      {label}
    </span>
  );
}

export function Scoreboard({ match, recentBalls, loading, offlineCachedAt }) {
  if (loading && !match) {
    return (
      <section className="card scoreboard skeleton-box" aria-label="Loading scoreboard">
        <div className="skeleton-line wide" />
        <div className="skeleton-line tall" />
        <div className="skeleton-line" />
      </section>
    );
  }

  if (!match) {
    return (
      <section className="card scoreboard empty-state">
        <p>Match data unavailable. Waiting for connection...</p>
      </section>
    );
  }

  const sc = match.currentScorecard || match.innings?.[0];
  const inn1 = match.innings?.[0];
  const inn2 = match.innings?.[1];
  const strikerStat = sc?.batters?.find((b) => b.name === sc.striker);
  const nonStrikerStat = sc?.batters?.find((b) => b.name === sc.nonStriker);
  const bowlerStat = sc?.bowlers?.find((b) => b.name === sc.currentBowler);
  const lastSix = recentBalls.slice(0, 6).reverse();
  const completedSummaries = (match.innings || []).filter((i) => i.summary?.generated);

  const formatBowlerOvers = (legalBalls) =>
    `${Math.floor((legalBalls || 0) / 6)}.${(legalBalls || 0) % 6}`;

  return (
    <section className="card scoreboard" aria-label="Live match scoreboard">
      <div className="scoreboard-top">
        <div className="match-meta">
          <span className={`status-badge ${match.status}`}>
            {match.status === 'live' ? '● LIVE' : match.status.toUpperCase()}
          </span>
          <span className="format-chip">{match.format}</span>
          <span className="venue-text">{match.venue}</span>
        </div>
        {offlineCachedAt && (
          <span className="offline-chip" role="status">
            Offline · Saved {new Date(offlineCachedAt).toLocaleTimeString()}
          </span>
        )}
      </div>

      <h1 className="match-title">{match.title}</h1>

      {sc && (
        <div className="score-hero" aria-live="polite">
          <div className="score-main">
            <div className="team-tag">
              <span className="team-code">{sc.battingTeam}</span>
              <span className="innings-tag">Innings {sc.inningsNumber}</span>
            </div>
            <div className="score-figures">
              <span className="runs-wickets">
                {sc.runs}/{sc.wickets}
              </span>
              <span className="overs-text">
                ({sc.overs} / {match.oversPerInnings} ov)
              </span>
            </div>
          </div>

          <div className="rate-grid">
            <div className="rate-box">
              <span className="rate-label">CRR</span>
              <span className="rate-val">{sc.runRate?.toFixed(2) ?? '0.00'}</span>
            </div>
            {match.target != null && sc.inningsNumber === 2 && (
              <>
                <div className="rate-box">
                  <span className="rate-label">Target</span>
                  <span className="rate-val">{match.target}</span>
                </div>
                <div className="rate-box accent">
                  <span className="rate-label">Need</span>
                  <span className="rate-val">
                    {sc.runsNeeded} off {sc.ballsRemaining}b
                  </span>
                </div>
                {sc.requiredRunRate != null && (
                  <div className="rate-box">
                    <span className="rate-label">RRR</span>
                    <span className="rate-val">{sc.requiredRunRate.toFixed(2)}</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {match.result && (
        <div className="result-banner" role="status">
          <Trophy size={16} />
          <span>{match.result}</span>
        </div>
      )}

      {inn1 && inn2 && sc?.inningsNumber === 2 && (
        <div className="first-inn-bar">
          <span>
            {inn1.battingTeam} 1st Inns: <strong>{inn1.runs}/{inn1.wickets}</strong> ({inn1.overs} ov)
          </span>
        </div>
      )}

      {sc && (
        <div className="crease-grid">
          <div className="crease-card">
            <div className="crease-label">Batters</div>
            <div className="player-row active">
              <span className="player-name">
                <Zap size={12} className="strike-icon" /> {sc.striker}*
              </span>
              <span className="player-fig">
                {strikerStat ? `${strikerStat.runs} (${strikerStat.balls})` : '0 (0)'}
              </span>
            </div>
            <div className="player-row">
              <span className="player-name">{sc.nonStriker}</span>
              <span className="player-fig">
                {nonStrikerStat ? `${nonStrikerStat.runs} (${nonStrikerStat.balls})` : '0 (0)'}
              </span>
            </div>
          </div>

          <div className="crease-card">
            <div className="crease-label">Bowler</div>
            <div className="player-row active">
              <span className="player-name">
                <Flame size={12} className="bowl-icon" /> {sc.currentBowler}
              </span>
              <span className="player-fig">
                {bowlerStat
                  ? `${bowlerStat.wickets}/${bowlerStat.runsConceded} (${formatBowlerOvers(
                      bowlerStat.legalBalls
                    )})`
                  : '0/0 (0.0)'}
              </span>
            </div>
            <div className="recent-strip" aria-label="Recent deliveries">
              <span className="recent-label">Recent:</span>
              {lastSix.length === 0 ? (
                <span className="muted">Waiting for 1st ball</span>
              ) : (
                lastSix.map((b) => <BallPill key={b.seq} ball={b} />)
              )}
            </div>
          </div>
        </div>
      )}

      {completedSummaries.length > 0 && (
        <div className="innings-summary-card">
          {completedSummaries.map((inn) => (
            <div key={inn.inningsNumber} className="summary-block">
              <div className="summary-heading">
                <Sparkles size={14} />
                <span>Innings {inn.inningsNumber} AI Highlights ({inn.battingTeam})</span>
              </div>
              <ul className="summary-list">
                {inn.summary.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
