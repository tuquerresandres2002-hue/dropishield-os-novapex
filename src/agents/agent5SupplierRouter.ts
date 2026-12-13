import type {
  CatalogProductItem,
  CountryConfig,
  GeoRoutingOpportunity,
  MirrorSupplierCandidate,
  RiskEvaluationResult
} from '../types/domain.js';
import type { MetaAdSetState } from '../mcp/composioBridge.js';

interface MirrorBlueprint {
  mirrorDropiId: number;
  baseWarehouseLabel: string;
  preferredHubIndex: 0 | 1; // 0 = Capital/Sierra Hub (e.g. Quito/Bogota), 1 = Port/Coast Hub (e.g. Guayaquil/Medellin)
  costDeltaUsd: number;
  mirrorStock: number;
}

const MIRROR_BLUEPRINTS_BY_SKU: Record<string, MirrorBlueprint> = {
  'NBP-COMBOREYNOCHE-1X': {
    mirrorDropiId: 112935,
    baseWarehouseLabel: 'Bodega Espejo Perfumería Capital (#4105)',
    preferredHubIndex: 0,
    costDeltaUsd: -1.5,
    mirrorStock: 145
  },
  'NBP-GOODGIRL-1X': {
    mirrorDropiId: 34756,
    baseWarehouseLabel: 'Distribuidora Esencias Andina (#3812)',
    preferredHubIndex: 0,
    costDeltaUsd: -0.8,
    mirrorStock: 168
  },
  'NBP-ECLAIRE-1X': {
    mirrorDropiId: 104858,
    baseWarehouseLabel: 'Maison Árabe Quito Express (#2940)',
    preferredHubIndex: 0,
    costDeltaUsd: -0.6,
    mirrorStock: 152
  },
  'NBP-SAUVAGE-1X': {
    mirrorDropiId: 17769,
    baseWarehouseLabel: 'Bodega Central Fragancias Sierra (#2190)',
    preferredHubIndex: 0,
    costDeltaUsd: -0.5,
    mirrorStock: 190
  },
  'NBP-KHAMRAHQ-1X': {
    mirrorDropiId: 46645,
    baseWarehouseLabel: 'Maison Árabe Quito Express (#2940)',
    preferredHubIndex: 0,
    costDeltaUsd: -0.7,
    mirrorStock: 136
  },
  'NBP-BLEUCHANEL-1X': {
    mirrorDropiId: 81433,
    baseWarehouseLabel: 'Bodega Central Fragancias Sierra (#2190)',
    preferredHubIndex: 0,
    costDeltaUsd: -0.4,
    mirrorStock: 124
  },
  'NBP-YARATOUS-1X': {
    mirrorDropiId: 94723,
    baseWarehouseLabel: 'Distribuidora Esencias Andina (#3812)',
    preferredHubIndex: 0,
    costDeltaUsd: -0.4,
    mirrorStock: 140
  },
  'NBP-COMBOTRIO9PM-1X': {
    mirrorDropiId: 134250,
    baseWarehouseLabel: 'Bodega Espejo Perfumería Capital (#4105)',
    preferredHubIndex: 0,
    costDeltaUsd: -1.2,
    mirrorStock: 118
  }
};

const SIERRA_OR_CAPITAL_KEYWORDS = [
  'quito',
  'cuenca',
  'ambato',
  'loja',
  'ibarra',
  'riobamba',
  'latacunga',
  'tulcan',
  'bogota',
  'bucaramanga',
  'tunja',
  'cdmx',
  'ciudad de mexico',
  'puebla',
  'santiago',
  'lima',
  'arequipa',
  'madrid'
];

function computeExactUeUsd(params: {
  salePrice: number;
  supplierCost: number;
  outboundFreight: number;
  totalReturnFreight: number;
  cpaUsd: number;
  deliveryProb: number;
}): number {
  const pBps = Math.round(Math.max(0.05, Math.min(0.98, params.deliveryProb)) * 10000);
  const qBps = 10000 - pBps;
  const marginCents = Math.round(
    (params.salePrice - params.supplierCost - params.outboundFreight) * 100
  );
  const lossCents = Math.round((params.totalReturnFreight + params.cpaUsd) * 100);
  const ueCents = Math.round((pBps * marginCents - qBps * lossCents) / 10000);
  return Number((ueCents / 100).toFixed(2));
}

