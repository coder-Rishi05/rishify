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

export function selectFormat<T extends MinimalFormat>(
  allFormats: T[],
  mode: ResolveMode,
): T | null {
  const formats = allFormats.filter(hasPlayableSource);
  if (formats.length === 0) return null;

  if (mode === 'audio') {
    for (const itag of AUDIO_ITAG_PRIORITY) {
      const match = formats.find((f) => f.itag === itag && f.has_audio && !f.has_video);
      if (match) return match;
    }

    // Any audio-only format (prefer highest bitrate)
    const audioOnly = formats
      .filter((f) => f.has_audio && !f.has_video)
      .sort((a, b) => effectiveBitrate(b) - effectiveBitrate(a));
    if (audioOnly.length > 0) return audioOnly[0];

    // Fallback: muxed 18 (audio extracted by <audio> element)
    const muxed18 = formats.find((f) => f.itag === 18 && f.has_audio);
    if (muxed18) return muxed18;

    return null;
  }

  // mode === 'video'
  for (const itag of VIDEO_MUXED_ITAG_PRIORITY) {
    const match = formats.find((f) => f.itag === itag && f.has_audio && f.has_video);
    if (match) return match;
  }

  // Adaptive 135+140 fallback check (single-stream fallback returns 135 if no muxed exists;
  // full MSE pairing is handled in Phase 9)
  const adaptive135 = formats.find((f) => f.itag === 135);
  const adaptive140 = formats.find((f) => f.itag === 140);
  if (adaptive135 && adaptive140) {
    // Prefer any muxed if available below before falling back to video-only
    const anyMuxed = formats
      .filter((f) => f.has_audio && f.has_video)
      .sort((a, b) => effectiveBitrate(b) - effectiveBitrate(a));
    if (anyMuxed.length > 0) return anyMuxed[0];
    return adaptive135;
  }

  const anyMuxed = formats
    .filter((f) => f.has_audio && f.has_video)
    .sort((a, b) => effectiveBitrate(b) - effectiveBitrate(a));
  if (anyMuxed.length > 0) return anyMuxed[0];

  return null;
}

export function cleanMimeType(rawMime: string): string {
  // e.g. 'audio/webm; codecs="opus"' -> keep clean mime type
  return rawMime.trim();
}
