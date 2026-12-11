import { AppError } from './errors.js';

export type IdentifierChannel = 'email' | 'phone';

export interface NormalizedIdentifier {
  channel: IdentifierChannel;
  value: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^\+?\d{7,15}$/;

export function normalizeIdentifier(raw: string): NormalizedIdentifier {
  const trimmed = raw.trim();

  if (!trimmed) {
    throw new AppError(
      'Please enter an email address or phone number',
      400,
      'INVALID_IDENTIFIER'
    );
  }

  if (trimmed.includes('@')) {
    const email = trimmed.toLowerCase();
    if (!EMAIL_REGEX.test(email)) {
      throw new AppError(
        'Please enter a valid email address',
        400,
        'INVALID_IDENTIFIER'
      );
    }
    return { channel: 'email', value: email };
  }

  const compactPhone = trimmed.replace(/[\s\-().]/g, '');
  const digitsOnly = compactPhone.startsWith('+')
    ? compactPhone.slice(1)
    : compactPhone;

  if (!PHONE_REGEX.test(compactPhone) || /^0+$/.test(digitsOnly)) {
    throw new AppError(
      'Please enter a valid email address or phone number',
      400,
      'INVALID_IDENTIFIER'
    );
  }

  return { channel: 'phone', value: compactPhone };
}
