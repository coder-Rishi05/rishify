import { AppError } from './errors';

export interface SignedStreamPayload {
  url: string;
  exp: number;
  ua?: string;
  mime?: string;
  len?: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new AppError('UNAUTHORIZED', 'Invalid token encoding');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new AppError('UNAUTHORIZED', 'Invalid token encoding');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string, usages: ('sign' | 'verify')[]): Promise<CryptoKey> {
  if (!secret) {
    throw new AppError('INTERNAL_ERROR', 'SIGNING_KEY is not configured');
  }
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    usages,
  );
}

export async function signStreamToken(
  payload: SignedStreamPayload,
  secret: string,
): Promise<string> {
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(encodedPayload));
  return `${encodedPayload}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyStreamToken(
  token: string,
  secret: string,
): Promise<SignedStreamPayload> {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new AppError('UNAUTHORIZED', 'Malformed stream token');
  }

  const [encodedPayload, encodedSig] = parts;
  const sigBytes = fromBase64Url(encodedSig);
  const key = await importHmacKey(secret, ['verify']);
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    encoder.encode(encodedPayload),
  );

  if (!valid) {
    throw new AppError('UNAUTHORIZED', 'Invalid stream token signature');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(fromBase64Url(encodedPayload)));
  } catch {
    throw new AppError('UNAUTHORIZED', 'Malformed stream token payload');
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as SignedStreamPayload).url !== 'string' ||
    typeof (parsed as SignedStreamPayload).exp !== 'number'
  ) {
    throw new AppError('UNAUTHORIZED', 'Incomplete stream token payload');
  }

  const payload = parsed as SignedStreamPayload;
  if (!payload.url.startsWith('https://')) {
    throw new AppError('UNAUTHORIZED', 'Invalid stream upstream URL');
  }

  if (Date.now() > payload.exp) {
    throw new AppError('GONE', 'Stream token expired');
  }

  return payload;
}
