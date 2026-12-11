import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { IdentifierChannel } from './identifier.js';

export interface AuthTokenPayload {
  userId: string;
  email?: string | null;
  phone?: string | null;
}

export interface SignupVerificationPayload {
  purpose: 'signup_verification';
  otpId: string;
  identifier: string;
  channel: IdentifierChannel;
}

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('FATAL: JWT_SECRET environment variable is missing.');
}

const SALT_ROUNDS = 10;

export async function hashPassword(password: string): Promise<string> {
  return await bcrypt.hash(password, SALT_ROUNDS);
}

export async function comparePassword(
  password: string,
  hash: string
): Promise<boolean> {
  return await bcrypt.compare(password, hash);
}

export function signToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, JWT_SECRET as string, {
    expiresIn: '7d',
  });
}

export function verifyToken(token: string): AuthTokenPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET as string) as AuthTokenPayload;
    return decoded;
  } catch {
    return null;
  }
}

export function hashOtpCode(otpId: string, code: string): string {
  return crypto
    .createHmac('sha256', JWT_SECRET as string)
    .update(`${otpId}:${code}`)
    .digest('hex');
}

export function verifyOtpCodeHash(
  otpId: string,
  code: string,
  expectedHash: string
): boolean {
  const actualHash = hashOtpCode(otpId, code);
  const actualBuf = Buffer.from(actualHash, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function signVerificationToken(payload: SignupVerificationPayload): string {
  return jwt.sign(payload, JWT_SECRET as string, {
    expiresIn: '15m',
  });
}

export function verifyVerificationToken(
  token: string
): SignupVerificationPayload | null {
  try {
    const decoded = jwt.verify(
      token,
      JWT_SECRET as string
    ) as SignupVerificationPayload;
    if (decoded.purpose !== 'signup_verification' || !decoded.otpId || !decoded.identifier) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}
