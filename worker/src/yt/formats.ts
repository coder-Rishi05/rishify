export type ResolveMode = 'audio' | 'video';

export interface MinimalFormat {
  itag: number;
  mime_type: string;
  bitrate?: number;
  average_bitrate?: number;
  content_length?: number;
  has_audio: boolean;
  has_video: boolean;
  url?: string;
  signature_cipher?: string;
  cipher?: string;
  decipher: (player?: unknown) => Promise<string>;
}

/**
 * Audio format priority chain (order matters — do not reorder):
 * 251 opus 160 -> 140 aac 128 -> 250 opus 70 -> 139 aac 48 ->
 * 774/141 opus 256 (Premium) -> any audio-only -> muxed 18
 */
const AUDIO_ITAG_PRIORITY = [251, 140, 250, 139, 774, 141] as const;

/**
 * Video format priority chain (order matters — do not reorder):
 * 18 muxed mp4 360p -> 22 muxed 720p -> 135+140 (adaptive) -> any muxed
 */
const VIDEO_MUXED_ITAG_PRIORITY = [18, 22] as const;

function hasPlayableSource(fmt: MinimalFormat): boolean {
  return Boolean(fmt.url || fmt.signature_cipher || fmt.cipher);
}

function effectiveBitrate(fmt: MinimalFormat): number {
  return fmt.average_bitrate ?? fmt.bitrate ?? 0;
}

export function selectFormatCandidates<T extends MinimalFormat>(
  allFormats: T[],
  mode: ResolveMode,
  preferMuxed = false,
): T[] {
  const formats = allFormats.filter(hasPlayableSource);
  if (formats.length === 0) return [];

  const seen = new Set<T>();
  const out: T[] = [];
  const pushUnique = (fmt: T | undefined) => {
    if (fmt && !seen.has(fmt)) {
      seen.add(fmt);
      out.push(fmt);
    }
  };

  if (mode === 'audio') {
    const muxed18 = formats.find((f) => f.itag === 18 && f.has_audio);
    const otherMuxed = formats
      .filter((f) => f.has_audio && f.has_video && f.itag !== 18)
      .sort((a, b) => effectiveBitrate(b) - effectiveBitrate(a));

    if (preferMuxed) {
      pushUnique(muxed18);
      for (const m of otherMuxed) pushUnique(m);
    }

    for (const itag of AUDIO_ITAG_PRIORITY) {
      const match = formats.find((f) => f.itag === itag && f.has_audio && !f.has_video);
      pushUnique(match);
    }

    const audioOnly = formats
      .filter((f) => f.has_audio && !f.has_video)
      .sort((a, b) => effectiveBitrate(b) - effectiveBitrate(a));
    for (const f of audioOnly) pushUnique(f);

    if (!preferMuxed) {
      pushUnique(muxed18);
      for (const m of otherMuxed) pushUnique(m);
    }

    return out;
  }

  // mode === 'video'
  for (const itag of VIDEO_MUXED_ITAG_PRIORITY) {
    const match = formats.find((f) => f.itag === itag && f.has_audio && f.has_video);
    pushUnique(match);
  }

  const anyMuxed = formats
    .filter((f) => f.has_audio && f.has_video)
    .sort((a, b) => effectiveBitrate(b) - effectiveBitrate(a));
  for (const m of anyMuxed) pushUnique(m);

  if (preferMuxed) {
    return out;
  }

  const adaptive135 = formats.find((f) => f.itag === 135);
  const adaptive140 = formats.find((f) => f.itag === 140);
  if (adaptive135 && adaptive140) {
    pushUnique(adaptive135);
  }

  return out;
}

export function selectFormat<T extends MinimalFormat>(
  allFormats: T[],
  mode: ResolveMode,
): T | null {
  return selectFormatCandidates(allFormats, mode)[0] ?? null;
}

export function cleanMimeType(rawMime: string): string {
  return rawMime.trim();
}
