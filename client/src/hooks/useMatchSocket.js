import { useEffect, useRef, useState } from 'react';

export function useMatchSocket({
  matchId,
  initialSeq = 0,
  enabled = true,
  onBall,
  onCommentary,
  onChat,
  onPredictionScored,
  onInningsSummary,
  onMatchReset,
  onMatchCompleted,
}) {
  const [status, setStatus] = useState('connecting'); // connecting | live | reconnecting | offline
  const [instanceId, setInstanceId] = useState('');
  const lastSeqRef = useRef(initialSeq);
  const callbacksRef = useRef({
    onBall,
    onCommentary,
    onChat,
    onPredictionScored,
    onInningsSummary,
    onMatchReset,
    onMatchCompleted,
  });

  useEffect(() => {
    callbacksRef.current = {
      onBall,
      onCommentary,
      onChat,
      onPredictionScored,
      onInningsSummary,
      onMatchReset,
      onMatchCompleted,
    };
  }, [
    onBall,
    onCommentary,
    onChat,
    onPredictionScored,
    onInningsSummary,
    onMatchReset,
    onMatchCompleted,
  ]);

  useEffect(() => {
    lastSeqRef.current = initialSeq;
  }, [matchId, initialSeq]);

  useEffect(() => {
    if (!enabled || !matchId) return undefined;

    let closedByUser = false;
    let ws = null;
    let retryTimer = null;
    let attempt = 0;

    const connect = () => {
      if (closedByUser) return;
      if (!navigator.onLine) {
        setStatus('offline');
        retryTimer = setTimeout(connect, 2500);
        return;
      }

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(
        matchId
      )}&since=${encodeURIComponent(lastSeqRef.current)}`;

      ws = new WebSocket(url);

      ws.onopen = () => {
        attempt = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'connected') {
            if (msg.instanceId) setInstanceId(msg.instanceId);
          } else if (msg.type === 'ball') {
            if (typeof msg.seq === 'number' && msg.seq > lastSeqRef.current) {
              lastSeqRef.current = msg.seq;
              callbacksRef.current.onBall?.(msg);
            }
          } else if (msg.type === 'commentary') {
            callbacksRef.current.onCommentary?.(msg);
          } else if (msg.type === 'chat') {
            callbacksRef.current.onChat?.(msg.message);
          } else if (msg.type === 'prediction_scored') {
            callbacksRef.current.onPredictionScored?.(msg);
          } else if (msg.type === 'innings_summary') {
            callbacksRef.current.onInningsSummary?.(msg);
          } else if (msg.type === 'match_reset') {
            callbacksRef.current.onMatchReset?.(msg);
          } else if (msg.type === 'match_completed') {
            callbacksRef.current.onMatchCompleted?.(msg);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        attempt += 1;
        setStatus(navigator.onLine ? 'reconnecting' : 'offline');
        const delay = Math.min(8000, 600 * Math.pow(1.5, Math.min(attempt, 6)));
        retryTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const handleOnline = () => {
      if (ws && ws.readyState === WebSocket.OPEN) return;
      clearTimeout(retryTimer);
      connect();
    };
    const handleOffline = () => setStatus('offline');

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      closedByUser = true;
      clearTimeout(retryTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      ws?.close();
    };
  }, [matchId, enabled]);

  return {
    status,
    instanceId,
    updateLastSeq: (seq) => {
      if (typeof seq === 'number' && seq > lastSeqRef.current) {
        lastSeqRef.current = seq;
      }
    },
  };
}