/**
 * Agent 5 — SmartSupplierRouter (Módulo 7: Bodegas Espejo Anti-Quiebre & Ruteo Geográfico 24h)
 * 1. Evita apagar campañas ganadoras en Meta Ads cuando una bodega Dropi baja de 15 unidades,
 *    conmutando en 1 clic a un Proveedor Espejo verificado con stock alto y UE positiva.
 * 2. Re-enruta pedidos pendientes hacia la bodega espejo más cercana a la ciudad del comprador
 *    (ej. Quito vs. Guayaquil) para entregar en 24h, reducir flete y subir tasa de entrega.
 */
export class Agent5SupplierRouter {
  private switchedSkus = new Set<string>();

  public reset(): void {
    this.switchedSkus.clear();
  }

  public markSkuSwitched(sku: string): void {
    this.switchedSkus.add(sku);
  }

  public isSkuSwitched(sku: string): boolean {
    return this.switchedSkus.has(sku);
  }

  private resolveMirrorCity(item: CatalogProductItem, country: CountryConfig): string {
    const city0 = (country.mainCities[0]?.city || 'QUITO').toUpperCase();
    const city1 = (country.mainCities[1]?.city || 'GUAYAQUIL').toUpperCase();
    const cur = (item.warehouseCity || '').toUpperCase();
    return cur.includes(city0) ? city1 : city0;
  }

  public buildMirrorCatalogCandidates(
    catalog: CatalogProductItem[],
    adSets: MetaAdSetState[],
    country: CountryConfig
  ): MirrorSupplierCandidate[] {
    const avgProb = country.mainCities[0]?.avgDeliveryRate || 0.82;
    const baseFreight = country.mainCities[0]?.baseFreight || 5.2;
    const retFreight = baseFreight + (country.mainCities[0]?.returnFreight || 2.5);

    const candidates: MirrorSupplierCandidate[] = catalog.map((item) => {
      const bp = MIRROR_BLUEPRINTS_BY_SKU[item.sku] || {
        mirrorDropiId: item.dropiProductId + 900,
        baseWarehouseLabel: 'Bodega Espejo Verificada Dropi',
        preferredHubIndex: 0 as const,
        costDeltaUsd: -0.4,
        mirrorStock: 140
      };

      const mirrorCity = this.resolveMirrorCity(item, country);
      const mirrorCost = Number(Math.max(3, item.supplierCost + bp.costDeltaUsd).toFixed(2));
      const adSet = adSets.find((a) => a.sku === item.sku && a.status === 'ACTIVE');
      const cpa = adSet?.avgCpaUsd || item.avgCpaUsd || country.defaultCpa;

      const ueCurrent = computeExactUeUsd({
        salePrice: item.salePrice1x,
        supplierCost: item.supplierCost,
        outboundFreight: baseFreight,
        totalReturnFreight: retFreight,
        cpaUsd: cpa,
        deliveryProb: avgProb
      });

      const ueMirror = computeExactUeUsd({
        salePrice: item.salePrice1x,
        supplierCost: mirrorCost,
        outboundFreight: Number(Math.max(3.5, baseFreight - 0.5).toFixed(2)),
        totalReturnFreight: Number(Math.max(5.5, retFreight - 0.6).toFixed(2)),
        cpaUsd: cpa,
        deliveryProb: Math.min(0.94, avgProb + 0.03)
      });

      const alreadySwitched = this.switchedSkus.has(item.sku);
      const isCriticalStockoutRisk = !alreadySwitched && item.stock < 15;

      return {
        sku: item.sku,
        productShortTitle: item.shortTitle,
        currentDropiId: item.dropiProductId,
        currentWarehouseName: item.warehouseName,
        currentWarehouseCity: item.warehouseCity,
        currentStock: item.stock,
        currentCostUsd: item.supplierCost,
        mirrorDropiId: bp.mirrorDropiId,
        mirrorWarehouseName: bp.baseWarehouseLabel.trim(),
        mirrorWarehouseCity: mirrorCity,
        mirrorStock: bp.mirrorStock,
        mirrorCostUsd: mirrorCost,
        salePrice1x: item.salePrice1x,
        activeCampaignName: adSet?.campaignName || item.activeCampaignName,
        dailyAdBudgetUsd: adSet?.dailyBudgetUsd || 15,
        isCriticalStockoutRisk,
        alreadySwitched,
        expectedUtilityCurrentUsd: ueCurrent,
        expectedUtilityMirrorUsd: ueMirror
      };
    });

    // Sort critical stockout risks with active campaigns to the very top!
    return candidates.sort((a, b) => {
      if (a.isCriticalStockoutRisk !== b.isCriticalStockoutRisk) {
        return a.isCriticalStockoutRisk ? -1 : 1;
      }
      return a.currentStock - b.currentStock;
    });
  }

