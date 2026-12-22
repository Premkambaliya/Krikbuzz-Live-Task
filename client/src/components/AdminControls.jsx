import React, { useState } from 'react';
import { Pause, Play, RotateCcw, Shield, Zap } from 'lucide-react';
import { apiRequest } from '../utils/api.js';

export function AdminControls({ match, token, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const trigger = async (body, label) => {
    setBusy(true);
    setMsg('');
    try {
      const res = await apiRequest(`/api/matches/${match.id}/simulate`, {
        method: 'POST',
        token,
        body,
      });
      setMsg(label);
      onUpdated?.(res.match);
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card panel admin-panel" aria-label="Admin simulator controls">
      <div className="panel-header">
        <div className="panel-title">
          <Shield size={16} className="icon-gold" />
          <h2>Admin Match Simulator</h2>
        </div>
        <span className="count-chip">
          Loop: {match?.simulatorRunning ? 'Running' : 'Paused'}
        </span>
      </div>

      <div className="admin-btn-grid">
        <button
          type="button"
          className="btn secondary"
          disabled={busy}
          onClick={() =>
            trigger(
              { action: match?.simulatorRunning ? 'stop' : 'start' },
              match?.simulatorRunning
                ? 'Auto-simulator paused'
                : match?.status === 'completed'
                ? 'Started a brand new match!'
                : 'Auto-simulator started'
            )
          }
        >
          {match?.simulatorRunning ? <Pause size={14} /> : <Play size={14} />}
          <span>
            {match?.simulatorRunning
              ? 'Pause Loop'
              : match?.status === 'completed'
              ? 'Start New Match'
              : 'Start Loop'}
          </span>
        </button>

        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={() => trigger({ action: 'step' }, 'Bowled 1 random delivery')}
        >
          <Zap size={14} />
          <span>Bowl Ball</span>
        </button>

        <button
          type="button"
          className="btn secondary"
          disabled={busy}
          onClick={() => trigger({ batterRuns: 4 }, 'Bowled a FOUR!')}
        >
          <span>+4 Four</span>
        </button>

        <button
          type="button"
          className="btn secondary"
          disabled={busy}
          onClick={() => trigger({ batterRuns: 6 }, 'Bowled a SIX!')}
        >
          <span>+6 Six</span>
        </button>

        <button
          type="button"
          className="btn danger"
          disabled={busy}
          onClick={() =>
            trigger({ isWicket: true, wicketType: 'bowled' }, 'Bowled a WICKET!')
          }
        >
          <span>Wicket!</span>
        </button>

        <button
          type="button"
          className="btn secondary"
          disabled={busy}
          onClick={() => trigger({ action: 'reset' }, 'Reset match to new edition')}
        >
          <RotateCcw size={14} />
          <span>Reset Match</span>
        </button>
      </div>

      {msg && (
        <p className="admin-status" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}
