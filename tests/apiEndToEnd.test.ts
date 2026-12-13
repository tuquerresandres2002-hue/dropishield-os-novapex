import http from 'node:http';
import { Duplex } from 'node:stream';
import type { Express } from 'express';
import { describe, expect, it } from 'vitest';
import { createDropiShieldApp } from '../src/server/app.js';

class MemorySocket extends Duplex {
  public chunks: Buffer[] = [];
  _read(): void {}
  _write(chunk: Buffer | string, encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    callback();
  }
}

async function invokeApp(
  app: Express,
  method: 'GET' | 'POST',
  urlPath: string,
  jsonBody?: unknown
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const socket = new MemorySocket();
    const req = new http.IncomingMessage(socket as any);
    req.method = method;
    req.url = urlPath;
    const payloadStr = jsonBody !== undefined ? JSON.stringify(jsonBody) : '';
    req.headers = {
      host: 'localhost:3000',
      ...(jsonBody !== undefined
        ? {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(payloadStr))
          }
        : {})
    };

    const res = new http.ServerResponse(req);
    res.assignSocket(socket as any);

    const bodyChunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: any, ...args: any[]) => {
      if (chunk) {
        bodyChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return origWrite(chunk, ...args);
    }) as any;

    res.end = ((chunk?: any, ...args: any[]) => {
      if (chunk && typeof chunk !== 'function') {
        bodyChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const result = origEnd(chunk, ...args);
      const rawText = Buffer.concat(bodyChunks).toString('utf8');
      let parsed: unknown = rawText;
      try {
        parsed = rawText ? JSON.parse(rawText) : {};
      } catch {
        parsed = rawText;
      }
      resolve({ status: res.statusCode, body: parsed });
      return result;
    }) as any;

    try {
      app(req as any, res as any);
      if (payloadStr) {
        req.push(payloadStr);
      }
      req.push(null);
    } catch (err) {
      reject(err);
    }
  });
}

