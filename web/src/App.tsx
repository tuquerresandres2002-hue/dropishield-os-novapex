import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  Globe,
  HelpCircle,
  Lock,
  MessageSquare,
  OctagonAlert,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  Smartphone,
  Truck,
  Wifi
} from 'lucide-react';

interface CountrySummary {
  code: string;
  name: string;
  currency: string;
  currencySymbol?: string;
  prepaidMethods: string;
  mainCities?: Array<{ city: string }>;
}

interface OrderEval {
  orderId: string;
  shopifyOrderNumber: string;
  customerLabel: string;
  phoneMasked: string;
  city: string;
  sku: string;
  productTitle: string;
  quantity: number;
  salePriceTotal: number;
  supplierCostTotal: number;
  outboundFreight: number;
  totalReturnFreight: number;
  cpaUsd: number;
  netMarginIfDelivered: number;
  lossIfReturned: number;
  deliveryProbability: number;
  expectedUtilityUsd: number;
  semaphore: 'VERDE' | 'AMARILLO' | 'ROJO';
  selectedCourier: string;
  decisionSummary: string;
  whatsappScriptId: string;
  whatsappMessagePreview: string;
  whatsappButtons: string[];
  upsell2xOffer?: { comboPrice: number; discountPct: number };
  prepaidPivotOffer?: { discountedPrice: number; discountPct: number; paymentMethods: string };
  guideStatus: string;
  guideNumber?: string;
  guideDispatchedAt?: string;
  guideCollectionAmountUsd?: number;
  dropiOrdersPanelUrl?: string;
  assignedWarehouseName?: string;
  assignedWarehouseCity?: string;
  geoRouted24h?: boolean;
}

interface MirrorSupplierItem {
  sku: string;
  productShortTitle: string;
  currentDropiId: number;
  currentWarehouseName: string;
  currentWarehouseCity: string;
  currentStock: number;
  currentCostUsd: number;
  mirrorDropiId: number;
  mirrorWarehouseName: string;
  mirrorWarehouseCity: string;
  mirrorStock: number;
  mirrorCostUsd: number;
  salePrice1x: number;
  activeCampaignName?: string;
  dailyAdBudgetUsd: number;
  isCriticalStockoutRisk: boolean;
  alreadySwitched?: boolean;
  expectedUtilityCurrentUsd: number;
  expectedUtilityMirrorUsd: number;
}

interface GeoRoutingOpp {
  orderId: string;
  shopifyOrderNumber: string;
  customerLabel: string;
  buyerCity: string;
  sku: string;
  productTitle: string;
  fromWarehouseName: string;
  fromWarehouseCity: string;
  toWarehouseName: string;
  toWarehouseCity: string;
  currentFreightUsd: number;
  localFreightUsd: number;
  freightSavedUsd: number;
  currentDeliveryWindow: string;
  newDeliveryWindow: string;
  currentExpectedUtilityUsd: number;
  newExpectedUtilityUsd: number;
  extraProfitPerOrderUsd: number;
}

interface NovedadItem {
  novedadId: string;
  dropiOrderId: string;
  shopifyOrderNumber: string;
  customerLabel: string;
  phoneMasked: string;
  city: string;
  courier: string;
  productTitle: string;
  orderTotalUsd: number;
  returnFreightRiskUsd: number;
  moneyAtRiskUsd: number;
  novedadReason: string;
  hoursElapsed: number;
  isUnder24h: boolean;
  priorityScore: number;
  whatsappRescueScript: string;
  status: string;
}

interface P0Alert {
  alertId: string;
  type: string;
  title: string;
  description: string;
  moneyImpactUsd: number;
  targetEntityId: string;
  suggestedActionLabel: string;
  secondaryActionLabel?: string;
  hitlToken: string;
  status: 'PENDING_HITL' | 'APPROVED_EXECUTED' | 'DISMISSED';
  executionLog?: string;
}

interface AdSetItem {
  adSetId: string;
  campaignName: string;
  sku: string;
  productShortTitle: string;
  dailyBudgetUsd: number;
  avgCpaUsd: number;
  status: 'ACTIVE' | 'PAUSED';
  excludedCities: string[];
  lastActionLog?: string;
}

interface CatalogItem {
  dropiProductId: number;
  sku: string;
  title: string;
  shortTitle: string;
  supplierCost: number;
  salePrice1x: number;
  salePrice2x: number;
  salePrice3x: number;
  stock: number;
  avgCpaUsd?: number;
}

interface WhatsAppFeedItem {
  messageId: string;
  orderOrNovedadId: string;
  phoneMasked: string;
  scriptType: string;
  bodyText: string;
  buttons: string[];
  provider?: string;
  customerResponse?: string;
  sentAt: string;
}

interface TelegramFeedItem {
  notificationId: string;
  alertId?: string;
  kind: string;
  text: string;
  inlineButtons: string[];
  sentAt: string;
}

interface DashboardState {
  sandboxMode: boolean;
  activeCountry: CountrySummary & { currencySymbol: string; mainCities: Array<{ city: string }> };
  availableCountries: CountrySummary[];
  kpis: {
    savedFreightUsd: number;
    rescuedPrepaidUsd: number;
    protectedAdSpendUsd: number;
    novedadesUnder24hCount: number;
    novedadesMoneyAtRiskUsd: number;
    pendingP0Count: number;
    dailySupervisionMinutes: number;
    netProfitLiftPct: number;
  };
  baselineAuditSummary: {
    totalOrdersAudited: number;
    grossRevenueBookedUsd: number;
    traditionalOperation: Record<string, number>;
    withDropiShieldOs: Record<string, number>;
  };
  orders: OrderEval[];
  novedades: NovedadItem[];
  p0Alerts: P0Alert[];
  adSets: AdSetItem[];
  catalog: CatalogItem[];
  mirrorSuppliers?: MirrorSupplierItem[];
  geoRoutingOpportunities?: GeoRoutingOpp[];
  whatsappFeed: WhatsAppFeedItem[];
  whatsappQr?: {
    status: 'DISCONNECTED' | 'GENERATING_QR' | 'QR_READY' | 'CONNECTED';
    qrDataUrl: string | null;
    connectedPhone: string | null;
    testRecipientPhone: string;
    lastError?: string;
  };
  telegramFeed: TelegramFeedItem[];
  telegramStatus?: {
    hasToken: boolean;
    hasChatId: boolean;
    chatIdMasked?: string;
  };
  mcpTelemetry: {
    mode: string;
    mcpEndpoint: string;
    oauthDomain: string;
    activeConnections: number;
    maxObservedConcurrency: number;
    totalProcessedCalls: number;
    freightCacheHits24h: number;
    freightCacheEntries: number;
  };
}

interface UnitEconomicsReport {
  sku: string;
  productTitle: string;
  countryCode: string;
  currency: string;
  supplierCostUnit: number;
  activeCpaAssumed: number;
  comboPricing: {
    price1x: number;
    suggestedOptimal2x: number;
    currentPrice2x: number;
    suggestedOptimal3x: number;
    currentPrice3x: number;
  };
  averageBreakEvenCpa: number;
  routes: Array<{
    city: string;
    courier: string;
    outboundFreight: number;
    totalReturnFreight: number;
    expectedDeliveryRatePct: number;
    cpaBreakEven1x: number;
    expectedUtility1x: number;
    expectedUtility2x: number;
    expectedUtility3x: number;
    recommendedSemaphore: string;
  }>;
}

