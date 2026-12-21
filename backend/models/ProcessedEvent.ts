import mongoose, { Schema, Document } from 'mongoose';

/**
 * Idempotency ledger for billing webhooks. `eventId` is unique — a duplicate
 * delivery hits the unique index and is skipped without re-applying state.
 */
export interface IProcessedEvent extends Document {
  eventId: string;
  type: string;
  processedAt: Date;
}

const processedEventSchema = new Schema<IProcessedEvent>(
  {
    eventId: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    processedAt: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

export default mongoose.model<IProcessedEvent>('ProcessedEvent', processedEventSchema);
