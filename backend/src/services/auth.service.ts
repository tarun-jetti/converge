import crypto from 'crypto';
import { prisma } from '../lib/prisma.js';
import {
  hashPassword,
  comparePassword,
  signToken,
  hashOtpCode,
  verifyOtpCodeHash,
  signVerificationToken,
  verifyVerificationToken,
} from '../lib/auth.js';
import { normalizeIdentifier } from '../lib/identifier.js';
import { deliverOtp } from '../lib/otp-delivery.js';
import {
  RequestOtpInput,
  VerifyOtpInput,
  RegisterInput,
  LoginInput,
  UpdateProfileInput,
  ChangePasswordInput,
} from '../schemas/auth.js';
import { AppError } from '../lib/errors.js';
import { eventBus } from '../events/event-bus.js';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
const OTP_MAX_ATTEMPTS = 5;

function getFrontendHostname(): string {
  const origin = process.env.FRONTEND_ORIGIN?.split(',')[0]?.trim() || 'http://localhost:3000';
  try {
    return new URL(origin).hostname;
  } catch {
    return 'localhost';
  }
}

export class AuthService {
  // 1. Request OTP for email or phone signup
  async requestOtp(input: RequestOtpInput) {
    const { channel, value } = normalizeIdentifier(input.identifier);

    const existingUser = await prisma.user.findUnique({
      where: channel === 'email' ? { email: value } : { phone: value },
      select: { id: true },
    });

    if (existingUser) {
      const label = channel === 'email' ? 'email address' : 'phone number';
      throw new AppError(
        `An account with this ${label} already exists. Please sign in instead.`,
        409,
        'USER_ALREADY_EXISTS'
      );
    }

    // Enforce resend cooldown
    const recentOtp = await prisma.otpVerification.findFirst({
      where: {
        identifier: value,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (recentOtp) {
      const elapsedMs = Date.now() - recentOtp.createdAt.getTime();
      if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
        const retryAfterSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
        throw new AppError(
          `Please wait ${retryAfterSeconds}s before requesting another verification code.`,
          429,
          'OTP_COOLDOWN',
          { retryAfterSeconds }
        );
      }
    }

    const otpId = crypto.randomUUID();
    const code = crypto.randomInt(100000, 1000000).toString();
    const codeHash = hashOtpCode(otpId, code);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    await prisma.otpVerification.create({
      data: {
        id: otpId,
        identifier: value,
        channel,
        codeHash,
        expiresAt,
      },
    });

    let deliveryResult;
    try {
      deliveryResult = await deliverOtp({
        channel,
        recipient: value,
        code,
        frontendHost: getFrontendHostname(),
      });
    } catch (deliveryError) {
      // Remove the undelivered OTP so the user is not blocked by the resend cooldown
      await prisma.otpVerification.delete({ where: { id: otpId } }).catch(() => {});
      throw deliveryError;
    }

    return {
      channel,
      identifier: value,
      expiresInSeconds: OTP_TTL_MS / 1000,
      resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
      deliveryProvider: deliveryResult.provider,
      ...(process.env.NODE_ENV !== 'production' && !deliveryResult.delivered
        ? { devOtp: code }
        : {}),
    };
  }

  // 2. Verify OTP and issue short-lived verification token
  async verifyOtp(input: VerifyOtpInput) {
    const { channel, value } = normalizeIdentifier(input.identifier);

    const record = await prisma.otpVerification.findFirst({
      where: {
        identifier: value,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      throw new AppError(
        'No active verification code found. Please request a new code.',
        400,
        'OTP_NOT_FOUND'
      );
    }

    if (record.expiresAt.getTime() <= Date.now()) {
      throw new AppError(
        'This verification code has expired. Please request a new code.',
        400,
        'OTP_EXPIRED'
      );
    }

    if (record.attempts >= OTP_MAX_ATTEMPTS) {
      throw new AppError(
        'Too many incorrect attempts. Please request a new verification code.',
        429,
        'OTP_MAX_ATTEMPTS'
      );
    }

    const isValid = verifyOtpCodeHash(record.id, input.otp, record.codeHash);
    if (!isValid) {
      const nextAttempts = record.attempts + 1;
      await prisma.otpVerification.update({
        where: { id: record.id },
        data: { attempts: nextAttempts },
      });

      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
      throw new AppError(
        remaining > 0
          ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Too many incorrect attempts. Please request a new verification code.',
        400,
        'INVALID_OTP'
      );
    }

    await prisma.otpVerification.update({
      where: { id: record.id },
      data: { verifiedAt: new Date() },
    });

    const verificationToken = signVerificationToken({
      purpose: 'signup_verification',
      otpId: record.id,
      identifier: value,
      channel,
    });

    return {
      verified: true,
      verificationToken,
      identifier: value,
      channel,
    };
  }

  // 3. Complete registration after OTP verification by setting name + password
  async register(input: RegisterInput) {
    const payload = verifyVerificationToken(input.verificationToken);
    if (!payload) {
      throw new AppError(
        'Your verification session expired. Please verify your email or phone number again.',
        401,
        'INVALID_VERIFICATION_TOKEN'
      );
    }

    const hashedPassword = await hashPassword(input.password);

    const user = await prisma.$transaction(async (tx) => {
      const otpRecord = await tx.otpVerification.findUnique({
        where: { id: payload.otpId },
      });

      if (
        !otpRecord ||
        !otpRecord.verifiedAt ||
        otpRecord.consumedAt ||
        otpRecord.identifier !== payload.identifier
      ) {
        throw new AppError(
          'This verification session is no longer valid. Please request a new code.',
          401,
          'INVALID_VERIFICATION_TOKEN'
        );
      }

      const existingUser = await tx.user.findUnique({
        where:
          payload.channel === 'email'
            ? { email: payload.identifier }
            : { phone: payload.identifier },
        select: { id: true },
      });

      if (existingUser) {
        throw new AppError(
          'An account with this contact already exists. Please sign in instead.',
          409,
          'USER_ALREADY_EXISTS'
        );
      }

      const createdUser = await tx.user.create({
        data: {
          name: input.name,
          email: payload.channel === 'email' ? payload.identifier : null,
          phone: payload.channel === 'phone' ? payload.identifier : null,
          password: hashedPassword,
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatarUrl: true,
          avatarColor: true,
          createdAt: true,
        },
      });

      await tx.otpVerification.update({
        where: { id: otpRecord.id },
        data: { consumedAt: new Date() },
      });

      return createdUser;
    });

    const token = signToken({
      userId: user.id,
      email: user.email,
      phone: user.phone,
    });

    eventBus.emit('user.registered', {
      userId: user.id,
      email: user.email,
      phone: user.phone,
      name: user.name,
    });

    return { user, token };
  }

  // 4. Login an existing user (email or phone + password)
  async login(input: LoginInput) {
    const rawIdentifier = input.identifier ?? input.email ?? '';
    const { channel, value } = normalizeIdentifier(rawIdentifier);

    const user = await prisma.user.findUnique({
      where: channel === 'email' ? { email: value } : { phone: value },
    });

    if (!user) {
      throw new AppError('Invalid email/phone or password', 401, 'INVALID_CREDENTIALS');
    }

    const isPasswordValid = await comparePassword(input.password, user.password);
    if (!isPasswordValid) {
      throw new AppError('Invalid email/phone or password', 401, 'INVALID_CREDENTIALS');
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      phone: user.phone,
    });

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        avatarUrl: user.avatarUrl,
        avatarColor: user.avatarColor,
      },
      token,
    };
  }

  // 5. Get profile of currently authenticated user
  async getMe(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        avatarUrl: true,
        avatarColor: true,
        createdAt: true,
      },
    });

    if (!user) {
      throw new AppError('User profile not found', 404, 'USER_NOT_FOUND');
    }

    return user;
  }

  // 6. Update authenticated user's profile settings
  async updateProfile(userId: string, input: UpdateProfileInput) {
    const data: { name?: string; avatarColor?: string } = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.avatarColor !== undefined) data.avatarColor = input.avatarColor;

    const user = await prisma.user.update({
      where: { id: userId },
      data,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        avatarUrl: true,
        avatarColor: true,
        createdAt: true,
      },
    });

    return user;
  }

  // 7. Change authenticated user's password
  async changePassword(userId: string, input: ChangePasswordInput) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true },
    });

    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    const isCurrentValid = await comparePassword(input.currentPassword, user.password);
    if (!isCurrentValid) {
      throw new AppError('Current password is incorrect', 401, 'INVALID_CREDENTIALS');
    }

    const hashedPassword = await hashPassword(input.newPassword);
    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    return { success: true };
  }
}

export const authService = new AuthService();
