import { Platform, type Types } from 'youtubei.js/cf-worker';
import { evaluatePlayerScript } from './eval';

let evaluatorInstalled = false;

/**
 * Installs an Acorn ES2022 AST interpreter onto youtubei.js's Platform shim so
 * signatureCipher and n-parameter deciphering work inside Cloudflare Workers
 * without native eval/new Function.
 */
export function ensureYoutubeJsEvaluator(): void {
  if (evaluatorInstalled) return;
  evaluatorInstalled = true;

  Platform.shim.eval = async (data, env) => {
    const result = evaluatePlayerScript(data.output, env) as Types.EvalResult | undefined;
    return result;
  };
}

export async function decipherFormatUrl(
  format: {
    url?: string;
    signature_cipher?: string;
    cipher?: string;
    decipher: (player?: unknown) => Promise<string>;
  },
  player?: unknown,
  poToken?: string,
): Promise<string> {
  ensureYoutubeJsEvaluator();

  let resolvedUrl: string;
  if (format.url && !format.signature_cipher && !format.cipher) {
    const parsed = new URL(format.url);
    if (player && parsed.searchParams.has('n')) {
      try {
        resolvedUrl = await format.decipher(player);
      } catch {
        resolvedUrl = format.url;
      }
    } else {
      resolvedUrl = format.url;
    }
  } else {
    resolvedUrl = await format.decipher(player);
  }

  if (poToken) {
    const u = new URL(resolvedUrl);
    if (u.searchParams.get('sabr') !== '1' && !u.searchParams.has('pot')) {
      u.searchParams.set('pot', poToken);
      resolvedUrl = u.toString();
    }
  }

  return resolvedUrl;
}
