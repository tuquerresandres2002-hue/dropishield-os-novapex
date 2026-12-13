import type { DropiNovedadItem } from '../types/domain.js';
import { maskCustomerName, maskPhoneNumber } from '../utils/anonymizer.js';

export interface RawNovedadRecord {
  novedadId: string;
  dropiOrderId: string;
  shopifyOrderNumber: string;
  customerName: string;
  customerPhone: string;
  city: string;
  courier: string;
  productTitle: string;
  orderTotalUsd: number;
  returnFreightRiskUsd: number;
  novedadReason: string;
  hoursElapsed: number;
  reportedAt?: string;
}

/**
 * Agente 2 — Radar de Rescate de Novedades por «Dinero en Riesgo» (Módulos 4 y 2 Guion 4)
 * Ordena las novedades por dinero real en juego y prioriza estrictamente la ventana crítica < 24 horas,
 * generando el Guion 4 adaptado al motivo exacto reportado por la transportadora en Dropi.
 */
export class Agent2NovedadesRadar {
  public buildPrioritizedQueue(records: RawNovedadRecord[]): DropiNovedadItem[] {
    const items: DropiNovedadItem[] = records.map((raw) => {
      const customerLabel = raw.customerName.startsWith('Cliente #')
        ? raw.customerName
        : maskCustomerName(raw.customerName);
      const phoneMasked = maskPhoneNumber(raw.customerPhone);

      const moneyAtRiskUsd = Number((raw.orderTotalUsd + raw.returnFreightRiskUsd).toFixed(2));
      const isUnder24h = raw.hoursElapsed < 24;

      // Critical urgency multiplier:
      // < 2h (fresh P0 window): 2.2x | < 24h (golden rescue window): 1.65x | >= 24h: 0.75x
      const urgencyMultiplier = raw.hoursElapsed <= 2 ? 2.2 : isUnder24h ? 1.65 : 0.75;
      const freshnessBonus = isUnder24h ? Math.max(0, 24 - raw.hoursElapsed) * 1.2 : 0;
      const priorityScore = Number((moneyAtRiskUsd * urgencyMultiplier + freshnessBonus).toFixed(2));

      const whatsappRescueScript =
        `¡Hola ${customerLabel}! La transportadora ${raw.courier} nos acaba de avisar que tuvo un inconveniente ` +
        `al entregar tu ${raw.productTitle} en ${raw.city}: "${raw.novedadReason}". ` +
        `Queremos evitar que el paquete regrese a bodega. Confírmanos por favor una referencia exacta o el horario ` +
        `de mañana para reprogramar tu entrega hoy mismo sin costo extra.`;

      const reportedAt =
        raw.reportedAt ||
        new Date(Date.now() - raw.hoursElapsed * 3600 * 1000).toISOString();

      return {
        novedadId: raw.novedadId,
        dropiOrderId: raw.dropiOrderId,
        shopifyOrderNumber: raw.shopifyOrderNumber,
        customerLabel,
        phoneMasked,
        city: raw.city,
        courier: raw.courier,
        productTitle: raw.productTitle,
        orderTotalUsd: raw.orderTotalUsd,
        returnFreightRiskUsd: raw.returnFreightRiskUsd,
        moneyAtRiskUsd,
        novedadReason: raw.novedadReason,
        reportedAt,
        hoursElapsed: raw.hoursElapsed,
        isUnder24h,
        priorityScore,
        whatsappRescueScript,
        status: 'PENDIENTE_RESCATE'
      };
    });

    // Strict sorting: <24h golden rescue window first, then highest priorityScore / moneyAtRiskUsd
    return items.sort((a, b) => {
      if (a.isUnder24h !== b.isUnder24h) {
        return a.isUnder24h ? -1 : 1;
      }
      return b.priorityScore - a.priorityScore;
    });
  }
}
