import React from 'react';
import { Radio, Sparkles } from 'lucide-react';

function OutcomeBadge({ ball }) {
  if (ball.isWicket) return <span className="outcome-badge wicket">OUT</span>;
  if (ball.extraType === 'wide') return <span className="outcome-badge extra">{ball.totalRuns}WD</span>;
  if (ball.extraType === 'no_ball') return <span className="outcome-badge extra">{ball.totalRuns}NB</span>;
  if (ball.extraType === 'bye' || ball.extraType === 'leg_bye') {
    return <span className="outcome-badge extra">{ball.totalRuns}{ball.extraType === 'bye' ? 'B' : 'LB'}</span>;
  }
  if (ball.batterRuns === 6) return <span className="outcome-badge six">6</span>;
  if (ball.batterRuns === 4) return <span className="outcome-badge four">4</span>;
  if (ball.batterRuns === 0) return <span className="outcome-badge dot">•</span>;
  return <span className="outcome-badge run">{ball.batterRuns}</span>;
}

export function BallFeed({ balls, loading }) {
  return (
    <section className="card panel" aria-label="Ball by ball commentary feed">
      <div className="panel-header">
        <div className="panel-title">
          <Radio size={16} className="icon-accent" />
          <h2>Ball-by-Ball Feed</h2>
        </div>
        <span className="count-chip">{balls.length} balls</span>
      </div>

      {loading && balls.length === 0 ? (
        <div className="skeleton-list">
          <div className="skeleton-line wide" />
          <div className="skeleton-line wide" />
          <div className="skeleton-line" />
        </div>
      ) : balls.length === 0 ? (
        <div className="empty-state">
          <p>No deliveries bowled yet. Live balls will stream here automatically.</p>
        </div>
      ) : (
        <ul className="ball-list" aria-live="polite">
          {balls.map((ball) => (
            <li
              key={ball.seq}
              className={`ball-item ${ball.isWicket ? 'is-wicket' : ''} ${
                ball.batterRuns >= 4 ? 'is-boundary' : ''
              }`}
            >
              <div className="ball-left">
                <span className="over-pill">
                  I{ball.innings} · {ball.overLabel}
                </span>
                <OutcomeBadge ball={ball} />
              </div>

              <div className="ball-body">
                <div className="ball-headline">
                  <strong>{ball.bowler}</strong> to <strong>{ball.batter}</strong>
                  <span className="seq-tag">#{ball.seq}</span>
                </div>
                {ball.commentary ? (
                  <p className="ball-commentary">{ball.commentary}</p>
                ) : (
                  <p className="ball-commentary pending">
                    <Sparkles size={12} /> Generating AI commentary...
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
