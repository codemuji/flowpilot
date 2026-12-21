import mongoose, { Schema, Document, Types } from 'mongoose';

export type AuditRunStatus = 'queued' | 'running' | 'success' | 'failed';
export type AuditTrigger = 'schedule' | 'manual';

export interface IAuditRun extends Document {
  websiteId: Types.ObjectId;
  userId: Types.ObjectId;
  status: AuditRunStatus;
  trigger: AuditTrigger;
  startedAt: Date | null;
  finishedAt: Date | null;
  score: number | null;
  // Structured audit output: categoryScores, issues[], per-page results.
  report: Record<string, unknown> | null;
  // AI suggestions generated from `report` (Pro/Business only).
  suggestions: Record<string, unknown> | null;
  error: string | null;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
}

const auditRunSchema = new Schema<IAuditRun>(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: 'Website', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: ['queued', 'running', 'success', 'failed'],
      default: 'queued',
    },
    trigger: { type: String, enum: ['schedule', 'manual'], default: 'schedule' },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    score: { type: Number, min: 0, max: 100, default: null },
    report: { type: Schema.Types.Mixed, default: null },
    suggestions: { type: Schema.Types.Mixed, default: null },
    error: { type: String, default: null },
    attempts: { type: Number, default: 0 },
  },
  { timestamps: true }
);

auditRunSchema.index({ websiteId: 1, createdAt: -1 });

export default mongoose.model<IAuditRun>('AuditRun', auditRunSchema);
