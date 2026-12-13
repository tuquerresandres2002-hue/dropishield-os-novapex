import fs from 'node:fs';
import type { P0AlertItem } from '../types/domain.js';

export interface TelegramSentNotification {
  notificationId: string;
  alertId?: string;
  kind: 'P0_CRITICAL_ALERT' | 'DAILY_DIGEST_8AM_7PM';
  text: string;
  inlineButtons: string[];
  provider: 'TELEGRAM_BOT_API_LIVE' | 'SANDBOX_SIMULATOR';
  sentAt: string;
}

export interface TelegramInteractiveHandlers {
  onOwnerRegistered?: (chatId: string, firstName?: string) => Promise<void>;
  onInlineApprove?: (alertId: string) => Promise<string>;
  onInlineDismiss?: (alertId: string) => Promise<string>;
}

/**
 * TelegramP0Bot (Módulo 3)
 * Incluye Auto-Descubrimiento en Vivo del Chat ID del dueño al pulsar /start en Telegram
 * y ejecución bidireccional en 1 toque cuando el dueño toca los botones inline en su celular.
 */
export class TelegramP0Bot {
  private readonly botToken: string;
  private ownerChatId: string;
  private readonly envFilePath?: string;
  private sentLog: TelegramSentNotification[] = [];
  private pollingTimer: NodeJS.Timeout | null = null;
  private lastUpdateOffset = 0;

