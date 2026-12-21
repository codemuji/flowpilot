import mongoose from 'mongoose';

let connected = false;

export default async function connectDB(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.warn('MONGODB_URI not set — running without database');
    return;
  }
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
    connected = true;
    console.log('MongoDB connected');
  } catch (err) {
    console.error('MongoDB connection failed:', (err as Error).message);
    // Don't crash — health endpoint reports db status. Render health checks
    // would fail, which is what we want if the DB is unreachable.
  }
}

export function isDbConnected(): boolean {
  return connected && mongoose.connection.readyState === 1;
}
