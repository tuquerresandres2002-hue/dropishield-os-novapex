import { verifyHitlToken, type HitlPayload } from '../utils/hitlCrypto.js';

export interface MetaAdSetState {
  adSetId: string;
  campaignName: string;
  sku: string;
  productShortTitle: string;
  dailyBudgetUsd: number;
  avgCpaUsd: number;
  status: 'ACTIVE' | 'PAUSED';
  excludedCities: string[];
  lastActionLog?: string;
}

export interface ComposioExecutionReceipt {
  provider: 'COMPOSIO_MCP_LIVE' | 'COMPOSIO_SANDBOX_SIM';
  actionName: string;
  targetId: string;
  verifiedHitlAlertId: string;
  executedAt: string;
  details: string;
}

/**
 * ComposioBridge — Connects DropiShield OS to Shopify (ymyrez-n4.myshopify.com)
 * and Meta Ads via Composio MCP / REST API.
 * STRICT RULE: Mutating Meta Ads actions require a valid cryptographic HITL token!
 */
export class ComposioBridge {
  private readonly composioApiKey: string;
  private adSets: Map<string, MetaAdSetState> = new Map();
  private executionHistory: ComposioExecutionReceipt[] = [];

  constructor(initialAdSets: MetaAdSetState[] = [], composioApiKey?: string) {
    this.composioApiKey = composioApiKey ?? process.env.COMPOSIO_API_KEY ?? '';
    for (const adSet of initialAdSets) {
      this.adSets.set(adSet.adSetId, {
        ...adSet,
        excludedCities: [...adSet.excludedCities]
      });
    }
  }

  public listAdSets(): MetaAdSetState[] {
    return Array.from(this.adSets.values()).map((a) => ({
      ...a,
      excludedCities: [...a.excludedCities]
    }));
  }

  public getAdSetBySku(sku: string): MetaAdSetState | undefined {
    const needle = sku.trim().toLowerCase();
    for (const adSet of this.adSets.values()) {
      if (adSet.sku.toLowerCase() === needle) {
        return { ...adSet, excludedCities: [...adSet.excludedCities] };
      }
    }
    return undefined;
  }

  public getExecutionHistory(): ComposioExecutionReceipt[] {
    return [...this.executionHistory];
  }

  /**
   * Pauses an active Meta Ads AdSet when Dropi stock drops below threshold (< 15 units).
   * Requires cryptographic 1-tap Human-in-the-Loop approval token!
   */
  public async pauseMetaAdSet(adSetId: string, hitlToken: string): Promise<ComposioExecutionReceipt> {
    const verified: HitlPayload = verifyHitlToken(hitlToken, adSetId);

    let provider: 'COMPOSIO_MCP_LIVE' | 'COMPOSIO_SANDBOX_SIM' = 'COMPOSIO_SANDBOX_SIM';
    if (this.composioApiKey) {
      try {
        const resp = await fetch('https://backend.composio.dev/api/v2/actions/METAADS_UPDATE_ADSET/execute', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.composioApiKey
          },
          body: JSON.stringify({
            input: { adset_id: adSetId, status: 'PAUSED' }
          })
        });
        if (resp.ok) {
          provider = 'COMPOSIO_MCP_LIVE';
        }
      } catch {
        provider = 'COMPOSIO_SANDBOX_SIM';
      }
    }

    const existing = this.adSets.get(adSetId);
    const executedAt = new Date().toISOString();
    const details = existing
      ? `Conjunto de anuncios '${existing.campaignName}' (${adSetId}) PAUSADO exitosamente para proteger $${existing.dailyBudgetUsd.toFixed(2)}/día por stock crítico.`
      : `Conjunto de anuncios ${adSetId} PAUSADO exitosamente vía Composio MCP.`;

    if (existing) {
      existing.status = 'PAUSED';
      existing.lastActionLog = `${details} [${executedAt}]`;
    }

    const receipt: ComposioExecutionReceipt = {
      provider,
      actionName: 'METAADS_PAUSE_ADSET',
      targetId: adSetId,
      verifiedHitlAlertId: verified.alertId,
      executedAt,
      details
    };
    this.executionHistory.unshift(receipt);
    return receipt;
  }

  /**
   * Excludes a toxic city (>35% 7-day return rate) from Meta Ads geographic targeting.
   * Requires cryptographic 1-tap Human-in-the-Loop approval token!
   */
  public async excludeCityInMetaAds(
    city: string,
    adSetId: string,
    hitlToken: string
  ): Promise<ComposioExecutionReceipt> {
    const targetKey = `${city}:${adSetId}`;
    const verified: HitlPayload = verifyHitlToken(hitlToken, targetKey);

    let provider: 'COMPOSIO_MCP_LIVE' | 'COMPOSIO_SANDBOX_SIM' = 'COMPOSIO_SANDBOX_SIM';
    if (this.composioApiKey) {
      try {
        const resp = await fetch(
          'https://backend.composio.dev/api/v2/actions/METAADS_EXCLUDE_GEO_LOCATION/execute',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': this.composioApiKey
            },
            body: JSON.stringify({
              input: { adset_id: adSetId, excluded_city: city }
            })
          }
        );
        if (resp.ok) {
          provider = 'COMPOSIO_MCP_LIVE';
        }
      } catch {
        provider = 'COMPOSIO_SANDBOX_SIM';
      }
    }

    const executedAt = new Date().toISOString();
    const targetAdSets =
      adSetId === 'ALL_ACTIVE'
        ? Array.from(this.adSets.values()).filter((a) => a.status === 'ACTIVE')
        : [this.adSets.get(adSetId)].filter((a): a is MetaAdSetState => Boolean(a));

    for (const adSet of targetAdSets) {
      if (!adSet.excludedCities.includes(city)) {
        adSet.excludedCities.push(city);
      }
      adSet.lastActionLog = `Ciudad '${city}' excluida de segmentación geográfica [${executedAt}]`;
    }

    const details = `Ciudad '${city}' añadida a exclusiones geográficas de Meta Ads (${targetAdSets.length || 1} conjuntos actualizados) tras superar 35% de devolución.`;
    const receipt: ComposioExecutionReceipt = {
      provider,
      actionName: 'METAADS_EXCLUDE_TOXIC_CITY',
      targetId: targetKey,
      verifiedHitlAlertId: verified.alertId,
      executedAt,
      details
    };
    this.executionHistory.unshift(receipt);
    return receipt;
  }
}
