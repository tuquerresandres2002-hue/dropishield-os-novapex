import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';
import cors from 'cors';
import QRCode from 'qrcode';
import type {
  CatalogProductItem,
  CountriesRegistry,
  CountryConfig,
  DropiNovedadItem,
  IncomingOrderPayload,
  P0AlertItem,
  RiskEvaluationResult
} from '../types/domain.js';
import { DropiOfficialMcpQueue } from '../mcp/dropiMcpQueue.js';
import { ComposioBridge, type MetaAdSetState } from '../mcp/composioBridge.js';
import { Agent1RiskScorer } from '../agents/agent1RiskScorer.js';
import { Agent2NovedadesRadar, type RawNovedadRecord } from '../agents/agent2NovedadesRadar.js';
import { Agent3AdShield, type CityWeeklyStat } from '../agents/agent3AdShield.js';
import { Agent4UnitEconomics } from '../agents/agent4UnitEconomics.js';
import { Agent5SupplierRouter } from '../agents/agent5SupplierRouter.js';
import { WhatsAppService } from '../channels/whatsappCloudApi.js';
import { WhatsAppQrBridge } from '../channels/whatsappQrBridge.js';
import { TelegramP0Bot } from '../channels/telegramP0Bot.js';
import { HITLAuthorizationError, signHitlToken, verifyHitlToken } from '../utils/hitlCrypto.js';
import { ShopifySessionVault } from '../utils/shopifySessionVault.js';
import type { PersistedOAuthSession } from '../mcp/dropiMcpQueue.js';

interface SandboxDatasetFile {
  metadata: Record<string, unknown>;
  baselineAuditSummary: {
    totalOrdersAudited: number;
    grossRevenueBookedUsd: number;
    traditionalOperation: Record<string, number>;
    withDropiShieldOs: {
      savedEvitableFreightUsd: number;
      rescuedPrepaidRevenueUsd: number;
      adSpendProtectedByP0Usd: number;
      netProfitLiftUsd: number;
      netProfitLiftPct: number;
      dailySupervisionMinutes: number;
      effectiveDeliveryRateOnDispatchedPct: number;
    };
  };
  catalog: CatalogProductItem[];
  activeAdSets: MetaAdSetState[];
  cityPerformance7d: CityWeeklyStat[];
  sampleOrders: IncomingOrderPayload[];
  novedadesRaw: RawNovedadRecord[];
}

export interface DropiShieldRuntime {
  app: Express;
  dropiQueue: DropiOfficialMcpQueue;
  composioBridge: ComposioBridge;
  resetSandboxState: () => Promise<void>;
}

