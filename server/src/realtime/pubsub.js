import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { env } from '../config/env.js';

const CHANNEL_PREFIX = 'krikbuzz:match:';

class PubSubBus {
  constructor() {
    this.localBus = new EventEmitter();
    this.localBus.setMaxListeners(0);
    this.pub = null;
    this.sub = null;
    this.handlers = new Set();
    this.mode = 'local';
  }

  async init() {
    if (!env.redisUrl) {
      this.mode = 'local';
      this.localBus.on('event', ({ matchId, payload }) => {
        for (const handler of this.handlers) {
          handler(matchId, payload);
        }
      });
      console.log(`[pubsub] Initialized in local mode (instance: ${env.instanceId})`);
      return;
    }

    this.pub = new Redis(env.redisUrl, { maxRetriesPerRequest: 3 });
    this.sub = new Redis(env.redisUrl, { maxRetriesPerRequest: 3 });

    this.pub.on('error', (err) => console.error('[pubsub] Redis pub error:', err.message));
    this.sub.on('error', (err) => console.error('[pubsub] Redis sub error:', err.message));

    await this.sub.psubscribe(`${CHANNEL_PREFIX}*`);
    this.sub.on('pmessage', (_pattern, channel, message) => {
      try {
        const matchId = channel.slice(CHANNEL_PREFIX.length);
        const payload = JSON.parse(message);
        for (const handler of this.handlers) {
          handler(matchId, payload);
        }
      } catch (err) {
        console.error('[pubsub] Failed to parse Redis message:', err.message);
      }
    });

    this.mode = 'redis';
    console.log(`[pubsub] Initialized Redis pub/sub at ${env.redisUrl} (instance: ${env.instanceId})`);
  }

  subscribe(handler) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  async publish(matchId, payload) {
    if (this.mode === 'redis' && this.pub) {
      await this.pub.publish(`${CHANNEL_PREFIX}${matchId}`, JSON.stringify(payload));
      return;
    }
    this.localBus.emit('event', { matchId, payload });
  }

  async close() {
    this.handlers.clear();
    if (this.pub) await this.pub.quit().catch(() => {});
    if (this.sub) await this.sub.quit().catch(() => {});
  }
}

export const pubsub = new PubSubBus();