  public scanGeoRoutingOpportunities(
    orders: RiskEvaluationResult[],
    catalog: CatalogProductItem[],
    adSets: MetaAdSetState[],
    country: CountryConfig
  ): GeoRoutingOpportunity[] {
    const candidates = this.buildMirrorCatalogCandidates(catalog, adSets, country);
    const opportunities: GeoRoutingOpportunity[] = [];

    const hub0 = (country.mainCities[0]?.city || 'QUITO').toUpperCase();
    const hub1 = (country.mainCities[1]?.city || 'GUAYAQUIL').toUpperCase();

    for (const ord of orders) {
      if (ord.guideNumber || ord.guideStatus === 'DISPATCHED' || ord.geoRouted24h) continue;

      const prod = catalog.find((c) => c.sku === ord.sku);
      const cand = candidates.find((c) => c.sku === ord.sku);
      if (!prod || !cand) continue;

      const buyerLower = ord.city.toLowerCase();
      const buyerIsHub0Region =
        buyerLower.includes(hub0.toLowerCase()) ||
        SIERRA_OR_CAPITAL_KEYWORDS.some((kw) => buyerLower.includes(kw));

      const currentWhUpper = (ord.assignedWarehouseCity || prod.warehouseCity || '').toUpperCase();
      const currentIsHub0 = currentWhUpper.includes(hub0);

      // Opportunity exists when buyer is in Hub 0 (e.g. Quito/Cuenca Sierra) while current supplier is in Hub 1 (Guayaquil Costa), or vice versa!
      if (buyerIsHub0Region === currentIsHub0) continue;

      const targetWhCity = buyerIsHub0Region ? hub0 : hub1;
      const targetWhName =
        cand.mirrorWarehouseCity.toUpperCase() === targetWhCity
          ? cand.mirrorWarehouseName
          : `Bodega Aliada ${targetWhCity}`;

      const localFreight = Number(Math.max(3.6, ord.outboundFreight - 1.45).toFixed(2));
      const newReturnFreight = Number(Math.max(5.4, ord.totalReturnFreight - 1.85).toFixed(2));
      const newProb = Number(Math.min(0.95, ord.deliveryProbability + 0.06).toFixed(2));
      const unitMirrorCost = cand.mirrorCostUsd;
      const newSupplierTotal = Number((unitMirrorCost * ord.quantity).toFixed(2));

      const newUe = computeExactUeUsd({
        salePrice: ord.salePriceTotal,
        supplierCost: newSupplierTotal,
        outboundFreight: localFreight,
        totalReturnFreight: newReturnFreight,
        cpaUsd: ord.cpaUsd,
        deliveryProb: newProb
      });

      const extraProfit = Number((newUe - ord.expectedUtilityUsd).toFixed(2));
      if (extraProfit <= 0.25) continue;

      opportunities.push({
        orderId: ord.orderId,
        shopifyOrderNumber: ord.shopifyOrderNumber,
        customerLabel: ord.customerLabel,
        buyerCity: ord.city,
        sku: ord.sku,
        productTitle: ord.productTitle,
        fromWarehouseName: ord.assignedWarehouseName || prod.warehouseName,
        fromWarehouseCity: currentWhUpper,
        toWarehouseName: targetWhName,
        toWarehouseCity: targetWhCity,
        currentFreightUsd: ord.outboundFreight,
        localFreightUsd: localFreight,
        freightSavedUsd: Number((ord.outboundFreight - localFreight).toFixed(2)),
        currentDeliveryWindow: '48–72h Interprovincial',
        newDeliveryWindow: '24h Despacho Local',
        currentExpectedUtilityUsd: ord.expectedUtilityUsd,
        newExpectedUtilityUsd: newUe,
        extraProfitPerOrderUsd: extraProfit
      });
    }

    return opportunities.sort((a, b) => b.extraProfitPerOrderUsd - a.extraProfitPerOrderUsd);
  }
}