export async function createDropiShieldApp(options?: {
  projectRoot?: string;
  countriesRegistry?: CountriesRegistry;
  sandboxDataset?: SandboxDatasetFile;
}): Promise<DropiShieldRuntime> {
  const rootDir = options?.projectRoot || process.cwd();

  const countriesRegistry: CountriesRegistry =
    options?.countriesRegistry ||
    (JSON.parse(
      fs.readFileSync(path.resolve(rootDir, 'config/countries.json'), 'utf8')
    ) as CountriesRegistry);

  const rawDataset: SandboxDatasetFile =
    options?.sandboxDataset ||
    (JSON.parse(
      fs.readFileSync(path.resolve(rootDir, 'data/sandbox-dataset.json'), 'utf8')
    ) as SandboxDatasetFile);

  let activeCountryCode = (
    process.env.DROPI_COUNTRY_CODE ||
    countriesRegistry.defaultCountry ||
    'EC'
  ).toUpperCase();

  const getActiveCountry = (): CountryConfig =>
    countriesRegistry.countries[activeCountryCode] ||
    countriesRegistry.countries[countriesRegistry.defaultCountry];

  const dropiQueue = new DropiOfficialMcpQueue({
    countriesRegistry,
    catalogItems: structuredClone(rawDataset.catalog),
    cacheFilePath: path.resolve(rootDir, 'data/freight-cache.json'),
    oauthSessionFilePath: path.resolve(rootDir, 'data/oauth-session.json')
  });

  const sessionVault = new ShopifySessionVault();
  const whatsappQrBridge = new WhatsAppQrBridge(rootDir);

  if (sessionVault.isEnabled()) {
    dropiQueue.setOAuthSessionPersistListener((session) => {
      void sessionVault.saveEncryptedJson('dropi_oauth_session', session);
    });
    whatsappQrBridge.setAuthPersistenceHooks(
      (bundle) => {
        void sessionVault.saveEncryptedJson('wa_qr_auth_bundle', bundle);
      },
      () => {
        void sessionVault.deleteKey('wa_qr_auth_bundle');
      }
    );

    // Auto-restore Dropi OAuth & WhatsApp QR sessions from encrypted Shopify Vault after Render restarts
    if (!dropiQueue.hasLiveToken()) {
      const savedOAuth = await sessionVault.loadEncryptedJson<PersistedOAuthSession>('dropi_oauth_session');
      if (savedOAuth?.accessToken) {
        dropiQueue.restoreExternalOAuthSession(savedOAuth);
      }
    }
    if (!whatsappQrBridge.hasLocalAuth()) {
      const savedWa = await sessionVault.loadEncryptedJson<{
        files?: Record<string, string>;
        testRecipientPhone?: string;
      }>('wa_qr_auth_bundle');
      if (savedWa?.files?.['creds.json']) {
        whatsappQrBridge.restoreAuthFromVault(savedWa);
      }
    }
  }
  let composioBridge = new ComposioBridge(structuredClone(rawDataset.activeAdSets));
  let whatsappService = new WhatsAppService(whatsappQrBridge);
  let telegramBot = new TelegramP0Bot();

  const agent1 = new Agent1RiskScorer(dropiQueue);
  const agent2 = new Agent2NovedadesRadar();
  const agent3 = new Agent3AdShield();
  const agent4 = new Agent4UnitEconomics(dropiQueue);
  const agent5 = new Agent5SupplierRouter();

  // Live Operational State
  let evaluatedOrders: RiskEvaluationResult[] = [];
  const orderPhoneBook = new Map<string, string>();
  let novedadesQueue: DropiNovedadItem[] = [];
  let p0Alerts: P0AlertItem[] = [];
  let sessionSavedFreightUsd = 0;
  let sessionRescuedPrepaidUsd = 0;
  let sessionProtectedAdSpendUsd = 0;
  let sessionUpsell2xRevenueUsd = 0;

  // Real-Time Server-Sent Events (SSE) Live Push Subscribers
  const sseClients = new Set<Response>();
  let liveEventSeq = 1;
  let lastLiveEventLabel = 'Sistema listo en tiempo real';

  const broadcastLiveUpdate = (reason: string) => {
    liveEventSeq += 1;
    lastLiveEventLabel = reason;
    const payload = JSON.stringify({
      seq: liveEventSeq,
      reason,
      timestamp: new Date().toISOString()
    });
    for (const client of sseClients) {
      try {
        client.write(`event: state_updated\ndata: ${payload}\n\n`);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  whatsappQrBridge.setStateChangeListener(() => {
    broadcastLiveUpdate('Estado de conexión WhatsApp QR actualizado');
  });

  const initializeSeedState = async (): Promise<void> => {
    dropiQueue.setCatalogItems(structuredClone(rawDataset.catalog));
    composioBridge = new ComposioBridge(structuredClone(rawDataset.activeAdSets));
    whatsappService = new WhatsAppService(whatsappQrBridge);
    if (telegramBot) {
      telegramBot.stopLivePolling();
    }
    telegramBot = new TelegramP0Bot(undefined, undefined, path.resolve(rootDir, '.env'));

    evaluatedOrders = [];
    sessionSavedFreightUsd = 0;
    sessionRescuedPrepaidUsd = 0;
    sessionProtectedAdSpendUsd = 0;
    sessionUpsell2xRevenueUsd = 0;
    agent5.reset();

    const isLiveProductionClean =
      process.env.SANDBOX_MODE === 'false' && !process.env.VITEST;

    if (isLiveProductionClean) {
      // Live production mode: start clean with ZERO fake demo orders, novedades, or boot-spam alerts.
      // Real orders arrive directly from Shopify webhook (/api/webhooks/shopify/orders-create).
      novedadesQueue = [];
      p0Alerts = [];
    } else {
      const seedProbs = [0.86, 0.62, 0.28, 0.84];
      for (let i = 0; i < rawDataset.sampleOrders.length; i++) {
        const ord = rawDataset.sampleOrders[i];
        const evalRes = await agent1.evaluateOrder(ord, getActiveCountry(), {
          overrideProbability: seedProbs[i]
        });
        evaluatedOrders.push(evalRes);
        await whatsappService.sendOrderEvaluationScript(evalRes, undefined, false, true);
        if (evalRes.semaphore === 'ROJO') {
          sessionSavedFreightUsd = Number(
            (sessionSavedFreightUsd + evalRes.totalReturnFreight).toFixed(2)
          );
        }
      }

      novedadesQueue = agent2.buildPrioritizedQueue(structuredClone(rawDataset.novedadesRaw));

      const catalogNow = await dropiQueue.getCatalogProducts();
      p0Alerts = agent3.scanLogisticsToAdsRisks(
        catalogNow,
        composioBridge.listAdSets(),
        rawDataset.cityPerformance7d
      );

      const freshNov = novedadesQueue.find((n) => n.hoursElapsed <= 2 && n.orderTotalUsd >= 50);
      if (freshNov) {
        const alertId = `P0-NOV-${freshNov.novedadId}`;
        p0Alerts.unshift({
          alertId,
          type: 'NOVEDAD_FRESCA_ALTO_TICKET',
          title: `📦 Novedad Fresca (${freshNov.hoursElapsed}h) Alto Ticket: ${freshNov.shopifyOrderNumber}`,
          description: `${freshNov.courier} reportó "${freshNov.novedadReason}" en ${freshNov.city} (${freshNov.productTitle} — $${freshNov.orderTotalUsd.toFixed(2)}).`,
          moneyImpactUsd: freshNov.moneyAtRiskUsd,
          targetEntityId: freshNov.novedadId,
          suggestedActionLabel: 'Enviar rescate WhatsApp',
          secondaryActionLabel: 'Posponer 1h',
          hitlToken: signHitlToken({
            alertId,
            action: 'RESCUE_NOVEDAD_WHATSAPP',
            targetEntityId: freshNov.novedadId
          }),
          status: 'PENDING_HITL',
          createdAt: new Date().toISOString()
        });
      }

      for (const alert of p0Alerts.slice(0, 3)) {
        await telegramBot.sendP0Alert(alert);
      }
    }

    telegramBot.startLivePolling({
      onOwnerRegistered: async () => {
        for (const pending of p0Alerts.filter((a) => a.status === 'PENDING_HITL').slice(0, 3)) {
          await telegramBot.sendP0Alert(pending);
        }
        broadcastLiveUpdate('Celular del dueño vinculado en Telegram');
      },
      onInlineApprove: async (alertId: string) => {
        const alert = p0Alerts.find((a) => a.alertId === alertId);
        if (!alert) return 'Alerta no encontrada';
        if (
          alert.status === 'APPROVED_EXECUTED' &&
          alert.type !== 'NOVEDAD_FRESCA_ALTO_TICKET'
        ) {
          return 'Esta alerta ya fue ejecutada.';
        }
        const resLog = await executeApprovedAlert(alert, alert.hitlToken);
        broadcastLiveUpdate(`Acción P0 aprobada desde Telegram (${alertId})`);
        return resLog;
      },
      onInlineDismiss: async (alertId: string) => {
        const alert = p0Alerts.find((a) => a.alertId === alertId);
        if (alert) alert.status = 'DISMISSED';
        broadcastLiveUpdate(`Alerta ${alertId} pospuesta desde Telegram`);
        return `Alerta ${alertId} pospuesta por el dueño.`;
      }
    });
  };

  const executeApprovedAlert = async (alert: P0AlertItem, providedToken: string): Promise<string> => {
    verifyHitlToken(providedToken, alert.targetEntityId);
    let executionLog = '';

    if (alert.type === 'STOCK_CRITICO_PAUTA_ACTIVA') {
      const receipt = await composioBridge.pauseMetaAdSet(alert.targetEntityId, providedToken);
      executionLog = receipt.details;
      sessionProtectedAdSpendUsd = Number(
        (sessionProtectedAdSpendUsd + alert.moneyImpactUsd).toFixed(2)
      );
    } else if (alert.type === 'CIUDAD_TOXICA_DETECTADA') {
      const [city, adSetId] = alert.targetEntityId.split(':');
      const receipt = await composioBridge.excludeCityInMetaAds(
        city,
        adSetId || 'ALL_ACTIVE',
        providedToken
      );
      executionLog = receipt.details;
      sessionProtectedAdSpendUsd = Number(
        (sessionProtectedAdSpendUsd + alert.moneyImpactUsd).toFixed(2)
      );
    } else if (alert.type === 'PIVOTE_PREPAGO_ACEPTADO') {
      const order = evaluatedOrders.find((o) => o.orderId === alert.targetEntityId);
      if (order) {
        order.guideStatus = 'DISPATCHED';
        order.guideNumber =
          order.guideNumber ||
          `GUIA-${order.selectedCourier.slice(0, 4).toUpperCase()}-${order.shopifyOrderNumber.replace(/\D/g, '') || '00'}-${Date.now().toString().slice(-4)}`;
        order.guideDispatchedAt = new Date().toISOString();
        order.guideCollectionAmountUsd = 0;
        order.dropiOrdersPanelUrl = `${getActiveCountry().dropiDomain}/dashboard/orders`;
        order.decisionSummary = `PREPAGO VALIDADO ($${alert.moneyImpactUsd.toFixed(2)}): Guía ${order.guideNumber} generada SIN recaudo Contra Entrega.`;
      }
      sessionRescuedPrepaidUsd = Number(
        (sessionRescuedPrepaidUsd + alert.moneyImpactUsd).toFixed(2)
      );
      executionLog = `Pago anticipado validado y guía ${order?.guideNumber || ''} generada sin recaudo COD para orden ${alert.targetEntityId}.`;
    } else if (alert.type === 'NOVEDAD_FRESCA_ALTO_TICKET') {
      const nov = novedadesQueue.find((n) => n.novedadId === alert.targetEntityId);
      if (nov) {
        nov.status = 'WHATSAPP_ENVIADO';
        const waMsg = await whatsappService.sendNovedadRescueScript(nov);
        if (waMsg.provider === 'WHATSAPP_QR_NORMAL_LINKED') {
          executionLog = `Mensaje real de rescate + botones interactivos enviado por WhatsApp a ${waMsg.deliveredToPhone || 'tu celular vinculado'} para ${nov.shopifyOrderNumber} (${nov.novedadId}).`;
        } else {
          executionLog = `WhatsApp QR no está conectado en este instante; rescate registrado en el panel para ${nov.shopifyOrderNumber}.`;
        }
      } else {
        executionLog = `Novedad ${alert.targetEntityId} no encontrada.`;
      }
    } else if (alert.type === 'NUEVO_PEDIDO_STOREFRONT') {
      const order = evaluatedOrders.find((o) => o.orderId === alert.targetEntityId);
      if (order) {
        const storedPhone = orderPhoneBook.get(order.orderId);
        const waMsg = await whatsappService.sendOrderEvaluationScript(
          order,
          storedPhone || undefined,
          Boolean(storedPhone),
          false
        );
        if (waMsg.provider === 'WHATSAPP_QR_NORMAL_LINKED') {
          executionLog = `WhatsApp real de confirmación + botones enviado a ${waMsg.deliveredToPhone || order.phoneMasked} para ${order.shopifyOrderNumber}.`;
        } else {
          executionLog = `WhatsApp QR no está vinculado en Render en este momento. Escanea el QR en el Dashboard para enviar a ${order.shopifyOrderNumber}.`;
        }
      } else {
        executionLog = `Orden ${alert.targetEntityId} no encontrada en memoria activa.`;
      }
    } else {
      executionLog = `Orden ${alert.targetEntityId} mantenida en bloqueo preventivo COD.`;
    }

    alert.status = 'APPROVED_EXECUTED';
    alert.executedAt = new Date().toISOString();
    alert.executionLog = executionLog;
    return executionLog;
  };

  await initializeSeedState();

  const app = express();
  app.set('trust proxy', 1);
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // 1. Health, Real-Time SSE Stream & Mobile App QR Discovery
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'DropiShield OS — Multi-Agent COD Copilot',
      country: activeCountryCode,
      liveClients: sseClients.size,
      lastEvent: lastLiveEventLabel,
      telemetry: dropiQueue.getTelemetry()
    });
  });

  app.get('/api/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(
      `event: connected\ndata: ${JSON.stringify({
        seq: liveEventSeq,
        reason: lastLiveEventLabel,
        timestamp: new Date().toISOString()
      })}\n\n`
    );

    sseClients.add(res);
    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  app.get('/api/mobile-access', async (req: Request, res: Response) => {
    const port = Number(process.env.PORT || 3000);
    const nets = os.networkInterfaces();
    const lanIps: string[] = [];

    for (const [ifaceName, addrs] of Object.entries(nets)) {
      if (/vethernet|wsl|docker|vmware|virtualbox|loopback/i.test(ifaceName)) continue;
      for (const addr of addrs || []) {
        if (addr.family === 'IPv4' && !addr.internal) {
          lanIps.push(addr.address);
        }
      }
    }

    const preferredIp =
      lanIps.find((ip) => ip.startsWith('192.168.')) ||
      lanIps.find((ip) => ip.startsWith('10.')) ||
      lanIps[0];

    const hostHeader = req.get('host') || `localhost:${port}`;
    const isCloud = !/localhost|127\.0\.0\.1/i.test(hostHeader);
    const mobileUrl = isCloud
      ? `${req.protocol}://${hostHeader}`
      : preferredIp
        ? `http://${preferredIp}:${port}`
        : `http://localhost:${port}`;

    const qrDataUrl = await QRCode.toDataURL(mobileUrl, { margin: 2, width: 240 });
    res.json({
      ok: true,
      mobileUrl,
      lanIps,
      isCloud,
      qrDataUrl
    });
  });

  // 2. Complete Dashboard Snapshot
  app.get('/api/state', async (_req: Request, res: Response) => {
    const catalog = await dropiQueue.getCatalogProducts();
    const isLiveProductionClean =
      process.env.SANDBOX_MODE === 'false' && !process.env.VITEST;
    const zeroAudit = {
      totalOrdersAudited: evaluatedOrders.length,
      grossRevenueBookedUsd: Number(
        evaluatedOrders.reduce((acc, o) => acc + o.salePriceTotal, 0).toFixed(2)
      ),
      traditionalOperation: {
        deliveredOrders: 0,
        returnedOrders: 0,
        effectiveDeliveryRatePct: 0,
        lostRoundtripFreightUsd: 0,
        wastedAdSpendOnStockoutsAndToxicCitiesUsd: 0,
        netProfitRealInBankUsd: 0,
        dailySupervisionMinutes: 0,
        externalSaasMonthlyCostUsd: 0
      },
      withDropiShieldOs: {
        greenAutoConfirmedOrders: evaluatedOrders.filter((o) => o.semaphore === 'VERDE').length,
        upsell2xConversions: evaluatedOrders.filter((o) => o.quantity >= 2).length,
        yellowValidatedAndDeliveredOrders: evaluatedOrders.filter((o) => o.semaphore === 'AMARILLO').length,
        redBlockedCodOrders: evaluatedOrders.filter((o) => o.semaphore === 'ROJO').length,
        redPivotedToPrepaid7PctOrders: p0Alerts.filter((a) => a.type === 'PIVOTE_PREPAGO_ACEPTADO').length,
        novedadesRescuedUnder24hOrders: novedadesQueue.filter((n) => n.status === 'REPROGRAMADO').length,
        effectiveDeliveryRateOnDispatchedPct: 0,
        savedEvitableFreightUsd: Number(sessionSavedFreightUsd.toFixed(2)),
        rescuedPrepaidRevenueUsd: Number(
          (sessionRescuedPrepaidUsd + sessionUpsell2xRevenueUsd).toFixed(2)
        ),
        adSpendProtectedByP0Usd: Number(sessionProtectedAdSpendUsd.toFixed(2)),
        netProfitRealInBankUsd: 0,
        netProfitLiftUsd: Number(
          (sessionSavedFreightUsd + sessionRescuedPrepaidUsd + sessionUpsell2xRevenueUsd + sessionProtectedAdSpendUsd).toFixed(2)
        ),
        netProfitLiftPct: 0,
        dailySupervisionMinutes: 0,
        externalSaasMonthlyCostUsd: 0
      }
    };
    const audit = isLiveProductionClean ? zeroAudit : rawDataset.baselineAuditSummary;
    res.json({
      metadata: rawDataset.metadata,
      sandboxMode: dropiQueue.isSandbox(),
      activeCountry: getActiveCountry(),
      availableCountries: Object.values(countriesRegistry.countries).map((c) => ({
        code: c.code,
        name: c.name,
        flag: c.flag,
        currency: c.currency,
        prepaidMethods: c.prepaidMethods
      })),
      kpis: {
        savedFreightUsd: isLiveProductionClean
          ? Number(sessionSavedFreightUsd.toFixed(2))
          : Number((audit.withDropiShieldOs.savedEvitableFreightUsd + sessionSavedFreightUsd).toFixed(2)),
        rescuedPrepaidUsd: isLiveProductionClean
          ? Number((sessionRescuedPrepaidUsd + sessionUpsell2xRevenueUsd).toFixed(2))
          : Number(
              (
                audit.withDropiShieldOs.rescuedPrepaidRevenueUsd +
                sessionRescuedPrepaidUsd +
                sessionUpsell2xRevenueUsd
              ).toFixed(2)
            ),
        protectedAdSpendUsd: isLiveProductionClean
          ? Number(sessionProtectedAdSpendUsd.toFixed(2))
          : Number((audit.withDropiShieldOs.adSpendProtectedByP0Usd + sessionProtectedAdSpendUsd).toFixed(2)),
        novedadesUnder24hCount: novedadesQueue.filter(
          (n) => n.isUnder24h && n.status === 'PENDIENTE_RESCATE'
        ).length,
        novedadesMoneyAtRiskUsd: Number(
          novedadesQueue
            .filter((n) => n.status === 'PENDIENTE_RESCATE')
            .reduce((acc, n) => acc + n.moneyAtRiskUsd, 0)
            .toFixed(2)
        ),
        pendingP0Count: p0Alerts.filter((a) => a.status === 'PENDING_HITL').length,
        dailySupervisionMinutes: audit.withDropiShieldOs.dailySupervisionMinutes,
        netProfitLiftPct: audit.withDropiShieldOs.netProfitLiftPct
      },
      baselineAuditSummary: audit,
      orders: evaluatedOrders,
      novedades: novedadesQueue,
      p0Alerts,
      adSets: composioBridge.listAdSets(),
      composioReceipts: composioBridge.getExecutionHistory(),
      catalog,
      mirrorSuppliers: agent5.buildMirrorCatalogCandidates(
        catalog,
        composioBridge.listAdSets(),
        getActiveCountry()
      ),
      geoRoutingOpportunities: agent5.scanGeoRoutingOpportunities(
        evaluatedOrders,
        catalog,
        composioBridge.listAdSets(),
        getActiveCountry()
      ),
      cityPerformance7d: isLiveProductionClean ? [] : rawDataset.cityPerformance7d,
      whatsappFeed: whatsappService.getHistory().slice(0, 25),
      whatsappQr: whatsappQrBridge.getSnapshot(),
      telegramFeed: telegramBot.getSentLog().slice(0, 20),
      telegramStatus: telegramBot.getStatus(),
      mcpTelemetry: dropiQueue.getTelemetry()
    });
  });

  // 3. Switch Country (11 Dropi Countries) or Sandbox/Live OAuth Mode
  app.post('/api/config/mode', (req: Request, res: Response) => {
    const { sandboxMode, countryCode, oauthAccessToken } = req.body as {
      sandboxMode?: boolean;
      countryCode?: string;
      oauthAccessToken?: string;
    };

    if (countryCode && countriesRegistry.countries[countryCode.toUpperCase()]) {
      activeCountryCode = countryCode.toUpperCase();
    }
    if (typeof sandboxMode === 'boolean' || oauthAccessToken) {
      dropiQueue.setMode(sandboxMode ?? dropiQueue.isSandbox(), oauthAccessToken);
    }

    broadcastLiveUpdate(`Configuración actualizada (${activeCountryCode})`);
    res.json({
      ok: true,
      sandboxMode: dropiQueue.isSandbox(),
      activeCountry: getActiveCountry(),
      mcpTelemetry: dropiQueue.getTelemetry()
    });
  });

  // 4. Official Dropi OAuth 2.1 Authorization Flow (Dynamic Client Registration RFC 7591 + PKCE)
  app.get('/api/oauth/dropi/start', async (req: Request, res: Response) => {
    try {
      const publicUrl =
        process.env.APP_PUBLIC_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
      const redirectUri = `${publicUrl}/api/oauth/dropi/callback`;
      const oauthData = await dropiQueue.startLiveOfficialOAuthFlow(
        redirectUri,
        activeCountryCode
      );
      res.json({
        ok: true,
        oauthDomain: 'https://mcp.dropi.co/login/authorize',
        mcpResource: 'https://mcp.dropi.co/mcp',
        ...oauthData
      });
    } catch {
      const publicUrl =
        process.env.APP_PUBLIC_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
      const redirectUri = `${publicUrl}/api/oauth/dropi/callback`;
      const fallback = dropiQueue.buildOfficialOAuthUrl(redirectUri, activeCountryCode);
      res.json({
        ok: true,
        oauthDomain: 'https://mcp.dropi.co/login/authorize',
        mcpResource: 'https://mcp.dropi.co/mcp',
        ...fallback
      });
    }
  });

  app.get('/api/oauth/dropi/callback', async (req: Request, res: Response) => {
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    if (!code || !state) {
      res.redirect('/?oauth=missing_code');
      return;
    }

    const result = await dropiQueue.completeLiveOfficialOAuthCallback(code, state);
    if (result.ok) {
      res.redirect('/?oauth=connected');
      return;
    }

    res.type('html').send(`<!doctype html>
<html lang="es"><head><meta charset="utf-8"/><title>Dropi MCP OAuth</title></head>
<body style="font-family:system-ui,sans-serif;padding:2rem;max-width:560px;margin:0 auto;">
  <h2>Aviso en Vinculación Dropi MCP</h2>
  <p>${result.error || 'No se pudo completar el intercambio OAuth.'}</p>
  <p><a href="/">Volver al Tablero de DropiShield OS</a></p>
</body></html>`);
  });

  // 5. Evaluate New Order (Direct UI Simulator + Shopify Webhook / n8n)
  const handleOrderEvaluation = async (req: Request, res: Response) => {
    try {
      const body = req.body as Partial<IncomingOrderPayload> & {
        overrideProbability?: number;
        overrideOutboundFreight?: number;
        overrideTotalReturnFreight?: number;
        // Native Shopify orders/create webhook fields
        id?: number | string;
        name?: string;
        phone?: string;
        total_price?: string | number;
        gateway?: string;
        payment_gateway_names?: string[];
        shipping_address?: {
          name?: string;
          first_name?: string;
          last_name?: string;
          phone?: string;
          city?: string;
          province?: string;
          address1?: string;
          address2?: string;
        };
        customer?: {
          first_name?: string;
          last_name?: string;
          phone?: string;
        };
        line_items?: Array<{
          sku?: string;
          title?: string;
          name?: string;
          quantity?: number;
          price?: string | number;
        }>;
      };

      const firstItem = Array.isArray(body.line_items) && body.line_items.length > 0 ? body.line_items[0] : undefined;
      const shipAddr = body.shipping_address;
      const shopifyCustomerName =
        shipAddr?.name ||
        [shipAddr?.first_name || body.customer?.first_name, shipAddr?.last_name || body.customer?.last_name]
          .filter(Boolean)
          .join(' ')
          .trim();
      const shopifyPhone = shipAddr?.phone || body.phone || body.customer?.phone;
      const shopifyAddress = [shipAddr?.address1, shipAddr?.address2].filter(Boolean).join(', ').trim();
      const rawGateway =
        body.paymentGateway ||
        (Array.isArray(body.payment_gateway_names) ? body.payment_gateway_names.join(' ') : body.gateway) ||
        'COD';
      const normalizedGateway: IncomingOrderPayload['paymentGateway'] =
        /transfer|pichincha|deuna|payphone|card|stripe|prepaid/i.test(String(rawGateway))
          ? 'PREPAID'
          : 'COD';

      const orderNumber =
        body.shopifyOrderNumber ||
        body.name ||
        `#${Math.floor(2085 + Math.random() * 900)}`;
      const resolvedSku = body.sku || firstItem?.sku || 'NBP-SAUVAGE-1X';
      const resolvedQty = Number(body.quantity || firstItem?.quantity || 1);
      const resolvedTotal = Number(body.salePriceTotal ?? body.total_price ?? 39.99);

      const orderPayload: IncomingOrderPayload = {
        orderId:
          body.orderId ||
          `NVX-${String(orderNumber).replace(/[^a-zA-Z0-9]/g, '')}-${Date.now().toString().slice(-3)}`,
        shopifyOrderNumber: orderNumber,
        customerName: body.customerName || shopifyCustomerName || 'Cliente Nuevo',
        customerPhone: body.customerPhone || shopifyPhone || '0998123485',
        city: body.city || shipAddr?.city || getActiveCountry().mainCities[0].city,
        province: body.province || shipAddr?.province,
        address: body.address || shopifyAddress || 'Dirección verificada (Anonimizada)',
        sku: resolvedSku,
        productTitle:
          body.productTitle ||
          firstItem?.title ||
          firstItem?.name ||
          'Perfume Sauvage Eau de Parfum 100ml para Hombre',
        quantity: resolvedQty,
        salePriceTotal: resolvedTotal,
        supplierCostUnit:
          typeof body.supplierCostUnit === 'number' ? body.supplierCostUnit : undefined,
        cpaUsd: typeof body.cpaUsd === 'number' ? body.cpaUsd : undefined,
        paymentGateway: normalizedGateway,
        createdAt: new Date().toISOString()
      };

      const evaluation = await agent1.evaluateOrder(orderPayload, getActiveCountry(), {
        overrideProbability: body.overrideProbability,
        overrideOutboundFreight: body.overrideOutboundFreight,
        overrideTotalReturnFreight: body.overrideTotalReturnFreight
      });

      evaluatedOrders.unshift(evaluation);
      if (orderPayload.customerPhone) {
        orderPhoneBook.set(evaluation.orderId, orderPayload.customerPhone);
      }
      const isLiveWebhook = req.path.includes('webhooks/shopify');
      const waMsg = await whatsappService.sendOrderEvaluationScript(
        evaluation,
        body.customerPhone,
        isLiveWebhook
      );

      let createdAlert: P0AlertItem | null = null;
      if (evaluation.semaphore === 'ROJO') {
        sessionSavedFreightUsd = Number(
          (sessionSavedFreightUsd + evaluation.totalReturnFreight).toFixed(2)
        );
        const alertId = `P0-RED-${evaluation.orderId}`;
        createdAlert = {
          alertId,
          type: 'PEDIDO_ROJO_BLOQUEADO',
          title: `🛑 Pedido Rojo Bloqueado (${evaluation.shopifyOrderNumber}): UE -$${Math.abs(evaluation.expectedUtilityUsd).toFixed(2)}`,
          description: `Orden COD en ${evaluation.city} (${evaluation.productTitle}) bloqueada por pérdida esperada. Ya se envió oferta de ${evaluation.prepaidPivotOffer?.discountPct || 7}% desc. por ${getActiveCountry().prepaidMethods}.`,
          moneyImpactUsd: evaluation.totalReturnFreight,
          targetEntityId: evaluation.orderId,
          suggestedActionLabel: 'Mantener bloqueado hasta prepago',
          secondaryActionLabel: 'Forzar despacho bajo riesgo',
          hitlToken: signHitlToken({
            alertId,
            action: 'KEEP_RED_ORDER_BLOCKED',
            targetEntityId: evaluation.orderId
          }),
          status: 'PENDING_HITL',
          createdAt: new Date().toISOString()
        };
        p0Alerts.unshift(createdAlert);
        await telegramBot.sendP0Alert(createdAlert);
      }

      broadcastLiveUpdate(
        `Nuevo pedido ${evaluation.shopifyOrderNumber} evaluado en ${evaluation.semaphore} (UE ${evaluation.expectedUtilityUsd >= 0 ? '+' : ''}$${evaluation.expectedUtilityUsd.toFixed(2)})`
      );
      res.status(201).json({
        ok: true,
        evaluation,
        whatsappMessage: waMsg,
        p0Alert: createdAlert
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error evaluando pedido'
      });
    }
  };

  app.post('/api/orders/evaluate', handleOrderEvaluation);
  app.post('/api/webhooks/shopify/orders-create', handleOrderEvaluation);

  // 6. Interactive Buyer WhatsApp Button Simulation / Live QR Inbound Reply Handler
  const processBuyerWhatsAppAction = async (
    orderId: string,
    action: 'CONFIRM_GREEN' | 'ACCEPT_UPSELL_2X' | 'PROVIDE_YELLOW_REF' | 'ACCEPT_RED_PREPAID_7PCT',
    rawCustomerReply?: string
  ) => {
    const order = evaluatedOrders.find((o) => o.orderId === orderId);
    if (!order) return null;

    if (action === 'CONFIRM_GREEN') {
      whatsappService.recordCustomerButtonReply(orderId, rawCustomerReply || 'Confirmar envío');
      const upsellMsg = await whatsappService.triggerGreenUpsell2x(order);
      return { order, upsellMessage: upsellMsg };
    }

    if (action === 'ACCEPT_UPSELL_2X' && order.upsell2xOffer) {
      whatsappService.recordCustomerButtonReply(orderId, rawCustomerReply || 'Sí, subir a 2x');
      const incremental = Number((order.upsell2xOffer.comboPrice - order.salePriceTotal).toFixed(2));
      order.quantity = 2;
      order.salePriceTotal = order.upsell2xOffer.comboPrice;
      order.expectedUtilityUsd = Number((order.expectedUtilityUsd + incremental * 0.48).toFixed(2));
      order.decisionSummary = `VERDE + UPSELL 2X ACEPTADO ($${order.salePriceTotal.toFixed(2)}): Lista para guía 1-clic con ${order.selectedCourier}.`;
      sessionUpsell2xRevenueUsd = Number((sessionUpsell2xRevenueUsd + incremental).toFixed(2));
      return { order, incrementalRevenueUsd: incremental };
    }

    if (action === 'PROVIDE_YELLOW_REF') {
      whatsappService.recordCustomerButtonReply(
        orderId,
        rawCustomerReply || 'Casa blanca esquinera frente a farmacia, efectivo listo 14h-18h'
      );
      order.guideStatus = 'READY_1_CLICK';
      order.decisionSummary = `AMARILLO VALIDADO: Referencia y horario confirmados por cliente. Guía liberada para 1 clic.`;
      return { order };
    }

    if (action === 'ACCEPT_RED_PREPAID_7PCT') {
      const discounted =
        order.prepaidPivotOffer?.discountedPrice ?? Number((order.salePriceTotal * 0.93).toFixed(2));
      whatsappService.recordCustomerButtonReply(
        orderId,
        rawCustomerReply || `Quiero el 7% de descuento (Comprobante ${getActiveCountry().prepaidMethods} enviado)`
      );
      const alertId = `P0-PREPAID-${order.orderId}`;
      const prepayAlert: P0AlertItem = {
        alertId,
        type: 'PIVOTE_PREPAGO_ACEPTADO',
        title: `💸 Pivote a Prepago Aceptado (${order.shopifyOrderNumber}): $${discounted.toFixed(2)}`,
        description: `${order.customerLabel} aceptó el descuento del 7% en WhatsApp (${getActiveCountry().prepaidMethods}). Cero riesgo de flete perdido.`,
        moneyImpactUsd: discounted,
        targetEntityId: order.orderId,
        suggestedActionLabel: 'Validar pago y liberar guía sin recaudo',
        hitlToken: signHitlToken({
          alertId,
          action: 'VALIDATE_PREPAID_AND_RELEASE',
          targetEntityId: order.orderId
        }),
        status: 'PENDING_HITL',
        createdAt: new Date().toISOString()
      };
      p0Alerts.unshift(prepayAlert);
      await telegramBot.sendP0Alert(prepayAlert);
      return { order, p0Alert: prepayAlert };
    }

    return null;
  };

  whatsappQrBridge.setInboundHandler(async (orderOrNovedadId, action, rawText) => {
    if (action === 'RESCUE_NOVEDAD_CONFIRMED') {
      const nov = novedadesQueue.find((n) => n.novedadId === orderOrNovedadId);
      if (nov) {
        nov.status = 'REPROGRAMADO';
        whatsappService.recordCustomerButtonReply(orderOrNovedadId, rawText);
      }
      broadcastLiveUpdate(`Cliente reprogramó entrega en WhatsApp (${orderOrNovedadId})`);
      return;
    }
    await processBuyerWhatsAppAction(orderOrNovedadId, action, rawText);
    broadcastLiveUpdate(`Respuesta recibida en WhatsApp real para ${orderOrNovedadId}`);
  });

  // Native Normal WhatsApp QR Pairing Endpoints
  app.get('/api/whatsapp/qr/status', (_req: Request, res: Response) => {
    res.json({ ok: true, whatsappQr: whatsappQrBridge.getSnapshot() });
  });

  app.post('/api/whatsapp/qr/start', async (_req: Request, res: Response) => {
    const snap = await whatsappQrBridge.startOrReconnect();
    res.json({ ok: true, whatsappQr: snap });
  });

  app.post('/api/whatsapp/qr/test-phone', async (req: Request, res: Response) => {
    const { phone, sendPing } = req.body as { phone?: string; sendPing?: boolean };
    whatsappQrBridge.setTestRecipientPhone(phone || '');
    let pingSent = false;
    if (sendPing && phone && whatsappQrBridge.isConnected()) {
      const r = await whatsappQrBridge.sendScriptOverQr({
        targetPhone: phone,
        orderOrNovedadId: 'PING-TEST',
        scriptType: 'PING',
        bodyText:
          '¡Tu WhatsApp normal quedó vinculado exitosamente a DropiShield OS! Ahora cada simulación o pedido real enviará los guiones interactivos desde aquí.',
        buttons: []
      });
      pingSent = r.sent;
    }
    res.json({ ok: true, pingSent, whatsappQr: whatsappQrBridge.getSnapshot() });
  });

  app.post('/api/whatsapp/qr/logout', async (_req: Request, res: Response) => {
    await whatsappQrBridge.disconnectAndLogout();
    res.json({ ok: true, whatsappQr: whatsappQrBridge.getSnapshot() });
  });

  app.post('/api/orders/:orderId/whatsapp-action', async (req: Request, res: Response) => {
    const orderId = String(req.params.orderId);
    const { action } = req.body as {
      action:
        | 'CONFIRM_GREEN'
        | 'ACCEPT_UPSELL_2X'
        | 'PROVIDE_YELLOW_REF'
        | 'ACCEPT_RED_PREPAID_7PCT';
    };

    const result = await processBuyerWhatsAppAction(orderId, action);
    if (!result) {
      res.status(404).json({ ok: false, error: 'Orden o acción no válida' });
      return;
    }
    broadcastLiveUpdate(`Interacción WhatsApp procesada en ${orderId}`);
    res.json({ ok: true, ...result });
  });

  // 6B. Explicit 1-Click Send / Resend Real WhatsApp Script + Poll Buttons for Any Order (Verde, Amarillo, Rojo)
  app.post('/api/orders/:orderId/send-whatsapp', async (req: Request, res: Response) => {
    const order = evaluatedOrders.find((o) => o.orderId === req.params.orderId);
    if (!order) {
      res.status(404).json({ ok: false, error: 'Orden no encontrada' });
      return;
    }
    const customTargetPhone = String((req.body as { phone?: string })?.phone || '').trim();
    const resolvedTargetPhone = customTargetPhone || orderPhoneBook.get(order.orderId) || '';
    const waMsg = await whatsappService.sendOrderEvaluationScript(
      order,
      resolvedTargetPhone || undefined,
      Boolean(resolvedTargetPhone),
      false
    );
    broadcastLiveUpdate(
      `Guion WhatsApp (${order.semaphore}) enviado para ${order.shopifyOrderNumber}`
    );
    res.json({ ok: true, order, whatsappMessage: waMsg });
  });

  // 7. 1-Click Dropi Guide Dispatch + Printable Official Guide Ticket
  app.post('/api/orders/:orderId/dispatch-guide', (req: Request, res: Response) => {
    const order = evaluatedOrders.find((o) => o.orderId === req.params.orderId);
    if (!order) {
      res.status(404).json({ ok: false, error: 'Orden no encontrada' });
      return;
    }
    if (order.guideStatus === 'BLOCKED_COD_PIVOT_SENT') {
      res.status(409).json({
        ok: false,
        error: 'Orden Roja bloqueada para COD. Requiere validación de pago anticipado HITL.'
      });
      return;
    }
    const wasPrepaid = order.guideStatus === 'PREPAID_VALIDATED_RELEASED';
    order.guideStatus = 'DISPATCHED';
    const guideNumber =
      order.guideNumber ||
      `GUIA-${order.selectedCourier.slice(0, 4).toUpperCase()}-${order.shopifyOrderNumber.replace(/\D/g, '') || '00'}-${Date.now().toString().slice(-4)}`;
    order.guideNumber = guideNumber;
    order.guideDispatchedAt = order.guideDispatchedAt || new Date().toISOString();
    order.guideCollectionAmountUsd = wasPrepaid ? 0 : order.salePriceTotal;
    order.dropiOrdersPanelUrl = `${getActiveCountry().dropiDomain}/dashboard/orders`;
    order.decisionSummary = `GUÍA GENERADA (${guideNumber}): Despacho con ${order.selectedCourier} hacia ${order.city} (${wasPrepaid ? 'SIN RECAUDO — YA PAGADO' : `RECAUDO COD $${order.salePriceTotal.toFixed(2)}`}).`;

    broadcastLiveUpdate(`Guía ${guideNumber} generada para ${order.shopifyOrderNumber}`);
    res.json({
      ok: true,
      guideNumber,
      guideTicketUrl: `/api/orders/${encodeURIComponent(order.orderId)}/guide-pdf`,
      dropiOrdersPanelUrl: order.dropiOrdersPanelUrl,
      order
    });
  });

  app.get('/api/orders/:orderId/guide-pdf', (req: Request, res: Response) => {
    const order = evaluatedOrders.find((o) => o.orderId === req.params.orderId);
    if (!order || !order.guideNumber) {
      res.status(404).type('html').send('<h3>Guía aún no generada para este pedido.</h3>');
      return;
    }
    const country = getActiveCountry();
    const sym = country.currencySymbol;
    const collectUsd =
      typeof order.guideCollectionAmountUsd === 'number'
        ? order.guideCollectionAmountUsd
        : order.salePriceTotal;
    const isCod = collectUsd > 0;
    const dateStr = new Date(order.guideDispatchedAt || Date.now()).toLocaleString('es-EC');

    res.type('html').send(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Etiqueta Oficial ${order.guideNumber} — ${order.shopifyOrderNumber}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Inter', system-ui, -apple-system, sans-serif; background: #f5f5f7; color: #1d1d1f; margin: 0; padding: 24px; }
    .toolbar { max-width: 680px; margin: 0 auto 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .btn { border: none; border-radius: 999px; padding: 10px 20px; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
    .btn-primary { background: #0071e3; color: #fff; }
    .btn-dark { background: #1d1d1f; color: #fff; }
    .ticket { max-width: 680px; margin: 0 auto; background: #fff; border: 2px solid #1d1d1f; border-radius: 20px; padding: 28px; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px dashed #d2d2d7; padding-bottom: 18px; margin-bottom: 18px; }
    .courier-tag { display: inline-block; background: #1d1d1f; color: #fff; font-size: 12px; font-weight: 700; padding: 5px 12px; border-radius: 999px; letter-spacing: 0.04em; text-transform: uppercase; }
    .guide-num { font-family: ui-monospace, monospace; font-size: 24px; font-weight: 800; margin: 8px 0 4px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 18px; }
    .box { background: #f5f5f7; border-radius: 14px; padding: 14px; }
    .lbl { font-size: 11px; font-weight: 700; color: #6e6e73; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 4px; }
    .val { font-size: 14px; font-weight: 600; color: #1d1d1f; line-height: 1.4; }
    .cod-banner { border-radius: 16px; padding: 16px 20px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; background: ${isCod ? '#fef4e6' : '#eaf8f0'}; border: 1.5px solid ${isCod ? '#b54708' : '#067647'}; }
    .barcode { text-align: center; padding-top: 14px; border-top: 1px solid #e8e8ed; font-family: ui-monospace, monospace; }
    .bars { height: 54px; margin: 0 auto 6px; max-width: 420px; background: repeating-linear-gradient(90deg, #1d1d1f 0 3px, transparent 3px 6px, #1d1d1f 6px 8px, transparent 8px 13px, #1d1d1f 13px 18px, transparent 18px 21px); }
    @media print { body { background: #fff; padding: 0; } .toolbar { display: none; } .ticket { border-radius: 0; max-width: 100%; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn btn-primary" onclick="window.print()">🖨️ Imprimir / Guardar Guía en PDF</button>
    <a class="btn btn-dark" href="${order.dropiOrdersPanelUrl || 'https://app.dropi.ec/dashboard/orders'}" target="_blank" rel="noreferrer">Abrir Mis Órdenes en Dropi ↗</a>
  </div>
  <div class="ticket">
    <div class="head">
      <div>
        <span class="courier-tag">${order.selectedCourier} · ${country.name}</span>
        <div class="guide-num">${order.guideNumber}</div>
        <div style="font-size:12px;color:#515154;">Emitida: ${dateStr} · Orden Shopify <strong>${order.shopifyOrderNumber}</strong></div>
      </div>
      <div style="text-align:right;">
        <div style="font-weight:800;font-size:16px;">NOVAPEX PARFUMS</div>
        <div style="font-size:12px;color:#515154;">Tienda Dropi #112023</div>
        <div style="font-size:12px;color:#067647;font-weight:700;margin-top:4px;">Semáforo: ${order.semaphore} (UE +${sym}${order.expectedUtilityUsd.toFixed(2)})</div>
      </div>
    </div>

    <div class="cod-banner">
      <div>
        <div class="lbl" style="color:${isCod ? '#b54708' : '#067647'};">${isCod ? 'MODALIDAD: RECAUDO CONTRA ENTREGA (COD)' : 'MODALIDAD: PAGO ANTICIPADO VALIDADO (SIN RECAUDO)'}</div>
        <div style="font-size:13px;color:#1d1d1f;">${isCod ? 'El repartidor debe cobrar en efectivo al entregar el paquete.' : 'Entregar sin cobrar efectivo en puerta (transferencia ya verificada).'}</div>
      </div>
      <div style="font-family:ui-monospace,monospace;font-size:24px;font-weight:800;color:${isCod ? '#b54708' : '#067647'};">
        ${country.currency} ${sym}${collectUsd.toFixed(2)}
      </div>
    </div>

    <div class="grid">
      <div class="box">
        <div class="lbl">Destinatario y Ciudad</div>
        <div class="val">${order.customerLabel}</div>
        <div style="font-size:13px;color:#515154;margin-top:3px;">Destino: <strong>${order.city}</strong> (${country.name})</div>
        <div style="font-size:12px;color:#515154;">Tel: ${order.phoneMasked}</div>
      </div>
      <div class="box">
        <div class="lbl">Contenido del Paquete</div>
        <div class="val">${order.quantity}x ${order.productTitle}</div>
        <div style="font-size:12px;color:#515154;margin-top:3px;">SKU Dropi: <strong>${order.sku}</strong></div>
        <div style="font-size:12px;color:#515154;">Flete ida cotizado: ${sym}${order.outboundFreight.toFixed(2)}</div>
      </div>
    </div>

    <div class="barcode">
      <div class="bars"></div>
      <div style="font-size:13px;font-weight:700;letter-spacing:0.18em;">${order.guideNumber}</div>
    </div>
  </div>
</body>
</html>`);
  });

  // 8. Novedades <24h WhatsApp Rescue (Guion 4)
  app.post('/api/novedades/:novedadId/rescue', async (req: Request, res: Response) => {
    const item = novedadesQueue.find((n) => n.novedadId === req.params.novedadId);
    if (!item) {
      res.status(404).json({ ok: false, error: 'Novedad no encontrada' });
      return;
    }
    item.status = 'WHATSAPP_ENVIADO';
    const waMsg = await whatsappService.sendNovedadRescueScript(item);
    broadcastLiveUpdate(`Rescate WhatsApp (<24h) enviado para ${item.shopifyOrderNumber}`);
    res.json({ ok: true, novedad: item, whatsappMessage: waMsg });
  });

  // 9. Cron Scan Logistics & Meta Ads (n8n Cron 30-60m)
  app.post('/api/scan/logistics-and-ads', async (_req: Request, res: Response) => {
    const catalog = await dropiQueue.getCatalogProducts();
    const scanned = agent3.scanLogisticsToAdsRisks(
      catalog,
      composioBridge.listAdSets(),
      rawDataset.cityPerformance7d
    );

    let added = 0;
    for (const candidate of scanned) {
      if (!p0Alerts.some((a) => a.alertId === candidate.alertId && a.status === 'PENDING_HITL')) {
        p0Alerts.unshift(candidate);
        await telegramBot.sendP0Alert(candidate);
        added += 1;
      }
    }
    res.json({ ok: true, scannedAlerts: scanned.length, newlyEmitted: added });
  });

  // 10. Cryptographic Human-in-the-Loop (HITL) 1-Tap Approval Endpoint
  app.post('/api/alerts/:alertId/approve', async (req: Request, res: Response) => {
    const alertId = String(req.params.alertId);
    const alert = p0Alerts.find((a) => a.alertId === alertId);
    if (!alert) {
      res.status(404).json({ ok: false, error: 'Alerta P0 no encontrada' });
      return;
    }

    const providedToken = String((req.body as { hitlToken?: string })?.hitlToken || '');

    try {
      const executionLog = await executeApprovedAlert(alert, providedToken);
      broadcastLiveUpdate(`Alerta P0 aprobada y ejecutada (${alert.alertId})`);
      res.json({ ok: true, alert, executionLog });
    } catch (err) {
      if (err instanceof HITLAuthorizationError) {
        res.status(403).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error ejecutando acción HITL'
      });
    }
  });

  app.post('/api/alerts/:alertId/dismiss', (req: Request, res: Response) => {
    const alert = p0Alerts.find((a) => a.alertId === req.params.alertId);
    if (!alert) {
      res.status(404).json({ ok: false, error: 'Alerta P0 no encontrada' });
      return;
    }
    alert.status = 'DISMISSED';
    res.json({ ok: true, alert });
  });

  // 11. Agent 4 — Live Multi-City Unit Economics & 1x/2x/3x Combo Calculator
  app.get('/api/unit-economics/:sku', async (req: Request, res: Response) => {
    const skuParam = String(req.params.sku);
    const countryParam = String(req.query.country || activeCountryCode).toUpperCase();
    const customCpa = req.query.cpa ? Number(req.query.cpa) : undefined;

    const country =
      countriesRegistry.countries[countryParam] || getActiveCountry();
    const catalog = await dropiQueue.getCatalogProducts();
    const product =
      catalog.find((p) => p.sku.toLowerCase() === skuParam.toLowerCase()) || catalog[0];

    const report = await agent4.analyzeProductRoutes(product, country, customCpa);
    res.json({ ok: true, report });
  });

  // 11B. Agent 5 — 1-Click Mirror Supplier Failover (Save Winning Meta Ads from Stockouts) & 24h Geo-Routing
  const applyMirrorFailoverForSku = async (sku: string) => {
    const catalog = await dropiQueue.getCatalogProducts();
    const adSets = composioBridge.listAdSets();
    const candidates = agent5.buildMirrorCatalogCandidates(catalog, adSets, getActiveCountry());
    const cand = candidates.find((c) => c.sku.toLowerCase() === sku.toLowerCase());
    if (!cand) return null;

    const updatedCatalog = catalog.map((item) => {
      if (item.sku.toLowerCase() !== cand.sku.toLowerCase()) return item;
      return {
        ...item,
        dropiProductId: cand.mirrorDropiId,
        warehouseName: cand.mirrorWarehouseName,
        warehouseCity: cand.mirrorWarehouseCity,
        supplierCost: cand.mirrorCostUsd,
        stock: cand.mirrorStock
      };
    });
    dropiQueue.setCatalogItems(updatedCatalog);
    agent5.markSkuSwitched(cand.sku);

    // Resolve any pending STOCK_CRITICO_PAUTA_ACTIVA P0 alert on that SKU's campaign WITHOUT pausing Meta Ads!
    const linkedAdSet = adSets.find((a) => a.sku.toLowerCase() === cand.sku.toLowerCase());
    for (const alert of p0Alerts) {
      if (
        alert.type === 'STOCK_CRITICO_PAUTA_ACTIVA' &&
        alert.status === 'PENDING_HITL' &&
        (alert.targetEntityId === linkedAdSet?.adSetId || alert.description.includes(cand.sku))
      ) {
        alert.status = 'APPROVED_EXECUTED';
        alert.executedAt = new Date().toISOString();
        alert.executionLog = `Campaña salvada SIN apagar Meta Ads: Relevo automático a Bodega Espejo ${cand.mirrorWarehouseName} (${cand.mirrorWarehouseCity} · ${cand.mirrorStock} uds).`;
        sessionProtectedAdSpendUsd = Number(
          (sessionProtectedAdSpendUsd + cand.dailyAdBudgetUsd).toFixed(2)
        );
      }
    }

    await telegramBot.sendOperationalNotice(
      `🔄 *Relevo Anti-Quiebre Activado (Bodega Espejo)*\n\n` +
        `• *Producto:* ${cand.productShortTitle} (\`${cand.sku}\`)\n` +
        `• *Nueva Bodega Dropi:* ${cand.mirrorWarehouseName} — *${cand.mirrorWarehouseCity}*\n` +
        `• *Stock restaurado:* ${cand.currentStock} uds ➡️ *${cand.mirrorStock} uds*\n` +
        `• *Nuevo Costo / UE:* $${cand.mirrorCostUsd.toFixed(2)} (Ganancia esperada *+$${cand.expectedUtilityMirrorUsd.toFixed(2)}*)\n` +
        `✅ *Campaña Meta Ads mantenida ACTIVA sin perder optimización del píxel.*`
    );

    return cand;
  };

  app.post('/api/supplier-router/failover/:sku', async (req: Request, res: Response) => {
    const switched = await applyMirrorFailoverForSku(String(req.params.sku));
    if (!switched) {
      res.status(404).json({ ok: false, error: 'SKU no encontrado para relevo de bodega' });
      return;
    }
    broadcastLiveUpdate(
      `Bodega Espejo activada para ${switched.productShortTitle} (${switched.mirrorStock} uds en ${switched.mirrorWarehouseCity})`
    );
    res.json({ ok: true, switched });
  });

  app.post('/api/supplier-router/failover-all', async (_req: Request, res: Response) => {
    const catalog = await dropiQueue.getCatalogProducts();
    const candidates = agent5
      .buildMirrorCatalogCandidates(catalog, composioBridge.listAdSets(), getActiveCountry())
      .filter((c) => c.isCriticalStockoutRisk);

    const switchedList = [];
    for (const c of candidates) {
      const resItem = await applyMirrorFailoverForSku(c.sku);
      if (resItem) switchedList.push(resItem);
    }
    broadcastLiveUpdate(
      `${switchedList.length} campañas salvadas con relevo automático a Bodegas Espejo`
    );
    res.json({ ok: true, count: switchedList.length, switched: switchedList });
  });

  app.post('/api/supplier-router/reroute-order/:orderId', async (req: Request, res: Response) => {
    const orderId = String(req.params.orderId);
    const catalog = await dropiQueue.getCatalogProducts();
    const opps = agent5.scanGeoRoutingOpportunities(
      evaluatedOrders,
      catalog,
      composioBridge.listAdSets(),
      getActiveCountry()
    );
    const opp = opps.find((o) => o.orderId === orderId);
    const order = evaluatedOrders.find((o) => o.orderId === orderId);
    if (!opp || !order) {
      res.status(404).json({ ok: false, error: 'Oportunidad de ruteo cercano no encontrada' });
      return;
    }

    const cand = agent5
      .buildMirrorCatalogCandidates(catalog, composioBridge.listAdSets(), getActiveCountry())
      .find((c) => c.sku === order.sku);

    const newUnitCost = cand ? cand.mirrorCostUsd : order.supplierCostTotal / order.quantity;
    order.supplierCostTotal = Number((newUnitCost * order.quantity).toFixed(2));
    order.outboundFreight = opp.localFreightUsd;
    order.totalReturnFreight = Number(
      Math.max(5.4, order.totalReturnFreight - opp.freightSavedUsd * 1.2).toFixed(2)
    );
    order.netMarginIfDelivered = Number(
      (order.salePriceTotal - order.supplierCostTotal - order.outboundFreight).toFixed(2)
    );
    order.lossIfReturned = Number((order.totalReturnFreight + order.cpaUsd).toFixed(2));
    order.deliveryProbability = Number(Math.min(0.95, order.deliveryProbability + 0.06).toFixed(2));
    order.expectedUtilityUsd = opp.newExpectedUtilityUsd;
    order.assignedWarehouseName = opp.toWarehouseName;
    order.assignedWarehouseCity = opp.toWarehouseCity;
    order.geoRouted24h = true;

    if (order.semaphore === 'AMARILLO' && order.expectedUtilityUsd >= 6.5) {
      order.semaphore = 'VERDE';
      order.guideStatus = 'READY_1_CLICK';
    }
    order.decisionSummary = `RUTEO 24H ACTIVADO (${opp.toWarehouseCity}): Despacho local desde ${opp.toWarehouseName}. Ahorro flete $${opp.freightSavedUsd.toFixed(2)} y ganancia sube +$${opp.extraProfitPerOrderUsd.toFixed(2)}.`;

    sessionSavedFreightUsd = Number((sessionSavedFreightUsd + opp.freightSavedUsd).toFixed(2));
    broadcastLiveUpdate(
      `Pedido ${order.shopifyOrderNumber} re-enrutado a bodega cercana 24h (${opp.toWarehouseCity}: +$${opp.extraProfitPerOrderUsd.toFixed(2)})`
    );
    res.json({ ok: true, order, opportunity: opp });
  });

  // 11b. Storefront COD / Transfer Order Proxy (supports Shopify Dev Dashboard client_credentials + auto-refresh)
  let cachedShopifyToken: { token: string; expiresAtMs: number } | null = null;

  async function resolveShopifyAdminToken(shopDomain: string, forceRefresh = false): Promise<string> {
    const clientId = (process.env.SHOPIFY_CLIENT_ID || '').trim();
    const clientSecret = (process.env.SHOPIFY_CLIENT_SECRET || '').trim();

    if (clientId && clientSecret) {
      const now = Date.now();
      if (!forceRefresh && cachedShopifyToken && cachedShopifyToken.expiresAtMs > now + 60_000) {
        return cachedShopifyToken.token;
      }

      const tokenUrl = `https://${shopDomain}/admin/oauth/access_token`;
      const formBody = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret
      });

      const tokenRes = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString()
      });

      const rawTokenText = await tokenRes.text();
      if (!tokenRes.ok) {
        throw new Error(
          `Shopify OAuth client_credentials falló (${tokenRes.status}): ${rawTokenText.slice(0, 240)}`
        );
      }

      const tokenJson = JSON.parse(rawTokenText) as { access_token?: string; expires_in?: number };
      if (!tokenJson.access_token) {
        throw new Error('Shopify OAuth no devolvió access_token.');
      }

      const ttlSec = typeof tokenJson.expires_in === 'number' && tokenJson.expires_in > 120
        ? tokenJson.expires_in
        : 82_800;
      cachedShopifyToken = {
        token: tokenJson.access_token,
        expiresAtMs: Date.now() + ttlSec * 1000
      };
      return cachedShopifyToken.token;
    }

    const staticToken = (process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim();
    if (!staticToken) {
      throw new Error('Faltan credenciales de Shopify (SHOPIFY_CLIENT_ID/SHOPIFY_CLIENT_SECRET o SHOPIFY_ADMIN_ACCESS_TOKEN).');
    }
    return staticToken;
  }

  app.post('/api/storefront/cod-order', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const orderInput = (body.order && typeof body.order === 'object'
        ? body.order
        : body) as Record<string, unknown>;

      if (!Array.isArray(orderInput.line_items) || orderInput.line_items.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Payload inválido: se requiere order.line_items con al menos un producto.'
        });
        return;
      }

      const shopDomain = (process.env.SHOPIFY_STORE_DOMAIN || 'ymyrez-n4.myshopify.com')
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '');
      const apiVersion = process.env.SHOPIFY_API_VERSION || '2026-10';
      const shopifyUrl = `https://${shopDomain}/admin/api/${apiVersion}/orders.json`;

      const postOrder = async (forceRefresh: boolean) => {
        const token = await resolveShopifyAdminToken(shopDomain, forceRefresh);
        return fetch(shopifyUrl, {
          method: 'POST',
          headers: {
            'X-Shopify-Access-Token': token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ order: orderInput })
        });
      };

      let shopifyRes = await postOrder(false);
      if (shopifyRes.status === 401 && process.env.SHOPIFY_CLIENT_ID && process.env.SHOPIFY_CLIENT_SECRET) {
        shopifyRes = await postOrder(true);
      }

      const rawText = await shopifyRes.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        parsed = { raw: rawText };
      }

      if (!shopifyRes.ok) {
        res.status(shopifyRes.status).json({
          ok: false,
          error: 'Shopify Admin API rechazó la creación de la orden.',
          details: parsed
        });
        return;
      }

      const createdOrder = parsed.order as Record<string, unknown> | undefined;
      const orderName = typeof createdOrder?.name === 'string' ? createdOrder.name : 'SIN-NUMERO';
      broadcastLiveUpdate(`Nuevo pedido Storefront creado en Shopify: ${orderName}`);

      // Evaluate real Storefront order in DropiShield OS + send Telegram alert WITH interactive action buttons
      try {
        const cleanMd = (v: unknown, fallback = 'N/A'): string => {
          const s = typeof v === 'string' && v.trim() ? v.trim() : fallback;
          return s.replace(/[_*`\[\]]/g, '');
        };
        const ship = (createdOrder?.shipping_address || orderInput.shipping_address || {}) as Record<string, unknown>;
        const lineItems = (Array.isArray(createdOrder?.line_items)
          ? createdOrder?.line_items
          : Array.isArray(orderInput.line_items)
            ? orderInput.line_items
            : []) as Array<Record<string, unknown>>;
        const firstItem = lineItems[0] || {};
        const noteAttrs = (Array.isArray(createdOrder?.note_attributes)
          ? createdOrder?.note_attributes
          : Array.isArray(orderInput.note_attributes)
            ? orderInput.note_attributes
            : []) as Array<{ name?: string; value?: string }>;
        const payAttr = noteAttrs.find((a) => (a.name || '').toLowerCase().includes('pago'))?.value;
        const payMethodRaw = String(payAttr || orderInput.gateway || 'Pago Contra Entrega');
        const isPrepaid = /transfer|deuna|pichincha|prepaid|pagado/i.test(payMethodRaw);
        const customerName = cleanMd(
          ship.name || `${ship.first_name || ''} ${ship.last_name || ''}`.trim(),
          'Cliente Storefront'
        );
        const rawPhone = String(ship.phone || '').trim();
        const city = cleanMd(ship.city, getActiveCountry().mainCities[0].city);
        const province = cleanMd(ship.province, 'Ecuador');
        const address = cleanMd(
          [ship.address1, ship.address2].filter(Boolean).join(' · '),
          'Dirección confirmada en tienda'
        );
        const itemTitle = cleanMd(firstItem.title || firstItem.name, 'Perfume NOVAPEX');
        const sku = String(firstItem.sku || 'NBP-SAUVAGE-1X').trim() || 'NBP-SAUVAGE-1X';
        const qty = Math.max(1, Number(firstItem.quantity || 1));
        const totalNum = Number(createdOrder?.total_price ?? firstItem.price ?? 39.99) || 39.99;
        const orderId = String(createdOrder?.id || `SF-${Date.now()}`);

        const incomingPayload: IncomingOrderPayload = {
          orderId,
          shopifyOrderNumber: orderName,
          customerName,
          customerPhone: rawPhone || '0990000000',
          city,
          province,
          address,
          sku,
          productTitle: itemTitle,
          quantity: qty,
          salePriceTotal: totalNum,
          paymentGateway: isPrepaid ? 'PREPAID' : 'COD',
          createdAt: new Date().toISOString()
        };

        const evaluation = await agent1.evaluateOrder(incomingPayload, getActiveCountry());
        evaluatedOrders.unshift(evaluation);
        if (rawPhone) {
          orderPhoneBook.set(evaluation.orderId, rawPhone);
        }

        const isRed = evaluation.semaphore === 'ROJO';
        const alertId = isRed ? `P0-RED-${evaluation.orderId}` : `P0-SF-${evaluation.orderId}`;
        const orderAlert: P0AlertItem = {
          alertId,
          type: isRed ? 'PEDIDO_ROJO_BLOQUEADO' : 'NUEVO_PEDIDO_STOREFRONT',
          title: isRed
            ? `🛑 Pedido Rojo (${cleanMd(orderName)}) — ${city}`
            : `🛍️ Nuevo Pedido ${evaluation.semaphore} (${cleanMd(orderName)}) — ${city}`,
          description:
            `Producto: ${itemTitle} | Total: $${totalNum.toFixed(2)} | Pago: ${cleanMd(payMethodRaw)} | ` +
            `Cliente: ${customerName} (${cleanMd(rawPhone, 'Sin tel')}) | Dir: ${address}`,
          moneyImpactUsd: isRed ? evaluation.totalReturnFreight : totalNum,
          targetEntityId: evaluation.orderId,
          suggestedActionLabel: isRed
            ? 'Mantener bloqueado hasta prepago'
            : 'Enviar WhatsApp de Confirmación',
          secondaryActionLabel: isRed ? 'Forzar despacho bajo riesgo' : 'Revisar luego en Dashboard',
          hitlToken: signHitlToken({
            alertId,
            action: isRed ? 'KEEP_RED_ORDER_BLOCKED' : 'SEND_STOREFRONT_WHATSAPP',
            targetEntityId: evaluation.orderId
          }),
          status: 'PENDING_HITL',
          createdAt: new Date().toISOString()
        };

        p0Alerts.unshift(orderAlert);
        await telegramBot.sendP0Alert(orderAlert);
        broadcastLiveUpdate(
          `Nuevo pedido ${orderName} evaluado en ${evaluation.semaphore} y enviado a Telegram con botones HITL`
        );
      } catch {
        // Do not block storefront order response if evaluation/Telegram fails
      }

      res.status(201).json({
        ok: true,
        order: createdOrder || parsed
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error interno creando orden en Shopify';
      res.status(500).json({ ok: false, error: message });
    }
  });

  // 12. Executive Digest Trigger (8:00 AM / 7:00 PM) & Sandbox Reset
  app.post('/api/telegram/send-digest', async (_req: Request, res: Response) => {
    const digest = await telegramBot.sendExecutiveDigest({
      slot: '07:00 PM',
      greenConfirmedCount: evaluatedOrders.filter((o) => o.semaphore === 'VERDE').length,
      upsell2xCount: evaluatedOrders.filter((o) => o.quantity >= 2).length,
      freightSavedUsd: sessionSavedFreightUsd,
      prepaidRescuedUsd: sessionRescuedPrepaidUsd,
      novedadesUnder24hPending: novedadesQueue.filter(
        (n) => n.isUnder24h && n.status === 'PENDIENTE_RESCATE'
      ).length
    });
    res.json({ ok: true, digest });
  });

  app.post('/api/sandbox/reset', async (_req: Request, res: Response) => {
    await initializeSeedState();
    broadcastLiveUpdate('Datos de demostración reiniciados');
    res.json({ ok: true, message: 'Modo Demo Sandbox reiniciado a estado limpio.' });
  });

  // Serve compiled Frontend in Production (Render single-service blueprint)
  const webDistPath = path.resolve(rootDir, 'web/dist');
  if (fs.existsSync(webDistPath)) {
    app.use(express.static(webDistPath));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(webDistPath, 'index.html'));
    });
  }

  return {
    app,
    dropiQueue,
    composioBridge,
    resetSandboxState: initializeSeedState
  };
}
