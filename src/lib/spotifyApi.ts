import { getValidAccessToken, logout } from './spotifyAuth';

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  is_active: boolean;
}

async function readSpotifyError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (data?.error?.message) return data.error.message as string;
  } catch {
    /* ignore */
  }
  return `HTTP ${res.status}`;
}

async function apiFetch(path: string, options: RequestInit = {}, retries = 2): Promise<Response> {
  const token = await getValidAccessToken();
  let res: Response;
  try {
    res = await fetch(`https://api.spotify.com/v1${path}`, {
      ...options,
      headers: {
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (e) {
    // Netzwerkfehler (kein Internet, kurzer Aussetzer) – ein paar Mal neu versuchen.
    if (retries > 0) {
      await new Promise((r) => setTimeout(r, 600));
      return apiFetch(path, options, retries - 1);
    }
    throw new Error(`Keine Verbindung zu Spotify. ${(e as Error).message}`);
  }

  if (res.status === 401) {
    logout();
    throw new Error('NOT_LOGGED_IN');
  }
  // 429 = Rate Limit, 5xx = vorübergehende Spotify-Störung → neu versuchen.
  if ((res.status === 429 || res.status >= 500) && retries > 0) {
    const wait = Number(res.headers.get('Retry-After') || '1') * 1000;
    await new Promise((r) => setTimeout(r, Math.min(wait, 3000)));
    return apiFetch(path, options, retries - 1);
  }
  return res;
}

export async function getDevices(): Promise<SpotifyDevice[]> {
  const res = await apiFetch('/me/player/devices');
  if (!res.ok) {
    const detail = await readSpotifyError(res);
    if (res.status === 403) {
      throw new Error(
        'Spotify erlaubt diesem Konto den Zugriff nicht. Ist es in der Spotify-Developer-App als Nutzer freigegeben und hat es Premium?',
      );
    }
    throw new Error(`Konnte Spotify-Geräte nicht laden (${detail}).`);
  }
  const data = await res.json();
  return (data.devices ?? []) as SpotifyDevice[];
}

async function startPlayback(deviceId: string, uris: string[], positionMs: number): Promise<void> {
  const res = await apiFetch(`/me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      uris,
      position_ms: positionMs,
    }),
  });
  if (!res.ok && res.status !== 204) {
    if (res.status === 404) throw new Error('Kein aktives Spotify-Gerät gefunden.');
    if (res.status === 403) throw new Error('Wiedergabe nicht möglich (Spotify Premium erforderlich).');
    throw new Error(`Wiedergabe fehlgeschlagen (${await readSpotifyError(res)}).`);
  }
}

export function playTrackAt(deviceId: string, trackId: string, positionMs: number): Promise<void> {
  return startPlayback(deviceId, [`spotify:track:${trackId}`], positionMs);
}

async function seekTo(deviceId: string, positionMs: number): Promise<void> {
  const res = await apiFetch(`/me/player/seek?position_ms=${positionMs}&device_id=${encodeURIComponent(deviceId)}`, {
    method: 'PUT',
  });
  if (!res.ok) throw new Error(`Spulen fehlgeschlagen (${await readSpotifyError(res)}).`);
}

interface PlaybackState {
  progress_ms: number | null;
  item: { id: string; linked_from?: { id: string } } | null;
}

async function getPlaybackState(): Promise<PlaybackState | null> {
  const res = await apiFetch('/me/player');
  return res.status === 200 ? ((await res.json()) as PlaybackState) : null;
}

// Zwei lautlose Tracks (30 s und 3 min). Abwechselnd, damit es auch klappt, falls einer davon
// einmal von Spotify verschwindet – nicht verfügbare Tracks überspringt Spotify.
const SILENT_TRACKS = ['4KPym5ynDxNeAsgMqubgAt', '2xpG1WkuVLy86xUlUEuhiu'];
const SILENCE_URIS = Array.from({ length: 20 }, () => SILENT_TRACKS.map((id) => `spotify:track:${id}`)).flat(); // ca. 70 min

/**
 * "Pausiert", indem statt des Songs Stille läuft. Bei einer echten Pause legt das Handy Spotify
 * nach wenigen Sekunden schlafen – dann ließe sich weder der Song fortsetzen noch die nächste
 * Karte starten. Liefert die Position des Songs in ms (null, wenn Spotify sie nicht meldet).
 */
export async function pausePlayback(deviceId: string): Promise<number | null> {
  const state = await getPlaybackState().catch(() => null);
  try {
    await startPlayback(deviceId, SILENCE_URIS, 0);
  } catch (e) {
    if ((e as Error).message === 'NOT_LOGGED_IN') throw e;
    // Stille nicht abspielbar: wenigstens normal pausieren.
    const res = await apiFetch(`/me/player/pause?device_id=${encodeURIComponent(deviceId)}`, { method: 'PUT' });
    if (!res.ok) throw new Error(await readSpotifyError(res));
  }
  return state?.progress_ms ?? null;
}

/**
 * Absicherung für die Startzeit: Spotify übergeht `position_ms` beim Starten manchmal und
 * beginnt bei 0:00. Deshalb direkt nach dem Start selbst zur Startzeit spulen (damit der
 * Anfang möglichst nicht zu hören ist) und ein paar Sekunden lang kontrollieren, ob die
 * Position wirklich angekommen ist – ein sehr früher Spulbefehl kann auch verloren gehen.
 * `signal` bricht die Kontrolle ab, sobald pausiert wird.
 */
export async function ensureStartPosition(
  deviceId: string,
  trackId: string,
  positionMs: number,
  signal: AbortSignal,
): Promise<void> {
  if (positionMs <= 0) return;
  const startedAt = Date.now();
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let seeks = 0;
  const seek = async () => {
    seeks++;
    // Kann scheitern, solange das Handy den Song noch lädt – dann greift die Kontrolle unten.
    await seekTo(deviceId, positionMs).catch(() => {});
  };

  await seek();
  let pause = 250;
  while (Date.now() - startedAt < 5000 && seeks < 5) {
    await sleep(pause);
    if (signal.aborted) return;
    pause = 250;
    const state = await getPlaybackState();
    if (signal.aborted) return;
    if (!state) continue;
    const isThisSong = state.item?.id === trackId || state.item?.linked_from?.id === trackId;
    // In den ersten 2 s kann noch der vorherige Song gemeldet werden. Danach läuft sicher der neue,
    // auch wenn Spotify dafür eine andere Track-ID meldet.
    if (!isThisSong && Date.now() - startedAt < 2000) continue;
    if ((state.progress_ms ?? 0) < positionMs - 2000) {
      await seek();
      pause = 800; // dem Handy Zeit geben, bevor wieder geprüft wird
    }
  }
}

export interface TrackInfo {
  name: string;
  artists: string;
  image?: string;
}

export async function getTrackInfo(trackId: string): Promise<TrackInfo> {
  const res = await apiFetch(`/tracks/${trackId}`);
  if (!res.ok) throw new Error('Konnte Songinfo nicht laden.');
  const data = await res.json();
  return {
    name: data.name as string,
    artists: (data.artists as { name: string }[]).map((a) => a.name).join(', '),
    image: data.album?.images?.[2]?.url ?? data.album?.images?.[0]?.url,
  };
}
