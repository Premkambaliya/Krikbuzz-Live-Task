import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Trophy } from 'lucide-react';

export function MatchSelector({ matches, value, onChange }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  if (!matches || matches.length <= 1) return null;

  const selected = matches.find((m) => m.id === value) || matches[0];
  const liveMatches = matches.filter((m) => m.status !== 'completed');
  const completedMatches = [...matches]
    .filter((m) => m.status === 'completed')
    .sort((a, b) => (b.edition || 0) - (a.edition || 0));

  const renderMatchLabel = (m) => {
    const h = m.teams?.home?.shortName;
    const a = m.teams?.away?.shortName;
    if (h && a) return `${h} vs ${a}`;
    return m.title;
  };

  const renderScoreSnippet = (m) => {
    const sc = m.currentScorecard;
    if (!sc) return '';
    return `${sc.battingTeam} ${sc.runs}/${sc.wickets} (${sc.overs})`;
  };

  const renderItem = (m) => {
    const active = m.id === value;
    const isLive = m.status === 'live';
    return (
      <button
        key={m.id}
        type="button"
        role="option"
        aria-selected={active}
        className={`ms-option ${active ? 'active' : ''}`}
        onClick={() => {
          onChange(m.id);
          setOpen(false);
        }}
      >
        <div className="ms-option-top">
          <div className="ms-teams">
            <span
              className="team-swatch"
              style={{ background: m.teams?.home?.color || '#2563eb' }}
            />
            <span className="ms-title">{renderMatchLabel(m)}</span>
            <span
              className="team-swatch"
              style={{ background: m.teams?.away?.color || '#eab308' }}
            />
          </div>
          <div className="ms-badges">
            <span className={`ms-status ${isLive ? 'live' : 'done'}`}>
              {isLive ? 'LIVE' : `#${m.edition || 1}`}
            </span>
            {active && <Check size={14} className="ms-check" />}
          </div>
        </div>
        <div className="ms-sub">
          <span>{m.result || renderScoreSnippet(m) || m.format}</span>
        </div>
      </button>
    );
  };

  return (
    <div ref={wrapRef} className="match-selector">
      <button
        type="button"
        className={`btn icon-pill ms-trigger ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select match"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span
          className={`ms-dot ${selected?.status === 'live' ? 'live' : ''}`}
          aria-hidden="true"
        />
        <span className="ms-trigger-text">
          {selected ? renderMatchLabel(selected) : 'Matches'}
        </span>
        <span className="ms-count hide-xs">({matches.length})</span>
        <ChevronDown size={14} className={`ms-chevron ${open ? 'rotated' : ''}`} />
      </button>

      {open && (
        <div className="ms-menu" role="listbox" aria-label="Available matches">
          {liveMatches.length > 0 && (
            <div className="ms-group">
              <div className="ms-group-label">Live Now</div>
              {liveMatches.map(renderItem)}
            </div>
          )}
          {completedMatches.length > 0 && (
            <div className="ms-group">
              <div className="ms-group-label">
                <Trophy size={11} /> Completed Matches ({completedMatches.length})
              </div>
              {completedMatches.map(renderItem)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
