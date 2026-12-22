import React, { useState } from 'react';
import { Bot, Mic, MicOff, Send, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../utils/api.js';

const SAMPLE_QUESTIONS = [
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the current score and run rate?',
  'Which was the highest scoring over?',
  'What is the weather at the stadium?',
];

export function AskMatch({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const askQuestion = async (qText) => {
    const trimmed = String(qText || '').trim();
    if (!trimmed) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: { question: trimmed },
      });
      setHistory((prev) => [
        {
          id: Date.now(),
          question: trimmed,
          answer: res.answer,
          refused: res.refused,
          provider: res.provider,
        },
        ...prev,
      ]);
      setQuestion('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVoiceAsk = () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const recognition = new SpeechRec();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setListening(true);
    setError('');

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setQuestion(transcript);
      setListening(false);
      if (transcript) {
        askQuestion(transcript);
      }
    };
    recognition.onerror = () => {
      setListening(false);
      setError('Voice recognition could not capture audio. Please type your question.');
    };
    recognition.onend = () => {
      setListening(false);
    };

    recognition.start();
  };

  return (
    <section className="card panel" aria-label="Ask the match AI assistant">
      <div className="panel-header">
        <div className="panel-title">
          <Bot size={16} className="icon-accent" />
          <h2>Ask the Match</h2>
        </div>
        <span className="count-chip">
          <ShieldCheck size={12} /> Grounded in Match DB
        </span>
      </div>

      <p className="panel-sub">
        Ask any stat question (text or voice). Answers come strictly from recorded deliveries—never
        invented.
      </p>

      <div className="chip-row" aria-label="Suggested questions">
        {SAMPLE_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            className="quick-chip"
            onClick={() => askQuestion(q)}
            disabled={loading}
          >
            {q}
          </button>
        ))}
      </div>

      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(question);
        }}
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask e.g. Who is the top scorer?"
          aria-label="Ask a question about the match"
        />
        {speechSupported && (
          <button
            type="button"
            className={`btn secondary ${listening ? 'listening' : ''}`}
            onClick={handleVoiceAsk}
            disabled={loading || listening}
            aria-label="Ask with voice"
            title="Voice Ask the Match"
          >
            {listening ? <MicOff size={16} /> : <Mic size={16} />}
          </button>
        )}
        <button type="submit" className="btn primary" disabled={loading || !question.trim()}>
          <Send size={15} />
          <span>{loading ? '...' : 'Ask'}</span>
        </button>
      </form>

      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}

      <div className="qa-history">
        {history.length === 0 ? (
          <div className="empty-state">
            <p>Tap a quick question above or ask your own.</p>
          </div>
        ) : (
          history.map((item) => (
            <article key={item.id} className="qa-card">
              <div className="qa-q">Q: {item.question}</div>
              <div className="qa-a">{item.answer}</div>
              <div className="qa-meta">
                <span>Source: {item.provider}</span>
                {item.refused && <span className="refusal-tag">Out-of-scope guardrail</span>}
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
