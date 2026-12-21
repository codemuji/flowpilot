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
    console.log(`[mailer:console] Password reset for ${to}: ${resetUrl}`);
  }
}

export const mailer: Mailer = new ConsoleMailer();
