import nodemailer from 'nodemailer';
import { AppError } from './errors.js';
import type { IdentifierChannel } from './identifier.js';

export interface OtpDeliveryResult {
  provider: 'resend' | 'brevo' | 'smtp' | 'twilio' | 'console';
  delivered: boolean;
}

function buildEmailHtml(code: string): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Converge Verification Code</title>
</head>
<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:460px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;">
    <div style="display:inline-block;width:36px;height:36px;line-height:36px;text-align:center;border-radius:10px;background:#4f46e5;color:#ffffff;font-weight:800;font-size:16px;margin-bottom:16px;">C</div>
    <h1 style="margin:0 0 8px;font-size:20px;font-weight:700;color:#0f172a;">Verify your email address</h1>
    <p style="margin:0 0 24px;font-size:14px;line-height:1.5;color:#475569;">
      Enter the following 6-digit verification code to continue creating your Converge account. This code expires in 10 minutes.
    </p>
    <div style="background:#f1f5f9;border:1px solid #cbd5e1;border-radius:12px;padding:16px;text-align:center;margin-bottom:24px;">
      <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:800;letter-spacing:0.35em;color:#4f46e5;">${code}</span>
    </div>
    <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
      If you didn't request this code, you can safely ignore this email.
    </p>
  </div>
</body>
</html>`.trim();
}

function parseFromEmailAddress(rawFrom: string): { name: string; email: string } {
  const match = rawFrom.match(/^(.*)<([^>]+)>$/);
  if (match) {
    return { name: match[1].trim().replace(/^"|"$/g, '') || 'Converge', email: match[2].trim() };
  }
  return { name: 'Converge', email: rawFrom.trim() };
}

async function deliverEmailOtp(toEmail: string, code: string): Promise<OtpDeliveryResult> {
  const subject = `Your Converge verification code: ${code}`;
  const text = `Your Converge verification code is ${code}. It expires in 10 minutes.`;
  const html = buildEmailHtml(code);

  // 1. Resend HTTPS API (recommended for Railway / PaaS)
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const from = process.env.EMAIL_FROM?.trim() || 'Converge <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [toEmail],
        subject,
        html,
        text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[OTP Delivery Error - Resend]:', res.status, errBody);
      throw new AppError(
        'Could not send verification email. Please verify your email address or server email configuration.',
        502,
        'OTP_DELIVERY_FAILED'
      );
    }

    return { provider: 'resend', delivered: true };
  }

  // 2. Brevo HTTPS API
  const brevoKey = process.env.BREVO_API_KEY?.trim();
  if (brevoKey) {
    const rawFrom = process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || '';
    if (!rawFrom) {
      throw new AppError(
        'EMAIL_FROM is required when using BREVO_API_KEY.',
        500,
        'OTP_DELIVERY_CONFIG_ERROR'
      );
    }
    const sender = parseFromEmailAddress(rawFrom);
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: toEmail }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[OTP Delivery Error - Brevo]:', res.status, errBody);
      throw new AppError(
        'Could not send verification email. Please try again shortly.',
        502,
        'OTP_DELIVERY_FAILED'
      );
    }

    return { provider: 'brevo', delivered: true };
  }

  // 3. Standard SMTP (Business Email / Gmail App Password via Nodemailer)
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  if (smtpHost && smtpUser && smtpPass) {
    const port = Number(process.env.SMTP_PORT) || 587;
    const secure = process.env.SMTP_SECURE
      ? process.env.SMTP_SECURE === 'true'
      : port === 465;
    const from = process.env.EMAIL_FROM?.trim() || `Converge <${smtpUser}>`;

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure,
        auth: { user: smtpUser, pass: smtpPass },
      });

      await transporter.sendMail({
        from,
        to: toEmail,
        subject,
        text,
        html,
      });

      return { provider: 'smtp', delivered: true };
    } catch (err) {
      console.error('[OTP Delivery Error - SMTP]:', err);
      throw new AppError(
        'Could not send verification email via SMTP. Please check server SMTP configuration.',
        502,
        'OTP_DELIVERY_FAILED'
      );
    }
  }

  // 4. Console fallback (dev or explicit opt-in)
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.OTP_CONSOLE_FALLBACK !== 'true'
  ) {
    throw new AppError(
      'Email OTP delivery is not configured on this server. Add RESEND_API_KEY, BREVO_API_KEY, or SMTP credentials.',
      503,
      'OTP_DELIVERY_NOT_CONFIGURED'
    );
  }

  console.log(`[Auth OTP -> Email ${toEmail}] Verification code: ${code}`);
  return { provider: 'console', delivered: false };
}

async function deliverSmsOtp(
  toPhone: string,
  code: string,
  frontendHost: string
): Promise<OtpDeliveryResult> {
  const smsBody = `Your Converge verification code is ${code}.\n\n@${frontendHost} #${code}`;

  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const fromPhone = process.env.TWILIO_PHONE_NUMBER?.trim();

  if (accountSid && authToken && fromPhone) {
    const credentials = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    const body = new URLSearchParams({
      To: toPhone,
      From: fromPhone,
      Body: smsBody,
    });

    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      }
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[OTP Delivery Error - Twilio]:', res.status, errBody);
      throw new AppError(
        'Could not send SMS verification code. Include country code (e.g. +1...) and try again.',
        502,
        'OTP_DELIVERY_FAILED'
      );
    }

    return { provider: 'twilio', delivered: true };
  }

  if (
    process.env.NODE_ENV === 'production' &&
    process.env.OTP_CONSOLE_FALLBACK !== 'true'
  ) {
    throw new AppError(
      'SMS OTP delivery is not configured on this server. Please create your account with an email address instead.',
      503,
      'OTP_DELIVERY_NOT_CONFIGURED'
    );
  }

  console.log(`[Auth OTP -> SMS ${toPhone}]\n${smsBody}`);
  return { provider: 'console', delivered: false };
}

export async function deliverOtp(options: {
  channel: IdentifierChannel;
  recipient: string;
  code: string;
  frontendHost: string;
}): Promise<OtpDeliveryResult> {
  if (options.channel === 'email') {
    return deliverEmailOtp(options.recipient, options.code);
  }
  return deliverSmsOtp(options.recipient, options.code, options.frontendHost);
}
