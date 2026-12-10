import { createContext, useContext } from 'react';

export type EditionId = 'wedding' | 'family';

export interface Edition {
  id: EditionId;
  /** Beschriftung des Buttons auf der Startseite. */
  label: string;
  /** Überschrift auf allen Seiten und Titel im Browser-Tab. */
  title: string;
  password: string | undefined;
  /** Pause-Button beim laufenden Song (für die Bingo-Variante). */
  canPause: boolean;
}

// Songs und Farben sind in beiden Editionen gleich. Unterschiede: Titel, Passwort, Fotos
// (siehe EditionPhotos) und der Pause-Button.
export const EDITIONS: Record<EditionId, Edition> = {
  wedding: {
    id: 'wedding',
    label: 'Hochzeits-Edition',
    title: 'Hitster Hochzeits-Edition',
    password: import.meta.env.VITE_APP_PASSWORD as string | undefined,
    canPause: false,
  },
  family: {
    id: 'family',
    label: 'Family-Edition',
    title: 'Hitster Family-Edition',
    password: import.meta.env.VITE_FAMILY_PASSWORD as string | undefined,
    canPause: true,
  },
};

const SS_KEY = 'hitster_edition';

/** Edition, für die in diesem Tab schon das richtige Passwort eingegeben wurde. */
export function loadEdition(): Edition | null {
  const id = sessionStorage.getItem(SS_KEY);
  return id === 'wedding' || id === 'family' ? EDITIONS[id] : null;
}

export function saveEdition(edition: Edition | null): void {
  if (edition) sessionStorage.setItem(SS_KEY, edition.id);
  else sessionStorage.removeItem(SS_KEY);
}

interface EditionContextValue {
  edition: Edition;
  /** Zurück zur Auswahl der Editionen. */
  leaveEdition: () => void;
}

export const EditionContext = createContext<EditionContextValue | null>(null);

export function useEdition(): EditionContextValue {
  const value = useContext(EditionContext);
  if (!value) throw new Error('useEdition muss innerhalb von PasswordGate verwendet werden.');
  return value;
}
