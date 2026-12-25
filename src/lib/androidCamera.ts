import type { Html5Qrcode } from 'html5-qrcode';

// Nur für Android. iPhones laufen unverändert über cameraFocus.ts.
export const isAndroid = /Android/.test(navigator.userAgent);

// Fehlen in den TypeScript-DOM-Typen.
interface CameraCapabilities {
  focusMode?: string[];
  zoom?: { min: number; max: number };
}
interface CameraSettings {
  focusMode?: string;
  pointsOfInterest?: { x: number; y: number }[];
  zoom?: number;
}
interface QrDetector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type QrDetectorClass = new (options: { formats: string[] }) => QrDetector;

// Ohne Angabe liefert Chrome nur 640x480. 4:3 wie bisher, damit das Bild gleich aussieht.
const RESOLUTION = { width: { ideal: 1920 }, height: { ideal: 1440 } };
// Knapp unter 2, weil manche Handys ab 2x auf das Teleobjektiv wechseln, das nah
// nicht scharf stellen kann.
const ZOOM = 1.8;
const REFOCUS_MS = 2000;
const DETECT_INTERVAL_MS = 150;

let refocusTimer: number | undefined;

/**
 * Hauptkamera in hoher Auflösung. Chrome nimmt bei mehreren Rückkameras manchmal
 * eine ohne Autofokus; die Hauptkamera heißt dort immer "camera2 0, facing back".
 */
export async function getAndroidCamera(): Promise<MediaTrackConstraints> {
  let stream: MediaStream | undefined;
  try {
    // Kamera-Labels sind erst sichtbar, wenn der Zugriff erlaubt ist.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'environment' },
    });
    const main = (await navigator.mediaDevices.enumerateDevices()).find(
      (device) => device.kind === 'videoinput' && /\b0, facing back/i.test(device.label),
    );
    if (main?.deviceId) return { deviceId: { exact: main.deviceId }, ...RESOLUTION };
  } catch {
    /* weiter mit der Standard-Rückkamera */
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
  }
  return ANDROID_DEFAULT_CAMERA;
}

export const ANDROID_DEFAULT_CAMERA: MediaTrackConstraints = {
  facingMode: 'environment',
  ...RESOLUTION,
};

async function applyFocus(qr: Html5Qrcode, focusMode: string, point?: { x: number; y: number }) {
  const capabilities = qr.getRunningTrackCapabilities() as CameraCapabilities;
  // Jeder Aufruf ersetzt den vorigen, der Zoom muss deshalb immer mit dabei sein.
  const settings: CameraSettings = {};
  if (capabilities.focusMode?.includes(focusMode)) settings.focusMode = focusMode;
  if (point) settings.pointsOfInterest = [point];
  const { zoom } = capabilities;
  if (zoom) settings.zoom = Math.min(Math.max(ZOOM, zoom.min), zoom.max);
  if (Object.keys(settings).length === 0) return;
  await qr.applyVideoConstraints({ advanced: [settings as MediaTrackConstraintSet] });
}

/** Dauer-Autofokus und leichter Zoom, damit man nicht zu nah an die Karte muss. */
export async function setUpAndroidFocus(qr: Html5Qrcode): Promise<void> {
  try {
    await applyFocus(qr, 'continuous');
  } catch {
    /* optional – Scanner läuft auch ohne weiter */
  }
}

/** Antippen des Kamerabilds: stellt auf den Punkt (x/y von 0 bis 1) neu scharf. */
export async function refocusAndroid(qr: Html5Qrcode, x: number, y: number): Promise<void> {
  window.clearTimeout(refocusTimer);
  try {
    await applyFocus(qr, 'single-shot', { x, y });
  } catch {
    /* optional */
  }
  refocusTimer = window.setTimeout(() => setUpAndroidFocus(qr), REFOCUS_MS);
}

/**
 * Liest den QR-Code zusätzlich mit Androids eigener Erkennung direkt aus dem Video.
 * html5-qrcode verkleinert das Bild vorher auf 250 Pixel, wodurch leicht unscharfe
 * Codes unlesbar werden. Endet, sobald das Video verschwindet.
 */
export async function detectInFullResolution(
  video: HTMLVideoElement | null,
  onFound: (text: string) => void,
): Promise<void> {
  const Detector = (window as { BarcodeDetector?: QrDetectorClass }).BarcodeDetector;
  if (!Detector || !video) return;
  try {
    const detector = new Detector({ formats: ['qr_code'] });
    while (video.isConnected) {
      const [code] = await detector.detect(video).catch(() => []);
      if (code?.rawValue && video.isConnected) {
        onFound(code.rawValue);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, DETECT_INTERVAL_MS));
    }
  } catch {
    /* nicht unterstützt – html5-qrcode scannt weiter */
  }
}
