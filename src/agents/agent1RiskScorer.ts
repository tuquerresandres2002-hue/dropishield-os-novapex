import type {
  CountryConfig,
  CourierQuote,
  IncomingOrderPayload,
  RiskEvaluationResult,
  SemaphoreColor
} from '../types/domain.js';
import type { DropiOfficialMcpQueue } from '../mcp/dropiMcpQueue.js';
import { maskCustomerName, maskPhoneNumber } from '../utils/anonymizer.js';

export interface ExpectedUtilityInput {
  salePrice: number;
  supplierCost: number;
  outboundFreight: number;
  totalReturnFreight: number; // Costo logístico total perdido si hay devolución (ida + vuelta/recargo)
  cpa: number;
  deliveryProbability: number; // 0..1
}

export interface ExpectedUtilityOutput {
  netMarginIfDelivered: number;
  lossIfReturned: number;
  expectedUtilityUsd: number;
  semaphore: SemaphoreColor;
}

/**
 * Pure, deterministic Expected Utility (UE) mathematical core using exact integer
 * basis-points (bps) & cents arithmetic to eliminate IEEE-754 floating-point drift:
 * UE = (P_entrega * Margen_Neto) - [(1 - P_entrega) * (Flete_Total + CPA)]
 */
export function calculateExpectedUtility(input: ExpectedUtilityInput): ExpectedUtilityOutput {
  const pClamped = Math.max(0, Math.min(1, input.deliveryProbability));
  const pBps = Math.round(pClamped * 10000);
  const qBps = 10000 - pBps;

  const saleCents = Math.round(input.salePrice * 100);
  const costCents = Math.round(input.supplierCost * 100);
  const outFreightCents = Math.round(input.outboundFreight * 100);
  const retFreightCents = Math.round(input.totalReturnFreight * 100);
  const cpaCents = Math.round(input.cpa * 100);

  const netMarginCents = saleCents - costCents - outFreightCents;
  const lossIfReturnedCents = retFreightCents + cpaCents;

  const rawUeCents = (pBps * netMarginCents - qBps * lossIfReturnedCents) / 10000;
  const roundedUeCents =
    rawUeCents >= 0 ? Math.round(rawUeCents) : -Math.round(Math.abs(rawUeCents));

  const netMargin = netMarginCents / 100;
  const lossIfReturned = lossIfReturnedCents / 100;
  const expectedUtilityUsd = roundedUeCents / 100;
  const p = pBps / 10000;

  let semaphore: SemaphoreColor;
  if (p < 0.5 || expectedUtilityUsd < 0) {
    semaphore = 'ROJO';
  } else if (p >= 0.75 && expectedUtilityUsd > 0) {
    semaphore = 'VERDE';
  } else if (p >= 0.5 && p < 0.75 && expectedUtilityUsd >= 0) {
    semaphore = 'AMARILLO';
  } else {
    semaphore = 'AMARILLO';
  }

  return {
    netMarginIfDelivered: netMargin,
    lossIfReturned,
    expectedUtilityUsd,
    semaphore
  };
}

function round2(n: number): number {
  const scaled = Number(n.toPrecision(12)) * 100;
  const rounded = scaled >= 0 ? Math.round(scaled) : -Math.round(Math.abs(scaled));
  return rounded / 100;
}

/**
 * Agente 1 — Risk Scorer & Semáforo Financiero Pre-Despacho (Módulos 1 y 2)
 */
export class Agent1RiskScorer {
  constructor(private readonly dropiQueue: DropiOfficialMcpQueue) {}

