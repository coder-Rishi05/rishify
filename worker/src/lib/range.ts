import { AppError } from './errors';

export interface ParsedByteRange {
  start: number;
  end?: number;
}

/**
 * Parses an HTTP Range header (e.g. "bytes=0-1023", "bytes=500000-", "bytes=-500").
 * Returns null if no Range header is present.
 * Throws 416 if the Range header is malformed or unsatisfiable against knownLength.
 */
export function parseRangeHeader(
  header: string | null | undefined,
  knownLength?: number,
): ParsedByteRange | null {
  if (!header) return null;

  const trimmed = header.trim();
  if (!trimmed.startsWith('bytes=')) {
    throw new AppError('RANGE_NOT_SATISFIABLE', 'Unsupported Range unit');
  }

  const spec = trimmed.slice('bytes='.length).trim();
  // Multi-range requests are not needed for audio/video playback; reject cleanly or handle first.
  if (!spec || spec.includes(',')) {
    throw new AppError('RANGE_NOT_SATISFIABLE', 'Invalid byte range specification');
  }

  const dashIdx = spec.indexOf('-');
  if (dashIdx === -1) {
    throw new AppError('RANGE_NOT_SATISFIABLE', 'Malformed byte range');
  }

  const startStr = spec.slice(0, dashIdx).trim();
  const endStr = spec.slice(dashIdx + 1).trim();

  if (startStr === '' && endStr === '') {
    throw new AppError('RANGE_NOT_SATISFIABLE', 'Empty byte range');
  }

  // Suffix range: bytes=-<suffixLength>
  if (startStr === '') {
    if (!/^\d+$/.test(endStr)) {
      throw new AppError('RANGE_NOT_SATISFIABLE', 'Invalid suffix byte range');
    }
    const suffixLen = Number(endStr);
    if (!Number.isSafeInteger(suffixLen) || suffixLen <= 0) {
      throw new AppError('RANGE_NOT_SATISFIABLE', 'Zero suffix byte range');
    }
    if (knownLength !== undefined) {
      if (knownLength <= 0) {
        throw new AppError('RANGE_NOT_SATISFIABLE', 'Empty resource');
      }
      const start = Math.max(0, knownLength - suffixLen);
      return { start, end: knownLength - 1 };
    }
    return { start: -suffixLen };
  }

  if (!/^\d+$/.test(startStr)) {
    throw new AppError('RANGE_NOT_SATISFIABLE', 'Invalid range start');
  }
  const start = Number(startStr);
  if (!Number.isSafeInteger(start) || start < 0) {
    throw new AppError('RANGE_NOT_SATISFIABLE', 'Out-of-bounds range start');
  }

  let end: number | undefined;
  if (endStr !== '') {
    if (!/^\d+$/.test(endStr)) {
      throw new AppError('RANGE_NOT_SATISFIABLE', 'Invalid range end');
    }
    end = Number(endStr);
    if (!Number.isSafeInteger(end) || end < start) {
      throw new AppError('RANGE_NOT_SATISFIABLE', 'Range end precedes start');
    }
  }

  if (knownLength !== undefined && start >= knownLength) {
    throw new AppError('RANGE_NOT_SATISFIABLE', 'Requested range past EOF');
  }

  if (knownLength !== undefined && end !== undefined && end >= knownLength) {
    end = knownLength - 1;
  }

  return { start, end };
}

export function formatRangeHeader(range: ParsedByteRange): string {
  if (range.start < 0) {
    return `bytes=${range.start}`;
  }
  return range.end !== undefined ? `bytes=${range.start}-${range.end}` : `bytes=${range.start}-`;
}

export function buildContentRange(start: number, end: number, total: number | '*'): string {
  return `bytes ${start}-${end}/${total}`;
}
