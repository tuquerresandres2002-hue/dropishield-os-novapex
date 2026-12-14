import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  DisconnectReason,
  decryptPollVote,
  fetchLatestBaileysVersion,
  getAggregateVotesInPollMessage,
  jidNormalizedUser,
  useMultiFileAuthState,
  type proto,
  type WASocket
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';

export type WaQrStatus = 'DISCONNECTED' | 'GENERATING_QR' | 'QR_READY' | 'CONNECTED';

export interface WaQrStateSnapshot {
  status: WaQrStatus;
  qrDataUrl: string | null;
  connectedPhone: string | null;
  testRecipientPhone: string;
  lastError?: string;
}

export type WaInboundAction =
  | 'CONFIRM_GREEN'
  | 'ACCEPT_UPSELL_2X'
  | 'PROVIDE_YELLOW_REF'
  | 'ACCEPT_RED_PREPAID_7PCT'
  | 'RESCUE_NOVEDAD_CONFIRMED';

export type WaInboundReplyHandler = (
  orderOrNovedadId: string,
  action: WaInboundAction,
  rawText: string
) => Promise<void>;

interface TrackedPollRecord {
  pollMsgId: string;
  jid: string;
  orderOrNovedadId: string;
  scriptType: string;
  options: string[];
  message: proto.IMessage;
}

/**
 * WhatsAppQrBridge — Conecta WhatsApp Normal (Personal o Business App de celular)
 * mediante escaneo de Código QR directo en el Dashboard, con persistencia en disco
 * y botones de selección interactivos reales (WhatsApp Native Single-Select Polls).
 */
export class WhatsAppQrBridge {
  private sock: WASocket | null = null;
  private status: WaQrStatus = 'DISCONNECTED';
  private qrDataUrl: string | null = null;
  private connectedPhone: string | null = null;
  private testRecipientPhone: string;
  private lastError?: string;
  private readonly authDir: string;
  private readonly settingsFilePath: string;
  private onInboundReply?: WaInboundReplyHandler;
  private onStateChange?: () => void;
  private onAuthPersist?: (bundle: { files: Record<string, string>; testRecipientPhone: string }) => void;
  private onAuthClear?: () => void;
  private persistDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private activeConversationByJid = new Map<
    string,
    { orderOrNovedadId: string; scriptType: string; options?: string[] }
  >();
  private sentMessageIds = new Set<string>();
  private sentPollsById = new Map<string, TrackedPollRecord>();

  constructor(rootDir: string, onInboundReply?: WaInboundReplyHandler) {
    this.authDir = path.resolve(rootDir, 'data/wa-qr-auth');
    this.settingsFilePath = path.resolve(rootDir, 'data/wa-qr-settings.json');
    this.testRecipientPhone = this.loadPersistedTestPhone();
    this.onInboundReply = onInboundReply;

    // Auto-reconnect silently if a saved QR session already exists on disk
    if (
      !process.env.VITEST &&
      fs.existsSync(path.join(this.authDir, 'creds.json'))
    ) {
      void this.startOrReconnect();
    }
  }

