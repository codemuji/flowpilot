/**
 * Mailer provider interface — swap implementations without touching callers.
 * ConsoleMailer (dev/demo): logs the message and "sends" nothing real.
 * Production would plug in Resend/SMTP behind this same interface.
 */
export interface PasswordResetMail {
  to: string;
  resetUrl: string;
}

export interface Mailer {
  sendPasswordReset(mail: PasswordResetMail): Promise<void>;
}

class ConsoleMailer implements Mailer {
  async sendPasswordReset({ to, resetUrl }: PasswordResetMail): Promise<void> {
    // The reset URL contains a bearer token — never write it to logs in
    // production (Render logs are visible to anyone with dashboard access).
    if (process.env.NODE_ENV === 'production') {
      console.log(`[mailer:console] Password reset for ${to} — link generated (token redacted)`);
    } else {
      console.log(`[mailer:console] Password reset for ${to}: ${resetUrl}`);
    }
  }
}

export const mailer: Mailer = new ConsoleMailer();
