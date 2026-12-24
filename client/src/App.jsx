import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Bot,
  LogIn,
  LogOut,
  MessageSquare,
  Moon,
  Radio,
  Sun,
  Target,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  apiRequest,
  getSavedAuth,
  loadOfflineMatchSnapshot,
  saveAuth,
  saveOfflineMatchSnapshot,
} from './utils/api.js';
import { useMatchSocket } from './hooks/useMatchSocket.js';
import { Scoreboard } from './components/Scoreboard.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { FanChat } from './components/FanChat.jsx';
import { AskMatch } from './components/AskMatch.jsx';
import { AdminControls } from './components/AdminControls.jsx';
import { AuthModal } from './components/AuthModal.jsx';
import { MatchSelector } from './components/MatchSelector.jsx';

const TABS = [
  { id: 'feed', label: 'Feed', icon: Radio },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Bot },
];

export default function App() {
  const [auth, setAuth] = useState(() => getSavedAuth());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(() => sessionStorage.getItem('kb_active_tab') || 'feed');
  const [desktopSideTab, setDesktopSideTab] = useState(
    () => sessionStorage.getItem('kb_side_tab') || 'predict'
  ); // predict | chat | ask
  const [scoreboardView, setScoreboardView] = useState(
    () => sessionStorage.getItem('kb_sb_view') || 'live'
  ); // live | scorecard | chart
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('krikbuzz_theme_v1');
      if (saved === 'light' || saved === 'dark') return saved;
      if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
        return 'light';
      }
    } catch {}
    return 'dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('krikbuzz_theme_v1', theme);
    } catch {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f4f7fb' : '#060d16');
  }, [theme]);

  const [matches, setMatches] = useState([]);
  const [matchId, setMatchId] = useState(() => sessionStorage.getItem('kb_match_id') || 'demo');
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]); // newest first
  const [chatMessages, setChatMessages] = useState([]);
  const [predictions, setPredictions] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offlineCachedAt, setOfflineCachedAt] = useState(null);
  const [wicketToast, setWicketToast] = useState(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => {
    if (typeof Notification === 'undefined') return false;
    return (
      Notification.permission === 'granted' &&
      localStorage.getItem('krikbuzz_wicket_alerts') !== 'off'
    );
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('kb_active_tab', activeTab);
      sessionStorage.setItem('kb_side_tab', desktopSideTab);
      sessionStorage.setItem('kb_sb_view', scoreboardView);
      sessionStorage.setItem('kb_match_id', matchId);
    } catch {}
  }, [activeTab, desktopSideTab, scoreboardView, matchId]);

  const initialSeq = useMemo(() => {
    const maxBallSeq = balls.length > 0 ? Math.max(...balls.map((b) => b.seq || 0)) : 0;
    return Math.max(match?.nextSeq || 0, maxBallSeq);
  }, [balls, match?.nextSeq]);

  const loadMatchBundle = useCallback(
    async (targetMatchId, authToken, { silent = false } = {}) => {
      if (!silent) setLoading(true);
      setError('');
      try {
        const [matchesRes, matchRes, ballsRes, lbRes, chatRes] = await Promise.all([
          apiRequest('/api/matches'),
          apiRequest(`/api/matches/${targetMatchId}`),
          apiRequest(`/api/matches/${targetMatchId}/balls?since=0`),
          apiRequest(`/api/matches/${targetMatchId}/leaderboard`),
          apiRequest(`/api/matches/${targetMatchId}/chat`),
        ]);

        const fetchedMatch = matchRes.match;
        const currentEditionBalls = (ballsRes.balls || [])
          .filter((b) => b.edition === fetchedMatch.edition)
          .sort((a, b) => b.seq - a.seq);

        setMatches(matchesRes.matches || [fetchedMatch]);
        setMatch(fetchedMatch);
        setBalls(currentEditionBalls);
        setLeaderboard(lbRes.leaderboard || []);
        setChatMessages(chatRes.messages || []);
        setOfflineCachedAt(null);

        // If saved matchId no longer exists (e.g. pruned archive), fall back to 'demo'
        if (
          targetMatchId !== 'demo' &&
          !matchesRes.matches?.some((m) => m.id === targetMatchId)
        ) {
          setMatchId('demo');
        }

        saveOfflineMatchSnapshot(targetMatchId, {
          match: fetchedMatch,
          balls: currentEditionBalls.slice(0, 30),
          leaderboard: lbRes.leaderboard || [],
        });

        if (authToken) {
          const predRes = await apiRequest(`/api/matches/${targetMatchId}/predictions`, {
            token: authToken,
          });
          setPredictions(predRes.predictions || []);
        } else {
          setPredictions([]);
        }
      } catch (err) {
        if (targetMatchId !== 'demo' && err.status === 404) {
          setMatchId('demo');
          return;
        }
        const cached = loadOfflineMatchSnapshot(targetMatchId);
        if (cached) {
          setMatch(cached.match);
          setBalls(cached.balls || []);
          setLeaderboard(cached.leaderboard || []);
          setOfflineCachedAt(cached.cachedAt);
        } else {
          setError(err.message || 'Failed to load match data');
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    loadMatchBundle(matchId, auth.token, { silent: Boolean(match && match.id === matchId) });
  }, [matchId, auth.token, loadMatchBundle]);

  const refreshMeta = useCallback(async () => {
    try {
      const [matchRes, lbRes] = await Promise.all([
        apiRequest(`/api/matches/${matchId}`),
        apiRequest(`/api/matches/${matchId}/leaderboard`),
      ]);
      setMatch(matchRes.match);
      setLeaderboard(lbRes.leaderboard || []);
      if (auth.token) {
        const predRes = await apiRequest(`/api/matches/${matchId}/predictions`, {
          token: auth.token,
        });
        setPredictions(predRes.predictions || []);
      }
    } catch {
      // Ignore transient refresh failures
    }
  }, [matchId, auth.token]);

  const triggerWicketNotification = useCallback(
    async (ball) => {
      setWicketToast(
        `WICKET! ${ball.dismissedBatter || ball.batter} (${ball.wicketType}) — ${ball.bowler}`
      );
      setTimeout(() => setWicketToast(null), 5000);

      if (!notificationsEnabled || typeof Notification === 'undefined') return;
      if (Notification.permission !== 'granted') return;

      const title = `WICKET! ${ball.scorecardSnapshot?.battingTeam || ''} ${
        ball.scorecardSnapshot?.runs ?? ''
      }/${ball.scorecardSnapshot?.wickets ?? ''}`;
      const body = `${ball.dismissedBatter || ball.batter} out (${ball.wicketType}) off ${
        ball.bowler
      } (${ball.overLabel})`;

      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        if (reg) {
          await reg.showNotification(title, { body, icon: '/icon.svg', tag: `w-${ball.seq}` });
        } else {
          new Notification(title, { body, icon: '/icon.svg' });
        }
      } catch {
        // Ignore notification errors
      }
    },
    [notificationsEnabled]
  );

  const handleBall = useCallback(
    (ball) => {
      if (match && ball.edition < match.edition) {
        return;
      }
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        const next = [ball, ...prev.filter((b) => b.edition === ball.edition)].sort(
          (a, b) => b.seq - a.seq
        );
        return next.slice(0, 120);
      });

      if (ball.isWicket) {
        triggerWicketNotification(ball);
      }

      refreshMeta();
    },
    [match, refreshMeta, triggerWicketNotification]
  );

  const handleCommentary = useCallback(({ seq, commentary }) => {
    setBalls((prev) =>
      prev.map((b) => (b.seq === seq ? { ...b, commentary, commentaryStatus: 'ready' } : b))
    );
  }, []);

  const handleChat = useCallback((message) => {
    if (!message) return;
    setChatMessages((prev) => {
      const id = message.id || message._id;
      if (prev.some((m) => (m.id || m._id) === id)) return prev;
      return [...prev, message].slice(-80);
    });
  }, []);

  const handleMatchReset = useCallback(() => {
    setBalls([]);
    setPredictions([]);
    refreshMeta();
  }, [refreshMeta]);

  useEffect(() => {
    if (match && balls.length > 0) {
      saveOfflineMatchSnapshot(matchId, {
        match,
        balls: balls.slice(0, 30),
        leaderboard,
      });
    }
  }, [match, balls, leaderboard, matchId]);

  const { status: wsStatus } = useMatchSocket({
    matchId,
    initialSeq,
    enabled: !loading,
    onBall: handleBall,
    onCommentary: handleCommentary,
    onChat: handleChat,
    onPredictionScored: refreshMeta,
    onInningsSummary: refreshMeta,
    onMatchReset: handleMatchReset,
    onMatchCompleted: refreshMeta,
  });

  const handleToggleNotifications = async () => {
    if (notificationsEnabled) {
      localStorage.setItem('krikbuzz_wicket_alerts', 'off');
      setNotificationsEnabled(false);
      return;
    }
    if (typeof Notification === 'undefined') {
      setError('Push/Web Notifications are not supported in this browser.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      localStorage.setItem('krikbuzz_wicket_alerts', 'on');
      setNotificationsEnabled(true);
    } else {
      setError('Notification permission was declined.');
    }
  };

  const handleAuthenticated = (res) => {
    const nextAuth = { token: res.token, user: res.user };
    saveAuth(nextAuth);
    setAuth(nextAuth);
  };

  const handleLogout = () => {
    saveAuth(null);
    setAuth({ token: null, user: null });
    setPredictions([]);
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to match centre
      </a>

      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-name">Krikbuzz Live</span>
          <span className={`ws-pill ws-${wsStatus}`} role="status">
            {wsStatus === 'live' ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span>{wsStatus === 'live' ? 'Live WS' : wsStatus}</span>
          </span>
        </div>

        <div className="topbar-actions">
          <MatchSelector matches={matches} value={matchId} onChange={setMatchId} />

          <button
            type="button"
            className="btn icon-pill"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            <span className="hide-xs">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <button
            type="button"
            className={`btn icon-pill ${notificationsEnabled ? 'active-bell' : ''}`}
            onClick={handleToggleNotifications}
            aria-label={notificationsEnabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}
            title="Wicket push notifications"
          >
            {notificationsEnabled ? <Bell size={15} /> : <BellOff size={15} />}
            <span className="hide-xs">Alerts</span>
          </button>

          {auth.user ? (
            <div className="user-pill">
              <span>
                {auth.user.name}
                {auth.user.role === 'admin' ? ' (Admin)' : ''}
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={handleLogout}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={15} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn primary sm"
              onClick={() => setAuthModalOpen(true)}
            >
              <LogIn size={14} />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </header>

      {wicketToast && (
        <div className="wicket-toast" role="alert">
          {wicketToast}
        </div>
      )}

      {error && (
        <div className="banner-error" role="alert">
          <span>{error}</span>
          <button type="button" className="link-btn" onClick={() => loadMatchBundle(matchId, auth.token)}>
            Retry
          </button>
        </div>
      )}

      <main id="main-content" className="main-container">
        <Scoreboard
          match={match}
          recentBalls={balls}
          loading={loading}
          offlineCachedAt={offlineCachedAt}
          view={scoreboardView}
          onViewChange={setScoreboardView}
        />

        {auth.user?.role === 'admin' && match && scoreboardView === 'live' && (
          <AdminControls
            match={match}
            token={auth.token}
            onUpdated={(updated) => setMatch(updated)}
          />
        )}

        {scoreboardView === 'scorecard' && (
          <BallFeed balls={balls} loading={loading} collapsible defaultOpen={false} />
        )}

        {scoreboardView === 'live' && (
          <div className="desktop-grid">
            <div className={`col-panel ${activeTab === 'feed' ? 'mobile-visible' : 'mobile-hidden'}`}>
              <BallFeed balls={balls} loading={loading} />
            </div>

            <div className="col-panel side-col">
              <div className="desktop-side-tabs" role="tablist" aria-label="Interactive match tools">
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopSideTab === 'predict'}
                  className={`side-tab-btn ${desktopSideTab === 'predict' ? 'active' : ''}`}
                  onClick={() => setDesktopSideTab('predict')}
                >
                  <Target size={15} />
                  <span>Predict & Board</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopSideTab === 'chat'}
                  className={`side-tab-btn ${desktopSideTab === 'chat' ? 'active' : ''}`}
                  onClick={() => setDesktopSideTab('chat')}
                >
                  <MessageSquare size={15} />
                  <span>Chat ({chatMessages.length})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopSideTab === 'ask'}
                  className={`side-tab-btn ${desktopSideTab === 'ask' ? 'active' : ''}`}
                  onClick={() => setDesktopSideTab('ask')}
                >
                  <Bot size={15} />
                  <span>Ask AI</span>
                </button>
              </div>

              <div
                className={`${activeTab === 'predict' ? 'mobile-visible' : 'mobile-hidden'} ${
                  desktopSideTab === 'predict' ? 'desktop-visible' : 'desktop-hidden'
                }`}
              >
                <PredictionsPanel
                  match={match}
                  user={auth.user}
                  token={auth.token}
                  predictions={predictions}
                  leaderboard={leaderboard}
                  onPredictionSubmitted={(pred) => {
                    setPredictions((prev) => [pred, ...prev]);
                    refreshMeta();
                  }}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              </div>

              <div
                className={`${activeTab === 'chat' ? 'mobile-visible' : 'mobile-hidden'} ${
                  desktopSideTab === 'chat' ? 'desktop-visible' : 'desktop-hidden'
                }`}
              >
                <FanChat
                  matchId={matchId}
                  user={auth.user}
                  token={auth.token}
                  messages={chatMessages}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              </div>

              <div
                className={`${activeTab === 'ask' ? 'mobile-visible' : 'mobile-hidden'} ${
                  desktopSideTab === 'ask' ? 'desktop-visible' : 'desktop-hidden'
                }`}
              >
                <AskMatch matchId={matchId} />
              </div>
            </div>
          </div>
        )}
      </main>

      {scoreboardView === 'live' && (
        <nav className="mobile-nav" role="tablist" aria-label="Match sections">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`mobile-nav-btn ${active ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon size={18} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
