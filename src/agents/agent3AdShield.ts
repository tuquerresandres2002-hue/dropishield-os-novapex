import type { CatalogProductItem, P0AlertItem } from '../types/domain.js';
import type { MetaAdSetState } from '../mcp/composioBridge.js';
import { signHitlToken } from '../utils/hitlCrypto.js';

export interface CityWeeklyStat {
  city: string;
  totalOrders7d: number;
  delivered7d: number;
  returned7d: number;
  returnRatePct: number;
}

/**
 * Agente 3 — Ad Shield / Guardián de Campañas (Feedback Loop Logística Dropi -> Meta Ads)
 * Cruza inventario vivo de Dropi y tasas de devolución de 7 días por ciudad contra
 * los conjuntos de anuncios activos en Meta Ads. Emite alertas críticas P0 con token HITL firmado.
 */
export class Agent3AdShield {
  private readonly criticalStockThreshold: number;
  private readonly toxicCityReturnThresholdPct: number;

  constructor(options?: { criticalStockThreshold?: number; toxicCityReturnThresholdPct?: number }) {
    this.criticalStockThreshold =
      options?.criticalStockThreshold ?? Number(process.env.CRITICAL_STOCK_THRESHOLD || 15);
    this.toxicCityReturnThresholdPct =
      options?.toxicCityReturnThresholdPct ?? Number(process.env.TOXIC_CITY_RETURN_PCT_THRESHOLD || 35);
  }

  public scanLogisticsToAdsRisks(
    catalog: CatalogProductItem[],
    adSets: MetaAdSetState[],
    cityStats7d: CityWeeklyStat[]
  ): P0AlertItem[] {
    const alerts: P0AlertItem[] = [];

    // 1. Freno por agotamiento de inventario (Stock < 15 uds con campaña ACTIVE)
    for (const adSet of adSets) {
      if (adSet.status !== 'ACTIVE') continue;

      const product = catalog.find((p) => p.sku.toLowerCase() === adSet.sku.toLowerCase());
      if (product && product.stock < this.criticalStockThreshold) {
        const alertId = `P0-STOCK-${product.sku}`;
        const hitlToken = signHitlToken({
          alertId,
          action: 'PAUSE_META_ADSET',
          targetEntityId: adSet.adSetId
        });

        alerts.push({
          alertId,
          type: 'STOCK_CRITICO_PAUTA_ACTIVA',
          title: `🚨 Stock Crítico (${product.stock} uds): ${product.shortTitle}`,
          description: `La campaña activa '${adSet.campaignName}' gasta $${adSet.dailyBudgetUsd.toFixed(2)}/día pero el stock en Dropi cayó a ${product.stock} unidades (< ${this.criticalStockThreshold}).`,
          moneyImpactUsd: Number((adSet.dailyBudgetUsd * 3).toFixed(2)),
          targetEntityId: adSet.adSetId,
          suggestedActionLabel: 'Pausar conjunto de anuncios',
          secondaryActionLabel: 'Mantener activo 24h',
          hitlToken,
          status: 'PENDING_HITL',
          createdAt: new Date().toISOString()
        });
      }
    }

    // 2. Exclusión geográfica inteligente (Ciudad supera 35% de devolución en últimos 7 días)
    for (const stat of cityStats7d) {
      if (stat.totalOrders7d >= 5 && stat.returnRatePct > this.toxicCityReturnThresholdPct) {
        const alreadyExcludedEverywhere = adSets
          .filter((a) => a.status === 'ACTIVE')
          .every((a) => a.excludedCities.includes(stat.city));
        if (alreadyExcludedEverywhere) continue;

        const alertId = `P0-CITY-${stat.city.toUpperCase().replace(/\s+/g, '_')}`;
        const targetEntityId = `${stat.city}:ALL_ACTIVE`;
        const hitlToken = signHitlToken({
          alertId,
          action: 'EXCLUDE_TOXIC_CITY',
          targetEntityId
        });

        const estimatedWeeklyLeak = Number((stat.returned7d * 13.5).toFixed(2));
        alerts.push({
          alertId,
          type: 'CIUDAD_TOXICA_DETECTADA',
          title: `⚠️ Ciudad Tóxica (${stat.returnRatePct.toFixed(1)}% devol.): ${stat.city}`,
          description: `${stat.city} acumula ${stat.returned7d}/${stat.totalOrders7d} paquetes devueltos en los últimos 7 días (supera umbral de ${this.toxicCityReturnThresholdPct}%).`,
          moneyImpactUsd: estimatedWeeklyLeak,
          targetEntityId,
          suggestedActionLabel: `Excluir ${stat.city} en Meta Ads`,
          secondaryActionLabel: 'Solo exigir Prepago en esa ciudad',
          hitlToken,
          status: 'PENDING_HITL',
          createdAt: new Date().toISOString()
        });
      }
    }

    return alerts.sort((a, b) => b.moneyImpactUsd - a.moneyImpactUsd);
  }
}
