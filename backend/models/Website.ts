import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IWebsite extends Document {
  userId: Types.ObjectId;
  url: string;
  name: string;
  // 'paused' is used when a downgrade exceeds the plan's website limit —
  // data is kept, audits stop until the user upgrades or deletes sites.
  status: 'active' | 'paused';
  lastAuditAt: Date | null;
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
  },
  { timestamps: true }
);

websiteSchema.index({ userId: 1, createdAt: 1 });

export default mongoose.model<IWebsite>('Website', websiteSchema);
