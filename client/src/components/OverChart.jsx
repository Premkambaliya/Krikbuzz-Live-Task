import React, { useMemo } from 'react';
import { BarChart3 } from 'lucide-react';

export function OverChart({ balls, oversPerInnings = 10 }) {
  const { overs, maxRuns } = useMemo(() => {
    const map = new Map();
    for (const b of balls) {
      const key = `${b.innings}-${b.over}`;
      if (!map.has(key)) {
        map.set(key, {
          innings: b.innings,
          over: b.over,
          runs: 0,
          wickets: 0,
        });
      }
      const entry = map.get(key);
      entry.runs += b.totalRuns || 0;
      if (b.isWicket) entry.wickets += 1;
    }

    const list = [];
    for (let ov = 1; ov <= oversPerInnings; ov += 1) {
      const inn1 = map.get(`1-${ov}`) || { innings: 1, over: ov, runs: 0, wickets: 0 };
      const inn2 = map.get(`2-${ov}`) || { innings: 2, over: ov, runs: 0, wickets: 0 };
      list.push({ over: ov, inn1, inn2 });
    }

    const peak = Math.max(
      12,
      ...list.map((d) => Math.max(d.inn1.runs, d.inn2.runs))
    );
    return { overs: list, maxRuns: peak };
  }, [balls, oversPerInnings]);

  const hasAnyData = balls.length > 0;
  if (!hasAnyData) {
    return (
      <div className="empty-state">
        <BarChart3 size={20} />
        <p>Over-by-over run graph will appear once the first ball is bowled.</p>
      </div>
    );
  }

  const width = 560;
  const height = 190;
  const padL = 28;
  const padR = 12;
  const padT = 22;
  const padB = 26;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;
  const groupW = chartW / overs.length;
  const barW = Math.min(16, Math.max(6, groupW * 0.34));

  return (
    <div className="over-chart-wrap">
      <div className="chart-legend">
        <span className="legend-item">
          <i className="legend-dot inn1" /> Innings 1
        </span>
        <span className="legend-item">
          <i className="legend-dot inn2" /> Innings 2
        </span>
        <span className="legend-item">
          <i className="legend-dot wkt" /> Wicket
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="over-chart-svg"
        role="img"
        aria-label="Runs scored per over bar chart"
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = padT + chartH * (1 - ratio);
          const label = Math.round(maxRuns * ratio);
          return (
            <g key={ratio}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="var(--chart-grid)"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 4}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="10"
              >
                {label}
              </text>
            </g>
          );
        })}

        {overs.map((d, idx) => {
          const cx = padL + idx * groupW + groupW / 2;
          const h1 = (d.inn1.runs / maxRuns) * chartH;
          const h2 = (d.inn2.runs / maxRuns) * chartH;
          const y1 = padT + chartH - h1;
          const y2 = padT + chartH - h2;

          return (
            <g key={d.over}>
              <rect
                x={cx - barW - 1.5}
                y={y1}
                width={barW}
                height={Math.max(0, h1)}
                rx="3"
                fill="#10b981"
              >
                <title>
                  Innings 1 Over {d.over}: {d.inn1.runs} runs, {d.inn1.wickets}w
                </title>
              </rect>
              {d.inn1.wickets > 0 && (
                <circle cx={cx - barW / 2 - 1.5} cy={Math.max(8, y1 - 6)} r="3.5" fill="#ef4444" />
              )}

              <rect
                x={cx + 1.5}
                y={y2}
                width={barW}
                height={Math.max(0, h2)}
                rx="3"
                fill="#f59e0b"
              >
                <title>
                  Innings 2 Over {d.over}: {d.inn2.runs} runs, {d.inn2.wickets}w
                </title>
              </rect>
              {d.inn2.wickets > 0 && (
                <circle cx={cx + barW / 2 + 1.5} cy={Math.max(8, y2 - 6)} r="3.5" fill="#ef4444" />
              )}

              <text
                x={cx}
                y={height - 8}
                textAnchor="middle"
                fill="var(--text-muted)"
                fontSize="10"
              >
                {d.over}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
