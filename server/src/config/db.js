import mongoose from 'mongoose';
import { env } from './env.js';

let memoryServer = null;

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (env.useMemoryDb) {
    return connectMemoryDB();
  }

  try {
    await mongoose.connect(env.mongoUri, {
      serverSelectionTimeoutMS: 3000,
    });
    console.log(`[db] Connected to MongoDB: ${env.mongoUri}`);
    return mongoose.connection;
  } catch (err) {
    if (!env.allowMemoryDbFallback) {
      throw err;
    }
    console.warn(`[db] MongoDB connection failed (${err.message}). Starting mongodb-memory-server fallback...`);
    return connectMemoryDB();
  }
}

async function connectMemoryDB() {
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  memoryServer = await MongoMemoryServer.create();
  const uri = memoryServer.getUri();
  await mongoose.connect(uri);
  console.log(`[db] Connected to in-memory MongoDB at ${uri}`);
  return mongoose.connection;
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
