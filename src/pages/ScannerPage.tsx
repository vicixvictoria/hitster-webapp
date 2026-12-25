import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { isLoggedIn, startLogin } from '../lib/spotifyAuth';
import { parseSpotifyTrackId } from '../lib/songUtils';
import { findCloseFocusCameraId, refocusAt, setUpFocus } from '../lib/cameraFocus';
import {
  ANDROID_DEFAULT_CAMERA,
  detectInFullResolution,
  getAndroidCamera,
  isAndroid,
  refocusAndroid,
  setUpAndroidFocus,
} from '../lib/androidCamera';
import { useEdition } from '../lib/edition';
import EditionPhotos from '../components/EditionPhotos';

const READER_ID = 'qr-reader';

export default function ScannerPage() {
  const { edition, leaveEdition } = useEdition();
  const [loggedIn] = useState(isLoggedIn());
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const qrRef = useRef<Html5Qrcode | null>(null);
  const handledRef = useRef(false);

  useEffect(() => {
    return () => {
      qrRef.current?.stop().catch(() => {});
    };
  }, []);

  async function startAndroidCamera(qr: Html5Qrcode) {
    const startWith = (videoConstraints: MediaTrackConstraints) =>
      qr.start(
        { facingMode: 'environment' }, // wird von videoConstraints ersetzt
        { fps: 10, qrbox: 250, videoConstraints },
        (decodedText) => handleScan(decodedText),
        undefined,
      );
    await startWith(await getAndroidCamera()).catch(() => startWith(ANDROID_DEFAULT_CAMERA));
    setScanning(true);
    await setUpAndroidFocus(qr);
    detectInFullResolution(document.querySelector(`#${READER_ID} video`), handleScan);
  }

  async function startScanning() {
    setError(null);
    setStarting(true);
    handledRef.current = false;
    const qr = new Html5Qrcode(READER_ID);
    qrRef.current = qr;
    const startWith = (camera: string | MediaTrackConstraints) =>
      qr.start(
        camera,
        { fps: 10, qrbox: 250 },
        (decodedText) => handleScan(decodedText),
        undefined,
      );
    try {
      if (isAndroid) {
        await startAndroidCamera(qr);
        return;
      }
      const closeFocusCameraId = await findCloseFocusCameraId();
      if (closeFocusCameraId) {
        await startWith(closeFocusCameraId).catch(() => startWith({ facingMode: 'environment' }));
      } else {
        await startWith({ facingMode: 'environment' });
      }
      setScanning(true);
      await setUpFocus(qr);
    } catch {
      setError('Kamera konnte nicht gestartet werden. Bitte Kamera-Zugriff im Browser erlauben.');
    } finally {
      setStarting(false);
    }
  }

  function handleCameraTap(event: MouseEvent<HTMLDivElement>) {
    if (!scanning || !qrRef.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    const refocus = isAndroid ? refocusAndroid : refocusAt;
    refocus(
      qrRef.current,
      (event.clientX - box.left) / box.width,
      (event.clientY - box.top) / box.height,
    );
  }

  async function handleScan(decodedText: string) {
    if (handledRef.current) return;
    handledRef.current = true;
    if (qrRef.current) {
      try {
        await qrRef.current.stop();
        await qrRef.current.clear();
      } catch {
        /* ignore */
      }
    }
    setScanning(false);
    const trackId = parseSpotifyTrackId(decodedText);
    if (!trackId) {
      setError('Dieser QR-Code enthält keinen gültigen Spotify-Link.');
      handledRef.current = false;
      return;
    }
    // Voller Seitenwechsel statt SPA-Navigation: iOS Safari lässt sonst nach
    // dem Schließen der Kamera manchmal eine weiße Seite stehen.
    window.location.assign(`/p?t=${trackId}`);
  }

  if (!loggedIn) {
    return (
      <>
        <EditionPhotos />
        <div className="centered-page">
          <div className="card">
            {edition.id === 'wedding' && <h1>Ingird's und Erich's</h1>}
            <h1>{edition.title}</h1>
            <p>Zum Scannen und Abspielen bitte mit eurem Spotify-Premium-Account anmelden.</p>
            <button onClick={() => startLogin('/')}>Mit Spotify anmelden</button>
            <button className="link-button" onClick={leaveEdition}>
              Andere Edition wählen
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <EditionPhotos scanning={scanning} />
      <div className="centered-page">
        <h1>{edition.title}</h1>
        <p>Scanne den QR-Code auf der Karte.</p>
        <div id={READER_ID} className="qr-reader" onClick={handleCameraTap} />
        {!scanning && (
          <button onClick={startScanning} disabled={starting}>
            Scanner starten
          </button>
        )}
        {error && <p className="error">{error}</p>}
        <p className="admin-link">
          <a href="/admin">Song-Verwaltung (nur für Admins)</a>
        </p>
        <button className="link-button edition-switch" onClick={leaveEdition}>
          Andere Edition wählen
        </button>
      </div>
    </>
  );
}
