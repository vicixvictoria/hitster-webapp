import type { Html5Qrcode } from 'html5-qrcode';

// iPhones: Die normale Rückkamera kann sehr nahe Objekte nicht scharf stellen.
// Die kombinierten Kameras (Triple / Dual-Weitwinkel) wechseln bei kurzem
// Abstand selbst auf das Ultraweitwinkel (Makro). Safari nennt sie nur über das
// Label, und das ist je nach Gerätesprache übersetzt.
const CLOSE_FOCUS_LABELS = [/triple|dreifach/i, /dual.*(wide|weitwinkel)/i];

/** Sucht auf iPhones die Kamera mit Nahfokus. null = Standard-Rückkamera verwenden. */
export async function findCloseFocusCameraId(): Promise<string | null> {
  if (!/iPhone/.test(navigator.userAgent)) return null;
  let stream: MediaStream | undefined;
  try {
    // Kamera-Labels sind erst sichtbar, wenn der Zugriff erlaubt und aktiv ist.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'environment' },
    });
    const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(
      (device) => device.kind === 'videoinput',
    );
    for (const label of CLOSE_FOCUS_LABELS) {
      const match = cameras.find((camera) => label.test(camera.label));
      if (match?.deviceId) return match.deviceId;
    }
    return null;
  } catch {
    return null;
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
  }
}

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

// Mit Zoom ist der QR-Code auch aus einem Abstand groß genug, in dem Kameras
// ohne Makro (z.B. iPhone 15) noch scharf stellen können.
const DEFAULT_ZOOM = 2;
const CLOSER_ZOOM = 3;
const REFOCUS_MS = 2000;

let refocusTimer: number | undefined;

function getCapabilities(qr: Html5Qrcode) {
  return qr.getRunningTrackCapabilities() as CameraCapabilities;
}

function applySettings(qr: Html5Qrcode, settings: CameraSettings) {
  return qr.applyVideoConstraints({ advanced: [settings as MediaTrackConstraintSet] });
}

function applyZoom(qr: Html5Qrcode, zoom: number) {
  const range = getCapabilities(qr).zoom;
  if (!range) return Promise.resolve();
  return applySettings(qr, { zoom: Math.min(Math.max(zoom, range.min), range.max) });
}

/** Dauer-Autofokus, falls steuerbar. Sonst (Safari auf dem iPhone) Zoom. */
export async function setUpFocus(qr: Html5Qrcode): Promise<void> {
  try {
    if (getCapabilities(qr).focusMode?.includes('continuous')) {
      await applySettings(qr, { focusMode: 'continuous' });
    } else if (/iPhone/.test(navigator.userAgent)) {
      await applyZoom(qr, DEFAULT_ZOOM);
    }
  } catch {
    /* Fokus und Zoom sind optional – Scanner läuft auch ohne weiter */
  }
}

/**
 * Antippen des Kamerabilds: stellt auf den Punkt (x/y von 0 bis 1) neu scharf.
 * Safari erlaubt Webseiten keine Fokus-Steuerung, dort wechselt es die Zoomstufe.
 */
export async function refocusAt(qr: Html5Qrcode, x: number, y: number): Promise<void> {
  try {
    const modes = getCapabilities(qr).focusMode ?? [];
    window.clearTimeout(refocusTimer);
    if (modes.includes('single-shot')) {
      await applySettings(qr, { focusMode: 'single-shot', pointsOfInterest: [{ x, y }] });
      refocusTimer = window.setTimeout(() => setUpFocus(qr), REFOCUS_MS);
    } else if (modes.includes('continuous')) {
      await applySettings(qr, { focusMode: 'continuous', pointsOfInterest: [{ x, y }] });
    } else if (/iPhone/.test(navigator.userAgent)) {
      const { zoom } = qr.getRunningTrackSettings() as CameraSettings;
      await applyZoom(qr, zoom === CLOSER_ZOOM ? DEFAULT_ZOOM : CLOSER_ZOOM);
    }
  } catch {
    /* siehe setUpFocus */
  }
}
