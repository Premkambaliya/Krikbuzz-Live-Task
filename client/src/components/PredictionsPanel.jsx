import React, { useState } from 'react';
import { Award, Lock, Medal, Target, Trophy } from 'lucide-react';
import { apiRequest } from '../utils/api.js';

const BUCKETS = [
  { id: '0-5', label: '0–5 runs', desc: 'Tight / wicket over' },
  { id: '6-10', label: '6–10 runs', desc: 'Steady scoring' },
  { id: '11+', label: '11+ runs', desc: 'Power hitting' },
];

export function PredictionsPanel({
  match,
  user,
  token,
  predictions,
  leaderboard,
  onPredictionSubmitted,
  onRequireAuth,
}) {
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const windowInfo = match?.predictionWindow;
  const targetInnings = windowInfo?.innings || 1;
  const targetOver = windowInfo?.nextOver;

  const existingPrediction = targetOver
    ? predictions.find((p) => p.innings === targetInnings && p.over === targetOver)
    : null;

  const handleSubmit = async () => {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    if (!targetOver) return;

    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/matches/${match.id}/predictions`, {
        method: 'POST',
        token,
        body: {
          innings: targetInnings,
          over: targetOver,
          bucket: selectedBucket,
        },
      });
      setSuccessMsg(
        `Locked "${selectedBucket}" for Innings ${targetInnings}, Over ${targetOver}!`
      );
      onPredictionSubmitted(res.prediction);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const topThree = leaderboard.slice(0, 3);

  return (
    <div className="stack-col">
      <section className="card panel" aria-label="Next over predictions">
        <div className="panel-header">
          <div className="panel-title">
            <Target size={16} className="icon-accent" />
            <h2>Predict Next Over</h2>
          </div>
          <span className="count-chip">10 pts exact · 3 pts near</span>
        </div>

        {!windowInfo?.isOpen || !targetOver ? (
          <div className="empty-state">
            <Lock size={16} />
            <p>Predictions are currently closed for this match.</p>
          </div>
        ) : (
          <div className="predict-box">
            <div className="predict-target-row">
              <span className="predict-over-badge">
                Open: Innings {targetInnings} · Over {targetOver}
              </span>
              {windowInfo.lockedCurrentOver && (
                <span className="lock-chip">
                  <Lock size={12} /> Current over locked
                </span>
              )}
            </div>

            {existingPrediction ? (
              <div className="alert success" role="status">
                Locked <strong>{existingPrediction.bucket}</strong> for Innings{' '}
                {existingPrediction.innings}, Over {existingPrediction.over}. Scoring triggers when
                the over ends!
              </div>
            ) : (
              <>
                <div className="bucket-grid" role="radiogroup" aria-label="Runs bucket options">
                  {BUCKETS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      role="radio"
                      aria-checked={selectedBucket === b.id}
                      className={`bucket-btn ${selectedBucket === b.id ? 'selected' : ''}`}
                      onClick={() => setSelectedBucket(b.id)}
                    >
                      <strong>{b.label}</strong>
                      <span>{b.desc}</span>
                    </button>
                  ))}
                </div>

                {error && (
                  <div className="alert error" role="alert">
                    {error}
                  </div>
                )}
                {successMsg && (
                  <div className="alert success" role="status">
                    {successMsg}
                  </div>
                )}

                <button
                  type="button"
                  className="btn primary full"
                  disabled={submitting}
                  onClick={handleSubmit}
                >
                  {submitting
                    ? 'Submitting...'
                    : user
                    ? `Lock "${selectedBucket}" for Over ${targetOver}`
                    : 'Sign in to Predict'}
                </button>
              </>
            )}
          </div>
        )}

        {predictions.length > 0 && (
          <div className="my-preds">
            <h3>Your Picks</h3>
            <ul className="pred-history">
              {predictions.slice(0, 6).map((p) => (
                <li key={`${p.innings}-${p.over}`} className="pred-row">
                  <span>
                    I{p.innings}·Ov {p.over}: <strong>{p.bucket}</strong>
                  </span>
                  {p.status === 'scored' ? (
                    <span className={`pts-badge pts-${p.pointsAwarded}`}>
                      +{p.pointsAwarded} pts ({p.actualRuns} runs)
                    </span>
                  ) : (
                    <span className="pts-badge pending">Pending</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="card panel" aria-label="Prediction leaderboard">
        <div className="panel-header">
          <div className="panel-title">
            <Trophy size={16} className="icon-gold" />
            <h2>Live Leaderboard</h2>
          </div>
          <span className="count-chip">{leaderboard.length} fans</span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="empty-state">
            <Award size={18} />
            <p>No predictions placed yet. Lock a prediction to top the board!</p>
          </div>
        ) : (
          <>
            <div className="podium-grid">
              {topThree.map((row) => (
                <div key={row.userId} className={`podium-card rank-${row.rank}`}>
                  <div className="podium-rank">
                    <Medal size={14} /> #{row.rank}
                  </div>
                  <div className="podium-name">{row.userName}</div>
                  <div className="podium-pts tabular">{row.points} pts</div>
                </div>
              ))}
            </div>

            <div className="table-wrap">
              <table className="leaderboard-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Fan</th>
                    <th>Exact</th>
                    <th>Near</th>
                    <th>Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((row) => (
                    <tr
                      key={row.userId}
                      className={user?.id === row.userId ? 'highlight-row' : ''}
                    >
                      <td className="tabular">{row.rank}</td>
                      <td>{row.userName}</td>
                      <td className="tabular">{row.exactHits}</td>
                      <td className="tabular">{row.adjacentHits}</td>
                      <td className="tabular">
                        <strong>{row.points}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
