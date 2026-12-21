import mongoose, { Schema, Document, Types } from 'mongoose';
import { PlanId } from '../config/plans';

export type CheckoutStatus = 'pending' | 'paid' | 'failed' | 'expired';

export interface ICheckoutSession extends Document {
  userId: Types.ObjectId;
  plan: PlanId;
  status: CheckoutStatus;
  provider: 'mock';
  providerSessionId: string;
  createdAt: Date;
  updatedAt: Date;
}

const checkoutSessionSchema = new Schema<ICheckoutSession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    plan: { type: String, enum: ['free', 'pro', 'business'], required: true },
    status: { type: String, enum: ['pending', 'paid', 'failed', 'expired'], default: 'pending' },
    provider: { type: String, enum: ['mock'], default: 'mock' },
    providerSessionId: { type: String, required: true, unique: true },
  },
  { timestamps: true }
);

export default mongoose.model<ICheckoutSession>('CheckoutSession', checkoutSessionSchema);
