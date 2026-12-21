import mongoose, { Schema, Document } from 'mongoose';

export interface IRefreshToken {
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  // Set when this token was rotated — points to the hash of its replacement.
  // A revoked token WITH replacedByTokenHash = normal rotation;
  // revoked WITHOUT it = explicit logout. Presenting a rotated token again
  // signals theft → revoke the whole family (see auth service).
  replacedByTokenHash: string | null;
}

export interface IUser extends Document {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'user' | 'admin';
  isDisabled: boolean;
  refreshTokens: IRefreshToken[];
  passwordResetTokenHash: string | null;
  passwordResetExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const refreshTokenSchema = new Schema<IRefreshToken>(
  {
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedByTokenHash: { type: String, default: null },
  },
  { _id: false }
);

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Invalid email'],
    },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    isDisabled: { type: Boolean, default: false },
    refreshTokens: { type: [refreshTokenSchema], default: [] },
    passwordResetTokenHash: { type: String, default: null },
    passwordResetExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export default mongoose.model<IUser>('User', userSchema);
