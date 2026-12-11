import { z } from 'zod';

export const requestOtpSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(3, { message: 'Please enter a valid email address or phone number' })
    .max(120, { message: 'Email or phone number is too long' }),
});

export const verifyOtpSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(3, { message: 'Please enter a valid email address or phone number' })
    .max(120, { message: 'Email or phone number is too long' }),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, { message: 'Please enter the 6-digit verification code' }),
});

export const registerSchema = z.object({
  verificationToken: z
    .string()
    .min(1, { message: 'Verification session is required' }),
  name: z
    .string()
    .trim()
    .min(2, { message: 'Name must be at least 2 characters long' })
    .max(80, { message: 'Name must not exceed 80 characters' }),
  password: z
    .string()
    .min(8, { message: 'Password must be at least 8 characters long' })
    .max(72, { message: 'Password must not exceed 72 characters' }),
});

export const loginSchema = z
  .object({
    identifier: z
      .string()
      .trim()
      .min(3, { message: 'Please enter your email or phone number' })
      .max(120)
      .optional(),
    email: z
      .string()
      .trim()
      .min(3, { message: 'Please enter your email or phone number' })
      .max(120)
      .optional(),
    password: z
      .string()
      .min(1, { message: 'Password is required' }),
  })
  .refine((data) => Boolean(data.identifier || data.email), {
    message: 'Please enter your email or phone number',
    path: ['identifier'],
  });

export const updateProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, { message: 'Name must be at least 2 characters long' })
      .max(80, { message: 'Name must not exceed 80 characters' })
      .optional(),
    avatarColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, { message: 'Invalid color hex value' })
      .optional(),
  })
  .refine((data) => data.name !== undefined || data.avatarColor !== undefined, {
    message: 'At least one profile field is required',
  });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, { message: 'Current password is required' }),
  newPassword: z
    .string()
    .min(8, { message: 'New password must be at least 8 characters long' })
    .max(72, { message: 'New password must not exceed 72 characters' }),
});

export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
