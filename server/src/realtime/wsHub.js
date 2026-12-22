import { WebSocketServer, WebSocket } from 'ws';
import { Ball } from '../models/Ball.js';
import { pubsub } from './pubsub.js';
import { env } from '../config/env.js';

export function formatBallWsMessage(ball) {
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.matchId,
    edition: ball.edition,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    overLabel: ball.overLabel,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isLegal: ball.isLegal,
    isBoundary: ball.isBoundary,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    commentary: ball.commentary || '',
    commentaryStatus: ball.commentaryStatus || 'pending',
    scorecardSnapshot: ball.scorecardSnapshot || {},
    createdAt: ball.createdAt,
  };
}

class WsHub {
  constructor() {
    this.wss = null;
    this.rooms = new Map(); // matchId -> Set<clientState>
    this.unsubscribePubSub = null;
    this.heartbeatTimer = null;
  }

  attach(httpServer) {
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });

    this.unsubscribePubSub = pubsub.subscribe((matchId, event) => {
      this.deliverToRoom(matchId, event);
    });

    this.wss.on('connection', (ws, req) => {
      this.handleConnection(ws, req).catch((err) => {
        console.error('[ws] Connection error:', err.message);
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1011, 'Internal server error');
        }
      });
    });

    this.heartbeatTimer = setInterval(() => {
      if (!this.wss) return;
      for (const ws of this.wss.clients) {
        if (ws.isAlive === false) {
          ws.terminate();
          continue;
        }
        ws.isAlive = false;
        ws.ping();
      }
    }, 30000);
    this.heartbeatTimer.unref?.();

    return this;
  }

  getRoom(matchId) {
    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    return room;
  }

  async handleConnection(ws, req) {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '';
    const parsedSince = hasSince ? Number(sinceParam) : null;
    const since = Number.isFinite(parsedSince) && parsedSince >= 0 ? Math.floor(parsedSince) : null;

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const room = this.getRoom(matchId);
    const clientState = {
      ws,
      matchId,
      ready: false,
      lastSentSeq: since !== null ? since : -1,
      buffer: [],
    };
    room.add(clientState);

    ws.on('close', () => {
      room.delete(clientState);
      if (room.size === 0) {
        this.rooms.delete(matchId);
      }
    });

    ws.on('error', () => {
      room.delete(clientState);
    });

    // Send non-ball handshake metadata
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'connected',
          matchId,
          since,
          instanceId: env.instanceId,
        })
      );
    }

    // Replay missed balls from MongoDB in ascending seq order before flushing live buffer
    if (since !== null) {
      const missedBalls = await Ball.find({ matchId, seq: { $gt: since } })
        .sort({ seq: 1 })
        .lean();

      for (const ball of missedBalls) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (ball.seq > clientState.lastSentSeq) {
          ws.send(JSON.stringify(formatBallWsMessage(ball)));
          clientState.lastSentSeq = ball.seq;
        }
      }
    }

    // Drain any live events buffered while the DB replay query ran
    for (const event of clientState.buffer) {
      if (ws.readyState !== WebSocket.OPEN) break;
      this.sendEventToClient(clientState, event);
    }
    clientState.buffer = [];
    clientState.ready = true;
  }

  sendEventToClient(clientState, event) {
    if (clientState.ws.readyState !== WebSocket.OPEN) return;
    if (event.type === 'ball') {
      if (event.seq <= clientState.lastSentSeq) return;
      clientState.lastSentSeq = event.seq;
    }
    clientState.ws.send(JSON.stringify(event));
  }

  deliverToRoom(matchId, event) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    for (const clientState of room) {
      if (clientState.ws.readyState !== WebSocket.OPEN) continue;
      if (!clientState.ready) {
        clientState.buffer.push(event);
      } else {
        this.sendEventToClient(clientState, event);
      }
    }
  }

  async broadcast(matchId, event) {
    await pubsub.publish(matchId, event);
  }

  getConnectedCount(matchId) {
    if (matchId) {
      return this.rooms.get(matchId)?.size || 0;
    }
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.size;
    }
    return total;
  }

  async close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.unsubscribePubSub) {
      this.unsubscribePubSub();
      this.unsubscribePubSub = null;
    }
    if (this.wss) {
      for (const ws of this.wss.clients) {
        ws.terminate();
      }
      await new Promise((resolve) => this.wss.close(() => resolve()));
      this.wss = null;
    }
    this.rooms.clear();
  }
}

export const wsHub = new WsHub();
