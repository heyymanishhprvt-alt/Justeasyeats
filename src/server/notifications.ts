import crypto from 'crypto';
import type { NotificationLogEntry } from '../shared/types.ts';

export interface SmsSendRequest {
  phone: string;
  message: string;
  dltTemplateId: string;
  dltEntityId?: string;
  senderId?: string;
}

export interface WhatsAppSendRequest {
  phone: string;
  templateName: string;
  bodyText: string;
}

export interface SmsProvider {
  readonly name: string;
  sendSms(req: SmsSendRequest): Promise<{ ok: boolean; providerMessageId?: string; error?: string }>;
}

export interface WhatsAppProvider {
  readonly name: string;
  sendMessage(
    req: WhatsAppSendRequest,
  ): Promise<{ ok: boolean; providerMessageId?: string; error?: string }>;
}

export interface VoiceCallProvider {
  readonly name: string;
  placeVerificationCall(req: {
    phone: string;
    spokenMessage: string;
  }): Promise<{ ok: boolean; providerCallId?: string; error?: string }>;
}

class ConsoleSmsProvider implements SmsProvider {
  readonly name = 'console-sms-dlt';
  async sendSms(req: SmsSendRequest) {
    if (!req.phone || !req.dltTemplateId) {
      return { ok: false, error: 'Missing phone or DLT template ID' };
    }
    return {
      ok: true,
      providerMessageId: `sms_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    };
  }
}

class ConsoleWhatsAppCloudProvider implements WhatsAppProvider {
  readonly name = 'console-whatsapp-cloud';
  async sendMessage(req: WhatsAppSendRequest) {
    if (!req.phone || !req.templateName) {
      return { ok: false, error: 'Missing phone or WhatsApp template' };
    }
    return {
      ok: true,
      providerMessageId: `wa_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    };
  }
}

class ConsoleVoiceCallProvider implements VoiceCallProvider {
  readonly name = 'console-voice-flash-call';
  async placeVerificationCall(req: { phone: string; spokenMessage: string }) {
    if (!req.phone) {
      return { ok: false, error: 'Missing phone number for verification call' };
    }
    return {
      ok: true,
      providerCallId: `call_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    };
  }
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '+91 ••••• •••••';
  return `+91 ••••• ${digits.slice(-5)}`;
}

export interface DispatchNotificationInput {
  userId: string;
  phone: string;
  channel: 'SMS' | 'WHATSAPP' | 'VOICE_CALL';
  category: 'TRANSACTIONAL' | 'PROMOTIONAL' | 'VERIFICATION';
  templateId: string;
  message: string;
  hasPromotionalConsent: boolean;
}

export class NotificationService {
  readonly logs: NotificationLogEntry[] = [];
  private readonly smsProvider: SmsProvider;
  private readonly whatsappProvider: WhatsAppProvider;
  private readonly voiceCallProvider: VoiceCallProvider;
  private readonly dltEntityId: string;
  private readonly smsSenderId: string;

  constructor(options?: {
    smsProvider?: SmsProvider;
    whatsappProvider?: WhatsAppProvider;
    voiceCallProvider?: VoiceCallProvider;
  }) {
    this.smsProvider = options?.smsProvider ?? new ConsoleSmsProvider();
    this.whatsappProvider = options?.whatsappProvider ?? new ConsoleWhatsAppCloudProvider();
    this.voiceCallProvider = options?.voiceCallProvider ?? new ConsoleVoiceCallProvider();
    this.dltEntityId = process.env.SMS_DLT_ENTITY_ID || '1101000000000000000';
    this.smsSenderId = process.env.SMS_SENDER_ID || 'EZYETS';
  }

  /**
   * Formats SMS verification message compatible with Web OTP API ("@<domain> #123456").
   */
  formatVerificationSms(code: string, domain = 'easyeats.in'): string {
    return `Your Easy Eats verification code is ${code}. Valid for 5 minutes. Do not share this code.\n\n@${domain} #${code}`;
  }

  /**
   * Appends mandatory opt-out footer on promotional messages.
   */
  formatPromotionalBody(message: string): string {
    return `${message.trim()} Reply STOP to opt out.`;
  }

  /**
   * Dispatches notification with strict promotional consent enforcement and bounded retries.
   */
  async dispatch(input: DispatchNotificationInput): Promise<NotificationLogEntry> {
    if (input.category === 'PROMOTIONAL' && !input.hasPromotionalConsent) {
      const blocked: NotificationLogEntry = {
        id: `ntf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        userId: input.userId,
        phoneMasked: maskPhone(input.phone),
        channel: input.channel,
        category: input.category,
        templateId: input.templateId,
        status: 'BLOCKED_NO_CONSENT',
        attempts: 0,
        reason: 'User has not opted in to promotional messages.',
        createdAt: new Date().toISOString(),
      };
      this.logs.unshift(blocked);
      return blocked;
    }

    const bodyText =
      input.category === 'PROMOTIONAL'
        ? this.formatPromotionalBody(input.message)
        : input.message;

    let attempts = 0;
    let lastError: string | undefined;
    const maxAttempts = 3;

    while (attempts < maxAttempts) {
      attempts += 1;
      try {
        const res =
          input.channel === 'VOICE_CALL'
            ? await this.voiceCallProvider.placeVerificationCall({
                phone: input.phone,
                spokenMessage: bodyText,
              })
            : input.channel === 'WHATSAPP'
              ? await this.whatsappProvider.sendMessage({
                  phone: input.phone,
                  templateName: input.templateId,
                  bodyText,
                })
              : await this.smsProvider.sendSms({
                  phone: input.phone,
                  message: bodyText,
                  dltTemplateId: input.templateId,
                  dltEntityId: this.dltEntityId,
                  senderId: this.smsSenderId,
                });

        if (res.ok) {
          const entry: NotificationLogEntry = {
            id: `ntf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            userId: input.userId,
            phoneMasked: maskPhone(input.phone),
            channel: input.channel,
            category: input.category,
            templateId: input.templateId,
            status: 'SENT',
            attempts,
            createdAt: new Date().toISOString(),
          };
          this.logs.unshift(entry);
          return entry;
        }
        lastError = res.error || 'Provider rejected message';
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Provider error';
      }
      if (attempts < maxAttempts) {
        await new Promise((r) => setTimeout(r, 15 * attempts));
      }
    }

    const failed: NotificationLogEntry = {
      id: `ntf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: input.userId,
      phoneMasked: maskPhone(input.phone),
      channel: input.channel,
      category: input.category,
      templateId: input.templateId,
      status: 'FAILED',
      attempts,
      reason: lastError,
      createdAt: new Date().toISOString(),
    };
    this.logs.unshift(failed);
    return failed;
  }

  /**
   * Verifies WhatsApp Cloud webhook X-Hub-Signature-256 header using timingSafeEqual.
   */
  verifyWhatsAppWebhookSignature(
    rawBody: string | Buffer,
    signatureHeader: string | undefined,
    secretOverride?: string,
  ): boolean {
    const configuredSecret =
      secretOverride ??
      process.env.WHATSAPP_WEBHOOK_SECRET ??
      process.env.WHATSAPP_APP_SECRET;
    const secret =
      configuredSecret && configuredSecret.trim()
        ? configuredSecret.trim()
        : process.env.NODE_ENV === 'production'
          ? ''
          : 'dev_whatsapp_secret';
    if (!secret || !signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
    const providedHex = signatureHeader.slice(7).trim();
    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex');

    const a = Buffer.from(providedHex, 'utf8');
    const b = Buffer.from(expectedHex, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
}
