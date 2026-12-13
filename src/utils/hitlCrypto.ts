import crypto from 'node:crypto';

/**
 * Cryptographic Human-in-the-Loop (HITL) Token Signer & Verifier
 * Guarantees that Meta Ads pauses, city exclusions, and forced dispatches
 * NEVER execute autonomously without explicit 1-tap owner approval.
 */

const getSecret = (): string =>
  process.env.HITL_SIGNING_SECRET || 'dropishield_hitl_hmac_2026_default_secret';

export interface HitlPayload {
  alertId: string;
  action: string;
  targetEntityId: string;
  issuedAt: number;
}

export class HITLAuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HITLAuthorizationError';
  }
}

export function signHitlToken(payload: Omit<HitlPayload, 'issuedAt'> & { issuedAt?: number }): string {
  const fullPayload: HitlPayload = {
    alertId: payload.alertId,
    action: payload.action,
    targetEntityId: payload.targetEntityId,
    issuedAt: payload.issuedAt ?? Date.now()
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyHitlToken(token: string, expectedTargetId?: string): HitlPayload {
  if (!token || !token.includes('.')) {
    throw new HITLAuthorizationError('HITL token ausente o malformado. Acción bloqueada por seguridad.');
  }
  const [encoded, providedSig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', getSecret())
    .update(encoded)
    .digest('base64url');

  const sigBufA = Buffer.from(providedSig || '');
  const sigBufB = Buffer.from(expectedSig);
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    throw new HITLAuthorizationError('Firma criptográfica HITL inválida. Acción rechazada.');
  }

  const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as HitlPayload;
  if (expectedTargetId && decoded.targetEntityId !== expectedTargetId) {
    throw new HITLAuthorizationError(
      `El token HITL fue emitido para '${decoded.targetEntityId}', no para '${expectedTargetId}'.`
    );
  }
  return decoded;
}
