import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../utils/api.js';

const QUICK_CHEERS = [
  '🔥 What a shot!',
  '💥 SIXER!',
  '🎯 Wicket coming!',
  '👏 Come on team!',
];

export function FanChat({ matchId, user, token, messages, onRequireAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const sendText = async (msgText) => {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    const trimmed = String(msgText || '').trim();
    if (!trimmed) return;

    setError('');
    setSending(true);
    try {
      await apiRequest(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        token,
        body: { text: trimmed },
      });
      if (msgText === text) setText('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="card panel chat-panel" aria-label="Live fan chat">
      <div className="panel-header">
        <div className="panel-title">
          <MessageSquare size={16} className="icon-accent" />
          <h2>Fan Chat</h2>
        </div>
        <span className="count-chip">AI Moderated · 5/10s</span>
      </div>

      <div ref={listRef} className="chat-messages" aria-live="polite">
        {messages.length === 0 ? (
          <div className="empty-state">
            <p>No messages yet. Tap a cheer below or send a message!</p>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id || m._id}
              className={`chat-bubble ${m.userId === user?.id ? 'mine' : ''}`}
            >
              <div className="chat-meta">
                <span className="chat-author">
                  {m.userName}
                  {m.userRole === 'admin' && <span className="role-pill">ADMIN</span>}
                </span>
                <span className="chat-time tabular">
                  {m.createdAt
                    ? new Date(m.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''}
                </span>
              </div>
              <p className="chat-text">{m.text}</p>
            </div>
          ))
        )}
      </div>

      <div className="chip-row" aria-label="Quick reactions">
        {QUICK_CHEERS.map((cheer) => (
          <button
            key={cheer}
            type="button"
            className="quick-chip"
            disabled={sending}
            onClick={() => sendText(cheer)}
          >
            {cheer}
          </button>
        ))}
      </div>

      {error && (
        <div className="alert error" role="alert">
          <ShieldAlert size={14} />
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendText(text);
        }}
        className="chat-form"
      >
        <input
          type="text"
          maxLength={400}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Say something about the match...' : 'Sign in to join fan chat'}
          aria-label="Fan chat message"
        />
        <button type="submit" className="btn primary" disabled={sending} aria-label="Send chat message">
          <Send size={15} />
          <span>Send</span>
        </button>
      </form>
    </section>
  );
}
