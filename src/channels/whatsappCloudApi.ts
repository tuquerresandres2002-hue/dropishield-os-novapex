import type { DropiNovedadItem, RiskEvaluationResult } from '../types/domain.js';
import type { WhatsAppQrBridge } from './whatsappQrBridge.js';

export interface WhatsAppDispatchedMessage {
  messageId: string;
  orderOrNovedadId: string;
  phoneMasked: string;
  scriptType:
    | 'GUION_1_VERDE'
    | 'GUION_1B_UPSELL_2X'
    | 'GUION_2_AMARILLO'
    | 'GUION_3_ROJO'
    | 'GUION_4_NOVEDAD_24H';
  bodyText: string;
  buttons: string[];
  provider:
    | 'WHATSAPP_QR_NORMAL_LINKED'
    | 'COMPOSIO_WHATSAPP_MCP'
    | 'WHATSAPP_CLOUD_API'
    | 'EVOLUTION_API'
    | 'SANDBOX_SIMULATOR';
  customerResponse?: string;
  deliveredToPhone?: string;
  sentAt: string;
}

/**
 * WhatsAppService (Módulo 2)
 * Prioriza:
 * 1. WhatsApp Normal vinculado por Código QR (WhatsAppQrBridge / Baileys) -> ¡Cero Meta App!
 * 2. Composio WhatsApp Toolkit
 * 3. WhatsApp Cloud API / Evolution API
 * 4. Simulador en Vivo para el Modo Demo Sandbox
 */
export class WhatsAppService {
  private readonly providerMode: string;
  private readonly composioApiKey: string;
  private phoneNumberId: string;
  private readonly accessToken: string;
  private readonly evolutionUrl: string;
  private readonly evolutionKey: string;
  private readonly evolutionInstance: string;
  private qrBridge?: WhatsAppQrBridge;
  private history: WhatsAppDispatchedMessage[] = [];

  constructor(qrBridge?: WhatsAppQrBridge) {
    this.qrBridge = qrBridge;
    this.composioApiKey = process.env.COMPOSIO_API_KEY || '';
    this.providerMode =
      process.env.WA_PROVIDER || (this.composioApiKey ? 'composio' : 'qr_bridge');
    this.phoneNumberId = process.env.WA_PHONE_NUMBER_ID || '';
    this.accessToken = process.env.WA_ACCESS_TOKEN || '';
    this.evolutionUrl = process.env.EVOLUTION_API_URL || '';
    this.evolutionKey = process.env.EVOLUTION_API_KEY || '';
    this.evolutionInstance = process.env.EVOLUTION_INSTANCE || 'dropishield';
  }

  public getHistory(): WhatsAppDispatchedMessage[] {
    return [...this.history];
  }

  public async sendOrderEvaluationScript(
    evalResult: RiskEvaluationResult,
    rawPhone?: string,
    allowDirectCustomerPhone = false,
    skipLiveSend = false
  ): Promise<WhatsAppDispatchedMessage> {
    return this.dispatchInteractive({
      orderOrNovedadId: evalResult.orderId,
      rawPhone,
      allowDirectCustomerPhone,
      skipLiveSend,
      phoneMasked: evalResult.phoneMasked,
      scriptType: evalResult.whatsappScriptId,
      bodyText: evalResult.whatsappMessagePreview,
      buttons: evalResult.whatsappButtons
    });
  }

  public async triggerGreenUpsell2x(
    evalResult: RiskEvaluationResult,
    rawPhone?: string,
    allowDirectCustomerPhone = false
  ): Promise<WhatsAppDispatchedMessage | null> {
    if (!evalResult.upsell2xOffer) return null;
    return this.dispatchInteractive({
      orderOrNovedadId: evalResult.orderId,
      rawPhone,
      allowDirectCustomerPhone,
      phoneMasked: evalResult.phoneMasked,
      scriptType: 'GUION_1B_UPSELL_2X',
      bodyText: evalResult.upsell2xOffer.messagePreview,
      buttons: ['Sí, subir a 2x', 'Mantener 1 unidad']
    });
  }

  public async sendNovedadRescueScript(
    novedad: DropiNovedadItem,
    rawPhone?: string,
    allowDirectCustomerPhone = false
  ): Promise<WhatsAppDispatchedMessage> {
    return this.dispatchInteractive({
      orderOrNovedadId: novedad.novedadId,
      rawPhone,
      allowDirectCustomerPhone,
      phoneMasked: novedad.phoneMasked,
      scriptType: 'GUION_4_NOVEDAD_24H',
      bodyText: novedad.whatsappRescueScript,
      buttons: ['Enviar ubicación / horario', 'Hablar con asesor']
    });
  }

