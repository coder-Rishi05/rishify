export type SearchItemKind = 'song' | 'video' | 'album' | 'artist' | 'playlist';

export interface NormalizedDTO {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album?: string;
  albumId?: string;
  artwork: string;
  duration: number;
  kind: SearchItemKind;
  explicit: boolean;
}

interface RawThumbnail {
  url?: string;
  width?: number;
  height?: number;
}

interface RawArtist {
  name?: string;
  channel_id?: string;
  endpoint?: {
    payload?: {
      browseId?: string;
    };
  };
}

interface RawBadge {
  type?: string;
  icon_type?: string;
  label?: string;
  tooltip?: string;
}

export interface RawMusicListItem {
  type?: string;
  id?: string;
  title?: string;
  name?: string;
  item_type?: string;
  duration?: {
    text?: string;
    seconds?: number;
  };
  album?: {
    id?: string;
    name?: string;
  };
  artists?: RawArtist[];
  authors?: RawArtist[];
  author?: RawArtist;
  thumbnails?: RawThumbnail[];
  thumbnail?: {
    contents?: RawThumbnail[];
  } | null;
  badges?: RawBadge[];
  endpoint?: {
    payload?: {
      videoId?: string;
      browseId?: string;
    };
  };
  subtitle?: {
    toString?: () => string;
    text?: string;
  };
  flex_columns?: Array<{
    title?: {
      text?: string;
      runs?: Array<{
        text?: string;
        endpoint?: {
          payload?: {
            videoId?: string;
            browseId?: string;
          };
        };
      }>;
    };
  }>;
}