describe('DropiShield OS — Circuito Cerrado End-to-End (API, 4 Agentes, WhatsApp, P0 HITL y 11 Países)', () => {
  it('ejecuta el flujo completo de orden Verde -> Confirmación WA -> Upsell 2x -> Guía 1-Clic', async () => {
    const { app } = await createDropiShieldApp();

    const health = await invokeApp(app, 'GET', '/api/health');
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);

    // 1. Ingresa orden Verde (Escenario Control $35, Quito 85%)
    const createResp = await invokeApp(app, 'POST', '/api/orders/evaluate', {
      shopifyOrderNumber: '#2001',
      customerName: 'Cliente Demo Verde',
      customerPhone: '0998887789',
      city: 'Quito',
      sku: 'NBP-SAUVAGE-1X',
      productTitle: 'Perfume Sauvage Eau de Parfum 100ml para Hombre',
      salePriceTotal: 35,
      supplierCostUnit: 12,
      cpaUsd: 6,
      overrideProbability: 0.85,
      overrideOutboundFreight: 5.0,
      overrideTotalReturnFreight: 7.5
    });

    expect(createResp.status).toBe(201);
    expect(createResp.body.evaluation.semaphore).toBe('VERDE');
    expect(createResp.body.evaluation.expectedUtilityUsd).toBe(13.28);

    const orderId = createResp.body.evaluation.orderId as string;

    // 2. Comprador confirma en WhatsApp -> Dispara Upsell Combo 2x
    const confirmWa = await invokeApp(
      app,
      'POST',
      `/api/orders/${orderId}/whatsapp-action`,
      { action: 'CONFIRM_GREEN' }
    );
    expect(confirmWa.status).toBe(200);
    expect(confirmWa.body.upsellMessage.scriptType).toBe('GUION_1B_UPSELL_2X');

    // 3. Comprador acepta Upsell 2x
    const accept2x = await invokeApp(
      app,
      'POST',
      `/api/orders/${orderId}/whatsapp-action`,
      { action: 'ACCEPT_UPSELL_2X' }
    );
    expect(accept2x.status).toBe(200);
    expect(accept2x.body.order.quantity).toBe(2);

    // 4. Dueño puede disparar mensaje real de confirmación o rescate en cualquier pedido + generar guía en 1 clic
    const directWa = await invokeApp(app, 'POST', `/api/orders/${orderId}/send-whatsapp`, {});
    expect(directWa.status).toBe(200);
    expect(directWa.body.ok).toBe(true);

    const guideResp = await invokeApp(app, 'POST', `/api/orders/${orderId}/dispatch-guide`);
    expect(guideResp.status).toBe(200);
    expect(guideResp.body.guideNumber).toMatch(/^GUIA-/);
    expect(guideResp.body.order.guideNumber).toBe(guideResp.body.guideNumber);

    const pdfTicket = await invokeApp(app, 'GET', `/api/orders/${orderId}/guide-pdf`);
    expect(pdfTicket.status).toBe(200);
    expect(String(pdfTicket.body)).toContain(guideResp.body.guideNumber);
  });

  it('protege Meta Ads con alerta P0 firmada (rechaza token falso con 403 y pausa con token HITL válido)', async () => {
    const { app } = await createDropiShieldApp();

    const stateBefore = await invokeApp(app, 'GET', '/api/state');
    const stockAlert = stateBefore.body.p0Alerts.find(
      (a: { type: string; status: string }) =>
        a.type === 'STOCK_CRITICO_PAUTA_ACTIVA' && a.status === 'PENDING_HITL'
    );
    expect(stockAlert).toBeDefined();

    // Rechaza intento sin firma HITL legítima
    const tampered = await invokeApp(
      app,
      'POST',
      `/api/alerts/${stockAlert.alertId}/approve`,
      { hitlToken: 'tampered.signature' }
    );
    expect(tampered.status).toBe(403);

    // Aprueba en 1 toque con token HITL auténtico
    const approved = await invokeApp(
      app,
      'POST',
      `/api/alerts/${stockAlert.alertId}/approve`,
      { hitlToken: stockAlert.hitlToken }
    );
    expect(approved.status).toBe(200);
    expect(approved.body.alert.status).toBe('APPROVED_EXECUTED');

    const stateAfter = await invokeApp(app, 'GET', '/api/state');
    const pausedAdSet = stateAfter.body.adSets.find(
      (ad: { adSetId: string }) => ad.adSetId === stockAlert.targetEntityId
    );
    expect(pausedAdSet.status).toBe('PAUSED');
  });

  it('parametriza cualquiera de los 11 países de Dropi y calcula Unit Economics multi-ciudad', async () => {
    const { app } = await createDropiShieldApp();

    const switchCo = await invokeApp(app, 'POST', '/api/config/mode', { countryCode: 'CO' });
    expect(switchCo.status).toBe(200);
    expect(switchCo.body.activeCountry.currency).toBe('COP');
    expect(switchCo.body.activeCountry.prepaidMethods).toContain('Nequi');

    const unitEcon = await invokeApp(app, 'GET', '/api/unit-economics/NBP-SAUVAGE-1X?country=EC&cpa=6');
    expect(unitEcon.status).toBe(200);
    expect(unitEcon.body.report.routes.length).toBeGreaterThanOrEqual(5);
    expect(unitEcon.body.report.averageBreakEvenCpa).toBeGreaterThan(0);
  });

  it('expone acceso móvil Wi-Fi con código QR y métricas SSE en tiempo real', async () => {
    const { app } = await createDropiShieldApp();

    const health = await invokeApp(app, 'GET', '/api/health');
    expect(health.status).toBe(200);
    expect(typeof health.body.liveClients).toBe('number');

    const mobile = await invokeApp(app, 'GET', '/api/mobile-access');
    expect(mobile.status).toBe(200);
    expect(mobile.body.ok).toBe(true);
    expect(mobile.body.mobileUrl).toMatch(/^http:\/\/.+:\d+$/);
    expect(mobile.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('Agente 5 salva campañas ganadoras con relevo a Bodega Espejo y optimiza ruteo local 24h', async () => {
    const { app } = await createDropiShieldApp();

    const stateBefore = await invokeApp(app, 'GET', '/api/state');
    const criticalCand = stateBefore.body.mirrorSuppliers.find(
      (m: { isCriticalStockoutRisk: boolean }) => m.isCriticalStockoutRisk
    );
    expect(criticalCand).toBeDefined();

    // 1. Failover anti-quiebre en 1 clic sin apagar Meta Ads
    const failoverResp = await invokeApp(
      app,
      'POST',
      `/api/supplier-router/failover/${criticalCand.sku}`
    );
    expect(failoverResp.status).toBe(200);
    expect(failoverResp.body.ok).toBe(true);
    expect(failoverResp.body.switched.mirrorStock).toBeGreaterThan(100);

    // 2. Ruteo geográfico cercano 24h sube la ganancia esperada (UE) del pedido
    const geoOpp = stateBefore.body.geoRoutingOpportunities[0];
    expect(geoOpp).toBeDefined();
    const rerouteResp = await invokeApp(
      app,
      'POST',
      `/api/supplier-router/reroute-order/${geoOpp.orderId}`
    );
    expect(rerouteResp.status).toBe(200);
    expect(rerouteResp.body.order.geoRouted24h).toBe(true);
    expect(rerouteResp.body.order.expectedUtilityUsd).toBeGreaterThan(
      geoOpp.currentExpectedUtilityUsd
    );
  });

  it('procesa webhooks nativos de Shopify orders/create de NOVAPEX Parfums sin perder compatibilidad', async () => {
    const { app } = await createDropiShieldApp();

    const webhookResp = await invokeApp(app, 'POST', '/api/webhooks/shopify/orders-create', {
      id: 9876543210,
      name: '#2150',
      total_price: '39.99',
      payment_gateway_names: ['Cash on Delivery (COD)'],
      shipping_address: {
        first_name: 'Carlos',
        last_name: 'Mendoza',
        phone: '+593 99 555 4321',
        city: 'Quito',
        province: 'Pichincha',
        address1: 'Av. República del Salvador N35-100'
      },
      line_items: [
        {
          sku: 'NBP-SAUVAGE-1X',
          title: 'Perfume Sauvage Eau de Parfum 100ml para Hombre',
          quantity: 1,
          price: '39.99'
        }
      ]
    });

    expect(webhookResp.status).toBe(201);
    expect(webhookResp.body.ok).toBe(true);
    expect(webhookResp.body.evaluation.shopifyOrderNumber).toBe('#2150');
    expect(webhookResp.body.evaluation.sku).toBe('NBP-SAUVAGE-1X');
    expect(webhookResp.body.evaluation.city).toBe('Quito');
  });
});
