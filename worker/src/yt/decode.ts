import Jinter from 'jintr';
import { Platform, type Types } from 'youtubei.js/cf-worker';

let evaluatorInstalled = false;

function createWorkerJinter(): Jinter {
  const jinter = new Jinter();

  // Provide standard Web/JS globals used by YouTube player decipher scripts and getNsigProcessorFn
  jinter.scope.set('URL', URL);
  jinter.scope.set('URLSearchParams', URLSearchParams);
  jinter.scope.set('Object', Object);
  jinter.scope.set('RegExp', RegExp);
  jinter.scope.set('Error', Error);
  jinter.scope.set('TypeError', TypeError);
  jinter.scope.set('JSON', JSON);
  jinter.scope.set('Math', Math);
  jinter.scope.set('Uint8Array', Uint8Array);
  jinter.scope.set('Int32Array', Int32Array);
  jinter.scope.set('Map', Map);
  jinter.scope.set('Set', Set);
  jinter.scope.set('encodeURIComponent', encodeURIComponent);
  jinter.scope.set('decodeURIComponent', decodeURIComponent);
  jinter.scope.set('encodeURI', encodeURI);
  jinter.scope.set('decodeURI', decodeURI);
  jinter.scope.set('parseInt', parseInt);
  jinter.scope.set('parseFloat', parseFloat);
  jinter.scope.set('isNaN', isNaN);
  jinter.scope.set('isFinite', isFinite);
  jinter.scope.set('atob', atob);
  jinter.scope.set('btoa', btoa);
  jinter.scope.set('undefined', undefined);

  return jinter;
}

/**
 * Installs a pure-JS Jinter evaluator onto youtubei.js's Platform shim so
 * signatureCipher and n-parameter deciphering work inside Cloudflare Workers
 * without native eval/new Function.
 */
export function ensureYoutubeJsEvaluator(): void {
  if (evaluatorInstalled) return;
  evaluatorInstalled = true;

  Platform.shim.eval = async (data, env) => {
    const jinter = createWorkerJinter();
    for (const [key, value] of Object.entries(env)) {
      jinter.scope.set(key, value);
    }

    // Wrap in IIFE because getNsigProcessorFn appends a top-level `return process(...)`
    const wrapped = `(() => {\n${data.output}\n})()`;
    const result = jinter.evaluate(wrapped) as Types.EvalResult | undefined;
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
    // Check if n-param transformation is needed via player, or if URL is directly playable
    const parsed = new URL(format.url);
    if (player && parsed.searchParams.has('n')) {
      try {
        resolvedUrl = await format.decipher(player);
      } catch {
        // Fallback to direct URL if n-transform fails on clients where n is optional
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