function pickBestArtwork(item: RawMusicListItem, fallbackVideoId?: string, kind?: SearchItemKind): string {
  const thumbs = item.thumbnails ?? item.thumbnail?.contents ?? [];
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    const sorted = [...thumbs]
      .filter((t) => typeof t.url === 'string' && t.url.length > 0)
      .sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
    if (sorted[0]?.url) {
      return sorted[0].url;
    }
  }

  if (fallbackVideoId && (kind === 'song' || kind === 'video')) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(fallbackVideoId)}/hqdefault.jpg`;
  }
  return '';
}

function richTextToString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.text === 'string') return record.text;
    if (typeof record.toString === 'function') {
      const text = value.toString();
      if (text && text !== '[object Object]') return text;
    }
  }
  return String(value);
}

function detectExplicit(badges?: RawBadge[]): boolean {
  if (!Array.isArray(badges)) return false;
  return badges.some((b) => {
    const icon = richTextToString(b.icon_type).toUpperCase();
    const label = richTextToString(b.label ?? b.tooltip).toUpperCase();
    return icon.includes('EXPLICIT') || label.includes('EXPLICIT');
  });
}

function parseDurationText(text: string): number {
  const match = text.match(/(\d+:)?\d+:\d+/);
  if (!match) return 0;
  const parts = match[0].split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function mapKind(rawItemType: string | undefined, fallbackKind: SearchItemKind): SearchItemKind {
  switch (rawItemType) {
    case 'song':
    case 'video':
    case 'album':
    case 'artist':
    case 'playlist':
      return rawItemType;
    default:
      return fallbackKind;
  }
}

export function normalizeMusicItem(
  item: RawMusicListItem,
  fallbackKind: SearchItemKind,
): NormalizedDTO | null {
  const kind = mapKind(item.item_type, fallbackKind);

  const firstRunPayload = item.flex_columns?.[0]?.title?.runs?.[0]?.endpoint?.payload;
  const id =
    item.id ||
    item.endpoint?.payload?.videoId ||
    item.endpoint?.payload?.browseId ||
    firstRunPayload?.videoId ||
    firstRunPayload?.browseId ||
    '';

  if (!id) return null;

  const title = (
    item.title ||
    item.name ||
    item.flex_columns?.[0]?.title?.text ||
    ''
  ).trim();
  if (!title) return null;

  const primaryArtist =
    item.artists?.[0] ??
    item.authors?.[0] ??
    item.author;

  let artist = (item.artists ?? item.authors ?? [])
    .map((a) => a.name?.trim())
    .filter(Boolean)
    .join(', ');

  if (!artist && primaryArtist?.name) {
    artist = primaryArtist.name.trim();
  }

  if (!artist && kind === 'artist') {
    artist = title;
  }

  if (!artist) {
    const col2 = item.flex_columns?.[1]?.title?.text;
    if (col2) {
      const cleaned = col2
        .split('•')
        .map((s) => s.trim())
        .filter(
          (s) =>
            s &&
            !/^(Song|Video|Album|Single|EP|Artist|Playlist|\d{4}|\d+:\d+|.*views|.*plays|.*audience)$/i.test(
              s,
            ),
        );
      if (cleaned.length > 0) {
        artist = cleaned[0];
      }
    }
  }

  const artistId =
    primaryArtist?.channel_id ||
    primaryArtist?.endpoint?.payload?.browseId ||
    (kind === 'artist' ? id : '');

  const duration =
    typeof item.duration?.seconds === 'number' && item.duration.seconds > 0
      ? item.duration.seconds
      : item.flex_columns?.[1]?.title?.text
        ? parseDurationText(item.flex_columns[1].title.text)
        : 0;

  const dto: NormalizedDTO = {
    id,
    title,
    artist: artist || (kind === 'playlist' ? 'YouTube Music' : 'Unknown Artist'),
    artistId,
    artwork: pickBestArtwork(item, id, kind),
    duration,
    kind,
    explicit: detectExplicit(item.badges),
  };

  if (item.album?.name) {
    dto.album = item.album.name;
    if (item.album.id) {
      dto.albumId = item.album.id;
    }
  }

  return dto;
}

export interface RawPlaylistPanelVideo {
  type?: string;
  video_id?: string;
  title?: {
    text?: string;
    toString?: () => string;
  } | string;
  author?: string;
  artists?: RawArtist[];
  thumbnail?: RawThumbnail[];
  thumbnails?: RawThumbnail[];
  duration?: {
    text?: string;
    seconds?: number;
  };
  album?: {
    id?: string;
    name?: string;
  };
  badges?: RawBadge[];
  primary_renderer?: RawPlaylistPanelVideo;
  endpoint?: {
    payload?: {
      videoId?: string;
    };
  };
}

function unwrapText(val: RawPlaylistPanelVideo['title']): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val.text === 'string' && val.text.trim()) return val.text.trim();
  if (typeof val.toString === 'function') {
    const s = val.toString().trim();
    if (s && s !== '[object Object]') return s;
  }
  return '';
}

export function normalizePlaylistPanelItem(raw: RawPlaylistPanelVideo): NormalizedDTO | null {
  const item = raw.primary_renderer ?? raw;
  const id = item.video_id || item.endpoint?.payload?.videoId || '';
  if (!id) return null;

  const title = unwrapText(item.title);
  if (!title) return null;

  const primaryArtist = item.artists?.[0];
  let artist = (item.artists ?? [])
    .map((a) => a.name?.trim())
    .filter(Boolean)
    .join(', ');
  if (!artist && typeof item.author === 'string') {
    artist = item.author.trim();
  }

  const artistId =
    primaryArtist?.channel_id ||
    primaryArtist?.endpoint?.payload?.browseId ||
    '';

  const thumbs = item.thumbnail ?? item.thumbnails ?? [];
  const sortedThumbs = [...thumbs]
    .filter((t) => typeof t.url === 'string' && t.url.length > 0)
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  const artwork =
    sortedThumbs[0]?.url ||
    `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;

  const duration =
    typeof item.duration?.seconds === 'number' && item.duration.seconds > 0
      ? item.duration.seconds
      : typeof item.duration?.text === 'string'
        ? parseDurationText(item.duration.text)
        : 0;

  const dto: NormalizedDTO = {
    id,
    title,
    artist: artist || 'YouTube Music',
    artistId,
    artwork,
    duration,
    kind: 'song',
    explicit: detectExplicit(item.badges),
  };

  if (item.album?.name) {
    dto.album = item.album.name;
    if (item.album.id) {
      dto.albumId = item.album.id;
    }
  }

  return dto;
}