interface MobileAccessInfo {
  mobileUrl: string;
  lanIps: string[];
  isCloud: boolean;
  qrDataUrl: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type ActiveTab =
  | 'SEMAFORO'
  | 'GUIAS'
  | 'NOVEDADES'
  | 'P0_ADS'
  | 'BODEGAS_ESPEJO'
  | 'UNIT_ECON'
  | 'CHATS_Y_BALANCE';

type OrderSubFilter = 'ALL_PENDING' | 'READY_GREEN' | 'NEEDS_RESCUE';

const HUMAN_ALERT_LABELS: Record<string, string> = {
  STOCK_CRITICO_PAUTA_ACTIVA: 'Inventario por Agotarse con Anuncio Activo',
  CIUDAD_TOXICA_DETECTADA: 'Ciudad con Alta Tasa de Devolución (>35%)',
  PEDIDO_ROJO_BLOQUEADO: 'Envío Perdedor Frenado a Tiempo',
  PIVOTE_PREPAGO_ACEPTADO: 'Cliente Aceptó Pagar por Adelantado (-7%)',
  NOVEDAD_FRESCA_ALTO_TICKET: 'Paquete de Alto Valor Detenido (<2h)'
};

const HUMAN_SCRIPT_LABELS: Record<string, string> = {
  GUION_1_VERDE: 'Confirmación en 1 Toque (Cliente Confiable)',
  GUION_1B_UPSELL_2X: 'Oferta Automática Combo 2x Mismo Envío',
  GUION_2_AMARILLO: 'Solicitud de Referencia y Horario con Efectivo',
  GUION_3_ROJO: 'Oferta 7% Descuento por Pago Anticipado',
  GUION_4_NOVEDAD_24H: 'Rescate de Paquete en Transportadora (<24h)',
  PING: 'Verificación de WhatsApp en Vivo'
};

export function App() {
  const [state, setState] = useState<DashboardState | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('SEMAFORO');
  const [commsChannel, setCommsChannel] = useState<'WHATSAPP' | 'TELEGRAM'>('WHATSAPP');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Real-time SSE connection status
  const [sseConnected, setSseConnected] = useState<boolean>(false);
  const [lastRealtimeEvent, setLastRealtimeEvent] = useState<string>('Conectando flujo en tiempo real...');

  // Expandable formula explanation & simulation drawer per order
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [simButtonsOrderIds, setSimButtonsOrderIds] = useState<Record<string, boolean>>({});
  const [simulatorDrawerOpen, setSimulatorDrawerOpen] = useState<boolean>(false);
  const [orderSubFilter, setOrderSubFilter] = useState<OrderSubFilter>('ALL_PENDING');
  const [customFormOpen, setCustomFormOpen] = useState<boolean>(false);
  const [customCity, setCustomCity] = useState<string>('Quito');
  const [customSku, setCustomSku] = useState<string>('NBP-SAUVAGE-1X');
  const [customHuellaPct, setCustomHuellaPct] = useState<number>(82);

  // Unit Economics Calculator State
  const [selectedSku, setSelectedSku] = useState<string>('NBP-SAUVAGE-1X');
  const [customCpa, setCustomCpa] = useState<number>(6);
  const [unitEconReport, setUnitEconReport] = useState<UnitEconomicsReport | null>(null);

  // Modals: Dropi OAuth, WhatsApp QR, Mobile PWA App Installer, Official Dropi Guide Viewer
  const [oauthModalUrl, setOauthModalUrl] = useState<string | null>(null);
  const [waQrModalOpen, setWaQrModalOpen] = useState<boolean>(false);
  const [waTestPhoneInput, setWaTestPhoneInput] = useState<string>('');
  const [mobileModalOpen, setMobileModalOpen] = useState<boolean>(false);
  const [mobileAccess, setMobileAccess] = useState<MobileAccessInfo | null>(null);
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [activeGuideModalOrder, setActiveGuideModalOrder] = useState<OrderEval | null>(null);
  const [copiedGuide, setCopiedGuide] = useState<boolean>(false);

  const showNotice = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  }, []);

  const fetchState = useCallback(async () => {
    try {
      const resp = await fetch('/api/state');
      if (!resp.ok) return;
      const data = (await resp.json()) as DashboardState;
      setState(data);
    } catch {
      // Offline resilient
    }
  }, []);

  const fetchUnitEconomics = useCallback(async (sku: string, countryCode: string, cpa: number) => {
    try {
      const resp = await fetch(
        `/api/unit-economics/${encodeURIComponent(sku)}?country=${countryCode}&cpa=${cpa}`
      );
      const data = (await resp.json()) as { ok: boolean; report: UnitEconomicsReport };
      if (data.ok) {
        setUnitEconReport(data.report);
      }
    } catch {
      // Ignore
    }
  }, []);

  // PWA Install Prompt Listener
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Real-Time Server-Sent Events (SSE) Live Push + Fallback Sync
  useEffect(() => {
    void fetchState();
    if (window.location.search.includes('oauth=connected')) {
      showNotice('Sesión OAuth 2.1 de Dropi MCP Oficial conectada en vivo.');
      window.history.replaceState({}, '', '/');
    }

    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/stream');
      es.addEventListener('connected', (ev) => {
        setSseConnected(true);
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as { reason?: string };
          if (parsed.reason) setLastRealtimeEvent(parsed.reason);
        } catch {
          setLastRealtimeEvent('Transmisión en vivo activa');
        }
      });
      es.addEventListener('state_updated', (ev) => {
        setSseConnected(true);
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as { reason?: string };
          if (parsed.reason) setLastRealtimeEvent(parsed.reason);
        } catch {
          // Ignore
        }
        void fetchState();
      });
      es.onerror = () => {
        setSseConnected(false);
      };
    } catch {
      setSseConnected(false);
    }

    // Gentle safety fallback poll every 12s only if SSE drops
    const fallbackTimer = setInterval(() => {
      void fetchState();
    }, 12000);

    return () => {
      es?.close();
      clearInterval(fallbackTimer);
    };
  }, [fetchState, showNotice]);

  useEffect(() => {
    if (state && activeTab === 'UNIT_ECON') {
      void fetchUnitEconomics(selectedSku, state.activeCountry.code, customCpa);
    }
  }, [activeTab, selectedSku, customCpa, state, fetchUnitEconomics]);

  const toggleOrderFormula = (orderId: string) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const handleCountryChange = async (countryCode: string) => {
    setBusyAction('country');
    await fetch('/api/config/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ countryCode })
    });
    await fetchState();
    setBusyAction(null);
    showNotice(`País activo cambiado a ${countryCode}: moneda, transportadoras y métodos de pago actualizados.`);
  };

  const handleOpenDropiOAuth = async () => {
    const resp = await fetch('/api/oauth/dropi/start');
    const data = (await resp.json()) as { authorizeUrl: string };
    setOauthModalUrl(data.authorizeUrl);
  };

  const handleOpenWaQrModal = async () => {
    setWaQrModalOpen(true);
    if (state?.whatsappQr?.testRecipientPhone && !waTestPhoneInput) {
      setWaTestPhoneInput(state.whatsappQr.testRecipientPhone);
    }
    if (state?.whatsappQr?.status !== 'CONNECTED') {
      await fetch('/api/whatsapp/qr/start', { method: 'POST' });
      await fetchState();
    }
  };

  const handleOpenMobileAppModal = async () => {
    setMobileModalOpen(true);
    try {
      const resp = await fetch('/api/mobile-access');
      const data = (await resp.json()) as MobileAccessInfo & { ok: boolean };
      if (data.ok) setMobileAccess(data);
    } catch {
      // Ignore
    }
  };

  const handleInstallNativePwa = async () => {
    if (!installPromptEvent) return;
    await installPromptEvent.prompt();
    const choice = await installPromptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPromptEvent(null);
      showNotice('DropiShield OS instalado como aplicación en tu dispositivo.');
    }
  };

  const handleSaveWaTestPhone = async (sendPing: boolean) => {
    setBusyAction('wa-test-phone');
    const resp = await fetch('/api/whatsapp/qr/test-phone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: waTestPhoneInput, sendPing })
    });
    const data = (await resp.json()) as { pingSent?: boolean };
    await fetchState();
    setBusyAction(null);
    showNotice(
      data.pingSent
        ? `Mensaje real enviado a ${waTestPhoneInput} desde tu WhatsApp vinculado.`
        : `Número de destino para pruebas guardado: ${waTestPhoneInput || 'solo simulador'}`
    );
  };

  const handleLogoutWaQr = async () => {
    await fetch('/api/whatsapp/qr/logout', { method: 'POST' });
    await fetchState();
    showNotice('Sesión QR de WhatsApp desconectada.');
  };

  const handleResetSandbox = async () => {
    setBusyAction('reset');
    await fetch('/api/sandbox/reset', { method: 'POST' });
    await fetchState();
    setBusyAction(null);
    showNotice('Datos de demostración reiniciados a su estado base limpio.');
  };

  const handleSimulateBenchmarkOrder = async (preset: 'VERDE' | 'AMARILLO' | 'ROJO') => {
    setBusyAction(`sim-${preset}`);
    const presets = {
      VERDE: {
        shopifyOrderNumber: `#109${Math.floor(Math.random() * 9 + 1)}`,
        customerName: 'Cliente #08',
        customerPhone: '0998451288',
        city: 'Quito',
        sku: 'NBP-SAUVAGE-1X',
        productTitle: 'Perfume Sauvage Eau de Parfum 100ml (Ejemplo Venta $39.99)',
        salePriceTotal: 35.0,
        supplierCostUnit: 12.0,
        cpaUsd: 6.0,
        overrideProbability: 0.85,
        overrideOutboundFreight: 5.0,
        overrideTotalReturnFreight: 7.5
      },
      AMARILLO: {
        shopifyOrderNumber: `#110${Math.floor(Math.random() * 9 + 1)}`,
        customerName: 'Cliente #09',
        customerPhone: '0986123454',
        city: 'Manta',
        sku: 'NBP-KHAMRAHQ-1X',
        productTitle: 'Perfume Árabe Khamrah Qahwa 100ml (Ejemplo Venta $46.99)',
        salePriceTotal: 35.0,
        supplierCostUnit: 12.0,
        cpaUsd: 6.0,
        overrideProbability: 0.6,
        overrideOutboundFreight: 5.5,
        overrideTotalReturnFreight: 8.0
      },
      ROJO: {
        shopifyOrderNumber: `#111${Math.floor(Math.random() * 9 + 1)}`,
        customerName: 'Cliente #10',
        customerPhone: '0961239821',
        city: 'Zona Rural Esmeraldas',
        sku: 'NBP-COMBOREYNOCHE-1X',
        productTitle: 'Combo Trío Rey de la Noche EDP (Ejemplo Venta $83.99)',
        salePriceTotal: 35.0,
        supplierCostUnit: 12.0,
        cpaUsd: 6.0,
        overrideProbability: 0.3,
        overrideOutboundFreight: 7.5,
        overrideTotalReturnFreight: 12.0
      }
    };

    await fetch('/api/orders/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(presets[preset])
    });
    await fetchState();
    setCommsChannel(preset === 'ROJO' ? 'TELEGRAM' : 'WHATSAPP');
    setBusyAction(null);
    showNotice(`Pedido ${preset} evaluado en vivo y mensaje automático enviado.`);
  };

  const handleSubmitCustomOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!state) return;
    setBusyAction('custom-order');
    const prod = state.catalog.find((c) => c.sku === customSku) || state.catalog[0];
    await fetch('/api/orders/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shopifyOrderNumber: `#12${Math.floor(10 + Math.random() * 89)}`,
        customerName: 'Cliente Prueba Personalizada',
        customerPhone: '0993216548',
        city: customCity,
        sku: prod.sku,
        productTitle: prod.title,
        salePriceTotal: prod.salePrice1x,
        supplierCostUnit: prod.supplierCost,
        cpaUsd: prod.avgCpaUsd || 6,
        overrideProbability: Math.max(0.05, Math.min(0.99, customHuellaPct / 100))
      })
    });
    await fetchState();
    setCustomFormOpen(false);
    setBusyAction(null);
    showNotice(`Pedido personalizado de ${prod.shortTitle} hacia ${customCity} evaluado en vivo.`);
  };

  const handleBuyerWhatsAppClick = async (
    orderId: string,
    action: 'CONFIRM_GREEN' | 'ACCEPT_UPSELL_2X' | 'PROVIDE_YELLOW_REF' | 'ACCEPT_RED_PREPAID_7PCT'
  ) => {
    setBusyAction(`${orderId}-${action}`);
    await fetch(`/api/orders/${orderId}/whatsapp-action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action })
    });
    await fetchState();
    if (action === 'ACCEPT_RED_PREPAID_7PCT') {
      setCommsChannel('TELEGRAM');
      showNotice('Cliente aceptó pagar por adelantado (-7%) -> Alerta P0 enviada a tu Telegram.');
    } else if (action === 'CONFIRM_GREEN') {
      setCommsChannel('WHATSAPP');
      showNotice('Cliente confirmó envío -> Oferta automática de Combo 2x enviada por WhatsApp.');
    } else {
      showNotice('Respuesta del cliente registrada y orden actualizada en vivo.');
    }
    setBusyAction(null);
  };

  const handleDispatchGuide = async (orderId: string) => {
    setBusyAction(`guide-${orderId}`);
    const resp = await fetch(`/api/orders/${orderId}/dispatch-guide`, { method: 'POST' });
    const data = (await resp.json()) as {
      ok: boolean;
      guideNumber?: string;
      order?: OrderEval;
      error?: string;
    };
    await fetchState();
    setBusyAction(null);
    if (data.ok) {
      if (data.order) {
        setActiveGuideModalOrder(data.order);
      }
      showNotice(`Guía oficial generada: ${data.guideNumber}`);
    } else {
      showNotice(data.error || 'No se pudo generar la guía');
    }
  };

  const handleApproveHitlAlert = async (alert: P0Alert) => {
    setBusyAction(`hitl-${alert.alertId}`);
    const resp = await fetch(`/api/alerts/${alert.alertId}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hitlToken: alert.hitlToken })
    });
    const data = (await resp.json()) as { ok: boolean; executionLog?: string; error?: string };
    await fetchState();
    setBusyAction(null);
    if (data.ok) {
      showNotice(data.executionLog || 'Acción supervisada aprobada y ejecutada.');
    } else {
      showNotice(data.error || 'Error validando firma de seguridad');
    }
  };

  const handleSendRealWhatsAppForOrder = async (order: OrderEval) => {
    setBusyAction(`send-wa-${order.orderId}`);
    const resp = await fetch(`/api/orders/${encodeURIComponent(order.orderId)}/send-whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const data = (await resp.json()) as {
      ok: boolean;
      whatsappMessage?: { provider?: string; phoneMasked?: string };
    };
    await fetchState();
    setBusyAction(null);
    if (data.whatsappMessage?.provider === 'WHATSAPP_QR_NORMAL_LINKED') {
      const kindLabel =
        order.semaphore === 'ROJO'
          ? 'Rescate con 7% de descuento'
          : order.semaphore === 'AMARILLO'
            ? 'Solicitud de referencia de dirección'
            : 'Confirmación + botones 1 toque';
      showNotice(
        `${kindLabel} enviado por WhatsApp real a ${data.whatsappMessage.phoneMasked || 'tu celular vinculado'}.`
      );
    } else {
      showNotice(
        'Mensaje registrado en el historial (conecta tu WhatsApp QR arriba para envío real al celular).'
      );
    }
  };

  const handleFailoverSku = async (sku: string) => {
    setBusyAction(`failover-${sku}`);
    const resp = await fetch(`/api/supplier-router/failover/${encodeURIComponent(sku)}`, {
      method: 'POST'
    });
    const data = (await resp.json()) as {
      ok: boolean;
      switched?: MirrorSupplierItem;
      error?: string;
    };
    await fetchState();
    setBusyAction(null);
    if (data.ok && data.switched) {
      showNotice(
        `Campaña salvada sin apagar Meta Ads: ${data.switched.productShortTitle} cambió a ${data.switched.mirrorWarehouseName} (${data.switched.mirrorStock} uds).`
      );
    } else {
      showNotice(data.error || 'No se pudo activar la bodega espejo.');
    }
  };

  const handleFailoverAllCritical = async () => {
    setBusyAction('failover-all');
    const resp = await fetch('/api/supplier-router/failover-all', { method: 'POST' });
    const data = (await resp.json()) as { ok: boolean; count?: number };
    await fetchState();
    setBusyAction(null);
    if (data.ok) {
      showNotice(
        `${data.count || 0} campañas ganadoras salvadas con relevo automático a Bodegas Espejo y notificadas en Telegram.`
      );
    }
  };

  const handleGeoRerouteOrder = async (orderId: string) => {
    setBusyAction(`reroute-${orderId}`);
    const resp = await fetch(`/api/supplier-router/reroute-order/${encodeURIComponent(orderId)}`, {
      method: 'POST'
    });
    const data = (await resp.json()) as {
      ok: boolean;
      opportunity?: GeoRoutingOpp;
      error?: string;
    };
    await fetchState();
    setBusyAction(null);
    if (data.ok && data.opportunity) {
      showNotice(
        `Pedido ${data.opportunity.shopifyOrderNumber} cambiado a despacho local 24h (${data.opportunity.toWarehouseCity}): ganas +$${data.opportunity.extraProfitPerOrderUsd.toFixed(2)} extra.`
      );
    } else {
      showNotice(data.error || 'No se pudo re-enrutar el pedido.');
    }
  };

  const handleRescueNovedad = async (novedadId: string) => {
    setBusyAction(`nov-${novedadId}`);
    const resp = await fetch(`/api/novedades/${novedadId}/rescue`, { method: 'POST' });
    const data = (await resp.json()) as {
      ok: boolean;
      whatsappMessage?: { provider?: string; phoneMasked?: string };
    };
    await fetchState();
    setCommsChannel('WHATSAPP');
    setBusyAction(null);
    if (data.whatsappMessage?.provider === 'WHATSAPP_QR_NORMAL_LINKED') {
      showNotice(
        `WhatsApp real + botones interactivos enviados a ${data.whatsappMessage.phoneMasked || 'tu número vinculado'}.`
      );
    } else {
      showNotice(
        'Rescate registrado en el panel (conecta WhatsApp QR arriba si deseas envío real al teléfono).'
      );
    }
  };

  if (!state) {
    return (
      <div className="min-h-screen bg-[#f5f5f7] flex items-center justify-center p-6">
        <div className="bg-white rounded-[24px] px-8 py-7 max-w-sm w-full text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-[#1d1d1f] text-white flex items-center justify-center mx-auto">
            <Shield className="w-5 h-5" />
          </div>
          <div className="font-display text-lg font-semibold text-[#1d1d1f]">
            Abriendo DropiShield OS
          </div>
          <p className="text-sm text-[#515154]">
            Sincronizando sesión única con Dropi MCP y tablero en tiempo real...
          </p>
        </div>
      </div>
    );
  }

  const pendingAlerts = state.p0Alerts.filter((a) => a.status === 'PENDING_HITL');
  const sym = state.activeCountry.currencySymbol || '$';
  const mirrorSuppliers = state.mirrorSuppliers || [];
  const geoOpps = state.geoRoutingOpportunities || [];
  const criticalMirrorCount = mirrorSuppliers.filter((m) => m.isCriticalStockoutRisk).length;
  const totalSmartRouterBadge = criticalMirrorCount + geoOpps.length;
  const dispatchedOrders = state.orders.filter((o) => Boolean(o.guideNumber) || o.guideStatus === 'DISPATCHED');
  const pendingOrders = state.orders.filter((o) => !o.guideNumber && o.guideStatus !== 'DISPATCHED');
  const greenPendingCount = pendingOrders.filter((o) => o.semaphore === 'VERDE').length;
  const rescuePendingCount = pendingOrders.filter((o) => o.semaphore !== 'VERDE').length;
  const filteredPendingOrders = pendingOrders.filter((o) => {
    if (orderSubFilter === 'READY_GREEN') return o.semaphore === 'VERDE';
    if (orderSubFilter === 'NEEDS_RESCUE') return o.semaphore !== 'VERDE';
    return true;
  });

  const renderCommsFeed = () => (
    <div className="bg-white rounded-[24px] overflow-hidden flex flex-col h-fit max-h-[800px]">
      <div className="px-5 pt-5 pb-3 border-b border-[#e8e8ed]">
        <h2 className="font-display text-base font-semibold text-[#1d1d1f]">
          Mensajes Reales Enviados en Vivo
        </h2>
        <p className="text-xs text-[#515154] mt-0.5">
          Lo que reciben tus compradores en WhatsApp y las emergencias que llegan a tu celular en Telegram.
        </p>

        <div className="mt-3 grid grid-cols-2 gap-1.5 bg-[#f5f5f7] p-1 rounded-full">
          <button
            type="button"
            onClick={() => setCommsChannel('WHATSAPP')}
            className={`py-1.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              commsChannel === 'WHATSAPP'
                ? 'bg-[#1d1d1f] text-white'
                : 'text-[#515154] hover:text-[#1d1d1f]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            WhatsApp ({state.whatsappFeed.length})
          </button>
          <button
            type="button"
            onClick={() => setCommsChannel('TELEGRAM')}
            className={`py-1.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              commsChannel === 'TELEGRAM'
                ? 'bg-[#1d1d1f] text-white'
                : 'text-[#515154] hover:text-[#1d1d1f]'
            }`}
          >
            <OctagonAlert className="w-3.5 h-3.5" />
            Telegram P0 ({state.telegramFeed.length})
          </button>
        </div>
      </div>

      <div className="p-4 overflow-y-auto space-y-3 flex-1">
        {commsChannel === 'WHATSAPP' &&
          state.whatsappFeed.map((m) => (
            <div key={m.messageId} className="bg-[#f5f5f7] rounded-[18px] p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#067647] bg-[#eaf8f0] px-2.5 py-0.5 rounded-full text-[11px]">
                  {HUMAN_SCRIPT_LABELS[m.scriptType] || m.scriptType}
                </span>
                <span className="font-mono text-[11px] text-[#6e6e73]">{m.phoneMasked}</span>
              </div>
              <p className="text-[#1d1d1f] leading-relaxed">{m.bodyText}</p>
              {m.buttons.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {m.buttons.map((b, i) => (
                    <span
                      key={b}
                      className="px-2.5 py-1 rounded-full bg-white text-[11px] font-medium text-[#0066cc]"
                    >
                      {i + 1}. {b}
                    </span>
                  ))}
                </div>
              )}
              {m.customerResponse && (
                <div className="mt-1.5 px-3 py-2 rounded-xl bg-[#eaf8f0] text-[11px] font-medium text-[#067647]">
                  Respuesta recibida del cliente: {m.customerResponse}
                </div>
              )}
            </div>
          ))}

        {commsChannel === 'TELEGRAM' &&
          state.telegramFeed.map((t) => (
            <div
              key={t.notificationId}
              className="bg-[#f5f5f7] rounded-[18px] p-3.5 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#0066cc] bg-white px-2.5 py-0.5 rounded-full">
                  {t.kind === 'P0_CRITICAL_ALERT'
                    ? 'Emergencia P0 al Celular del Dueño'
                    : 'Resumen Diario 8AM / 7PM'}
                </span>
                <span className="text-[#6e6e73]">1 Toque</span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-[#1d1d1f] leading-relaxed">
                {t.text.replace(/\*/g, '')}
              </pre>
              {t.inlineButtons.length > 0 && (
                <div className="flex flex-col gap-1.5 pt-1">
                  {t.inlineButtons.map((b) => (
                    <span
                      key={b}
                      className="text-center px-3 py-1.5 rounded-full bg-white text-[11px] font-semibold text-[#1d1d1f]"
                    >
                      {b}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] flex flex-col safe-bottom xl:pb-10">
      {/* Frosted Cupertino Top Navigation Bar (Matches NOVAPEX Apple Ink Signature) */}
      <header className="sticky top-0 z-40 bg-[#1d1d1f]/90 backdrop-blur-xl border-b border-[#333336] text-[#f5f5f7]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 min-h-[54px] py-2 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <img
              src="/novapex-icon.png"
              alt="NOVAPEX"
              className="w-8 h-8 rounded-lg object-cover bg-white/10"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display font-semibold text-sm sm:text-base tracking-tight text-white">
                  DropiShield OS
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-medium text-emerald-300">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      sseConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                    }`}
                  />
                  {sseConnected ? 'EN VIVO' : 'SINCRONIZANDO'}
                </span>
              </div>
              <div className="text-[11px] text-[#a1a1a6] hidden md:block truncate max-w-[420px]">
                NOVAPEX Parfums · Tienda #112023 · {lastRealtimeEvent}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {/* Country Selector Pill (11 Dropi Countries) */}
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 text-xs text-white">
              <Globe className="w-3.5 h-3.5 text-[#a1a1a6]" />
              <select
                aria-label="País de operación Dropi"
                value={state.activeCountry.code}
                onChange={(e) => void handleCountryChange(e.target.value)}
                disabled={busyAction === 'country'}
                className="bg-transparent font-medium text-white focus:outline-none cursor-pointer"
              >
                {state.availableCountries.map((c) => (
                  <option key={c.code} value={c.code} className="text-[#1d1d1f]">
                    {c.code} · {c.name} ({c.currency})
                  </option>
                ))}
              </select>
            </div>

            {/* Mobile App / PWA Install Pill */}
            <button
              type="button"
              onClick={() => void handleOpenMobileAppModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs font-medium transition-colors"
            >
              <Smartphone className="w-3.5 h-3.5 text-sky-300" />
              <span className="hidden sm:inline">App Celular</span>
            </button>

            {/* Normal WhatsApp QR Connection Pill */}
            <button
              type="button"
              onClick={() => void handleOpenWaQrModal()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                state.whatsappQr?.status === 'CONNECTED'
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-white/12 text-white hover:bg-white/20'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>
                {state.whatsappQr?.status === 'CONNECTED'
                  ? `WhatsApp Activo`
                  : 'Vincular WhatsApp'}
              </span>
            </button>

            {/* Official Dropi MCP OAuth Connection Pill */}
            <button
              type="button"
              onClick={() => void handleOpenDropiOAuth()}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                !state.sandboxMode
                  ? 'bg-[#0071e3] text-white hover:bg-[#0077ed]'
                  : 'bg-[#0071e3] text-white hover:bg-[#0077ed]'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{state.sandboxMode ? 'Conectar Dropi MCP' : 'Dropi MCP Activo'}</span>
            </button>

            {/* Reset Demo Data */}
            <button
              type="button"
              onClick={() => void handleResetSandbox()}
              title="Reiniciar demostración a valores limpios"
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'reset' ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Live Action Notice */}
      {toast && (
        <div className="bg-[#0071e3] text-white text-xs sm:text-sm font-medium px-4 py-2.5 text-center">
          {toast}
        </div>
      )}

      <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-5 space-y-5 flex-1">
        {/* Live Closed-Loop Pipeline Status (Helps any viewer understand the 4-part system in 5 seconds) */}
        <section className="bg-white rounded-[24px] p-4 sm:px-6 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-semibold text-[#1d1d1f]">
              Cabina de Protección de Ganancias Contra Entrega
            </h1>
            <p className="text-xs sm:text-sm text-[#515154]">
              Cada pedido que entra pasa por 4 filtros automáticos para que nunca despaches a pérdida ni quemes dinero en anuncios sin stock.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f5f5f7] font-medium text-[#1d1d1f]">
              <Wifi className="w-3.5 h-3.5 text-[#067647]" />
              1. Dropi MCP: {!state.sandboxMode ? 'OAuth en Vivo' : 'Modo Demo Auditado'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f5f5f7] font-medium text-[#1d1d1f]">
              <MessageSquare className="w-3.5 h-3.5 text-[#067647]" />
              2. WhatsApp:{' '}
              {state.whatsappQr?.status === 'CONNECTED'
                ? state.whatsappQr.connectedPhone
                : 'Simulador + Web'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f5f5f7] font-medium text-[#1d1d1f]">
              <OctagonAlert className="w-3.5 h-3.5 text-[#0071e3]" />
              3. Telegram P0:{' '}
              {state.telegramStatus?.hasChatId ? 'Celular Vinculado' : 'Listo para vincular'}
            </span>
          </div>
        </section>

        {/* 4 Self-Explanatory Financial Metrics (Every number explains clearly WHAT it means) */}
        <section className="bg-white rounded-[24px] overflow-hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#e8e8ed]">
            <div className="p-5 space-y-1.5">
              <div className="text-xs font-semibold text-[#515154]">
                Dinero Ahorrado en Envíos Perdedores
              </div>
              <div className="font-display text-2xl sm:text-3xl font-semibold num-tabular text-[#067647]">
                USD ${state.kpis.savedFreightUsd.toFixed(2)}
              </div>
              <p className="text-xs text-[#6e6e73] leading-relaxed">
                Fletes de ida y vuelta que evitaste perder al frenar pedidos de alto riesgo antes de despacharlos.
              </p>
            </div>

            <div className="p-5 space-y-1.5">
              <div className="text-xs font-semibold text-[#515154]">
                Ventas Rescatadas sin Riesgo
              </div>
              <div className="font-display text-2xl sm:text-3xl font-semibold num-tabular text-[#1d1d1f]">
                USD ${state.kpis.rescuedPrepaidUsd.toFixed(2)}
              </div>
              <p className="text-xs text-[#6e6e73] leading-relaxed">
                Clientes riesgosos que pagaron por adelantado ({state.activeCountry.prepaidMethods}) más combos 2x aceptados.
              </p>
            </div>

            <div className="p-5 space-y-1.5">
              <div className="text-xs font-semibold text-[#515154]">
                Presupuesto de Anuncios Protegido
              </div>
              <div className="font-display text-2xl sm:text-3xl font-semibold num-tabular text-[#0071e3]">
                USD ${state.kpis.protectedAdSpendUsd.toFixed(2)}
              </div>
              <p className="text-xs text-[#6e6e73] leading-relaxed">
                Gasto en Meta Ads frenado a tiempo cuando un producto bajó de 15 unidades o una ciudad devolvió más del 35%.
              </p>
            </div>

            <div className="p-5 space-y-1.5">
              <div className="text-xs font-semibold text-[#515154]">
                Paquetes en Novedad por Salvar (&lt;24h)
              </div>
              <div className="font-display text-2xl sm:text-3xl font-semibold num-tabular text-[#b54708]">
                {state.kpis.novedadesUnder24hCount} urgentes · ${state.kpis.novedadesMoneyAtRiskUsd.toFixed(0)}
              </div>
              <p className="text-xs text-[#6e6e73] leading-relaxed">
                Pedidos con problema de entrega hoy. Si el cliente responde antes de 24h evitamos que regresen a bodega.
              </p>
            </div>
          </div>
        </section>

        {/* 6 Single-Purpose Sections (Zero Mixing — Each Tab Has One Clear Job!) */}
        <nav
          aria-label="Secciones principales"
          className="hidden md:flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-[22px] w-full"
        >
          {(
            [
              {
                id: 'SEMAFORO',
                label: `1. Pedidos Nuevos (${pendingOrders.length})`,
                icon: Shield
              },
              {
                id: 'GUIAS',
                label: `2. Guías Generadas (${dispatchedOrders.length})`,
                icon: Truck
              },
              {
                id: 'NOVEDADES',
                label: `3. Novedades en Ruta <24h (${state.novedades.length})`,
                icon: Clock
              },
              {
                id: 'P0_ADS',
                label: `4. Escudo Meta Ads y P0 (${pendingAlerts.length})`,
                icon: ShieldAlert
              },
              {
                id: 'BODEGAS_ESPEJO',
                label: `5. Bodegas Espejo y Ruteo 24h (${totalSmartRouterBadge})`,
                icon: RefreshCw
              },
              {
                id: 'UNIT_ECON',
                label: '6. Calculadora y Combos',
                icon: Calculator
              },
              {
                id: 'CHATS_Y_BALANCE',
                label: '7. Chats en Vivo y Balance 30d',
                icon: MessageSquare
              }
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#1d1d1f] text-white'
                    : 'text-[#515154] hover:text-[#1d1d1f] hover:bg-[#f5f5f7]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Dedicated Single-Purpose Workspace (Full Width — No Mixed Sidebars!) */}
        <main className="space-y-4 scroll-mt-20">
          <div className="space-y-4">
            {/* =====================================================================
                APARTADO 1: PEDIDOS NUEVOS PENDIENTES (SEMÁFORO PRE-DESPACHO)
               ===================================================================== */}
            {activeTab === 'SEMAFORO' && (
              <div className="space-y-4">
                {/* Clear Objective Header + Sub-filters + Optional Simulator Toggle */}
                <div className="bg-white rounded-[24px] p-5 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#f5f5f7] text-[11px] font-semibold text-[#515154]">
                        APARTADO 1 · ANTES DE ENVIAR A TRANSPORTADORA
                      </div>
                      <h2 className="font-display text-lg font-semibold text-[#1d1d1f]">
                        Pedidos Nuevos por Revisar, Confirmar o Rescatar
                      </h2>
                      <p className="text-xs sm:text-sm text-[#515154]">
                        <strong>Objetivo único:</strong> Decidir qué pedidos nuevos conviene despachar hoy (<strong>Verdes</strong>) y a cuáles enviarles mensaje de validación o rescate con 7% de descuento por WhatsApp (<strong>Amarillos y Rojos</strong>). Cuando generas una guía, el pedido pasa automáticamente al apartado <strong>2. Guías Generadas</strong>.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSimulatorDrawerOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] text-xs font-semibold text-[#1d1d1f] self-start md:self-auto shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {simulatorDrawerOpen ? 'Ocultar simulador de pruebas' : 'Simular un pedido nuevo'}
                    </button>
                  </div>

                  {/* Sub-filter Pills so Green Ready Orders Don't Mix with Rescue Orders */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#e8e8ed]">
                    <button
                      type="button"
                      onClick={() => setOrderSubFilter('ALL_PENDING')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        orderSubFilter === 'ALL_PENDING'
                          ? 'bg-[#1d1d1f] text-white'
                          : 'bg-[#f5f5f7] text-[#515154] hover:text-[#1d1d1f]'
                      }`}
                    >
                      Todos los pendientes ({pendingOrders.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderSubFilter('READY_GREEN')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        orderSubFilter === 'READY_GREEN'
                          ? 'bg-[#067647] text-white'
                          : 'bg-[#eaf8f0] text-[#067647] hover:opacity-90'
                      }`}
                    >
                      Verdes · Listos para Guía ({greenPendingCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderSubFilter('NEEDS_RESCUE')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        orderSubFilter === 'NEEDS_RESCUE'
                          ? 'bg-[#b42318] text-white'
                          : 'bg-[#fef0ef] text-[#b42318] hover:opacity-90'
                      }`}
                    >
                      Amarillos y Rojos · Por Validar o Rescatar en WhatsApp ({rescuePendingCount})
                    </button>
                  </div>

                  {/* Collapsible Simulator Laboratory (Kept 100% Functional Without Cluttering Real Orders) */}
                  {simulatorDrawerOpen && (
                    <div className="rounded-[20px] bg-[#f5f5f7] p-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="text-xs text-[#515154]">
                          <strong className="text-[#1d1d1f]">Laboratorio de prueba en vivo:</strong> Crea un pedido de ejemplo y envía el mensaje real con botones a tu WhatsApp vinculado:
                        </div>
                        <button
                          type="button"
                          onClick={() => setCustomFormOpen((v) => !v)}
                          className="text-xs font-semibold text-[#0066cc] hover:opacity-80 self-start sm:self-auto"
                        >
                          {customFormOpen ? 'Ocultar formulario personalizado' : 'Elegir otro producto / ciudad'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleSimulateBenchmarkOrder('VERDE')}
                          className="text-left p-3.5 rounded-[16px] bg-white hover:bg-[#eaf8f0]/60 transition-colors space-y-1 border border-[#067647]/20"
                        >
                          <div className="flex items-center justify-between text-xs font-bold text-[#067647]">
                            <span>Simular Pedido VERDE</span>
                            <Play className="w-3.5 h-3.5" />
                          </div>
                          <div className="font-mono text-sm font-bold text-[#067647] num-tabular">
                            UE +$13.28 · Quito (85%)
                          </div>
                        </button>

                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleSimulateBenchmarkOrder('AMARILLO')}
                          className="text-left p-3.5 rounded-[16px] bg-white hover:bg-[#fef4e6]/60 transition-colors space-y-1 border border-[#b54708]/20"
                        >
                          <div className="flex items-center justify-between text-xs font-bold text-[#b54708]">
                            <span>Simular Pedido AMARILLO</span>
                            <Play className="w-3.5 h-3.5" />
                          </div>
                          <div className="font-mono text-sm font-bold text-[#b54708] num-tabular">
                            UE +$4.90 · Manta (60%)
                          </div>
                        </button>

                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleSimulateBenchmarkOrder('ROJO')}
                          className="text-left p-3.5 rounded-[16px] bg-white hover:bg-[#fef0ef]/60 transition-colors space-y-1 border border-[#b42318]/20"
                        >
                          <div className="flex items-center justify-between text-xs font-bold text-[#b42318]">
                            <span>Simular Pedido ROJO</span>
                            <Play className="w-3.5 h-3.5" />
                          </div>
                          <div className="font-mono text-sm font-bold text-[#b42318] num-tabular">
                            UE -$7.95 · Rural (30%)
                          </div>
                        </button>
                      </div>

                      {customFormOpen && (
                        <form
                          onSubmit={(e) => void handleSubmitCustomOrder(e)}
                          className="bg-white rounded-[16px] p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                        >
                          <div>
                            <label className="block text-xs font-semibold text-[#515154] mb-1">
                              Perfume / Combo NOVAPEX
                            </label>
                            <select
                              value={customSku}
                              onChange={(e) => setCustomSku(e.target.value)}
                              className="w-full bg-[#f5f5f7] rounded-xl px-3 py-2 text-xs font-medium border border-[#d2d2d7]"
                            >
                              {state.catalog.map((c) => (
                                <option key={c.sku} value={c.sku}>
                                  {c.shortTitle} (${c.salePrice1x})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#515154] mb-1">
                              Ciudad destino
                            </label>
                            <input
                              type="text"
                              value={customCity}
                              onChange={(e) => setCustomCity(e.target.value)}
                              className="w-full bg-[#f5f5f7] rounded-xl px-3 py-2 text-xs font-medium border border-[#d2d2d7]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#515154] mb-1">
                              Historial cliente ({customHuellaPct}%)
                            </label>
                            <input
                              type="range"
                              min={15}
                              max={96}
                              value={customHuellaPct}
                              onChange={(e) => setCustomHuellaPct(Number(e.target.value))}
                              className="w-full accent-[#0071e3]"
                            />
                          </div>
                          <button
                            type="submit"
                            className="px-4 py-2 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold"
                          >
                            Evaluar Pedido Ahora
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </div>

                {/* Pending Orders List (Clean, Uncluttered, With Direct Real WhatsApp & Guide Actions!) */}
                {filteredPendingOrders.length === 0 ? (
                  <div className="bg-white rounded-[24px] p-8 text-center space-y-3">
                    <div className="text-sm font-semibold text-[#1d1d1f]">
                      No tienes pedidos pendientes en este filtro.
                    </div>
                    {dispatchedOrders.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('GUIAS')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0071e3] text-white text-xs font-semibold"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        Ver mis {dispatchedOrders.length} Guías Generadas
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredPendingOrders.map((o) => {
                      const isExpanded = Boolean(expandedOrderIds[o.orderId]);
                      const showSimBtns = Boolean(simButtonsOrderIds[o.orderId]);
                      const pct = Math.round(o.deliveryProbability * 100);
                      const delivered12 = Math.round(o.deliveryProbability * 12);

                      const pillConfig =
                        o.semaphore === 'VERDE'
                          ? {
                              bg: 'bg-[#eaf8f0]',
                              text: 'text-[#067647]',
                              label: 'VERDE · Cliente Confiable — Listo para Despachar',
                              whatToDo:
                                'Paso recomendado: Envíale la confirmación por WhatsApp (incluye oferta Combo 2x) o genera directamente su Guía Dropi.',
                              waBtnLabel: 'Enviar Confirmación WhatsApp',
                              waBtnColor: 'bg-[#eaf8f0] text-[#067647] hover:opacity-90'
                            }
                          : o.semaphore === 'AMARILLO'
                            ? {
                                bg: 'bg-[#fef4e6]',
                                text: 'text-[#b54708]',
                                label: 'AMARILLO · Riesgo Medio — Validar Dirección Primero',
                                whatToDo:
                                  'Paso obligatorio antes de enviar: Pide por WhatsApp referencia exacta de la casa y horario en que tendrá el efectivo listo.',
                                waBtnLabel: 'Enviar WhatsApp: Pedir Referencia y Horario',
                                waBtnColor: 'bg-[#b54708] text-white hover:opacity-95'
                              }
                            : {
                                bg: 'bg-[#fef0ef]',
                                text: 'text-[#b42318]',
                                label: 'ROJO · Alta Devolución — NO Enviar Contra Entrega',
                                whatToDo: `Paso de rescate: No arriesgues el flete contra entrega (daría pérdida). Envía este rescate por WhatsApp ofreciendo 7% de descuento si paga antes por ${state.activeCountry.prepaidMethods}.`,
                                waBtnLabel: 'Enviar WhatsApp de Rescate (-7% Prepago)',
                                waBtnColor: 'bg-[#b42318] text-white hover:opacity-95'
                              };

                      return (
                        <article
                          key={o.orderId}
                          className="bg-white rounded-[24px] p-5 space-y-4"
                        >
                          {/* Top Header: Order Identity + Plain-Spanish Semaphore Decision */}
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-bold text-[#1d1d1f]">
                                  Pedido {o.shopifyOrderNumber}
                                </span>
                                <span className="text-xs font-medium text-[#515154]">
                                  {o.customerLabel} ({o.phoneMasked})
                                </span>
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#515154] bg-[#f5f5f7] px-2.5 py-0.5 rounded-full">
                                  <Truck className="w-3 h-3" />
                                  {o.city} · {o.selectedCourier}
                                </span>
                              </div>
                              <h3 className="font-display text-base font-semibold text-[#1d1d1f]">
                                {o.productTitle}{' '}
                                <span className="font-mono text-sm font-normal text-[#515154]">
                                  ({o.quantity} {o.quantity === 1 ? 'unidad' : 'unidades'} · Cobro total {sym}
                                  {o.salePriceTotal.toFixed(2)})
                                </span>
                              </h3>
                            </div>

                            <span
                              className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold shrink-0 self-start ${pillConfig.bg} ${pillConfig.text}`}
                            >
                              {pillConfig.label}
                            </span>
                          </div>

                          {/* 3-Column Plain-Spanish Financial Explanation Box */}
                          <div className="bg-[#f5f5f7] rounded-[18px] p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="space-y-1.5">
                              <div className="text-xs font-semibold text-[#515154]">
                                1. Historial del comprador en Dropi
                              </div>
                              <div className="flex items-baseline gap-2">
                                <span className="font-mono text-xl font-bold num-tabular text-[#1d1d1f]">
                                  {pct}% confiable
                                </span>
                                <span className="text-xs text-[#6e6e73]">
                                  (~{delivered12} de 12 recibidos)
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-[#e8e8ed] overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    o.semaphore === 'VERDE'
                                      ? 'bg-[#067647]'
                                      : o.semaphore === 'AMARILLO'
                                        ? 'bg-[#b54708]'
                                        : 'bg-[#b42318]'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="text-xs font-semibold text-[#515154]">
                                2. Escenarios de tu bolsillo
                              </div>
                              <div className="text-xs text-[#1d1d1f] flex items-center justify-between">
                                <span>Si recibe, ganas limpio:</span>
                                <strong className="font-mono num-tabular text-[#067647]">
                                  +{sym}
                                  {o.netMarginIfDelivered.toFixed(2)}
                                </strong>
                              </div>
                              <div className="text-xs text-[#1d1d1f] flex items-center justify-between">
                                <span>Si devuelve, perderías:</span>
                                <strong className="font-mono num-tabular text-[#b42318]">
                                  -{sym}
                                  {o.lossIfReturned.toFixed(2)}
                                </strong>
                              </div>
                              <div className="text-[11px] text-[#6e6e73]">
                                Incluye producto (${o.supplierCostTotal.toFixed(2)}), flete (${o.outboundFreight.toFixed(2)}) y anuncio (${o.cpaUsd.toFixed(2)})
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="text-xs font-semibold text-[#515154] flex items-center justify-between">
                                <span>3. Ganancia Esperada Real (UE)</span>
                                <button
                                  type="button"
                                  onClick={() => toggleOrderFormula(o.orderId)}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0066cc] hover:opacity-80"
                                >
                                  <HelpCircle className="w-3 h-3" />
                                  {isExpanded ? 'Ocultar fórmula' : '¿Cómo se calcula?'}
                                </button>
                              </div>
                              <div
                                className={`font-mono text-2xl font-bold num-tabular ${
                                  o.expectedUtilityUsd >= 0 ? 'text-[#067647]' : 'text-[#b42318]'
                                }`}
                              >
                                {o.expectedUtilityUsd >= 0 ? '+' : '-'}
                                {sym}
                                {Math.abs(o.expectedUtilityUsd).toFixed(2)}
                              </div>
                              <div className="text-[11px] text-[#515154]">
                                {o.expectedUtilityUsd >= 0
                                  ? 'Promedio matemático a tu favor por envío.'
                                  : 'Despacharlo contra entrega da pérdida matemática.'}
                              </div>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="rounded-[16px] bg-[#f5f5f7] px-4 py-3 text-xs text-[#1d1d1f] space-y-1 border border-[#e8e8ed]">
                              <div className="font-semibold">
                                Desglose exacto de la Fórmula de Utilidad Esperada (UE):
                              </div>
                              <div className="font-mono text-[11.5px] text-[#515154]">
                                UE = ({o.deliveryProbability.toFixed(2)} × ${o.netMarginIfDelivered.toFixed(2)} ganancia si entrega) − ({(1 - o.deliveryProbability).toFixed(2)} × ${o.lossIfReturned.toFixed(2)} pérdida por flete retorno + anuncio) ={' '}
                                <strong className="text-[#1d1d1f]">
                                  {o.expectedUtilityUsd >= 0 ? '+' : '-'}$
                                  {Math.abs(o.expectedUtilityUsd).toFixed(2)} USD
                                </strong>
                              </div>
                            </div>
                          )}

                          {/* Crystal-Clear Action Box: "Qué hacer ahora" + Real Operational Buttons */}
                          <div className="rounded-[18px] border border-[#e8e8ed] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="text-xs text-[#1d1d1f] leading-relaxed max-w-2xl">
                              {pillConfig.whatToDo}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {/* REAL WHATSAPP SEND BUTTON ON EVERY ORDER (Verde, Amarillo, Rojo!) */}
                              <button
                                type="button"
                                disabled={busyAction === `send-wa-${o.orderId}`}
                                onClick={() => void handleSendRealWhatsAppForOrder(o)}
                                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold transition-opacity ${pillConfig.waBtnColor}`}
                              >
                                <Send className="w-3.5 h-3.5" />
                                {pillConfig.waBtnLabel}
                              </button>

                              {/* REAL 1-CLICK DROPI GUIDE BUTTON (Available when Ready or Prepaid Validated) */}
                              {(o.guideStatus === 'READY_1_CLICK' ||
                                o.guideStatus === 'PREPAID_VALIDATED_RELEASED') && (
                                <button
                                  type="button"
                                  disabled={busyAction === `guide-${o.orderId}`}
                                  onClick={() => void handleDispatchGuide(o.orderId)}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Generar Guía Dropi
                                </button>
                              )}

                              {/* Optional Toggle for Demo Simulation Replies (Kept Separate from Real Buttons!) */}
                              <button
                                type="button"
                                onClick={() =>
                                  setSimButtonsOrderIds((prev) => ({
                                    ...prev,
                                    [o.orderId]: !prev[o.orderId]
                                  }))
                                }
                                className="px-3 py-2 rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[11px] font-medium text-[#515154]"
                              >
                                {showSimBtns ? 'Ocultar prueba' : 'Simular respuesta'}
                              </button>
                            </div>
                          </div>

                          {/* Optional Demo Customer Reply Simulation Strip (Hidden by default so it never confuses!) */}
                          {showSimBtns && (
                            <div className="rounded-[14px] bg-[#f5f5f7] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-[#515154]">
                                <strong>Modo prueba rápida:</strong> Simular qué pasa cuando el comprador toca un botón en WhatsApp:
                              </span>
                              <div className="flex flex-wrap items-center gap-2">
                                {o.semaphore === 'VERDE' && o.quantity === 1 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleBuyerWhatsAppClick(o.orderId, 'CONFIRM_GREEN')
                                      }
                                      className="px-3 py-1 rounded-full bg-white text-xs font-semibold text-[#1d1d1f]"
                                    >
                                      Cliente confirma envío
                                    </button>
                                    {o.upsell2xOffer && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleBuyerWhatsAppClick(
                                            o.orderId,
                                            'ACCEPT_UPSELL_2X'
                                          )
                                        }
                                        className="px-3 py-1 rounded-full bg-[#eaf8f0] text-[#067647] text-xs font-semibold"
                                      >
                                        Cliente acepta Combo 2x (${o.upsell2xOffer.comboPrice})
                                      </button>
                                    )}
                                  </>
                                )}
                                {o.semaphore === 'AMARILLO' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleBuyerWhatsAppClick(o.orderId, 'PROVIDE_YELLOW_REF')
                                    }
                                    className="px-3 py-1 rounded-full bg-[#fef4e6] text-[#b54708] text-xs font-semibold"
                                  >
                                    Cliente envía referencia y libera guía
                                  </button>
                                )}
                                {o.semaphore === 'ROJO' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleBuyerWhatsAppClick(
                                        o.orderId,
                                        'ACCEPT_RED_PREPAID_7PCT'
                                      )
                                    }
                                    className="px-3 py-1 rounded-full bg-white text-[#1d1d1f] text-xs font-semibold"
                                  >
                                    Cliente acepta pagar antes (-7%)
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* =====================================================================
                APARTADO 2: GUÍAS OFICIALES DROPI YA GENERADAS (SIN MEZCLAR CON PENDIENTES)
               ===================================================================== */}
            {activeTab === 'GUIAS' && (
              <div className="bg-white rounded-[24px] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#eaf8f0] text-[11px] font-semibold text-[#067647]">
                      APARTADO 2 · PEDIDOS YA DESPACHADOS
                    </div>
                    <h2 className="font-display text-lg font-semibold text-[#1d1d1f]">
                      Guías Oficiales Generadas y Etiquetas PDF ({dispatchedOrders.length})
                    </h2>
                    <p className="text-xs sm:text-sm text-[#515154]">
                      <strong>Objetivo único:</strong> Consultar los números de guía generados, descargar o imprimir sus etiquetas PDF con código de barras y abrir tus órdenes en el panel oficial de Dropi.
                    </p>
                  </div>

                  <a
                    href={`${state.activeCountry.code === 'EC' ? 'https://app.dropi.ec' : 'https://app.dropi.co'}/dashboard/orders`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1d1d1f] text-white text-xs font-semibold self-start sm:self-auto shrink-0"
                  >
                    Abrir Mis Órdenes en Dropi
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                {dispatchedOrders.length === 0 ? (
                  <div className="rounded-[20px] bg-[#f5f5f7] p-8 text-center space-y-3">
                    <div className="text-sm font-semibold text-[#1d1d1f]">
                      Aún no has generado ninguna guía en esta sesión.
                    </div>
                    <p className="text-xs text-[#515154]">
                      Ve al apartado <strong>1. Pedidos Nuevos</strong> y pulsa <strong>Generar Guía Dropi</strong> en cualquier pedido Verde o validado.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('SEMAFORO')}
                      className="px-4 py-2 rounded-full bg-[#0071e3] text-white text-xs font-semibold"
                    >
                      Ir a Pedidos Nuevos
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {dispatchedOrders.map((ord) => (
                      <div
                        key={`dispatched-${ord.orderId}`}
                        className="rounded-[20px] bg-[#f5f5f7] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-full bg-[#eaf8f0] text-[#067647] font-mono text-xs font-bold">
                              {ord.guideNumber}
                            </span>
                            <span className="font-mono text-xs font-semibold text-[#1d1d1f]">
                              Orden {ord.shopifyOrderNumber}
                            </span>
                            <span className="text-xs text-[#515154]">
                              {ord.selectedCourier} &rarr; <strong>{ord.city}</strong>
                            </span>
                          </div>
                          <div className="font-display text-sm font-semibold text-[#1d1d1f]">
                            {ord.quantity}x {ord.productTitle} ({ord.customerLabel})
                          </div>
                          <div className="text-xs text-[#067647] font-medium">
                            {typeof ord.guideCollectionAmountUsd === 'number' &&
                            ord.guideCollectionAmountUsd === 0
                              ? 'Modalidad: SIN RECAUDO ($0.00 — Pago anticipado ya validado)'
                              : `Modalidad: COBRAR CONTRA ENTREGA ${sym}${ord.salePriceTotal.toFixed(2)}`}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setActiveGuideModalOrder(ord)}
                            className="px-3.5 py-2 rounded-full bg-white text-xs font-semibold text-[#1d1d1f] hover:bg-[#e8e8ed]"
                          >
                            Ver Resumen
                          </button>
                          <a
                            href={`/api/orders/${encodeURIComponent(ord.orderId)}/guide-pdf`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Ver / Imprimir Etiqueta PDF
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* =====================================================================
                APARTADO 4: ESCUDO DE ANUNCIOS META ADS Y ALERTAS CRÍTICAS P0
               ===================================================================== */}
            {activeTab === 'P0_ADS' && (
              <div className="space-y-5">
                <div className="bg-white rounded-[24px] p-5 space-y-4">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#fef0ef] text-[11px] font-semibold text-[#b42318]">
                      APARTADO 4 · PROTECCIÓN DE PRESUPUESTO EN ANUNCIOS
                    </div>
                    <h2 className="font-display text-lg font-semibold text-[#1d1d1f]">
                      Emergencias Financieras que Requieren tu Aprobación en 1 Toque
                    </h2>
                    <p className="text-xs sm:text-sm text-[#515154]">
                      <strong>Objetivo único:</strong> Frenar gasto publicitario desperdiciado cuando un producto baja de 15 unidades en Dropi o cuando una ciudad supera el 35% de devoluciones.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {state.p0Alerts.map((alert) => (
                      <div
                        key={alert.alertId}
                        className="rounded-[20px] bg-[#f5f5f7] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                alert.status === 'PENDING_HITL'
                                  ? 'bg-[#fef0ef] text-[#b42318]'
                                  : 'bg-[#eaf8f0] text-[#067647]'
                              }`}
                            >
                              {HUMAN_ALERT_LABELS[alert.type] || alert.type}
                            </span>
                            <span className="font-mono text-xs font-semibold text-[#b42318] num-tabular">
                              Dinero protegido: USD ${alert.moneyImpactUsd.toFixed(2)}
                            </span>
                          </div>
                          <h3 className="font-display text-base font-semibold text-[#1d1d1f]">
                            {alert.title.replace(/^[^\wÁÉÍÓÚÑ]+/u, '')}
                          </h3>
                          <p className="text-xs sm:text-sm text-[#515154]">{alert.description}</p>
                          {alert.executionLog && (
                            <p className="text-xs font-semibold text-[#067647] pt-1">
                              Resultado: {alert.executionLog}
                            </p>
                          )}
                        </div>

                        <div className="shrink-0">
                          {alert.status === 'PENDING_HITL' ? (
                            <button
                              type="button"
                              disabled={busyAction === `hitl-${alert.alertId}`}
                              onClick={() => void handleApproveHitlAlert(alert)}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold"
                            >
                              <PauseCircle className="w-4 h-4" />
                              {alert.suggestedActionLabel}
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#eaf8f0] text-[#067647] text-xs font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Ejecutado con éxito
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Meta Ads Connected Campaigns */}
                <div className="bg-white rounded-[24px] p-5 space-y-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#1d1d1f]">
                      Estado Vivo de tus Campañas en Meta Ads vs. Stock Real en Dropi
                    </h3>
                    <p className="text-xs text-[#515154]">
                      Si el inventario en bodega Dropi baja de 15 unidades, marcamos el stock en rojo para frenar el gasto a tiempo.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {state.adSets.map((ad) => {
                      const prod = state.catalog.find((c) => c.sku === ad.sku);
                      const stock = prod?.stock ?? 0;
                      const isLow = stock < 15;
                      return (
                        <div key={ad.adSetId} className="bg-[#f5f5f7] rounded-[18px] p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sm text-[#1d1d1f] truncate">
                              {ad.productShortTitle}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                ad.status === 'ACTIVE'
                                  ? 'bg-[#eaf8f0] text-[#067647]'
                                  : 'bg-[#e8e8ed] text-[#515154]'
                              }`}
                            >
                              {ad.status === 'ACTIVE' ? 'Anuncio Activo' : 'Anuncio Pausado'}
                            </span>
                          </div>
                          <div className="text-xs text-[#515154] font-mono">{ad.campaignName}</div>
                          <div className="flex items-center justify-between text-xs pt-1">
                            <span>
                              Stock en Dropi:{' '}
                              <strong className={isLow ? 'text-[#b42318]' : 'text-[#067647]'}>
                                {stock} unidades {isLow ? '(Crítico <15)' : '(Sano)'}
                              </strong>
                            </span>
                            <span className="font-mono num-tabular text-[#515154]">
                              ${ad.dailyBudgetUsd.toFixed(2)}/día
                            </span>
                          </div>
                          {ad.excludedCities.length > 0 && (
                            <div className="text-[11px] font-medium text-[#b54708]">
                              Ciudades excluidas por alta devolución: {ad.excludedCities.join(', ')}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* =====================================================================
                APARTADO 3: RADAR DE RESCATE DE NOVEDADES EN RUTA (< 24 HORAS)
               ===================================================================== */}
            {activeTab === 'NOVEDADES' && (
              <div className="bg-white rounded-[24px] p-5 space-y-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#fef4e6] text-[11px] font-semibold text-[#b54708]">
                    APARTADO 3 · PAQUETES QUE YA SALIERON A LA CALLE CON PROBLEMA DE ENTREGA
                  </div>
                  <h2 className="font-display text-lg font-semibold text-[#1d1d1f]">
                    Paquetes Detenidos Hoy en Transportadora (Ordenados por Dinero en Juego)
                  </h2>
                  <p className="text-xs sm:text-sm text-[#515154]">
                    <strong>Objetivo único:</strong> Salvar paquetes que Servientrega o Laar ya intentaron entregar y marcaron en novedad (<em>&ldquo;No contesta&rdquo;</em>, <em>&ldquo;Dirección cerrada&rdquo;</em>) antes de que pasen 24 horas y los devuelvan a bodega.
                  </p>
                </div>

                <div className="space-y-3">
                  {state.novedades.map((nov) => (
                    <div
                      key={nov.novedadId}
                      className="rounded-[20px] bg-[#f5f5f7] p-4 flex flex-col sm:flex-row justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                              nov.isUnder24h
                                ? 'bg-[#fef4e6] text-[#b54708]'
                                : 'bg-[#e8e8ed] text-[#515154]'
                            }`}
                          >
                            {nov.isUnder24h
                              ? `Hace ${nov.hoursElapsed}h · A tiempo de rescatar (<24h)`
                              : `Hace ${nov.hoursElapsed}h · Pasó las 24h`}
                          </span>
                          <span className="font-mono text-xs font-bold text-[#b42318] num-tabular">
                            En riesgo: USD ${nov.moneyAtRiskUsd.toFixed(2)} (Pedido $
                            {nov.orderTotalUsd.toFixed(2)} + Flete retorno $
                            {nov.returnFreightRiskUsd.toFixed(2)})
                          </span>
                        </div>

                        <h3 className="font-display text-base font-semibold text-[#1d1d1f]">
                          {nov.shopifyOrderNumber} · {nov.productTitle} — {nov.city} ({nov.courier})
                        </h3>
                        <p className="text-xs text-[#1d1d1f]">
                          <strong>Qué reportó el repartidor:</strong> {nov.novedadReason}
                        </p>
                        <p className="text-xs text-[#515154] bg-white rounded-xl p-3">
                          {nov.whatsappRescueScript}
                        </p>
                      </div>

                      <div className="shrink-0 flex flex-col gap-2 justify-center">
                        <button
                          type="button"
                          disabled={busyAction === `nov-${nov.novedadId}`}
                          onClick={() => void handleRescueNovedad(nov.novedadId)}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {nov.status === 'PENDIENTE_RESCATE'
                            ? 'Enviar Rescate WhatsApp'
                            : 'Reenviar Rescate WhatsApp'}
                        </button>
                        {nov.status !== 'PENDIENTE_RESCATE' && (
                          <span className="inline-flex items-center justify-center gap-1 px-3 py-1 rounded-full bg-[#eaf8f0] text-[#067647] text-[11px] font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            {nov.status === 'REPROGRAMADO'
                              ? 'Reprogramado por cliente'
                              : 'WhatsApp enviado'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* =====================================================================
                APARTADO 5: AGENTE 5 — BODEGAS ESPEJO (ANTI-QUIEBRE DE CAMPAÑAS) Y RUTEO CERCANO 24H
               ===================================================================== */}
            {activeTab === 'BODEGAS_ESPEJO' && (
              <div className="space-y-5">
                {/* Bloque A: Failover Anti-Quiebre de Stock para Salvar Campañas Ganadoras */}
                <div className="bg-white rounded-[24px] p-5 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#eaf8f0] text-[11px] font-semibold text-[#067647]">
                        APARTADO 5 · AGENTE 5: CONTINUIDAD DE VENTAS Y ENTREGA LOCAL 24H
                      </div>
                      <h2 className="font-display text-lg font-semibold text-[#1d1d1f]">
                        Relevo Automático a Bodegas Espejo (No Apagues Campañas Ganadoras por Falta de Stock)
                      </h2>
                      <p className="text-xs sm:text-sm text-[#515154]">
                        <strong>Objetivo único:</strong> Cuando tu proveedor en Dropi se queda con pocas unidades (&lt;15), apagar el anuncio mata el aprendizaje del Píxel de Facebook. Con <strong>1 clic</strong> cambias el despacho a una <strong>Bodega Espejo verificada</strong> con stock alto y ganancia comprobada, manteniendo tu campaña encendida.
                      </p>
                    </div>

                    {criticalMirrorCount > 0 && (
                      <button
                        type="button"
                        disabled={busyAction === 'failover-all'}
                        onClick={() => void handleFailoverAllCritical()}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold shrink-0 self-start md:self-auto"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Salvar las {criticalMirrorCount} Campañas en Riesgo (1 Clic)
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                    {mirrorSuppliers.map((m) => (
                      <div
                        key={`mirror-${m.sku}`}
                        className={`rounded-[20px] p-4 space-y-3 border ${
                          m.isCriticalStockoutRisk
                            ? 'bg-[#fef0ef]/60 border-[#b42318]/25'
                            : m.alreadySwitched
                              ? 'bg-[#eaf8f0]/70 border-[#067647]/30'
                              : 'bg-[#f5f5f7] border-transparent'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-sm font-semibold text-[#1d1d1f]">
                                {m.productShortTitle}
                              </span>
                              <span className="font-mono text-[11px] text-[#515154]">({m.sku})</span>
                            </div>
                            {m.activeCampaignName && (
                              <div className="text-[11px] text-[#515154] font-mono mt-0.5">
                                Campaña activa: {m.activeCampaignName} (${m.dailyAdBudgetUsd}/día)
                              </div>
                            )}
                          </div>

                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                              m.alreadySwitched
                                ? 'bg-[#067647] text-white'
                                : m.isCriticalStockoutRisk
                                  ? 'bg-[#b42318] text-white'
                                  : 'bg-white text-[#515154]'
                            }`}
                          >
                            {m.alreadySwitched
                              ? 'Bodega Espejo Activa'
                              : m.isCriticalStockoutRisk
                                ? `Urgente: Quedan ${m.currentStock} uds`
                                : `Stock actual: ${m.currentStock} uds`}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 text-xs">
                          <div className="rounded-[14px] bg-white p-3 space-y-1">
                            <div className="text-[11px] font-semibold text-[#6e6e73]">
                              Bodega Actual ({m.currentWarehouseCity})
                            </div>
                            <div className="font-medium text-[#1d1d1f] truncate">
                              {m.currentWarehouseName}
                            </div>
                            <div className="font-mono text-[#515154]">
                              Costo: {sym}
                              {m.currentCostUsd.toFixed(2)} · Stock:{' '}
                              <strong className={m.currentStock < 15 ? 'text-[#b42318]' : 'text-[#067647]'}>
                                {m.currentStock}
                              </strong>
                            </div>
                          </div>

                          <div className="rounded-[14px] bg-white p-3 space-y-1 border border-[#067647]/25">
                            <div className="text-[11px] font-semibold text-[#067647]">
                              Bodega Espejo ({m.mirrorWarehouseCity})
                            </div>
                            <div className="font-medium text-[#1d1d1f] truncate">
                              {m.mirrorWarehouseName}
                            </div>
                            <div className="font-mono text-[#1d1d1f]">
                              Costo: <strong>{sym}{m.mirrorCostUsd.toFixed(2)}</strong> · Stock:{' '}
                              <strong className="text-[#067647]">{m.mirrorStock}</strong>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="text-xs text-[#1d1d1f]">
                            Ganancia esperada con Espejo:{' '}
                            <strong className="font-mono text-[#067647]">
                              +{sym}
                              {m.expectedUtilityMirrorUsd.toFixed(2)} por venta
                            </strong>
                          </div>

                          {!m.alreadySwitched ? (
                            <button
                              type="button"
                              disabled={busyAction === `failover-${m.sku}`}
                              onClick={() => void handleFailoverSku(m.sku)}
                              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                                m.isCriticalStockoutRisk
                                  ? 'bg-[#0071e3] hover:bg-[#0077ed] text-white'
                                  : 'bg-white hover:bg-[#e8e8ed] text-[#1d1d1f]'
                              }`}
                            >
                              {m.isCriticalStockoutRisk
                                ? 'Cambiar a Espejo y Salvar Campaña'
                                : 'Cambiar a Bodega Espejo'}
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#067647]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Relevo activo en Dropi
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Bloque B: Ruteo Inteligente por Cercanía 24h (Bodega más cercana a la ciudad del comprador) */}
                <div className="bg-white rounded-[24px] p-5 space-y-4">
                  <div className="space-y-1">
                    <h3 className="font-display text-base sm:text-lg font-semibold text-[#1d1d1f]">
                      Ruteo Inteligente por Cercanía 24h ({geoOpps.length} pedidos optimizables ahora)
                    </h3>
                    <p className="text-xs sm:text-sm text-[#515154]">
                      Si un cliente compra desde la Sierra/Capital pero tu proveedor por defecto está en la Costa (o viceversa), despachar desde la <strong>Bodega Espejo de su misma región</strong> entrega en <strong>24 horas</strong> en vez de 72h, baja el flete y reduce drásticamente el arrepentimiento del comprador.
                    </p>
                  </div>

                  {geoOpps.length === 0 ? (
                    <div className="rounded-[18px] bg-[#f5f5f7] p-5 text-xs text-[#515154] text-center">
                      Todos tus pedidos pendientes ya están asignados a la bodega más cercana a la ciudad del comprador.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {geoOpps.map((opp) => (
                        <div
                          key={`geo-${opp.orderId}`}
                          className="rounded-[20px] bg-[#f5f5f7] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-[#1d1d1f]">
                                Pedido {opp.shopifyOrderNumber} · Destino: {opp.buyerCity}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full bg-[#eaf8f0] text-[#067647] font-mono text-xs font-bold">
                                +{sym}
                                {opp.extraProfitPerOrderUsd.toFixed(2)} extra en tu bolsillo
                              </span>
                            </div>
                            <div className="text-sm font-semibold text-[#1d1d1f]">
                              {opp.productTitle}
                            </div>
                            <div className="text-xs text-[#515154]">
                              Ruta actual: <strong>{opp.fromWarehouseCity}</strong> ({opp.currentDeliveryWindow} · Flete {sym}
                              {opp.currentFreightUsd.toFixed(2)}) &rarr; Ruta cercana recomendada:{' '}
                              <strong className="text-[#067647]">
                                {opp.toWarehouseName} en {opp.toWarehouseCity}
                              </strong>{' '}
                              ({opp.newDeliveryWindow} · Flete {sym}
                              {opp.localFreightUsd.toFixed(2)})
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={busyAction === `reroute-${opp.orderId}`}
                            onClick={() => void handleGeoRerouteOrder(opp.orderId)}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#067647] hover:opacity-95 text-white text-xs font-semibold shrink-0"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            Despachar desde {opp.toWarehouseCity} (24h)
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* =====================================================================
                APARTADO 6: CALCULADORA CLARA DE GANANCIA POR CIUDAD Y COMBOS 1X/2X/3X
               ===================================================================== */}
            {activeTab === 'UNIT_ECON' && (
              <div className="bg-white rounded-[24px] p-5 space-y-5">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#f5f5f7] text-[11px] font-semibold text-[#0071e3]">
                    APARTADO 6 · PLANIFICACIÓN DE PRECIOS Y CAMPAÑAS
                  </div>
                  <h2 className="font-display text-lg font-semibold text-[#1d1d1f]">
                    Calculadora de Ganancia Real por Ciudad y Combos (1x, 2x y 3x)
                  </h2>
                  <p className="text-xs sm:text-sm text-[#515154]">
                    <strong>Objetivo único:</strong> Saber antes de invertir en anuncios cuánto puedes pagar como máximo por venta (CPA Máximo) y cuánto ganas limpio en cada ciudad.
                  </p>
                </div>

                <div className="bg-[#f5f5f7] rounded-[18px] p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#515154] mb-1">
                      Selecciona un producto de tu catálogo Dropi
                    </label>
                    <select
                      value={selectedSku}
                      onChange={(e) => setSelectedSku(e.target.value)}
                      className="w-full bg-white border border-[#d2d2d7] rounded-xl px-3.5 py-2 text-xs font-medium"
                    >
                      {state.catalog.map((p) => (
                        <option key={p.sku} value={p.sku}>
                          {p.shortTitle} — Costo Dropi ${p.supplierCost.toFixed(2)} | Venta 1x $
                          {p.salePrice1x}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#515154] mb-1">
                      Costo por Compra en Anuncios ({state.activeCountry.currency})
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={customCpa}
                      onChange={(e) => setCustomCpa(Number(e.target.value || 0))}
                      className="w-full bg-white border border-[#d2d2d7] rounded-xl px-3.5 py-2 text-xs font-mono"
                    />
                  </div>
                </div>

                {unitEconReport && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="bg-[#f5f5f7] rounded-[18px] p-3.5">
                        <div className="text-xs text-[#515154]">CPA Máximo sin Perder Dinero</div>
                        <div className="font-mono text-xl font-bold text-[#0071e3] num-tabular mt-0.5">
                          {sym}
                          {unitEconReport.averageBreakEvenCpa.toFixed(2)}
                        </div>
                        <div className="text-[11px] text-[#6e6e73]">
                          Si Facebook te cobra menos que esto, ganas plata.
                        </div>
                      </div>
                      <div className="bg-[#f5f5f7] rounded-[18px] p-3.5">
                        <div className="text-xs text-[#515154]">Precios Configurados (1x / 2x)</div>
                        <div className="font-mono text-xl font-bold text-[#1d1d1f] num-tabular mt-0.5">
                          {sym}
                          {unitEconReport.comboPricing.price1x} / {sym}
                          {unitEconReport.comboPricing.currentPrice2x}
                        </div>
                        <div className="text-[11px] text-[#6e6e73]">
                          El Combo 2x diluye el costo de envío y anuncio.
                        </div>
                      </div>
                      <div className="bg-[#f5f5f7] rounded-[18px] p-3.5">
                        <div className="text-xs text-[#515154]">Precio Pack 3x Mayorista</div>
                        <div className="font-mono text-xl font-bold text-[#067647] num-tabular mt-0.5">
                          {sym}
                          {unitEconReport.comboPricing.currentPrice3x}
                        </div>
                        <div className="text-[11px] text-[#6e6e73]">
                          Máxima rentabilidad neta por guía despachada.
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-[18px] border border-[#e8e8ed]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#f5f5f7] text-[#515154] border-b border-[#e8e8ed]">
                            <th className="py-3 px-4 font-semibold">Ciudad y Transportadora</th>
                            <th className="py-3 px-3 font-semibold">Costo Flete</th>
                            <th className="py-3 px-3 font-semibold">% Entregas</th>
                            <th className="py-3 px-3 font-semibold">CPA Máximo</th>
                            <th className="py-3 px-3 font-semibold">Ganancia 1x</th>
                            <th className="py-3 px-3 font-semibold">Ganancia Combo 2x</th>
                            <th className="py-3 px-4 text-right font-semibold">Ganancia Pack 3x</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e8e8ed] font-mono num-tabular">
                          {unitEconReport.routes.map((r) => (
                            <tr key={r.city} className="hover:bg-[#f5f5f7]/60">
                              <td className="py-3 px-4 font-sans">
                                <div className="font-semibold text-[#1d1d1f]">{r.city}</div>
                                <div className="text-[11px] text-[#6e6e73]">{r.courier}</div>
                              </td>
                              <td className="py-3 px-3">
                                {sym}
                                {r.outboundFreight.toFixed(2)}
                              </td>
                              <td className="py-3 px-3">{r.expectedDeliveryRatePct}%</td>
                              <td className="py-3 px-3 font-semibold text-[#0071e3]">
                                {sym}
                                {r.cpaBreakEven1x.toFixed(2)}
                              </td>
                              <td
                                className={`py-3 px-3 font-bold ${
                                  r.expectedUtility1x >= 0 ? 'text-[#067647]' : 'text-[#b42318]'
                                }`}
                              >
                                {r.expectedUtility1x >= 0 ? '+' : ''}
                                {sym}
                                {r.expectedUtility1x.toFixed(2)}
                              </td>
                              <td className="py-3 px-3 font-bold text-[#067647]">
                                +{sym}
                                {r.expectedUtility2x.toFixed(2)}
                              </td>
                              <td className="py-3 px-4 text-right font-bold text-[#067647]">
                                +{sym}
                                {r.expectedUtility3x.toFixed(2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* =====================================================================
                APARTADO 6: HISTORIAL DE MENSAJES EN VIVO (WA + TG) Y BALANCE 30 DÍAS
               ===================================================================== */}
            {activeTab === 'CHATS_Y_BALANCE' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5">{renderCommsFeed()}</div>

                <div className="lg:col-span-7 bg-white rounded-[24px] p-5 space-y-4">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#f5f5f7] text-[11px] font-semibold text-[#515154]">
                      APARTADO 7 · HISTORIAL Y BALANCE AUDITADO
                    </div>
                    <h2 className="font-display text-lg font-semibold text-[#1d1d1f]">
                      Impacto Auditado de 30 Días en NOVAPEX ({state.baselineAuditSummary.totalOrdersAudited} Pedidos)
                    </h2>
                    <p className="text-xs sm:text-sm text-[#515154]">
                      Comparación directa entre despachar a ciegas de forma tradicional vs. operar con el circuito cerrado de DropiShield OS.
                    </p>
                  </div>

                  <div className="overflow-x-auto rounded-[18px] border border-[#e8e8ed]">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-[#f5f5f7] text-[#515154] border-b border-[#e8e8ed]">
                          <th className="py-3 px-4 font-semibold">Qué Medimos</th>
                          <th className="py-3 px-3 font-semibold">Antes (Manual)</th>
                          <th className="py-3 px-4 font-semibold">Con DropiShield OS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e8e8ed]">
                        <tr>
                          <td className="py-3.5 px-4 font-medium">
                            Porcentaje de paquetes entregados con éxito
                          </td>
                          <td className="py-3.5 px-3 font-mono num-tabular text-[#515154]">
                            {state.baselineAuditSummary.traditionalOperation.effectiveDeliveryRatePct}%
                          </td>
                          <td className="py-3.5 px-4 font-mono num-tabular font-bold text-[#067647]">
                            {state.baselineAuditSummary.withDropiShieldOs.effectiveDeliveryRateOnDispatchedPct}% (+19.4 pts)
                          </td>
                        </tr>
                        <tr>
                          <td className="py-3.5 px-4 font-medium">
                            Dinero perdido en fletes de paquetes devueltos
                          </td>
                          <td className="py-3.5 px-3 font-mono num-tabular text-[#b42318]">
                            USD ${state.baselineAuditSummary.traditionalOperation.lostRoundtripFreightUsd.toFixed(2)} perdidos
                          </td>
                          <td className="py-3.5 px-4 font-mono num-tabular font-bold text-[#067647]">
                            USD ${state.baselineAuditSummary.withDropiShieldOs.savedEvitableFreightUsd.toFixed(2)} ahorrados
                          </td>
                        </tr>
                        <tr>
                          <td className="py-3.5 px-4 font-medium">
                            Pedidos riesgosos rescatados con pago anticipado (-7%)
                          </td>
                          <td className="py-3.5 px-3 font-mono num-tabular text-[#515154]">USD $0.00</td>
                          <td className="py-3.5 px-4 font-mono num-tabular font-bold text-[#067647]">
                            USD ${state.baselineAuditSummary.withDropiShieldOs.rescuedPrepaidRevenueUsd.toFixed(2)} cobrados sin riesgo
                          </td>
                        </tr>
                        <tr>
                          <td className="py-3.5 px-4 font-medium">
                            Ganancia Neta Real que queda en el Banco
                          </td>
                          <td className="py-3.5 px-3 font-mono num-tabular text-[#515154]">
                            USD ${state.baselineAuditSummary.traditionalOperation.netProfitRealInBankUsd.toFixed(2)}
                          </td>
                          <td className="py-3.5 px-4 font-mono num-tabular font-bold text-[#067647]">
                            USD ${state.baselineAuditSummary.withDropiShieldOs.netProfitRealInBankUsd.toFixed(2)} (+$
                            {state.baselineAuditSummary.withDropiShieldOs.netProfitLiftUsd.toFixed(2)} / +82.25%)
                          </td>
                        </tr>
                        <tr>
                          <td className="py-3.5 px-4 font-medium">
                            Tiempo diario revisando pedidos y gasto en herramientas
                          </td>
                          <td className="py-3.5 px-3 font-mono num-tabular text-[#515154]">
                            {state.baselineAuditSummary.traditionalOperation.dailySupervisionMinutes} min/día · $119/mes
                          </td>
                          <td className="py-3.5 px-4 font-mono num-tabular font-bold text-[#067647]">
                            {state.baselineAuditSummary.withDropiShieldOs.dailySupervisionMinutes} min/día · $0/mes en SaaS
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Native Mobile Bottom App Bar (PWA Mobile Navigation — 7 Clean Single-Purpose Sections) */}
      <nav
        aria-label="Navegación móvil"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-xl border-t border-[#e8e8ed] px-1 pt-1.5 pb-[calc(0.4rem+env(safe-area-inset-bottom,0px))]"
      >
        <div className="grid grid-cols-7 gap-0.5">
          {(
            [
              { id: 'SEMAFORO', label: 'Pedidos', icon: Shield, badge: pendingOrders.length },
              { id: 'GUIAS', label: 'Guías', icon: Truck, badge: dispatchedOrders.length },
              {
                id: 'NOVEDADES',
                label: 'Ruta',
                icon: Clock,
                badge: state.kpis.novedadesUnder24hCount
              },
              { id: 'P0_ADS', label: 'Ads P0', icon: ShieldAlert, badge: pendingAlerts.length },
              {
                id: 'BODEGAS_ESPEJO',
                label: 'Espejo',
                icon: RefreshCw,
                badge: totalSmartRouterBadge
              },
              { id: 'UNIT_ECON', label: 'Combos', icon: Calculator, badge: 0 },
              { id: 'CHATS_Y_BALANCE', label: 'Chats', icon: MessageSquare, badge: 0 }
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl text-[10.5px] font-semibold transition-colors ${
                  active ? 'text-[#0071e3]' : 'text-[#6e6e73]'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span className="absolute top-1 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#b42318] text-white text-[10px] font-bold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile App & PWA Installation Modal (QR Code for Cellphone + 1-Tap Install) */}
      {mobileModalOpen && (
        <div className="fixed inset-0 bg-[#1d1d1f]/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#1d1d1f] flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#0071e3]" />
                Abrir e Instalar como App en tu Celular
              </h2>
              <button
                type="button"
                onClick={() => setMobileModalOpen(false)}
                className="text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
              >
                Cerrar
              </button>
            </div>

            <p className="text-xs text-[#515154] leading-relaxed">
              Con tu celular conectado al mismo Wi-Fi (o desde tu enlace público en Render), escanea este código con la cámara para abrir <strong>DropiShield OS</strong> en pantalla completa:
            </p>

            {mobileAccess && (
              <div className="bg-[#f5f5f7] rounded-[20px] p-4 flex flex-col items-center gap-3 text-center">
                <img
                  src={mobileAccess.qrDataUrl}
                  alt="QR App Móvil DropiShield OS"
                  className="w-48 h-48 rounded-2xl bg-white p-2"
                />
                <a
                  href={mobileAccess.mobileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-xs font-semibold text-[#0066cc] break-all"
                >
                  {mobileAccess.mobileUrl}
                </a>
              </div>
            )}

            <div className="bg-[#f5f5f7] rounded-[18px] p-3.5 text-xs text-[#515154] space-y-1.5">
              <div className="font-semibold text-[#1d1d1f]">Cómo dejarla instalada como App:</div>
              <div>
                • <strong>En Android (Chrome):</strong> Toca el menú (&#8942;) y elige{' '}
                <strong>Instalar aplicación</strong> o <strong>Agregar a la pantalla principal</strong>.
              </div>
              <div>
                • <strong>En iPhone (Safari):</strong> Toca el botón <strong>Compartir</strong> y elige{' '}
                <strong>Agregar a inicio</strong>.
              </div>
            </div>

            {installPromptEvent && (
              <button
                type="button"
                onClick={() => void handleInstallNativePwa()}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold"
              >
                <Download className="w-4 h-4" />
                Instalar App DropiShield Ahora
              </button>
            )}
          </div>
        </div>
      )}

      {/* Normal WhatsApp QR Pairing Modal */}
      {waQrModalOpen && (
        <div className="fixed inset-0 bg-[#1d1d1f]/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#1d1d1f] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#067647]" />
                Vincular WhatsApp Normal por Código QR
              </h2>
              <button
                type="button"
                onClick={() => setWaQrModalOpen(false)}
                className="text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
              >
                Cerrar
              </button>
            </div>

            {state.whatsappQr?.status !== 'CONNECTED' ? (
              <div className="space-y-3 text-center">
                <p className="text-xs text-[#515154] leading-relaxed text-left">
                  Abre <strong>WhatsApp</strong> en tu celular &rarr; Menú (&#8942;) &rarr;{' '}
                  <strong>Dispositivos vinculados</strong> &rarr;{' '}
                  <strong>Vincular un dispositivo</strong> y escanea el código:
                </p>
                <div className="flex items-center justify-center py-4 bg-[#f5f5f7] rounded-[20px] min-h-[260px]">
                  {state.whatsappQr?.qrDataUrl ? (
                    <img
                      src={state.whatsappQr.qrDataUrl}
                      alt="Código QR de WhatsApp"
                      className="w-60 h-60 rounded-2xl bg-white p-2"
                    />
                  ) : (
                    <div className="text-xs text-[#515154] flex flex-col items-center gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-[#0071e3]" />
                      Generando Código QR seguro...
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-[18px] bg-[#eaf8f0] text-xs text-[#067647] flex items-center justify-between">
                  <div>
                    <div className="font-bold">WhatsApp Vinculado en Vivo</div>
                    <div className="font-mono mt-0.5">{state.whatsappQr.connectedPhone}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLogoutWaQr()}
                    className="px-3 py-1 rounded-full bg-white text-[11px] font-semibold text-[#1d1d1f]"
                  >
                    Desvincular
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">
                    Número destino para tus pruebas y rescates desde Telegram:
                  </label>
                  <p className="text-[11px] text-[#515154]">
                    Queda guardado en disco permanentemente (por defecto usa tu propio WhatsApp vinculado <strong>{state.whatsappQr.connectedPhone}</strong>). Cada mensaje incluye <strong>botones de selección interactivos de 1 toque</strong>.
                  </p>
                  <input
                    type="text"
                    placeholder="Ej: 0991234567"
                    value={waTestPhoneInput}
                    onChange={(e) => setWaTestPhoneInput(e.target.value)}
                    className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3.5 py-2 text-xs font-mono"
                  />
                </div>

                <button
                  type="button"
                  disabled={busyAction === 'wa-test-phone'}
                  onClick={() => void handleSaveWaTestPhone(true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold"
                >
                  <Send className="w-3.5 h-3.5" />
                  Guardar y Enviar Prueba Real a mi WhatsApp
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Official Generated Dropi Guide Modal (Ticket + PDF Label + Dropi Panel Link) */}
      {activeGuideModalOrder && (
        <div className="fixed inset-0 bg-[#1d1d1f]/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#1d1d1f] flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#067647]" />
                Guía Oficial Dropi Generada
              </h2>
              <button
                type="button"
                onClick={() => setActiveGuideModalOrder(null)}
                className="text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
              >
                Cerrar
              </button>
            </div>

            <div className="rounded-[20px] bg-[#eaf8f0] p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-[#067647]">NÚMERO DE GUÍA ASIGNADO</div>
                <div className="font-mono text-lg font-bold text-[#1d1d1f]">
                  {activeGuideModalOrder.guideNumber}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (activeGuideModalOrder.guideNumber) {
                    void navigator.clipboard?.writeText(activeGuideModalOrder.guideNumber);
                    setCopiedGuide(true);
                    setTimeout(() => setCopiedGuide(false), 2000);
                  }
                }}
                className="px-3.5 py-1.5 rounded-full bg-white text-xs font-semibold text-[#1d1d1f] hover:bg-[#f5f5f7]"
              >
                {copiedGuide ? '¡Copiado!' : 'Copiar N° Guía'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-[16px] bg-[#f5f5f7] p-3.5 space-y-1">
                <div className="text-[#6e6e73] font-medium">Orden y Destinatario</div>
                <div className="font-semibold text-[#1d1d1f]">
                  {activeGuideModalOrder.shopifyOrderNumber} · {activeGuideModalOrder.customerLabel}
                </div>
                <div className="text-[#515154]">
                  Ciudad: <strong>{activeGuideModalOrder.city}</strong>
                </div>
              </div>
              <div className="rounded-[16px] bg-[#f5f5f7] p-3.5 space-y-1">
                <div className="text-[#6e6e73] font-medium">Transportadora y Recaudo</div>
                <div className="font-semibold text-[#1d1d1f]">
                  {activeGuideModalOrder.selectedCourier}
                </div>
                <div className="text-[#067647] font-mono font-bold">
                  {typeof activeGuideModalOrder.guideCollectionAmountUsd === 'number' &&
                  activeGuideModalOrder.guideCollectionAmountUsd === 0
                    ? 'SIN RECAUDO ($0.00)'
                    : `Cobrar COD: $${activeGuideModalOrder.salePriceTotal.toFixed(2)}`}
                </div>
              </div>
            </div>

            <div className="rounded-[16px] bg-[#f5f5f7] p-3.5 text-xs text-[#1d1d1f]">
              <strong>Contenido a despachar:</strong> {activeGuideModalOrder.quantity}x{' '}
              {activeGuideModalOrder.productTitle} (<span className="font-mono">{activeGuideModalOrder.sku}</span>)
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <a
                href={`/api/orders/${encodeURIComponent(activeGuideModalOrder.orderId)}/guide-pdf`}
                target="_blank"
                rel="noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Ver / Imprimir Etiqueta PDF
              </a>
              <a
                href={activeGuideModalOrder.dropiOrdersPanelUrl || 'https://app.dropi.ec/dashboard/orders'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full bg-[#1d1d1f] text-white text-xs font-semibold"
              >
                Ir a Órdenes Dropi
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Official Dropi OAuth 2.1 Modal */}
      {oauthModalUrl && (
        <div className="fixed inset-0 bg-[#1d1d1f]/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#1d1d1f] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#0071e3]" />
                Conexión Oficial OAuth 2.1 — Dropi MCP
              </h2>
              <button
                type="button"
                onClick={() => setOauthModalUrl(null)}
                className="text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
              >
                Cerrar
              </button>
            </div>
            <p className="text-xs text-[#515154] leading-relaxed">
              DropiShield OS nunca pide ni guarda tu contraseña de Dropi. Autoriza tu sesión única de forma segura en el servidor oficial de Dropi:
            </p>
            <div className="p-3 rounded-[16px] bg-[#f5f5f7] font-mono text-[11px] text-[#515154] break-all">
              {oauthModalUrl}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOauthModalUrl(null)}
                className="px-4 py-2 rounded-full bg-[#e8e8ed] text-xs font-semibold text-[#1d1d1f]"
              >
                Cerrar
              </button>
              <a
                href={oauthModalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-semibold"
              >
                Iniciar Sesión en Dropi
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