  private loadPersistedTestPhone(): string {
    try {
      if (fs.existsSync(this.settingsFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.settingsFilePath, 'utf8')) as {
          testRecipientPhone?: string;
        };
        if (parsed.testRecipientPhone && parsed.testRecipientPhone.trim()) {
          return parsed.testRecipientPhone.trim();
        }
      }
    } catch {
      // Ignore corrupt settings file
    }
    return (process.env.WA_TEST_RECIPIENT_PHONE || '').trim();
  }

  private savePersistedTestPhone(phone: string): void {
    if (process.env.VITEST) return;
    try {
      fs.mkdirSync(path.dirname(this.settingsFilePath), { recursive: true });
      fs.writeFileSync(
        this.settingsFilePath,
        JSON.stringify({ testRecipientPhone: phone }, null, 2),
        'utf8'
      );
    } catch {
      // Ignore write error
    }
  }

  public setInboundHandler(handler: WaInboundReplyHandler): void {
    this.onInboundReply = handler;
  }

  public setStateChangeListener(listener: () => void): void {
    this.onStateChange = listener;
  }

  public setAuthPersistenceHooks(
    onPersist: (bundle: { files: Record<string, string>; testRecipientPhone: string }) => void,
    onClear: () => void
  ): void {
    this.onAuthPersist = onPersist;
    this.onAuthClear = onClear;
  }

  public hasLocalAuth(): boolean {
    return fs.existsSync(path.join(this.authDir, 'creds.json'));
  }

  public restoreAuthFromVault(bundle: { files?: Record<string, string>; testRecipientPhone?: string } | null): boolean {
    if (!bundle || !bundle.files || !bundle.files['creds.json']) return false;
    try {
      fs.mkdirSync(this.authDir, { recursive: true });
      for (const [fname, content] of Object.entries(bundle.files)) {
        if (!fname || fname.includes('..') || fname.includes('/') || fname.includes('\\')) continue;
        fs.writeFileSync(path.join(this.authDir, fname), content, 'utf8');
      }
      if (bundle.testRecipientPhone && bundle.testRecipientPhone.trim()) {
        this.testRecipientPhone = bundle.testRecipientPhone.trim();
        this.savePersistedTestPhone(this.testRecipientPhone);
      }
      if (!process.env.VITEST) {
        void this.startOrReconnect();
      }
      return true;
    } catch {
      return false;
    }
  }

  private scheduleVaultBackup(): void {
    if (process.env.VITEST || !this.onAuthPersist) return;
    if (this.persistDebounceTimer) clearTimeout(this.persistDebounceTimer);
    this.persistDebounceTimer = setTimeout(() => {
      this.persistDebounceTimer = null;
      try {
        if (!fs.existsSync(path.join(this.authDir, 'creds.json'))) return;
        const entries = fs.readdirSync(this.authDir);
        const filesMap: Record<string, string> = {};
        let totalBytes = 0;
        // Always include creds.json first, then essential session/sync/pre-key files up to 400KB raw
        const sorted = entries.sort((a, b) => (a === 'creds.json' ? -1 : b === 'creds.json' ? 1 : a.localeCompare(b)));
        for (const fname of sorted) {
          if (!fname.endsWith('.json')) continue;
          const full = path.join(this.authDir, fname);
          const stat = fs.statSync(full);
          if (!stat.isFile() || stat.size > 120_000) continue;
          if (fname !== 'creds.json' && totalBytes + stat.size > 400_000) continue;
          filesMap[fname] = fs.readFileSync(full, 'utf8');
          totalBytes += stat.size;
        }
        if (filesMap['creds.json']) {
          this.onAuthPersist?.({
            files: filesMap,
            testRecipientPhone: this.testRecipientPhone || this.getConnectedPhoneDigits()
          });
        }
      } catch {
        // Non-fatal
      }
    }, 1500);
  }

  public setTestRecipientPhone(phone: string, persist = true): void {
    this.testRecipientPhone = phone.trim();
    if (persist) {
      this.savePersistedTestPhone(this.testRecipientPhone);
    }
  }

  public getConnectedPhoneDigits(): string {
    return (this.connectedPhone || '').replace(/\D/g, '');
  }

  public getEffectiveTestOrSelfPhone(): string {
    return this.testRecipientPhone || this.getConnectedPhoneDigits();
  }

  public getSnapshot(): WaQrStateSnapshot {
    return {
      status: this.status,
      qrDataUrl: this.qrDataUrl,
      connectedPhone: this.connectedPhone,
      testRecipientPhone: this.testRecipientPhone || this.getConnectedPhoneDigits(),
      lastError: this.lastError
    };
  }

  public isConnected(): boolean {
    return this.status === 'CONNECTED' && Boolean(this.sock);
  }

  public normalizeToJid(rawPhone: string): string | null {
    let digits = (rawPhone || '').replace(/\D/g, '');
    if (!digits) return null;
    if (digits.startsWith('09') && digits.length === 10) {
      digits = '593' + digits.slice(1);
    } else if (digits.length === 9 && digits.startsWith('9')) {
      digits = '593' + digits;
    }
    if (digits.length < 10) return null;
    return `${digits}@s.whatsapp.net`;
  }

  private async routeCustomerSelection(
    remoteJid: string,
    tracked: { orderOrNovedadId: string; scriptType: string },
    selectedText: string,
    optionIndex?: number
  ): Promise<void> {
    if (!this.onInboundReply) return;
    const normalized = selectedText.trim().toLowerCase();

    if (tracked.scriptType === 'GUION_1_VERDE') {
      if (optionIndex === 0 || /^(1|si|sí|confirmar|✅)/i.test(normalized)) {
        this.activeConversationByJid.set(remoteJid, {
          orderOrNovedadId: tracked.orderOrNovedadId,
          scriptType: 'GUION_1B_UPSELL_2X'
        });
        await this.onInboundReply(tracked.orderOrNovedadId, 'CONFIRM_GREEN', selectedText);
      } else if (optionIndex === 1 || /^(2|corregir)/i.test(normalized)) {
        await this.sendRawText(
          remoteJid,
          '📍 *Perfecto:* Escríbenos aquí tu dirección corregida y referencia para actualizar tu guía antes del despacho.'
        );
      }
      return;
    }

    if (tracked.scriptType === 'GUION_1B_UPSELL_2X') {
      if (optionIndex === 0 || /^(1|2x|si|sí|combo|subir)/i.test(normalized)) {
        this.activeConversationByJid.delete(remoteJid);
        await this.onInboundReply(tracked.orderOrNovedadId, 'ACCEPT_UPSELL_2X', selectedText);
        await this.sendRawText(
          remoteJid,
          '✅ *¡Excelente elección!* Actualizamos tu orden a *Combo 2x con descuento* aprovechando el mismo envío gratis.'
        );
      } else if (optionIndex === 1 || /^(2|mantener)/i.test(normalized)) {
        this.activeConversationByJid.delete(remoteJid);
        await this.sendRawText(
          remoteJid,
          '👍 *Listo:* Mantenemos tu pedido de 1 unidad confirmado y pasa a generación de guía.'
        );
      }
      return;
    }

    if (tracked.scriptType === 'GUION_2_AMARILLO') {
      if (optionIndex === 0 || selectedText.trim().length >= 4) {
        this.activeConversationByJid.delete(remoteJid);
        await this.onInboundReply(tracked.orderOrNovedadId, 'PROVIDE_YELLOW_REF', selectedText);
        await this.sendRawText(
          remoteJid,
          '✅ *¡Gracias!* Registramos tu confirmación y referencia. Tu paquete queda liberado para despacho.'
        );
      }
      return;
    }

    if (tracked.scriptType === 'GUION_3_ROJO') {
      if (optionIndex === 0 || /^(1|si|sí|descuento|quiero|pago|transferencia)/i.test(normalized)) {
        this.activeConversationByJid.delete(remoteJid);
        await this.onInboundReply(tracked.orderOrNovedadId, 'ACCEPT_RED_PREPAID_7PCT', selectedText);
        await this.sendRawText(
          remoteJid,
          '🎉 *¡Beneficio del 7% activado!* Envíanos tu comprobante por aquí; validaremos tu transferencia en minutos para liberar tu guía prioritaria sin cobro en puerta.'
        );
      }
      return;
    }

    if (tracked.scriptType === 'GUION_4_NOVEDAD_24H') {
      this.activeConversationByJid.delete(remoteJid);
      await this.onInboundReply(tracked.orderOrNovedadId, 'RESCUE_NOVEDAD_CONFIRMED', selectedText);
      await this.sendRawText(
        remoteJid,
        '🚚 *¡Coordinación registrada!* Ya notificamos a la transportadora para reprogramar la entrega de tu paquete sin devolverlo a bodega.'
      );
    }
  }

  public async startOrReconnect(): Promise<WaQrStateSnapshot> {
    if (process.env.VITEST) {
      return this.getSnapshot();
    }
    if (this.status === 'CONNECTED' || this.status === 'GENERATING_QR') {
      return this.getSnapshot();
    }

    this.status = 'GENERATING_QR';
    this.lastError = undefined;

    try {
      fs.mkdirSync(this.authDir, { recursive: true });
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      let version: [number, number, number] = [2, 3000, 1017531287];
      try {
        const latest = await fetchLatestBaileysVersion();
        if (latest?.version) version = latest.version;
      } catch {
        // Use fallback WA Web version
      }

      const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }) as any,
        printQRInTerminal: false,
        browser: ['DropiShield OS (NOVAPEX Parfums)', 'Chrome', '1.0.0'],
        syncFullHistory: false,
        markOnlineOnConnect: false,
        getMessage: async (key) => {
          if (key.id && this.sentPollsById.has(key.id)) {
            return this.sentPollsById.get(key.id)!.message;
          }
          return undefined;
        }
      });

      this.sock = sock;
      sock.ev.on('creds.update', async () => {
        await saveCreds();
        this.scheduleVaultBackup();
      });

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.qrDataUrl = await QRCode.toDataURL(qr, {
            margin: 2,
            width: 280
          });
          this.status = 'QR_READY';
          this.onStateChange?.();
        }

        if (connection === 'open') {
          this.status = 'CONNECTED';
          this.qrDataUrl = null;
          const rawId = sock.user?.id || '';
          const phonePart = rawId.split(':')[0].split('@')[0];
          this.connectedPhone = phonePart ? `+${phonePart}` : 'Vinculado';
          this.scheduleVaultBackup();
          this.onStateChange?.();
        }

        if (connection === 'close') {
          const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;
          const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
          this.sock = null;
          this.qrDataUrl = null;

          if (shouldReconnect) {
            this.status = 'DISCONNECTED';
            setTimeout(() => {
              void this.startOrReconnect();
            }, 2500);
          } else {
            this.status = 'DISCONNECTED';
            this.connectedPhone = null;
            this.clearAuthFolder();
          }
        }
      });

      // Handle Native WhatsApp Poll Button Selections (1-tap radio buttons in normal WhatsApp!)
      sock.ev.on('messages.update', async (updates) => {
        const meJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
        for (const { key, update } of updates) {
          if (!update.pollUpdates || !key.id) continue;
          const trackedPoll = this.sentPollsById.get(key.id);
          if (!trackedPoll) continue;

          const votes = getAggregateVotesInPollMessage(
            {
              message: trackedPoll.message,
              pollUpdates: update.pollUpdates
            },
            meJid
          );
          const chosen = votes.find((v) => v.voters && v.voters.length > 0);
          if (chosen && chosen.name) {
            const idx = trackedPoll.options.findIndex((o) => o === chosen.name);
            this.sentPollsById.delete(key.id);
            await this.routeCustomerSelection(
              trackedPoll.jid,
              {
                orderOrNovedadId: trackedPoll.orderOrNovedadId,
                scriptType: trackedPoll.scriptType
              },
              chosen.name,
              idx >= 0 ? idx : undefined
            );
          }
        }
      });

      sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        const meJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';

        for (const msg of messages) {
          const msgId = msg.key.id || '';
          if (this.sentMessageIds.has(msgId)) continue;

          // A) Check if incoming upsert is a Native Poll Vote tap (`pollUpdateMessage`)
          const pollUpd = msg.message?.pollUpdateMessage;
          const creationId = pollUpd?.pollCreationMessageKey?.id;
          if (pollUpd?.vote && creationId && this.sentPollsById.has(creationId)) {
            const trackedPoll = this.sentPollsById.get(creationId)!;
            try {
              const pollEncKey = trackedPoll.message?.messageContextInfo?.messageSecret;
              if (pollEncKey) {
                const voterJid = msg.key.fromMe
                  ? meJid
                  : jidNormalizedUser(msg.key.participant || msg.key.remoteJid || '');
                const voteDecoded = decryptPollVote(pollUpd.vote, {
                  pollCreatorJid: meJid,
                  pollMsgId: creationId,
                  pollEncKey,
                  voterJid
                });
                const votes = getAggregateVotesInPollMessage(
                  {
                    message: trackedPoll.message,
                    pollUpdates: [{ pollUpdateMessageKey: msg.key, vote: voteDecoded }]
                  },
                  meJid
                );
                const chosen = votes.find((v) => v.voters && v.voters.length > 0);
                if (chosen && chosen.name) {
                  const idx = trackedPoll.options.findIndex((o) => o === chosen.name);
                  this.sentPollsById.delete(creationId);
                  await this.routeCustomerSelection(
                    trackedPoll.jid,
                    {
                      orderOrNovedadId: trackedPoll.orderOrNovedadId,
                      scriptType: trackedPoll.scriptType
                    },
                    chosen.name,
                    idx >= 0 ? idx : undefined
                  );
                  continue;
                }
              }
            } catch {
              // Fall through if already handled by messages.update
            }
          }

          // B) Plain text reply fallback (`1`, `2`, `Sí`, address reference, etc.)
          const remoteJid = msg.key.remoteJid || '';
          if (!remoteJid.endsWith('@s.whatsapp.net')) continue;

          const text = (
            msg.message?.conversation ||
            msg.message?.extendedTextMessage?.text ||
            ''
          ).trim();
          if (!text) continue;

          const tracked = this.activeConversationByJid.get(remoteJid);
          if (!tracked) continue;

          if (msg.key.fromMe && text.length > 45) continue;

          await this.routeCustomerSelection(remoteJid, tracked, text);
        }
      });
    } catch (err) {
      this.status = 'DISCONNECTED';
      this.lastError = err instanceof Error ? err.message : 'Error iniciando motor QR';
    }

    return this.getSnapshot();
  }

  public async sendScriptOverQr(params: {
    targetPhone: string;
    orderOrNovedadId: string;
    scriptType: string;
    bodyText: string;
    buttons: string[];
  }): Promise<{ sent: boolean; messageId?: string; targetJid?: string; targetDigits?: string }> {
    if (!this.isConnected() || !this.sock) {
      return { sent: false };
    }
    const jid = this.normalizeToJid(params.targetPhone);
    if (!jid) return { sent: false };
    const targetDigits = jid.split('@')[0];

    // 1. Send clean message body
    const fallbackHint =
      params.buttons.length > 0
        ? '\n\n_Selecciona un botón en la tarjeta de abajo (o responde 1 / 2):_'
        : '';
    const fullText = `✨ *NOVAPEX Parfums*\n\n${params.bodyText}${fallbackHint}`;
    const sentMsg = await this.sock.sendMessage(jid, { text: fullText });
    const msgId = sentMsg?.key?.id || `qr_${Date.now()}`;
    this.sentMessageIds.add(msgId);

    // 2. Send REAL Interactive Single-Select Buttons via WhatsApp Native Poll (100% supported on normal WhatsApp!)
    if (params.buttons.length >= 2) {
      try {
        const cleanOptions = params.buttons.map((b, i) => `${i + 1}. ${b}`);
        const pollSent = await this.sock.sendMessage(jid, {
          poll: {
            name: '👇 Toca aquí tu opción:',
            values: cleanOptions,
            selectableCount: 1
          }
        });
        const pollId = pollSent?.key?.id;
        if (pollId && pollSent?.message) {
          this.sentMessageIds.add(pollId);
          this.sentPollsById.set(pollId, {
            pollMsgId: pollId,
            jid,
            orderOrNovedadId: params.orderOrNovedadId,
            scriptType: params.scriptType,
            options: cleanOptions,
            message: pollSent.message
          });
        }
      } catch {
        // Fallback if poll creation fails on old client
      }
    }

    this.activeConversationByJid.set(jid, {
      orderOrNovedadId: params.orderOrNovedadId,
      scriptType: params.scriptType,
      options: params.buttons
    });

    return { sent: true, messageId: msgId, targetJid: jid, targetDigits };
  }

  public async disconnectAndLogout(): Promise<void> {
    try {
      if (this.sock) {
        await this.sock.logout();
      }
    } catch {
      // Ignore logout error
    } finally {
      this.sock = null;
      this.status = 'DISCONNECTED';
      this.qrDataUrl = null;
      this.connectedPhone = null;
      this.clearAuthFolder();
      this.onAuthClear?.();
    }
  }

  private async sendRawText(jid: string, text: string): Promise<void> {
    if (!this.sock) return;
    try {
      const sent = await this.sock.sendMessage(jid, { text });
      if (sent?.key?.id) {
        this.sentMessageIds.add(sent.key.id);
      }
    } catch {
      // Ignore
    }
  }

  private clearAuthFolder(): void {
    try {
      if (fs.existsSync(this.authDir)) {
        fs.rmSync(this.authDir, { recursive: true, force: true });
      }
    } catch {
      // Ignore
    }
  }
}