  constructor(botToken?: string, ownerChatId?: string, envFilePath?: string) {
    this.botToken = (botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
    this.ownerChatId = (ownerChatId ?? process.env.TELEGRAM_OWNER_CHAT_ID ?? '').trim();
    this.envFilePath = envFilePath;
  }

  public getSentLog(): TelegramSentNotification[] {
    return [...this.sentLog];
  }

  public getStatus(): { hasToken: boolean; hasChatId: boolean; chatIdMasked?: string } {
    return {
      hasToken: Boolean(this.botToken),
      hasChatId: Boolean(this.ownerChatId),
      chatIdMasked: this.ownerChatId
        ? `${this.ownerChatId.slice(0, 3)}***${this.ownerChatId.slice(-2)}`
        : undefined
    };
  }

  public startLivePolling(handlers: TelegramInteractiveHandlers): void {
    if (!this.botToken || this.pollingTimer || process.env.VITEST) return;

    const pollOnce = async () => {
      try {
        const resp = await fetch(
          `https://api.telegram.org/bot${this.botToken}/getUpdates?offset=${this.lastUpdateOffset}&timeout=1`
        );
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          ok: boolean;
          result?: Array<{
            update_id: number;
            message?: {
              chat?: { id: number; first_name?: string; username?: string };
              text?: string;
            };
            callback_query?: {
              id: string;
              from?: { id: number };
              message?: { chat?: { id: number }; message_id?: number };
              data?: string;
            };
          }>;
        };

        for (const upd of data.result || []) {
          this.lastUpdateOffset = upd.update_id + 1;

          // 1. Auto-capture Owner Chat ID on first message (/start or Hola)
          const msgChat = upd.message?.chat;
          if (msgChat?.id) {
            const incomingChatId = String(msgChat.id);
            const isFirstLink = !this.ownerChatId;
            if (!this.ownerChatId) {
              this.ownerChatId = incomingChatId;
              this.persistChatIdToEnv(incomingChatId);
            }

            if (isFirstLink || /^\/start|hola|p0/i.test(upd.message?.text || '')) {
              await this.sendDirectText(
                `🛡️ *DropiShield OS — Celular Vinculado en Vivo*\n\n` +
                  `Hola ${msgChat.first_name || 'Andrés'}, tu Bot de Alertas Críticas P0 para *NOVAPEX Parfums · Tienda #112023* quedó conectado.\n` +
                  `Te envío de inmediato las emergencias financieras activas para aprobar en 1 toque:`
              );
              if (handlers.onOwnerRegistered) {
                await handlers.onOwnerRegistered(incomingChatId, msgChat.first_name);
              }
            }
          }

          // 2. Process 1-Tap Human-in-the-Loop Inline Button Clicks from Owner's Phone!
          const cb = upd.callback_query;
          if (cb?.id && cb.data) {
            const [verb, alertId] = cb.data.split(':');
            let feedback = 'Acción procesada';

            if (verb === 'APPROVE' && alertId && handlers.onInlineApprove) {
              feedback = await handlers.onInlineApprove(alertId);
            } else if (verb === 'DISMISS' && alertId && handlers.onInlineDismiss) {
              feedback = await handlers.onInlineDismiss(alertId);
            }

            await fetch(`https://api.telegram.org/bot${this.botToken}/answerCallbackQuery`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                callback_query_id: cb.id,
                text: feedback.slice(0, 190),
                show_alert: false
              })
            });

            await this.sendDirectText(`✅ *Acción HITL Ejecutada:* ${feedback}`);
          }
        }
      } catch {
        // Ignore transient network hiccups during background polling
      }
    };

    void pollOnce();
    this.pollingTimer = setInterval(() => {
      void pollOnce();
    }, 3500);
  }

  public stopLivePolling(): void {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
  }

  public async sendP0Alert(alert: P0AlertItem): Promise<TelegramSentNotification> {
    const formattedText =
      `🛡️ *DropiShield OS — ALERTA CRÍTICA P0*\n\n` +
      `*${alert.title}*\n` +
      `${alert.description}\n` +
      `💰 *Impacto estimado:* USD $${alert.moneyImpactUsd.toFixed(2)}\n\n` +
      `Selecciona una acción supervisada (HITL):`;

    const buttons = [
      alert.suggestedActionLabel,
      ...(alert.secondaryActionLabel ? [alert.secondaryActionLabel] : [])
    ];

    let provider: TelegramSentNotification['provider'] = 'SANDBOX_SIMULATOR';

    if (this.botToken && this.ownerChatId) {
      try {
        const inlineKeyboard = [
          [
            {
              text: `✅ ${alert.suggestedActionLabel}`,
              callback_data: `APPROVE:${alert.alertId}`
            }
          ],
          ...(alert.secondaryActionLabel
            ? [
                [
                  {
                    text: `⏸️ ${alert.secondaryActionLabel}`,
                    callback_data: `DISMISS:${alert.alertId}`
                  }
                ]
              ]
            : [])
        ];

        const resp = await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: this.ownerChatId,
            text: formattedText,
            parse_mode: 'Markdown',
            reply_markup: { inline_keyboard: inlineKeyboard }
          })
        });
        if (resp.ok) {
          provider = 'TELEGRAM_BOT_API_LIVE';
        }
      } catch {
        provider = 'SANDBOX_SIMULATOR';
      }
    }

    const item: TelegramSentNotification = {
      notificationId: `tg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      alertId: alert.alertId,
      kind: 'P0_CRITICAL_ALERT',
      text: formattedText,
      inlineButtons: buttons,
      provider,
      sentAt: new Date().toISOString()
    };

    this.sentLog.unshift(item);
    return item;
  }

  public async sendOperationalNotice(markdownText: string): Promise<TelegramSentNotification> {
    let provider: TelegramSentNotification['provider'] = 'SANDBOX_SIMULATOR';
    if (this.botToken && this.ownerChatId) {
      const ok = await this.sendDirectText(markdownText);
      if (ok) provider = 'TELEGRAM_BOT_API_LIVE';
    }
    const item: TelegramSentNotification = {
      notificationId: `tg_op_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      kind: 'P0_CRITICAL_ALERT',
      text: markdownText,
      inlineButtons: [],
      provider,
      sentAt: new Date().toISOString()
    };
    this.sentLog.unshift(item);
    return item;
  }

  public async sendExecutiveDigest(metrics: {
    slot: '08:00 AM' | '07:00 PM';
    greenConfirmedCount: number;
    upsell2xCount: number;
    freightSavedUsd: number;
    prepaidRescuedUsd: number;
    novedadesUnder24hPending: number;
  }): Promise<TelegramSentNotification> {
    const text =
      `📊 *Resumen Ejecutivo DropiShield OS (${metrics.slot})*\n` +
      `• Pedidos Verdes confirmados: *${metrics.greenConfirmedCount}* (Upsells 2x: *${metrics.upsell2xCount}*)\n` +
      `• Fletes perdedores evitados hoy: *USD $${metrics.freightSavedUsd.toFixed(2)}*\n` +
      `• Ventas rescatadas por prepago: *USD $${metrics.prepaidRescuedUsd.toFixed(2)}*\n` +
      `• Novedades <24h en seguimiento: *${metrics.novedadesUnder24hPending}*`;

    let provider: TelegramSentNotification['provider'] = 'SANDBOX_SIMULATOR';
    if (this.botToken && this.ownerChatId) {
      const ok = await this.sendDirectText(text);
      if (ok) provider = 'TELEGRAM_BOT_API_LIVE';
    }

    const item: TelegramSentNotification = {
      notificationId: `tg_digest_${Date.now()}`,
      kind: 'DAILY_DIGEST_8AM_7PM',
      text,
      inlineButtons: [],
      provider,
      sentAt: new Date().toISOString()
    };
    this.sentLog.unshift(item);
    return item;
  }

  private async sendDirectText(markdownText: string): Promise<boolean> {
    if (!this.botToken || !this.ownerChatId) return false;
    try {
      const resp = await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.ownerChatId,
          text: markdownText,
          parse_mode: 'Markdown'
        })
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  private persistChatIdToEnv(chatId: string): void {
    if (!this.envFilePath || !fs.existsSync(this.envFilePath)) return;
    try {
      let raw = fs.readFileSync(this.envFilePath, 'utf8');
      if (raw.includes('TELEGRAM_OWNER_CHAT_ID=')) {
        raw = raw.replace(/TELEGRAM_OWNER_CHAT_ID=.*/g, `TELEGRAM_OWNER_CHAT_ID=${chatId}`);
      } else {
        raw += `\nTELEGRAM_OWNER_CHAT_ID=${chatId}\n`;
      }
      fs.writeFileSync(this.envFilePath, raw, 'utf8');
    } catch {
      // Ignore
    }
  }
}
