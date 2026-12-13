import { describe, expect, it } from 'vitest';
import { calculateExpectedUtility } from '../src/agents/agent1RiskScorer.js';

describe('Agente 1 — Fórmula Matemática de Utilidad Esperada (UE) y Semáforo COD', () => {
  it('calcula exactamente el Escenario A (Quito 85%, Precio $35, Costo $12, Flete $5.00, Retorno $7.50, CPA $6 -> UE +$13.28 VERDE)', () => {
    const res = calculateExpectedUtility({
      salePrice: 35,
      supplierCost: 12,
      outboundFreight: 5.0,
      totalReturnFreight: 7.5,
      cpa: 6.0,
      deliveryProbability: 0.85
    });

    expect(res.netMarginIfDelivered).toBe(18.0);
    expect(res.lossIfReturned).toBe(13.5);
    expect(res.expectedUtilityUsd).toBe(13.28);
    expect(res.semaphore).toBe('VERDE');
  });

  it('calcula exactamente el Escenario B (Manta 60%, Precio $35, Costo $12, Flete $5.50, Retorno $8.00, CPA $6 -> UE +$4.90 AMARILLO)', () => {
    const res = calculateExpectedUtility({
      salePrice: 35,
      supplierCost: 12,
      outboundFreight: 5.5,
      totalReturnFreight: 8.0,
      cpa: 6.0,
      deliveryProbability: 0.6
    });

    expect(res.netMarginIfDelivered).toBe(17.5);
    expect(res.lossIfReturned).toBe(14.0);
    expect(res.expectedUtilityUsd).toBe(4.9);
    expect(res.semaphore).toBe('AMARILLO');
  });

  it('calcula exactamente el Escenario C (Zona Rural 30%, Precio $35, Costo $12, Flete $7.50, Retorno $12.00, CPA $6 -> UE -$7.95 ROJO)', () => {
    const res = calculateExpectedUtility({
      salePrice: 35,
      supplierCost: 12,
      outboundFreight: 7.5,
      totalReturnFreight: 12.0,
      cpa: 6.0,
      deliveryProbability: 0.3
    });

    expect(res.netMarginIfDelivered).toBe(15.5);
    expect(res.lossIfReturned).toBe(18.0);
    expect(res.expectedUtilityUsd).toBe(-7.95);
    expect(res.semaphore).toBe('ROJO');
  });

  it('clasifica como ROJO aunque la huella sea alta (80%) si el flete y costo vuelven negativa la UE', () => {
    const res = calculateExpectedUtility({
      salePrice: 25,
      supplierCost: 18,
      outboundFreight: 8.5,
      totalReturnFreight: 13.0,
      cpa: 7.0,
      deliveryProbability: 0.8
    });

    expect(res.expectedUtilityUsd).toBeLessThan(0);
    expect(res.semaphore).toBe('ROJO');
  });
});