  public async evaluateOrder(
    order: IncomingOrderPayload,
    country: CountryConfig,
    options?: {
      storeBrandName?: string;
      prepaidDiscountPct?: number;
      overrideProbability?: number;
      overrideOutboundFreight?: number;
      overrideTotalReturnFreight?: number;
    }
  ): Promise<RiskEvaluationResult> {
    const brandName = options?.storeBrandName || process.env.STORE_BRAND_NAME || 'NOVAPEX Parfums';
    const prepaidDiscountPct = options?.prepaidDiscountPct ?? Number(process.env.PREPAID_DISCOUNT_PCT || 7);

    // 1. Lookup catalog item for exact Dropi supplier cost & 2x combo price
    const catalogProduct = await this.dropiQueue.findProductBySkuOrId(order.sku);
    const unitCost = order.supplierCostUnit ?? catalogProduct?.supplierCost ?? round2(order.salePriceTotal * 0.36);
    const supplierCostTotal = round2(unitCost * order.quantity);
    const cpaUsd = order.cpaUsd ?? catalogProduct?.avgCpaUsd ?? country.defaultCpa;

    // 2. Lookup Buyer Huella Digital Lite via single-session Dropi MCP queue
    const huella = await this.dropiQueue.getBuyerHuellaLite(
      order.customerPhone,
      order.city,
      options?.overrideProbability
    );

    // 3. Quote couriers (24h cached) and pick the courier maximizing Expected Utility
    const quotes: CourierQuote[] = await this.dropiQueue.quoteShipping(
      order.city,
      country.code,
      order.quantity,
      options?.overrideOutboundFreight
    );

    let bestQuote = quotes[0];
    let bestCalc = calculateExpectedUtility({
      salePrice: order.salePriceTotal,
      supplierCost: supplierCostTotal,
      outboundFreight: bestQuote.outboundFreight,
      totalReturnFreight: options?.overrideTotalReturnFreight ?? bestQuote.totalReturnLossFreight,
      cpa: cpaUsd,
      deliveryProbability: huella.deliveryProbability
    });

    for (const q of quotes.slice(1)) {
      const candidate = calculateExpectedUtility({
        salePrice: order.salePriceTotal,
        supplierCost: supplierCostTotal,
        outboundFreight: q.outboundFreight,
        totalReturnFreight: options?.overrideTotalReturnFreight ?? q.totalReturnLossFreight,
        cpa: cpaUsd,
        deliveryProbability: huella.deliveryProbability
      });
      if (candidate.expectedUtilityUsd > bestCalc.expectedUtilityUsd) {
        bestQuote = q;
        bestCalc = candidate;
      }
    }

    const totalReturnFreightUsed =
      options?.overrideTotalReturnFreight ?? bestQuote.totalReturnLossFreight;

    const customerLabel = order.customerName.startsWith('Cliente #')
      ? order.customerName
      : maskCustomerName(order.customerName);
    const phoneMasked = maskPhoneNumber(order.customerPhone);
    const sym = country.currencySymbol;

    // 4. Generate exact WhatsApp Script & Upsell / Prepaid Pivot according to Semaphore
    if (bestCalc.semaphore === 'VERDE') {
      const combo2xPrice =
        catalogProduct?.salePrice2x ?? round2(order.salePriceTotal * 1.72);
      const secondUnitSavingsPct = Math.max(
        15,
        Math.round((1 - (combo2xPrice - order.salePriceTotal) / order.salePriceTotal) * 100)
      );

      const whatsappMessagePreview =
        `¡Hola ${customerLabel}! Gracias por tu pedido en ${brandName}: ${order.productTitle} ` +
        `por ${sym}${order.salePriceTotal.toFixed(2)} con pago Contra Entrega en ${order.city}. ` +
        `Para enviarlo hoy mismo con ${bestQuote.courier}, confírmanos aquí:`;

      const upsellPreview =
        `¡Perfecto, tu orden ya quedó en fila de despacho! Solo por hoy, aprovecha el mismo envío ` +
        `y lleva la 2da unidad con ${secondUnitSavingsPct}% de descuento adicional ` +
        `(total 2x: ${sym}${combo2xPrice.toFixed(2)}). ¿Lo agregamos antes de cerrar tu paquete?`;

      return {
        orderId: order.orderId,
        shopifyOrderNumber: order.shopifyOrderNumber,
        customerLabel,
        phoneMasked,
        city: order.city,
        sku: order.sku,
        productTitle: order.productTitle,
        quantity: order.quantity,
        salePriceTotal: order.salePriceTotal,
        supplierCostTotal,
        outboundFreight: bestQuote.outboundFreight,
        totalReturnFreight: totalReturnFreightUsed,
        cpaUsd,
        netMarginIfDelivered: bestCalc.netMarginIfDelivered,
        lossIfReturned: bestCalc.lossIfReturned,
        deliveryProbability: huella.deliveryProbability,
        expectedUtilityUsd: bestCalc.expectedUtilityUsd,
        semaphore: 'VERDE',
        selectedCourier: bestQuote.courier,
        allQuotes: quotes,
        decisionSummary: `VERDE (UE +${sym}${bestCalc.expectedUtilityUsd.toFixed(2)} | Huella ${Math.round(huella.deliveryProbability * 100)}%): Despacho óptimo con ${bestQuote.courier} + Upsell 2x por WhatsApp.`,
        whatsappScriptId: 'GUION_1_VERDE',
        whatsappMessagePreview,
        whatsappButtons: ['Confirmar envío', 'Corregir dirección'],
        upsell2xOffer:
          order.quantity === 1
            ? {
                comboPrice: combo2xPrice,
                discountPct: secondUnitSavingsPct,
                messagePreview: upsellPreview
              }
            : undefined,
        p0AlertTriggered: false,
        guideStatus: 'READY_1_CLICK',
        evaluatedAt: new Date().toISOString()
      };
    }

    if (bestCalc.semaphore === 'AMARILLO') {
      const whatsappMessagePreview =
        `¡Hola ${customerLabel}! Recibimos tu pedido de ${order.productTitle} (${sym}${order.salePriceTotal.toFixed(2)} Contra Entrega). ` +
        `Para asegurarnos de que el repartidor de ${bestQuote.courier} llegue sin problemas en ${order.city}, respóndenos por favor: ` +
        `1) Una referencia exacta de tu domicilio (color de casa o local cercano) y ` +
        `2) En qué horario habrá alguien con el efectivo listo. Apenas nos confirmes, despachamos tu paquete.`;

      return {
        orderId: order.orderId,
        shopifyOrderNumber: order.shopifyOrderNumber,
        customerLabel,
        phoneMasked,
        city: order.city,
        sku: order.sku,
        productTitle: order.productTitle,
        quantity: order.quantity,
        salePriceTotal: order.salePriceTotal,
        supplierCostTotal,
        outboundFreight: bestQuote.outboundFreight,
        totalReturnFreight: totalReturnFreightUsed,
        cpaUsd,
        netMarginIfDelivered: bestCalc.netMarginIfDelivered,
        lossIfReturned: bestCalc.lossIfReturned,
        deliveryProbability: huella.deliveryProbability,
        expectedUtilityUsd: bestCalc.expectedUtilityUsd,
        semaphore: 'AMARILLO',
        selectedCourier: bestQuote.courier,
        allQuotes: quotes,
        decisionSummary: `AMARILLO (UE +${sym}${bestCalc.expectedUtilityUsd.toFixed(2)} | Huella ${Math.round(huella.deliveryProbability * 100)}%): Retiene guía en Dropi; exige referencia domiciliaria y horario con efectivo.`,
        whatsappScriptId: 'GUION_2_AMARILLO',
        whatsappMessagePreview,
        whatsappButtons: ['Enviar referencia y horario', 'Corregir dirección'],
        p0AlertTriggered: false,
        guideStatus: 'HELD_PENDING_VALIDATION',
        evaluatedAt: new Date().toISOString()
      };
    }

    // ROJO: Bloquea COD + Pivote Inteligente a Pago Anticipado (5%-8%, default 7%)
    const discountedPrice = round2(order.salePriceTotal * (1 - prepaidDiscountPct / 100));
    const whatsappMessagePreview =
      `¡Hola ${customerLabel}! Tenemos tu ${order.productTitle} reservado y listo para envío prioritario a ${order.city}. ` +
      `Para tu zona activamos un beneficio especial: si realizas tu pago anticipado hoy por transferencia ${country.prepaidMethods}, ` +
      `te regalamos un ${prepaidDiscountPct}% de descuento inmediato (pagas solo ${sym}${discountedPrice.toFixed(2)} en vez de ${sym}${order.salePriceTotal.toFixed(2)}) ` +
      `y sales en despacho preferencial. ¿Te paso los datos para aplicar el descuento?`;

    return {
      orderId: order.orderId,
      shopifyOrderNumber: order.shopifyOrderNumber,
      customerLabel,
      phoneMasked,
      city: order.city,
      sku: order.sku,
      productTitle: order.productTitle,
      quantity: order.quantity,
      salePriceTotal: order.salePriceTotal,
      supplierCostTotal,
      outboundFreight: bestQuote.outboundFreight,
      totalReturnFreight: totalReturnFreightUsed,
      cpaUsd,
      netMarginIfDelivered: bestCalc.netMarginIfDelivered,
      lossIfReturned: bestCalc.lossIfReturned,
      deliveryProbability: huella.deliveryProbability,
      expectedUtilityUsd: bestCalc.expectedUtilityUsd,
      semaphore: 'ROJO',
      selectedCourier: bestQuote.courier,
      allQuotes: quotes,
      decisionSummary: `ROJO (UE ${bestCalc.expectedUtilityUsd < 0 ? '-' : '+'}${sym}${Math.abs(bestCalc.expectedUtilityUsd).toFixed(2)} | Huella ${Math.round(huella.deliveryProbability * 100)}%): Bloquea envío COD; dispara oferta ${prepaidDiscountPct}% desc. prepago (${country.prepaidMethods}).`,
      whatsappScriptId: 'GUION_3_ROJO',
      whatsappMessagePreview,
      whatsappButtons: [`Quiero el ${prepaidDiscountPct}% de descuento`, 'Cancelar pedido'],
      prepaidPivotOffer: {
        discountedPrice,
        discountPct: prepaidDiscountPct,
        paymentMethods: country.prepaidMethods,
        freightSavedIfUnpaid: totalReturnFreightUsed
      },
      p0AlertTriggered: true,
      guideStatus: 'BLOCKED_COD_PIVOT_SENT',
      evaluatedAt: new Date().toISOString()
    };
  }
}
