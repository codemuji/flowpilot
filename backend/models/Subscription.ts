import mongoose, { Schema, Document, Types } from 'mongoose';

export const PLANS = ['free', 'pro', 'business'] as const;
export const STATUSES = ['active', 'past_due', 'canceled'] as const;

export type Plan = (typeof PLANS)[number];
export type SubscriptionStatus = (typeof STATUSES)[number];

export interface ISubscription extends Document {
  userId: Types.ObjectId;
  plan: Plan;
  status: SubscriptionStatus;
  provider: 'mock';
  providerSubscriptionId: string | null;
  currentPeriodEnd: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionSchema = new Schema<ISubscription>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    plan: { type: String, enum: PLANS, default: 'free' },
    status: { type: String, enum: STATUSES, default: 'active' },
    provider: { type: String, enum: ['mock'], default: 'mock' },
    providerSubscriptionId: { type: String, default: null },
    currentPeriodEnd: { type: Date, default: null },
  },
  { timestamps: true }
);

export default mongoose.model<ISubscription>('Subscription', subscriptionSchema);
