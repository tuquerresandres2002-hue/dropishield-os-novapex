import crypto from 'node:crypto';
import zlib from 'node:zlib';

/**
 * ShopifySessionVault
 * Persists Dropi OAuth tokens and WhatsApp Baileys QR auth state encrypted with AES-256-GCM
 * inside private Shopify Shop Metafields (namespace: "dropishield_vault") so sessions survive
 * Render free-tier sleep/restarts/redeploys with ZERO external database cost.
 */
export class ShopifySessionVault {
  private readonly shopDomain: string;
  private readonly apiVersion: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly staticToken: string;
  private readonly encryptionKey: Buffer | null;
  private cachedToken: { token: string; expiresAtMs: number } | null = null;

  constructor() {
    this.shopDomain = (process.env.SHOPIFY_STORE_DOMAIN || 'ymyrez-n4.myshopify.com')
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '');
    this.apiVersion = process.env.SHOPIFY_API_VERSION || '2026-10';
    this.clientId = (process.env.SHOPIFY_CLIENT_ID || '').trim();
    this.clientSecret = (process.env.SHOPIFY_CLIENT_SECRET || '').trim();
    this.staticToken = (process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim();

    const secretSeed = (
      process.env.HITL_SIGNING_SECRET ||
      this.clientSecret ||
      this.staticToken ||
      ''
    ).trim();

    this.encryptionKey = secretSeed
      ? crypto.createHash('sha256').update(`dropishield-vault-v1:${secretSeed}`).digest()
      : null;
  }

  public isEnabled(): boolean {
    if (process.env.VITEST) return false;
    const hasShopifyAuth = Boolean((this.clientId && this.clientSecret) || this.staticToken);
    return Boolean(hasShopifyAuth && this.encryptionKey && this.shopDomain);
  }

  private async getAccessToken(forceRefresh = false): Promise<string> {
    if (this.clientId && this.clientSecret) {
      const now = Date.now();
      if (!forceRefresh && this.cachedToken && this.cachedToken.expiresAtMs > now + 60_000) {
        return this.cachedToken.token;
      }
      const formBody = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: this.clientId,
        client_secret: this.clientSecret
      });
      const res = await fetch(`https://${this.shopDomain}/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString()
      });
      if (!res.ok) {
        throw new Error(`Shopify vault token error (${res.status})`);
      }
      const data = (await res.json()) as { access_token?: string; expires_in?: number };
      if (!data.access_token) throw new Error('Missing Shopify access_token for vault');
      const ttlSec = typeof data.expires_in === 'number' && data.expires_in > 120 ? data.expires_in : 82_800;
      this.cachedToken = { token: data.access_token, expiresAtMs: Date.now() + ttlSec * 1000 };
      return this.cachedToken.token;
    }
    if (!this.staticToken) throw new Error('No Shopify credentials for vault');
    return this.staticToken;
  }

  private encryptPayload(obj: unknown): string {
    if (!this.encryptionKey) throw new Error('Vault encryption key missing');
    const jsonBuf = Buffer.from(JSON.stringify(obj), 'utf8');
    const gz = zlib.gzipSync(jsonBuf, { level: 9 });
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const enc = Buffer.concat([cipher.update(gz), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
  }

  private decryptPayload<T>(raw: string): T | null {
    if (!this.encryptionKey || !raw || !raw.startsWith('v1:')) return null;
    try {
      const [, ivB64, tagB64, dataB64] = raw.split(':');
      if (!ivB64 || !tagB64 || !dataB64) return null;
      const iv = Buffer.from(ivB64, 'base64');
      const tag = Buffer.from(tagB64, 'base64');
      const data = Buffer.from(dataB64, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
      decipher.setAuthTag(tag);
      const gz = Buffer.concat([decipher.update(data), decipher.final()]);
      const jsonStr = zlib.gunzipSync(gz).toString('utf8');
      return JSON.parse(jsonStr) as T;
    } catch {
      return null;
    }
  }

  private async shopifyFetch(pathAndQuery: string, init: RequestInit): Promise<Response> {
    const url = `https://${this.shopDomain}/admin/api/${this.apiVersion}${pathAndQuery}`;
    const run = async (forceRefresh: boolean) => {
      const token = await this.getAccessToken(forceRefresh);
      const headers = new Headers(init.headers || {});
      headers.set('X-Shopify-Access-Token', token);
      if (!headers.has('Content-Type') && init.body) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(url, { ...init, headers });
    };
    let res = await run(false);
    if (res.status === 401 && this.clientId && this.clientSecret) {
      res = await run(true);
    }
    return res;
  }

  public async loadEncryptedJson<T>(key: string): Promise<T | null> {
    if (!this.isEnabled()) return null;
    try {
      const res = await this.shopifyFetch(
        `/metafields.json?namespace=dropishield_vault&key=${encodeURIComponent(key)}`,
        { method: 'GET' }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { metafields?: Array<{ value?: string }> };
      const val = data.metafields?.[0]?.value;
      if (!val) return null;
      return this.decryptPayload<T>(val);
    } catch {
      return null;
    }
  }

  public async saveEncryptedJson(key: string, payload: unknown): Promise<boolean> {
    if (!this.isEnabled()) return false;
    try {
      const encrypted = this.encryptPayload(payload);
      const res = await this.shopifyFetch('/metafields.json', {
        method: 'POST',
        body: JSON.stringify({
          metafield: {
            namespace: 'dropishield_vault',
            key,
            value: encrypted,
            type: 'multi_line_text_field'
          }
        })
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async deleteKey(key: string): Promise<void> {
    if (!this.isEnabled()) return;
    try {
      const res = await this.shopifyFetch(
        `/metafields.json?namespace=dropishield_vault&key=${encodeURIComponent(key)}`,
        { method: 'GET' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { metafields?: Array<{ id?: number }> };
      const id = data.metafields?.[0]?.id;
      if (id) {
        await this.shopifyFetch(`/metafields/${id}.json`, { method: 'DELETE' });
      }
    } catch {
      // Non-fatal
    }
  }
}
