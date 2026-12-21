const SERVICE_ID = (process.env.EXPO_PUBLIC_EMAILJS_SERVICE_ID || 'service_bt83nog').trim();
const TEMPLATE_ID = (process.env.EXPO_PUBLIC_EMAILJS_TEMPLATE_ID || '').trim();
const PUBLIC_KEY = (process.env.EXPO_PUBLIC_EMAILJS_PUBLIC_KEY || '').trim();

const OTP_TTL_MS = 10 * 60 * 1000;

type PendingOtp = {
  email: string;
  code: string;
  expiresAt: number;
};

let currentOtp: PendingOtp | null = null;

/** Check whether EmailJS OTP delivery has a service ID, template ID, and public key configured. */
export function isEmailJsOtpConfigured(): boolean {
  return Boolean(
    SERVICE_ID &&
      TEMPLATE_ID &&
      PUBLIC_KEY &&
      !TEMPLATE_ID.includes('YOUR_EMAILJS') &&
      !PUBLIC_KEY.includes('YOUR_EMAILJS')
  );
}

export function getEmailJsServiceId(): string {
  return SERVICE_ID;
}

/** Generate a 6-digit OTP and send it via EmailJS (`service_bt83nog`). */
export async function sendEmailJsOtp(email: string, shopName = 'VyapaarFlow Shop'): Promise<void> {
  if (!isEmailJsOtpConfigured()) {
    throw new Error(
      `EmailJS service "${SERVICE_ID}" is set, but EXPO_PUBLIC_EMAILJS_TEMPLATE_ID and EXPO_PUBLIC_EMAILJS_PUBLIC_KEY are still empty in .env.`
    );
  }

  const cleanEmail = email.trim().toLowerCase();
  const code = String(Math.floor(100000 + Math.random() * 900000));
  currentOtp = {
    email: cleanEmail,
    code,
    expiresAt: Date.now() + OTP_TTL_MS,
  };

  const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      service_id: SERVICE_ID,
      template_id: TEMPLATE_ID,
      user_id: PUBLIC_KEY,
      template_params: {
        title: 'Email Verification OTP',
        name: shopName.trim() || 'Shop Owner',
        to_email: cleanEmail,
        email: cleanEmail,
        user_email: cleanEmail,
        to_name: shopName.trim() || 'Shop Owner',
        shop_name: shopName.trim() || 'VyapaarFlow Shop',
        app_name: 'VyapaarFlow',
        otp: code,
        code,
        passcode: code,
        message: `Your VyapaarFlow verification OTP is ${code}. It is valid for 10 minutes.`,
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    currentOtp = null;
    throw new Error(detail || `EmailJS failed with status ${response.status}`);
  }
}

/** Verify the 6-digit OTP sent via EmailJS for the given email address. */
export function verifyEmailJsOtp(email: string, enteredCode: string): boolean {
  if (!currentOtp) return false;
  if (Date.now() > currentOtp.expiresAt) {
    currentOtp = null;
    return false;
  }
  const matches =
    currentOtp.email === email.trim().toLowerCase() &&
    currentOtp.code === enteredCode.trim();
  if (matches) currentOtp = null;
  return matches;
}

export function clearEmailJsOtp(): void {
  currentOtp = null;
}
