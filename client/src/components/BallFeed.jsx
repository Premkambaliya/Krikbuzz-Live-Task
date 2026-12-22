import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Radio, Sparkles } from 'lucide-react';

function OutcomeBadge({ ball }) {
  if (ball.isWicket) return <span className="outcome-badge wicket">OUT</span>;
  if (ball.extraType === 'wide') return <span className="outcome-badge extra">{ball.totalRuns}WD</span>;
  if (ball.extraType === 'no_ball') return <span className="outcome-badge extra">{ball.totalRuns}NB</span>;
  if (ball.extraType === 'bye' || ball.extraType === 'leg_bye') {
    return (
      <span className="outcome-badge extra">
        {ball.totalRuns}
        {ball.extraType === 'bye' ? 'B' : 'LB'}
      </span>
    );
  }
  if (ball.batterRuns === 6) return <span className="outcome-badge six">6</span>;
  if (ball.batterRuns === 4) return <span className="outcome-badge four">4</span>;
  if (ball.batterRuns === 0) return <span className="outcome-badge dot">•</span>;
  return <span className="outcome-badge run">{ball.batterRuns}</span>;
}

export function BallFeed({ balls, loading, defaultOpen = true, collapsible = false }) {
  const [filter, setFilter] = useState('all'); // all | boundaries | wickets
  const [isOpen, setIsOpen] = useState(defaultOpen);

  useEffect(() => {
    setIsOpen(defaultOpen);
  }, [defaultOpen]);

  const overSummaries = useMemo(() => {
    const map = new Map();
    for (const b of balls) {
      const k = `${b.innings}-${b.over}`;
      if (!map.has(k)) map.set(k, { runs: 0, wickets: 0 });
      const cur = map.get(k);
      cur.runs += b.totalRuns || 0;
      if (b.isWicket) cur.wickets += 1;
    }
    return map;
  }, [balls]);

  const filteredBalls = useMemo(() => {
    if (filter === 'boundaries') return balls.filter((b) => b.batterRuns === 4 || b.batterRuns === 6);
    if (filter === 'wickets') return balls.filter((b) => b.isWicket);
    return balls;
  }, [balls, filter]);

  return (
    <section className="card panel" aria-label="Ball by ball commentary feed">
      <div className={`panel-header ${!isOpen ? 'collapsed-header' : ''}`}>
        <div className="panel-title">
          <Radio size={16} className="icon-accent" />
          <h2>Ball-by-Ball Commentary</h2>
          <span className="count-chip">{balls.length} balls</span>
        </div>

        <div className="panel-actions">
          {isOpen && (
            <div className="filter-pills" role="group" aria-label="Filter commentary">
              <button
                type="button"
                className={`filter-btn ${filter === 'all' ? 'active' : ''}`}
                onClick={() => setFilter('all')}
              >
                All ({balls.length})
              </button>
              <button
                type="button"
                className={`filter-btn ${filter === 'boundaries' ? 'active' : ''}`}
                onClick={() => setFilter('boundaries')}
              >
                4s & 6s
              </button>
              <button
                type="button"
                className={`filter-btn ${filter === 'wickets' ? 'active' : ''}`}
                onClick={() => setFilter('wickets')}
              >
                Wickets
              </button>
            </div>
          )}

          {collapsible && (
            <button
              type="button"
              className="btn secondary sm dropdown-toggle-btn"
              aria-expanded={isOpen}
              onClick={() => setIsOpen((prev) => !prev)}
            >
              <span>{isOpen ? 'Close' : 'Open Ball-by-Ball'}</span>
              {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          )}
        </div>
      </div>

      {isOpen && (
        <>
          {loading && balls.length === 0 ? (
            <div className="skeleton-list">
              <div className="skeleton-line wide" />
              <div className="skeleton-line wide" />
              <div className="skeleton-line" />
            </div>
          ) : filteredBalls.length === 0 ? (
            <div className="empty-state">
              <p>
                {balls.length === 0
                  ? 'No deliveries bowled yet. Live balls will stream here automatically.'
                  : `No ${filter} recorded in this match yet.`}
              </p>
            </div>
          ) : (
            <ul className="ball-list" aria-live="polite">
              {filteredBalls.map((ball) => {
                const isOverEnd = filter === 'all' && ball.isLegal && ball.ballInOver === 6;
                const ovStats = overSummaries.get(`${ball.innings}-${ball.over}`);
                const snap = ball.scorecardSnapshot || {};
                return (
                  <React.Fragment key={ball.seq}>
                    {isOverEnd && ovStats && (
                      <li className="over-divider">
                        <span>
                          END OF OVER {ball.over} (Inns {ball.innings})
                        </span>
                        <span className="tabular">
                          {ovStats.runs} runs · {ovStats.wickets} wkt · {snap.battingTeam} {snap.runs}/
                          {snap.wickets}
                        </span>
                      </li>
                    )}
                    <li
                      className={`ball-item ${ball.isWicket ? 'is-wicket' : ''} ${
                        ball.batterRuns >= 4 ? 'is-boundary' : ''
                      }`}
                    >
                      <div className="ball-left">
                        <span className="over-pill tabular">
                          I{ball.innings} · {ball.overLabel}
                        </span>
                        <OutcomeBadge ball={ball} />
                      </div>

                      <div className="ball-body">
                        <div className="ball-headline">
                          <strong>{ball.bowler}</strong> to <strong>{ball.batter}</strong>
                          <span className="seq-tag tabular">#{ball.seq}</span>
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
                  </React.Fragment>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