  public recordCustomerButtonReply(
    orderOrNovedadId: string,
    buttonClicked: string
  ): WhatsAppDispatchedMessage | undefined {
    const msg = this.history.find((m) => m.orderOrNovedadId === orderOrNovedadId);
    if (msg) {
      msg.customerResponse = buttonClicked;
    }
    return msg;
  }

  private async dispatchInteractive(params: {
    orderOrNovedadId: string;
    rawPhone?: string;
    allowDirectCustomerPhone?: boolean;
    skipLiveSend?: boolean;
    phoneMasked: string;
    scriptType: WhatsAppDispatchedMessage['scriptType'];
    bodyText: string;
    buttons: string[];
  }): Promise<WhatsAppDispatchedMessage & { deliveredToPhone?: string }> {
    let usedProvider: WhatsAppDispatchedMessage['provider'] = 'SANDBOX_SIMULATOR';
    let externalId = `wamid.sandbox.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
    let deliveredToPhone: string | undefined;

    // 1. Native Normal WhatsApp QR Linked Socket (with interactive Single-Select Poll buttons!)
    if (!params.skipLiveSend && this.qrBridge && this.qrBridge.isConnected()) {
      const safeTargetPhone =
        (params.allowDirectCustomerPhone && params.rawPhone ? params.rawPhone : '') ||
        this.qrBridge.getEffectiveTestOrSelfPhone();

      if (safeTargetPhone) {
        try {
          const qrRes = await this.qrBridge.sendScriptOverQr({
            targetPhone: safeTargetPhone,
            orderOrNovedadId: params.orderOrNovedadId,
            scriptType: params.scriptType,
            bodyText: params.bodyText,
            buttons: params.buttons
          });
          if (qrRes.sent) {
            usedProvider = 'WHATSAPP_QR_NORMAL_LINKED';
            externalId = qrRes.messageId || externalId;
            deliveredToPhone = qrRes.targetDigits ? `+${qrRes.targetDigits}` : safeTargetPhone;
          }
        } catch {
          // Fall back gracefully
        }
      }
    }

    const cleanTo = (params.rawPhone || '').replace(/\D/g, '');
    const e164 = cleanTo.startsWith('09') ? `593${cleanTo.slice(1)}` : cleanTo;

    // 2. Direct Meta WhatsApp Cloud API (if configured)
    if (
      usedProvider === 'SANDBOX_SIMULATOR' &&
      this.providerMode === 'cloud_api' &&
      this.phoneNumberId &&
      this.accessToken &&
      e164.length >= 10
    ) {
      try {
        const payload = {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: e164,
          type: 'interactive',
          interactive: {
            type: 'button',
            body: { text: params.bodyText },
            action: {
              buttons: params.buttons.slice(0, 3).map((b, idx) => ({
                type: 'reply',
                reply: {
                  id: `${params.orderOrNovedadId}_BTN_${idx + 1}`,
                  title: b.slice(0, 20)
                }
              }))
            }
          }
        };

        const resp = await fetch(
          `https://graph.facebook.com/v21.0/${this.phoneNumberId}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${this.accessToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
          }
        );

        if (resp.ok) {
          const data = (await resp.json()) as { messages?: Array<{ id: string }> };
          usedProvider = 'WHATSAPP_CLOUD_API';
          externalId = data.messages?.[0]?.id || externalId;
        }
      } catch {
        usedProvider = 'SANDBOX_SIMULATOR';
      }
    } else if (
      usedProvider === 'SANDBOX_SIMULATOR' &&
      this.providerMode === 'evolution_api' &&
      this.evolutionUrl &&
      this.evolutionKey &&
      e164.length >= 10
    ) {
      // 3. Evolution API Fallback
      try {
        const textWithOptions =
          `${params.bodyText}\n\n` +
          params.buttons.map((b, i) => `[${i + 1}] ${b}`).join('  |  ');

        const resp = await fetch(
          `${this.evolutionUrl.replace(/\/$/, '')}/message/sendText/${this.evolutionInstance}`,
          {
            method: 'POST',
            headers: {
              apikey: this.evolutionKey,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ number: e164, text: textWithOptions })
          }
        );
        if (resp.ok) {
          usedProvider = 'EVOLUTION_API';
        }
      } catch {
        usedProvider = 'SANDBOX_SIMULATOR';
      }
    }

    const record: WhatsAppDispatchedMessage & { deliveredToPhone?: string } = {
      messageId: externalId,
      orderOrNovedadId: params.orderOrNovedadId,
      phoneMasked: deliveredToPhone || params.phoneMasked,
      scriptType: params.scriptType,
      bodyText: params.bodyText,
      buttons: params.buttons,
      provider: usedProvider,
      sentAt: new Date().toISOString(),
      deliveredToPhone
    };

    this.history.unshift(record);
    return record;
  }
}
