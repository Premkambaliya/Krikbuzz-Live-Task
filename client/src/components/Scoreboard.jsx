import React, { useState } from 'react';
import { BarChart3, ClipboardList, Clock, Flame, Radio, Sparkles, Trophy, Zap } from 'lucide-react';
import { OverChart } from './OverChart.jsx';
import { useCountdown } from '../hooks/useCountdown.js';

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

function formatBowlerOvers(legalBalls) {
  return `${Math.floor((legalBalls || 0) / 6)}.${(legalBalls || 0) % 6}`;
}

function calcSR(runs, balls) {
  if (!balls) return '0.0';
  return ((runs * 100) / balls).toFixed(1);
}

function calcEcon(runs, legalBalls) {
  if (!legalBalls) return '0.00';
  return ((runs * 6) / legalBalls).toFixed(2);
}

export function Scoreboard({
  match,
  recentBalls,
  loading,
  offlineCachedAt,
  view = 'live',
  onViewChange,
}) {
  const [internalView, setInternalView] = useState('live');
  const activeView = onViewChange ? view : internalView;
  const setView = onViewChange || setInternalView;
  const [scorecardInn, setScorecardInn] = useState(1);

  const { formatted: nextMatchCountdown } = useCountdown(
    match?.nextMatchEtaMs,
    `${match?.edition}-${match?.nextSeq}-${match?.status}`,
    Boolean(match?.simulatorRunning || match?.status === 'completed')
  );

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

  const activeInnForTable =
    match.innings?.find((i) => i.inningsNumber === scorecardInn) || sc;

  const chasePct =
    match.target && sc?.inningsNumber === 2
      ? Math.min(100, Math.round((sc.runs / match.target) * 100))
      : 0;

  return (
    <section className="card scoreboard" aria-label="Live match scoreboard">
      <div className="scoreboard-top">
        <div className="match-meta">
          <span className={`status-badge ${match.status}`}>
            {match.status === 'live' ? (
              <>
                <span className="pulse-dot" aria-hidden="true" /> LIVE
              </>
            ) : (
              match.status.toUpperCase()
            )}
          </span>
          <span className="format-chip">{match.format}</span>
          <span className="format-chip">
            Match #{match.edition || 1}
            {match.id === 'demo' ? ` · ${(((match.edition || 1) - 1) % 28) + 1}/28` : ''}
          </span>
          {match.id === 'demo' && (
            <span className="format-chip countdown-chip tabular" title="Countdown to next match">
              <Clock size={12} /> Next Match: {nextMatchCountdown}
            </span>
          )}
          <span className="venue-text">{match.venue}</span>
        </div>

        <div className="scoreboard-right-meta">
          {offlineCachedAt && (
            <span className="offline-chip" role="status">
              Offline · Saved {new Date(offlineCachedAt).toLocaleTimeString()}
            </span>
          )}
          <div className="segmented-tabs" role="tablist" aria-label="Scoreboard views">
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'live'}
              className={`seg-btn ${activeView === 'live' ? 'active' : ''}`}
              onClick={() => setView('live')}
            >
              <Radio size={13} />
              <span>Live</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'scorecard'}
              className={`seg-btn ${activeView === 'scorecard' ? 'active' : ''}`}
              onClick={() => {
                setScorecardInn(sc?.inningsNumber || 1);
                setView('scorecard');
              }}
            >
              <ClipboardList size={13} />
              <span>Scorecard</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'chart'}
              className={`seg-btn ${activeView === 'chart' ? 'active' : ''}`}
              onClick={() => setView('chart')}
            >
              <BarChart3 size={13} />
              <span>Overs</span>
            </button>
          </div>
        </div>
      </div>

      <div className="teams-banner">
        <div className="team-pill home">
          <span
            className="team-swatch"
            style={{ background: match.teams?.home?.color || '#2563eb' }}
          />
          <span>{match.teams?.home?.name}</span>
          <span className="team-abbr">{match.teams?.home?.shortName}</span>
        </div>
        <span className="vs-badge">VS</span>
        <div className="team-pill away">
          <span
            className="team-swatch"
            style={{ background: match.teams?.away?.color || '#eab308' }}
          />
          <span>{match.teams?.away?.name}</span>
          <span className="team-abbr">{match.teams?.away?.shortName}</span>
        </div>
      </div>

      {sc && (
        <div className="score-hero" aria-live="polite">
          <div className="score-main">
            <div className="team-tag">
              <span className="team-code">{sc.battingTeam}</span>
              <span className="innings-tag">Innings {sc.inningsNumber}</span>
            </div>
            <div className="score-figures">
              <span className="runs-wickets tabular">
                {sc.runs}/{sc.wickets}
              </span>
              <span className="overs-text tabular">
                {sc.overs} / {match.oversPerInnings}.0 ov
              </span>
            </div>
          </div>

          <div className="rate-grid">
            <div className="rate-box">
              <span className="rate-label">CRR</span>
              <span className="rate-val tabular">{sc.runRate?.toFixed(2) ?? '0.00'}</span>
            </div>
            {match.target != null && sc.inningsNumber === 2 && (
              <>
                <div className="rate-box">
                  <span className="rate-label">Target</span>
                  <span className="rate-val tabular">{match.target}</span>
                </div>
                <div className="rate-box accent">
                  <span className="rate-label">Need</span>
                  <span className="rate-val tabular">
                    {sc.runsNeeded} off {sc.ballsRemaining}b
                  </span>
                </div>
                {sc.requiredRunRate != null && (
                  <div className="rate-box">
                    <span className="rate-label">RRR</span>
                    <span className="rate-val tabular">{sc.requiredRunRate.toFixed(2)}</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {match.target != null && sc?.inningsNumber === 2 && !match.result && (
        <div className="chase-bar-wrap" aria-label={`Chase progress ${chasePct}%`}>
          <div className="chase-bar-track">
            <div className="chase-bar-fill" style={{ width: `${chasePct}%` }} />
          </div>
          <span className="chase-pct tabular">{chasePct}% of target</span>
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
            {inn1.battingTeam} 1st Inns: <strong className="tabular">{inn1.runs}/{inn1.wickets}</strong> ({inn1.overs} ov)
          </span>
        </div>
      )}

      {activeView === 'live' && sc && (
        <>
          <div className="crease-grid">
            <div className="crease-card">
              <div className="crease-label">At the Crease</div>
              <div className="player-row active">
                <span className="player-name">
                  <Zap size={12} className="strike-icon" /> {sc.striker}*
                </span>
                <span className="player-fig tabular">
                  {strikerStat
                    ? `${strikerStat.runs} (${strikerStat.balls}) · SR ${calcSR(
                        strikerStat.runs,
                        strikerStat.balls
                      )}`
                    : '0 (0)'}
                </span>
              </div>
              <div className="player-row">
                <span className="player-name">{sc.nonStriker}</span>
                <span className="player-fig tabular">
                  {nonStrikerStat
                    ? `${nonStrikerStat.runs} (${nonStrikerStat.balls}) · SR ${calcSR(
                        nonStrikerStat.runs,
                        nonStrikerStat.balls
                      )}`
                    : '0 (0)'}
                </span>
              </div>
            </div>

            <div className="crease-card">
              <div className="crease-label">Current Bowler</div>
              <div className="player-row active">
                <span className="player-name">
                  <Flame size={12} className="bowl-icon" /> {sc.currentBowler}
                </span>
                <span className="player-fig tabular">
                  {bowlerStat
                    ? `${bowlerStat.wickets}/${bowlerStat.runsConceded} (${formatBowlerOvers(
                        bowlerStat.legalBalls
                      )}) · Econ ${calcEcon(bowlerStat.runsConceded, bowlerStat.legalBalls)}`
                    : '0/0 (0.0)'}
                </span>
              </div>
              <div className="recent-strip" aria-label="Recent deliveries">
                <span className="recent-label">Last 6:</span>
                {lastSix.length === 0 ? (
                  <span className="muted">Waiting for 1st ball</span>
                ) : (
                  lastSix.map((b) => <BallPill key={b.seq} ball={b} />)
                )}
              </div>
            </div>
          </div>

          {completedSummaries.length > 0 && (
            <div className="innings-summary-card">
              {completedSummaries.map((inn) => (
                <div key={inn.inningsNumber} className="summary-block">
                  <div className="summary-heading">
                    <Sparkles size={14} />
                    <span>
                      Innings {inn.inningsNumber} AI Highlights ({inn.battingTeam})
                    </span>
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
        </>
      )}

      {activeView === 'scorecard' && activeInnForTable && (
        <div className="full-scorecard">
          <div className="inn-switcher">
            {(match.innings || []).map((inn) => (
              <button
                key={inn.inningsNumber}
                type="button"
                className={`tab-pill sm ${
                  scorecardInn === inn.inningsNumber ? 'active' : ''
                }`}
                onClick={() => setScorecardInn(inn.inningsNumber)}
              >
                {inn.battingTeam} ({inn.runs}/{inn.wickets})
              </button>
            ))}
          </div>

          <div className="table-wrap">
            <table className="score-table">
              <thead>
                <tr>
                  <th>Batter</th>
                  <th>R</th>
                  <th>B</th>
                  <th>4s</th>
                  <th>6s</th>
                  <th>SR</th>
                </tr>
              </thead>
              <tbody>
                {activeInnForTable.batters?.map((b) => (
                  <tr key={b.name}>
                    <td>
                      <div className="td-player">
                        <span>
                          {b.name}
                          {!b.out && activeInnForTable.striker === b.name ? '*' : ''}
                        </span>
                        <small className="dismissal-note">
                          {b.out ? b.dismissal : 'not out'}
                        </small>
                      </div>
                    </td>
                    <td className="tabular">
                      <strong>{b.runs}</strong>
                    </td>
                    <td className="tabular">{b.balls}</td>
                    <td className="tabular">{b.fours}</td>
                    <td className="tabular">{b.sixes}</td>
                    <td className="tabular">{calcSR(b.runs, b.balls)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="extras-strip">
            Extras:{' '}
            <strong className="tabular">
              {(activeInnForTable.extras?.wides || 0) +
                (activeInnForTable.extras?.noBalls || 0) +
                (activeInnForTable.extras?.byes || 0) +
                (activeInnForTable.extras?.legByes || 0)}
            </strong>{' '}
            (wd {activeInnForTable.extras?.wides || 0}, nb{' '}
            {activeInnForTable.extras?.noBalls || 0}, b{' '}
            {activeInnForTable.extras?.byes || 0}, lb{' '}
            {activeInnForTable.extras?.legByes || 0})
          </div>

          <div className="table-wrap">
            <table className="score-table">
              <thead>
                <tr>
                  <th>Bowler</th>
                  <th>O</th>
                  <th>R</th>
                  <th>W</th>
                  <th>Econ</th>
                </tr>
              </thead>
              <tbody>
                {activeInnForTable.bowlers?.map((bw) => (
                  <tr key={bw.name}>
                    <td>{bw.name}</td>
                    <td className="tabular">{formatBowlerOvers(bw.legalBalls)}</td>
                    <td className="tabular">{bw.runsConceded}</td>
                    <td className="tabular">
                      <strong>{bw.wickets}</strong>
                    </td>
                    <td className="tabular">{calcEcon(bw.runsConceded, bw.legalBalls)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeView === 'chart' && (
        <OverChart balls={recentBalls} oversPerInnings={match.oversPerInnings} />
      )}
    </section>
  );
}
