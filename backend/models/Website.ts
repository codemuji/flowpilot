import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IWebsite extends Document {
  userId: Types.ObjectId;
  url: string;
  name: string;
  // 'paused' is used when a downgrade exceeds the plan's website limit —
  // data is kept, audits stop until the user upgrades or deletes sites.
  status: 'active' | 'paused';
  lastAuditAt: Date | null;
  nextRunAt: Date | null;
  lockedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const websiteSchema = new Schema<IWebsite>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    url: { type: String, required: true },
    name: { type: String, trim: true, maxlength: 100, default: '' },
    status: { type: String, enum: ['active', 'paused'], default: 'active' },
    lastAuditAt: { type: Date, default: null },
    // Scheduler state: when the next scheduled audit is due, and an atomic
    // claim lock so two scanners can't run the same site concurrently.
    nextRunAt: { type: Date, default: null },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true }
);

websiteSchema.index({ userId: 1, createdAt: 1 });

export default mongoose.model<IWebsite>('Website', websiteSchema);
