import mongoose from 'mongoose';
import env from '../config/env.js';

let connectingPromise = null;

export function isMongoConnected() {
  return mongoose.connection.readyState === 1;
}

export async function connectMongo() {
  if (!env.MONGODB_URI) {
    return false;
  }

  if (isMongoConnected()) return true;
  if (connectingPromise) return connectingPromise;

  connectingPromise = mongoose
    .connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
    })
    .then(() => {
      console.log('[MongoDB] Connected to Audit & Activity database.');
      return true;
    })
    .catch((err) => {
      console.warn('[MongoDB] Connection unavailable:', err.message);
      return false;
    })
    .finally(() => {
      connectingPromise = null;
    });

  return connectingPromise;
}