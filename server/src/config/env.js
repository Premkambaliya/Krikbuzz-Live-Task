import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  clientOrigin: process.env.CLIENT_ORIGIN || '*',
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/krikbuzz_live',
  useMemoryDb: process.env.USE_MEMORY_DB === 'true',
  allowMemoryDbFallback: process.env.ALLOW_MEMORY_DB_FALLBACK !== 'false',
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-live-dev-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@123',
  adminName: process.env.ADMIN_NAME || 'Match Admin',
  redisUrl: process.env.REDIS_URL || '',
  instanceId: process.env.INSTANCE_ID || `api-${process.pid}`,
  demoSimulatorEnabled: process.env.DEMO_SIMULATOR_ENABLED !== 'false',
  demoAutoLoop: process.env.DEMO_AUTO_LOOP !== 'false',
  demoBallIntervalMs: Number(process.env.DEMO_BALL_INTERVAL_MS || 2500),
  demoOversPerInnings: Number(process.env.DEMO_OVERS_PER_INNINGS || 10),
  retentionEnabled: process.env.RETENTION_ENABLED !== 'false',
  retentionMaxHours: Number(process.env.RETENTION_MAX_HOURS || 3),
  retentionKeepHours: Number(process.env.RETENTION_KEEP_HOURS || 2),
  llmProvider: (process.env.LLM_PROVIDER || '').toLowerCase(),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  groqApiKey: process.env.GROQ_API_KEY || '',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
  llmModel: process.env.LLM_MODEL || '',
};
