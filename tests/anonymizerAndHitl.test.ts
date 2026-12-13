import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildAnonymizedCustomerLabel,
  maskPhoneNumber,
  scrubSensitiveText
} from '../src/utils/anonymizer.js';
import { HITLAuthorizationError, signHitlToken } from '../src/utils/hitlCrypto.js';
import { ComposioBridge } from '../src/mcp/composioBridge.js';

describe('Privacidad PII Anonimizada y Seguridad Human-in-the-Loop (HITL)', () => {
  it('enmascara teléfonos ecuatorianos e internacionales al estándar 099***XXX', () => {
    expect(maskPhoneNumber('+593 99 841 2785')).toBe('099***785');
    expect(maskPhoneNumber('0987654321')).toBe('098***321');
    const label = buildAnonymizedCustomerLabel('Juan Pérez', '0991234567', 0);
    expect(label).toBe('Cliente #01 — 099***567');
    expect(label).not.toContain('Juan');
  });

  it('verifica que sandbox-dataset.json no exponga correos ni cuentas bancarias privadas', () => {
    const rawJson = fs.readFileSync(
      path.resolve(process.cwd(), 'data/sandbox-dataset.json'),
      'utf8'
    );
    expect(rawJson).not.toContain('2206472734');
    expect(rawJson).not.toMatch(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    expect(scrubSensitiveText('Cuenta 2206472734 correo test@novapex.ec')).toContain('***@***.com');
  });

  it('bloquea cualquier pausa de campaña en Meta Ads sin token HITL válido y permite con firma legítima', async () => {
    const bridge = new ComposioBridge([
      {
        adSetId: 'adset_test_01',
        campaignName: 'NVX_Test_Campaign',
        sku: 'NBP-GOODGIRL-1X',
        productShortTitle: 'Good Girl Tacón 80ml',
        dailyBudgetUsd: 20,
        avgCpaUsd: 6,
        status: 'ACTIVE',
        excludedCities: []
      }
    ]);

    await expect(bridge.pauseMetaAdSet('adset_test_01', 'invalid.token')).rejects.toThrow(
      HITLAuthorizationError
    );

    // Token firmado para otro AdSet también debe rechazarse
    const wrongTargetToken = signHitlToken({
      alertId: 'P0-1',
      action: 'PAUSE_META_ADSET',
      targetEntityId: 'adset_other_99'
    });
    await expect(bridge.pauseMetaAdSet('adset_test_01', wrongTargetToken)).rejects.toThrow(
      HITLAuthorizationError
    );

    // Token legítimo ejecuta la pausa
    const validToken = signHitlToken({
      alertId: 'P0-1',
      action: 'PAUSE_META_ADSET',
      targetEntityId: 'adset_test_01'
    });
    const receipt = await bridge.pauseMetaAdSet('adset_test_01', validToken);
    expect(receipt.actionName).toBe('METAADS_PAUSE_ADSET');
    expect(bridge.listAdSets()[0].status).toBe('PAUSED');
  });
});
