/**
 * DropiShield OS — Core Domain Types
 * Covers Official Dropi MCP (Orders, Shipping, Catalog, Huella Digital Lite),
 * Expected Utility (UE) Semaphore, Novedades <24h, Ad Shield, and Multi-Country Config.
 */

export type SemaphoreColor = 'VERDE' | 'AMARILLO' | 'ROJO';

export interface CountryCityProfile {
  city: string;
  province: string;
  baseFreight: number;
  returnFreight: number;
  avgDeliveryRate: number;
  preferredCourier: string;
}

export interface CountryConfig {
  code: string;
  name: string;
  flag: string;
  currency: string;
  currencySymbol: string;
  dropiDomain: string;
  prepaidMethods: string;
  defaultCpa: number;
  couriers: string[];
  mainCities: CountryCityProfile[];
}

export interface CountriesRegistry {
  defaultCountry: string;
  countries: Record<string, CountryConfig>;
}

export interface BuyerHuellaLite {
  phoneMasked: string;
  totalOrders12m: number;
  deliveredOrders12m: number;
  returnedOrders12m: number;
  deliveryProbability: number; // 0.0 to 1.0 (P_entrega)
  riskTier: 'CONFIABLE' | 'INTERMEDIO' | 'ALTO_RIESGO';
  source: 'DROPI_MCP_LIVE' | 'SANDBOX_AUDIT';
}

export interface CourierQuote {
  courier: string;
  city: string;
  province?: string;
  outboundFreight: number; // Flete ida
  returnPenaltyFreight: number; // Recargo devolución
  totalReturnLossFreight: number; // Flete Total perdido si devuelve (ida + vuelta/recargo)
  estimatedDays: string;
  historicCityDeliveryRate: number;
  cached: boolean;
}

export interface CatalogProductItem {
  dropiProductId: number;
  sku: string;
  title: string;
  shortTitle: string;
  departmentName: string;
  warehouseName: string;
  warehouseCity: string;
  supplierCost: number;
  salePrice1x: number;
  salePrice2x: number;
  salePrice3x: number;
  shippingCost1x: number;
  shippingCost2x: number;
  shippingCost3x: number;
  stock: number;
  activeAdSetId?: string;
  activeCampaignName?: string;
  avgCpaUsd?: number;
  imageSrc?: string;
}

export interface IncomingOrderPayload {
  orderId: string;
  shopifyOrderNumber: string;
  customerName: string;
  customerPhone: string;
  city: string;
  province?: string;
  address: string;
  addressReference?: string;
  sku: string;
  productTitle: string;
  quantity: number;
  salePriceTotal: number;
  supplierCostUnit?: number;
  cpaUsd?: number;
  paymentGateway: 'COD' | 'PREPAID';
  createdAt: string;
}

export interface RiskEvaluationResult {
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
  netMarginIfDelivered: number; // Precio Venta - Costo Producto - Flete Ida
  lossIfReturned: number; // Flete Total + CPA
  deliveryProbability: number; // P_entrega (0..1)
  expectedUtilityUsd: number; // UE = (P * MargenNeto) - ((1 - P) * (FleteTotal + CPA))
  semaphore: SemaphoreColor;
  selectedCourier: string;
  allQuotes: CourierQuote[];
  decisionSummary: string;
  whatsappScriptId: 'GUION_1_VERDE' | 'GUION_2_AMARILLO' | 'GUION_3_ROJO';
  whatsappMessagePreview: string;
  whatsappButtons: string[];
  upsell2xOffer?: {
    comboPrice: number;
    discountPct: number;
    messagePreview: string;
  };
  prepaidPivotOffer?: {
    discountedPrice: number;
    discountPct: number;
    paymentMethods: string;
    freightSavedIfUnpaid: number;
  };
  p0AlertTriggered: boolean;
  guideStatus: 'READY_1_CLICK' | 'HELD_PENDING_VALIDATION' | 'BLOCKED_COD_PIVOT_SENT' | 'PREPAID_VALIDATED_RELEASED' | 'DISPATCHED';
  guideNumber?: string;
  guideDispatchedAt?: string;
  guideCollectionAmountUsd?: number;
  dropiOrdersPanelUrl?: string;
  assignedWarehouseName?: string;
  assignedWarehouseCity?: string;
  geoRouted24h?: boolean;
  evaluatedAt: string;
}

export interface MirrorSupplierCandidate {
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

export interface GeoRoutingOpportunity {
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

export interface DropiNovedadItem {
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
  moneyAtRiskUsd: number; // Total en juego + flete en riesgo
  novedadReason: string;
  reportedAt: string;
  hoursElapsed: number;
  isUnder24h: boolean;
  priorityScore: number;
  whatsappRescueScript: string;
  status: 'PENDIENTE_RESCATE' | 'WHATSAPP_ENVIADO' | 'REPROGRAMADO';
}

export interface P0AlertItem {
  alertId: string;
  type:
    | 'STOCK_CRITICO_PAUTA_ACTIVA'
    | 'PEDIDO_ROJO_BLOQUEADO'
    | 'PIVOTE_PREPAGO_ACEPTADO'
    | 'NOVEDAD_FRESCA_ALTO_TICKET'
    | 'CIUDAD_TOXICA_DETECTADA'
    | 'NUEVO_PEDIDO_STOREFRONT';
  title: string;
  description: string;
  moneyImpactUsd: number;
  targetEntityId: string; // adSetId, orderId, cityKey
  suggestedActionLabel: string;
  secondaryActionLabel?: string;
  hitlToken: string;
  status: 'PENDING_HITL' | 'APPROVED_EXECUTED' | 'DISMISSED';
  createdAt: string;
  executedAt?: string;
  executionLog?: string;
}
