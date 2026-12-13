import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DropiOfficialMcpQueue } from '../src/mcp/dropiMcpQueue.js';
import type { CountriesRegistry } from '../src/types/domain.js';

const loadCountries = (): CountriesRegistry =>
  JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'config/countries.json'), 'utf8')
  ) as CountriesRegistry;

describe('DropiOfficialMcpQueue — Blindaje de 1 Sesión Centralizada y Caché 24h', () => {
  it('garantiza concurrencia máxima estricta igual a 1 ante 12 llamadas paralelas de los 4 agentes', async () => {
    const queue = new DropiOfficialMcpQueue({
      countriesRegistry: loadCountries(),
      sandboxMode: true
    });

    const tasks = Array.from({ length: 12 }, (_, idx) =>
      queue.enqueue(`parallel_task_${idx}`, async () => {
        await new Promise((resolve) => setTimeout(resolve, 8));
        return idx * 2;
      })
    );

    const results = await Promise.all(tasks);
    expect(results).toHaveLength(12);
    expect(results[5]).toBe(10);

    const telemetry = queue.getTelemetry();
    expect(telemetry.maxObservedConcurrency).toBe(1);
    expect(telemetry.activeConnections).toBe(0);
    expect(telemetry.totalProcessedCalls).toBe(12);
  });

  it('sirve cotizaciones repetidas desde el caché de 24 horas y genera URL oficial OAuth PKCE en oauth.dropi.co', async () => {
    const queue = new DropiOfficialMcpQueue({
      countriesRegistry: loadCountries(),
      sandboxMode: true
    });

    const firstCall = await queue.quoteShipping('Quito', 'EC', 1);
    expect(firstCall[0].cached).toBe(false);

    const secondCall = await queue.quoteShipping('Quito', 'EC', 1);
    expect(secondCall[0].cached).toBe(true);
    expect(queue.getTelemetry().freightCacheHits24h).toBeGreaterThanOrEqual(1);

    const oauth = queue.buildOfficialOAuthUrl('https://dropishield.onrender.com/api/oauth/dropi/callback', 'EC');
    expect(oauth.authorizeUrl).toContain('https://mcp.dropi.co/login/authorize');
    expect(oauth.authorizeUrl).toContain('code_challenge_method=S256');
  });
});
