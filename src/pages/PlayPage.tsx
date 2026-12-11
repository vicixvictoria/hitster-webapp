import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { isLoggedIn, startLogin } from '../lib/spotifyAuth';
import {
  ensureStartPosition,
  getDevices,
  getTrackInfo,
  pausePlayback,
  playTrackAt,
  type TrackInfo,
} from '../lib/spotifyApi';
import { formatSeconds } from '../lib/songUtils';
import { lookupSong } from '../lib/songDb';
import { useEdition } from '../lib/edition';

type Status = 'idle' | 'loading' | 'playing' | 'no-phone' | 'error';

// Zuletzt benutztes Handy-Gerät – als Rückfall, wenn Spotify das Handy
// nach einer Pause kurz nicht mehr in der Geräteliste führt.
const LS_PHONE = 'hitster_phone_device_id';

const OPEN_SPOTIFY_HINT =
  'Öffne kurz die Spotify-App auf diesem Handy (irgendeinen Song antippen und wieder pausieren), dann zurück und „Nochmal versuchen".';

const NO_PAUSE_HINT =
  'Tipp: Zwischen den Karten nicht in Spotify selbst pausieren – einfach die nächste Karte scannen, dann wechselt der Song von selbst.';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function PlayPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { edition } = useEdition();
  const trackId = params.get('t');
  const dbEntry = trackId ? lookupSong(trackId) : undefined;
  const fallbackSeconds = params.get('s');
  const startSeconds = dbEntry ? dbEntry.startSeconds : Number(fallbackSeconds || '0');
  const noDbEntry = trackId ? !dbEntry : false;

  const [loggedIn] = useState(isLoggedIn());
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [trackInfo, setTrackInfo] = useState<TrackInfo | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [pauseError, setPauseError] = useState<string | null>(null);
  const pausedAtMs = useRef<number | null>(null);
  const positionCheck = useRef<AbortController | null>(null);

  const playFrom = useCallback(async (deviceId: string, id: string, positionMs: number) => {
    await playTrackAt(deviceId, id, positionMs);
    positionCheck.current?.abort();
    positionCheck.current = new AbortController();
    // Läuft im Hintergrund; ein Fehler hier soll die Wiedergabe nicht stören.
    ensureStartPosition(deviceId, id, positionMs, positionCheck.current.signal).catch(() => {});
  }, []);

  // Immer nur dieses Handy als Wiedergabegerät – nie einen anderen
  // Spotify-Lautsprecher (Echo Dot o.ä.).
  const start = useCallback(
    async (currentTrackId: string) => {
      setStatus('loading');
      setError(null);
      setPaused(false);
      setPauseError(null);
      try {
        const findPhone = async () => {
          const devices = await getDevices();
          const phones = devices.filter((d) => d.type === 'Smartphone');
          return phones.find((d) => d.is_active) ?? phones[0];
        };

        // Nach einer Pause taucht das Handy manchmal erst nach 1–2 s
        // wieder in der Geräteliste auf – deshalb ein zweiter Versuch.
        let phone = await findPhone();
        if (!phone) {
          await sleep(1500);
          phone = await findPhone();
        }

        const playOn = async (deviceId: string) => {
          await playFrom(deviceId, currentTrackId, startSeconds * 1000);
          localStorage.setItem(LS_PHONE, deviceId);
          setStatus('playing');
          getTrackInfo(currentTrackId).then(setTrackInfo).catch(() => {});
        };

        if (phone) {
          await playOn(phone.id);
          return;
        }

        // Letzter Versuch: direkt auf das zuletzt benutzte Handy-Gerät.
        const stored = localStorage.getItem(LS_PHONE);
        if (stored) {
          try {
            await playOn(stored);
            return;
          } catch {
            /* Gerät wirklich weg – unten Hinweis zeigen */
          }
        }

        setStatus('no-phone');
      } catch (e) {
        const msg = (e as Error).message;
        if (msg === 'NOT_LOGGED_IN') {
          setStatus('error');
          setError('Anmeldung abgelaufen. Bitte neu laden und erneut mit Spotify anmelden.');
          return;
        }
        setStatus('error');
        setError(`${msg} ${OPEN_SPOTIFY_HINT}`);
      }
    },
    [startSeconds, playFrom],
  );

  useEffect(() => {
    if (!loggedIn || !trackId) return;
    // Neue Karte: Song erst nach Antippen verraten.
    setRevealed(false);
    setTrackInfo(null);
    void start(trackId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, trackId]);

  // Pause direkt aus der App, damit niemand Spotify öffnen muss und dort den Song sieht.
  async function togglePause(currentTrackId: string) {
    const deviceId = localStorage.getItem(LS_PHONE);
    if (!deviceId) return;
    setPauseBusy(true);
    setPauseError(null);
    try {
      if (paused) {
        await playFrom(deviceId, currentTrackId, Math.max(pausedAtMs.current ?? 0, startSeconds * 1000));
      } else {
        positionCheck.current?.abort();
        pausedAtMs.current = await pausePlayback(deviceId);
      }
      setPaused(!paused);
    } catch (e) {
      setPauseError(
        (e as Error).message === 'NOT_LOGGED_IN'
          ? 'Anmeldung abgelaufen. Bitte neu laden und erneut mit Spotify anmelden.'
          : `${paused ? 'Fortsetzen' : 'Pausieren'} hat nicht geklappt. Bitte nochmal versuchen. ` +
              'Falls es weiter nicht geht, kurz die Spotify-App öffnen – Achtung, dort ist der Song zu sehen.',
      );
    } finally {
      setPauseBusy(false);
    }
  }

  if (!trackId) {
    return (
      <div className="centered-page">
        <div className="card">
          <p>Kein gültiger Song-Code in diesem QR-Code.</p>
          <button onClick={() => navigate('/')}>Zurück zum Scanner</button>
        </div>
      </div>
    );
  }

  if (!loggedIn) {
    return (
      <div className="centered-page">
        <div className="card">
          <h1>{edition.title}</h1>
          <p>Bitte mit Spotify anmelden, um den Song abzuspielen.</p>
          <button onClick={() => startLogin(`/p${window.location.search}`)}>Mit Spotify anmelden</button>
        </div>
      </div>
    );
  }

  const pauseControls = edition.canPause && (
    <>
      <button className="pause-button" onClick={() => togglePause(trackId)} disabled={pauseBusy}>
        {paused ? 'Weiterspielen' : 'Pause'}
      </button>
      {pauseError && <p className="error">{pauseError}</p>}
    </>
  );

  return (
    <div className="centered-page">
      <h1>{edition.title}</h1>

      {(status === 'idle' || status === 'loading') && <p>Song wird gestartet…</p>}

      {status === 'no-phone' && (
        <div className="card">
          <p>Dieses Handy ist gerade nicht als Spotify-Gerät aktiv.</p>
          <p className="hint">{OPEN_SPOTIFY_HINT}</p>
          <p className="hint">{NO_PAUSE_HINT}</p>
          <button onClick={() => start(trackId)}>Nochmal versuchen</button>
        </div>
      )}

      {status === 'playing' && !revealed && (
        <div className="card reveal-card">
          <p className="reveal-emoji">{paused ? '⏸️' : '🎵'}</p>
          <p>
            {paused ? 'Der Song ist pausiert.' : 'Der Song läuft!'} Ratet gemeinsam Jahr, Titel oder Interpret.
          </p>
          {pauseControls}
          <button onClick={() => setRevealed(true)}>Song auflösen</button>
        </div>
      )}

      {status === 'playing' && revealed && (
        <div className="now-playing">
          {trackInfo?.image && <img src={trackInfo.image} alt="" className="album-art" />}
          {dbEntry?.year != null && <p className="song-year">{dbEntry.year}</p>}
          <p className="song-title">{trackInfo?.name ?? dbEntry?.title ?? '…'}</p>
          <p className="song-artist">{trackInfo?.artists ?? dbEntry?.artist}</p>
          <p className="song-time">ab {formatSeconds(startSeconds)}</p>
          {noDbEntry && <p className="hint">Kein Zeitpunkt hinterlegt – Song startet von vorne.</p>}
          {pauseControls}
        </div>
      )}

      {status === 'error' && error && (
        <div className="card">
          <p className="error">{error}</p>
          <button onClick={() => start(trackId)}>Nochmal versuchen</button>
        </div>
      )}

      <button className="back-button" onClick={() => navigate('/')}>
        Nächste Karte scannen
      </button>
    </div>
  );
}
