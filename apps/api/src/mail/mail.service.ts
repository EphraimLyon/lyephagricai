import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;
  private from: string;

  constructor(private config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    const port = Number(config.get('SMTP_PORT') ?? 587);
    this.from = config.get<string>('MAIL_FROM') ?? 'LyephAgricAI <no-reply@lyephagricai.com>';

    if (host) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user: config.get<string>('SMTP_USER'), pass: config.get<string>('SMTP_PASS') },
      });
    }
  }

  async sendVerificationEmail(to: string, firstName: string, link: string) {
    if (!this.transporter) {
      this.logger.warn(`SMTP is not configured. Verification link for ${to}:\n${link}`);
      return;
    }

    const name = escapeHtml(firstName);
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject: 'Verify your LyephAgricAI account',
      text: `Hi ${firstName},\n\nConfirm your email to activate your account:\n${link}\n\nThis link expires in 24 hours. If you did not create an account, ignore this email.`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111827">
          <h2 style="color:#059669;margin:0 0 16px">LyephAgricAI</h2>
          <p>Hi ${name},</p>
          <p>Thanks for signing up. Please confirm your email address to activate your account.</p>
          <p style="margin:28px 0">
            <a href="${link}" style="background:#059669;color:#ffffff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:bold">
              Verify my email
            </a>
          </p>
          <p style="font-size:13px;color:#6b7280">If the button does not work, copy this link into your browser:<br>${link}</p>
          <p style="font-size:13px;color:#6b7280">This link expires in 24 hours. If you did not create an account, you can ignore this email.</p>
        </div>`,
    });
  }

    async sendPasswordResetEmail(to: string, firstName: string, link: string) {
    if (!this.transporter) {
      this.logger.warn(`SMTP is not configured. Password reset link for ${to}:\n${link}`);
      return;
    }

    const name = escapeHtml(firstName);
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject: 'Reset your LyephAgricAI password',
      text: `Hi ${firstName},\n\nWe received a request to reset your password. Use this link to choose a new one:\n${link}\n\nThis link expires in 1 hour. If you did not ask for this, you can ignore this email and your password will stay the same.`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111827">
          <h2 style="color:#059669;margin:0 0 16px">LyephAgricAI</h2>
          <p>Hi ${name},</p>
          <p>We received a request to reset your password. Click the button below to choose a new one.</p>
          <p style="margin:28px 0">
            <a href="${link}" style="background:#059669;color:#ffffff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:bold">
              Reset my password
            </a>
          </p>
          <p style="font-size:13px;color:#6b7280">If the button does not work, copy this link into your browser:<br>${link}</p>
          <p style="font-size:13px;color:#6b7280">This link expires in 1 hour. If you did not ask for this, ignore this email and your password will stay the same.</p>
        </div>`,
    });
  }

    async sendNotification(
    to: string,
    firstName: string,
    content: { subject: string; heading: string; lines: string[]; ctaLabel: string },
    link: string,
  ) {
    if (!this.transporter) {
      this.logger.warn(
        `SMTP is not configured. "${content.subject}" for ${to}: ${content.lines.join(' ')} (${link})`,
      );
      return;
    }

    const name = escapeHtml(firstName);
    const body = content.lines
      .map((l) => `<p style="margin:0 0 12px">${escapeHtml(l)}</p>`)
      .join('');

    await this.transporter.sendMail({
      from: this.from,
      to,
      subject: content.subject,
      text: `Hi ${firstName},\n\n${content.lines.join('\n\n')}\n\n${content.ctaLabel}: ${link}`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111827">
          <h2 style="color:#059669;margin:0 0 16px">LyephAgricAI</h2>
          <p style="margin:0 0 12px">Hi ${name},</p>
          <h3 style="margin:16px 0 12px">${escapeHtml(content.heading)}</h3>
          ${body}
          <p style="margin:24px 0">
            <a href="${link}" style="background:#059669;color:#ffffff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:bold">
              ${escapeHtml(content.ctaLabel)}
            </a>
          </p>
        </div>`,
    });
  }
}