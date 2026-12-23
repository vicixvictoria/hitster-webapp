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

/** Schaltet den Dauer-Autofokus ein, falls Browser und Kamera ihn anbieten. */
export async function enableContinuousFocus(qr: Html5Qrcode): Promise<void> {
  try {
    // focusMode fehlt in den TypeScript-DOM-Typen.
    const { focusMode } = qr.getRunningTrackCapabilities() as { focusMode?: string[] };
    if (!focusMode?.includes('continuous')) return;
    await qr.applyVideoConstraints({
      advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
    });
  } catch {
    /* Autofokus ist optional – Scanner läuft auch ohne weiter */
  }
}
