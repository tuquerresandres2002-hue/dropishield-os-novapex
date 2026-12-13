import type { CatalogProductItem, CountryConfig } from '../types/domain.js';
import type { DropiOfficialMcpQueue } from '../mcp/dropiMcpQueue.js';
import { calculateExpectedUtility } from './agent1RiskScorer.js';

export interface CityRouteEconomics {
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
}

export interface ProductUnitEconomicsReport {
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
  routes: CityRouteEconomics[];
}

/**
 * Agente 4 — Calculadora Viva de Unit Economics y Combos por Ruta (Módulo 6)
 * Cotiza envíos hacia las 5-8 ciudades principales del país seleccionado (11 países Dropi),
 * calcula el CPA Break-Even real contemplando tasa de devolución y estructura ofertas 1x / 2x / 3x.
 */
export class Agent4UnitEconomics {
  constructor(private readonly dropiQueue: DropiOfficialMcpQueue) {}

  public async analyzeProductRoutes(
    product: CatalogProductItem,
    country: CountryConfig,
    customCpa?: number
  ): Promise<ProductUnitEconomicsReport> {
    const cpa = customCpa ?? product.avgCpaUsd ?? country.defaultCpa;

    // Optimal combo pricing rules (preserving strong net margin while maximizing AOV)
    const suggestedOptimal2x = Number((product.salePrice1x * 1.72).toFixed(2));
    const suggestedOptimal3x = Number((product.salePrice1x * 2.38).toFixed(2));

    const routes: CityRouteEconomics[] = [];

    for (const cityProfile of country.mainCities) {
      const quotes1x = await this.dropiQueue.quoteShipping(cityProfile.city, country.code, 1);
      const quotes2x = await this.dropiQueue.quoteShipping(cityProfile.city, country.code, 2);
      const quotes3x = await this.dropiQueue.quoteShipping(cityProfile.city, country.code, 3);

      const q1 = quotes1x[0];
      const q2 = quotes2x[0];
      const q3 = quotes3x[0];
      const p = cityProfile.avgDeliveryRate;

      // Break-even CPA occurs when UE === 0:
      // p * (Price - Cost - Outbound) - (1 - p) * (TotalReturnFreight + CPA_BE) = 0
      // => CPA_BE = [p / (1 - p)] * (Price - Cost - Outbound) - TotalReturnFreight
      const netMargin1x = product.salePrice1x - product.supplierCost - q1.outboundFreight;
      const rawBreakEven =
        p >= 0.99
          ? netMargin1x
          : (p / (1 - p)) * netMargin1x - q1.totalReturnLossFreight;

      const cpaBreakEven1x = Number(Math.max(0, rawBreakEven).toFixed(2));

      const ue1x = calculateExpectedUtility({
        salePrice: product.salePrice1x,
        supplierCost: product.supplierCost,
        outboundFreight: q1.outboundFreight,
        totalReturnFreight: q1.totalReturnLossFreight,
        cpa,
        deliveryProbability: p
      });

      const ue2x = calculateExpectedUtility({
        salePrice: product.salePrice2x,
        supplierCost: product.supplierCost * 2,
        outboundFreight: q2.outboundFreight,
        totalReturnFreight: q2.totalReturnLossFreight,
        cpa,
        deliveryProbability: p
      });

      const ue3x = calculateExpectedUtility({
        salePrice: product.salePrice3x,
        supplierCost: product.supplierCost * 3,
        outboundFreight: q3.outboundFreight,
        totalReturnFreight: q3.totalReturnLossFreight,
        cpa,
        deliveryProbability: p
      });

      routes.push({
        city: cityProfile.city,
        courier: q1.courier,
        outboundFreight: q1.outboundFreight,
        totalReturnFreight: q1.totalReturnLossFreight,
        expectedDeliveryRatePct: Number((p * 100).toFixed(1)),
        cpaBreakEven1x,
        expectedUtility1x: ue1x.expectedUtilityUsd,
        expectedUtility2x: ue2x.expectedUtilityUsd,
        expectedUtility3x: ue3x.expectedUtilityUsd,
        recommendedSemaphore: ue1x.semaphore
      });
    }

    const avgBe =
      routes.reduce((acc, r) => acc + r.cpaBreakEven1x, 0) / Math.max(1, routes.length);

    return {
      sku: product.sku,
      productTitle: product.title,
      countryCode: country.code,
      currency: country.currency,
      supplierCostUnit: product.supplierCost,
      activeCpaAssumed: cpa,
      comboPricing: {
        price1x: product.salePrice1x,
        suggestedOptimal2x,
        currentPrice2x: product.salePrice2x,
        suggestedOptimal3x,
        currentPrice3x: product.salePrice3x
      },
      averageBreakEvenCpa: Number(avgBe.toFixed(2)),
      routes
    };
  }
}
