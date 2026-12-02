import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { saveAs } from 'file-saver';
import Papa from 'papaparse';
import { loadSongs, saveSongs, type Song } from '../lib/storage';
import { allSongs } from '../lib/songDb';
import { formatSeconds, parseSpotifyTrackId, parseTimeToSeconds, parseYear } from '../lib/songUtils';

// Die im Browser gespeicherte Liste plus alle Songs aus src/data/songs.json, die dort noch fehlen –
// so überschreibt ein Export nie versehentlich Songs, die schon im Projekt liegen.
function initialSongs(): Song[] {
  const local = loadSongs();
  const known = new Set(local.map((s) => s.trackId));
  const fromFile = allSongs()
    .filter((s) => !known.has(s.trackId))
    .map((s) => ({ id: crypto.randomUUID(), ...s }));
  return [...local, ...fromFile];
}

export default function AdminSongsPage() {
  const [songs, setSongs] = useState<Song[]>(initialSongs);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [link, setLink] = useState('');
  const [time, setTime] = useState('');
  const [yearInput, setYearInput] = useState('');
  const [formError, setFormError] = useState('');
  const [importMessage, setImportMessage] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  function persist(next: Song[]) {
    setSongs(next);
    saveSongs(next);
  }

  function handleAdd(e: FormEvent) {
    e.preventDefault();
    const trackId = parseSpotifyTrackId(link);
    const startSeconds = parseTimeToSeconds(time || '0');
    if (!trackId) {
      setFormError('Ungültiger Spotify-Link.');
      return;
    }
    if (startSeconds === null) {
      setFormError('Ungültige Startzeit (z.B. 0:45).');
      return;
    }
    const year = parseYear(yearInput);
    if (year === null) {
      setFormError('Ungültiges Jahr (z.B. 1984).');
      return;
    }
    if (songs.some((s) => s.trackId === trackId)) {
      setFormError('Dieser Song ist schon in der Liste.');
      return;
    }
    const newSong: Song = {
      id: crypto.randomUUID(),
      title: title.trim() || 'Unbenannt',
      artist: artist.trim(),
      trackId,
      startSeconds,
      ...(year !== undefined && { year }),
    };
    persist([...songs, newSong]);
    setTitle('');
    setArtist('');
    setLink('');
    setTime('');
    setYearInput('');
    setFormError('');
  }

  // Wird beim Verlassen des Feldes aufgerufen; leer = Jahr entfernen.
  function handleYearChange(id: string, input: HTMLInputElement, current: number | undefined) {
    const year = parseYear(input.value);
    if (year === null) {
      input.value = current?.toString() ?? ''; // ungültig → alten Wert zurück
      return;
    }
    persist(
      songs.map((s) => {
        if (s.id !== id) return s;
        const { year: _old, ...rest } = s;
        return year === undefined ? rest : { ...rest, year };
      }),
    );
  }

  function handleDelete(id: string) {
    persist(songs.filter((s) => s.id !== id));
  }

  function getField(row: Record<string, string>, keys: string[]): string {
    for (const key of keys) {
      const value = row[key];
      if (value) return value;
    }
    return '';
  }

  function handleImportCsv(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportMessage('');
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase().replace(/[^a-zäöüß0-9]/g, ''),
      complete: (results) => {
        const next = [...songs];
        const indexByTrack = new Map(next.map((s, i) => [s.trackId, i]));
        let imported = 0;
        let updated = 0;
        let skipped = 0;
        for (const row of results.data) {
          const linkValue = getField(row, ['spotifyurl', 'spotifylink', 'link', 'url', 'trackuri', 'uri']);
          const timeValue = getField(row, ['starttime', 'start', 'startzeit', 'beginn']);
          const trackId = parseSpotifyTrackId(linkValue);
          const startSeconds = parseTimeToSeconds(timeValue || '0');
          // Ungültiges Jahr in der CSV wird wie "kein Jahr" behandelt.
          const year = parseYear(getField(row, ['year', 'jahr', 'erscheinungsjahr'])) ?? undefined;
          if (!trackId || startSeconds === null) {
            skipped++;
            continue;
          }
          const existing = indexByTrack.get(trackId);
          if (existing !== undefined) {
            // Song schon vorhanden: nur ein neues Jahr nachtragen.
            if (year !== undefined && next[existing].year !== year) {
              next[existing] = { ...next[existing], year };
              updated++;
            } else {
              skipped++;
            }
            continue;
          }
          indexByTrack.set(trackId, next.length);
          next.push({
            id: crypto.randomUUID(),
            title: getField(row, ['title', 'titel']) || 'Unbenannt',
            artist: getField(row, ['artist', 'künstler', 'kuenstler', 'interpret']),
            trackId,
            startSeconds,
            ...(year !== undefined && { year }),
          });
          imported++;
        }
        persist(next);
        if (imported === 0 && updated === 0) {
          setImportMessage(
            'Keine neuen Songs oder Jahre gefunden. Prüfe, ob die Spaltenüberschriften stimmen (z.B. "spotifyUrl" statt "Link") und ob die Links gültige Spotify-Track-Links sind.',
          );
        } else {
          setImportMessage(
            `${imported} Song(s) importiert` +
              (updated > 0 ? `, bei ${updated} Song(s) das Jahr ergänzt` : '') +
              (skipped > 0 ? `, ${skipped} Zeile(n) übersprungen.` : '.'),
          );
        }
      },
      error: (err: Error) => {
        setImportMessage(`Fehler beim Lesen der Datei: ${err.message}`);
      },
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function handleDownloadTemplate() {
    const csv = Papa.unparse([
      {
        title: 'Gimme! Gimme! Gimme!',
        artist: 'Abba',
        spotifyUrl: 'https://open.spotify.com/track/3vkQ5DAB1qQMYO4Mr9zJN6',
        startTime: '0:30',
        year: '1979',
      },
    ]);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    saveAs(blob, 'hitster-songs-vorlage.csv');
  }

  function handleExportCsv() {
    const csv = Papa.unparse(
      songs.map((s) => ({
        title: s.title,
        artist: s.artist,
        spotifyUrl: `https://open.spotify.com/track/${s.trackId}`,
        startTime: formatSeconds(s.startSeconds),
        year: s.year ?? '',
      })),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    saveAs(blob, 'hitster-songs.csv');
  }

  function handleExportJson() {
    const data = songs.map((s) => ({
      trackId: s.trackId,
      startSeconds: s.startSeconds,
      title: s.title,
      artist: s.artist,
      ...(s.year !== undefined && { year: s.year }),
    }));
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    saveAs(blob, 'songs.json');
  }

  return (
    <div className="admin-page">
      <p className="admin-link">
        <a href="/">&larr; Zurück zum Scanner</a>
      </p>
      <h1>Song-Verwaltung</h1>
      <p>
        Trage hier eure Songs mit Spotify-Link und Startzeitpunkt ein. Eure QR-Codes auf den Karten bleiben
        unverändert – die App schlägt beim Scannen nur die passende Startzeit nach.
      </p>

      <form onSubmit={handleAdd} className="song-form">
        <input placeholder="Titel" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input placeholder="Künstler" value={artist} onChange={(e) => setArtist(e.target.value)} />
        <input
          placeholder="Spotify-Link (open.spotify.com/track/...)"
          value={link}
          onChange={(e) => setLink(e.target.value)}
        />
        <input placeholder="Start (z.B. 0:45)" value={time} onChange={(e) => setTime(e.target.value)} />
        <input
          placeholder="Jahr (optional)"
          inputMode="numeric"
          value={yearInput}
          onChange={(e) => setYearInput(e.target.value)}
        />
        <button type="submit">Hinzufügen</button>
        {formError && <p className="error">{formError}</p>}
      </form>

      <div className="toolbar">
        <label className="button-like">
          CSV importieren
          <input ref={fileInputRef} type="file" accept=".csv" onChange={handleImportCsv} hidden />
        </label>
        <button onClick={handleDownloadTemplate}>CSV-Vorlage herunterladen</button>
        <button onClick={handleExportCsv} disabled={songs.length === 0}>
          CSV exportieren
        </button>
        <button onClick={handleExportJson} disabled={songs.length === 0}>
          Als songs.json exportieren
        </button>
        <span className="song-count">{songs.length} Songs</span>
      </div>
      {importMessage && <p className="hint">{importMessage}</p>}
      <p className="hint">
        CSV-Spalten: <code>title, artist, spotifyUrl, startTime, year</code> (startTime z.B. <code>0:45</code>,
        year optional). Bereits vorhandene Songs werden beim Import nicht doppelt angelegt – steht in der CSV
        aber ein Jahr dazu, wird es bei dem vorhandenen Song nachgetragen. Das Jahr kann auch direkt in der
        Tabelle unten eingetragen werden.
      </p>
      <p className="hint">
        Wichtig: Damit die App die Zeitpunkte beim Spiel kennt, muss die exportierte{' '}
        <code>songs.json</code> nach <code>src/data/songs.json</code> im Projekt gelegt und neu deployt
        werden.
      </p>

      <table className="song-table">
        <thead>
          <tr>
            <th>Titel</th>
            <th>Künstler</th>
            <th>Start</th>
            <th>Jahr</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {songs.map((song) => (
            <tr key={song.id}>
              <td>{song.title}</td>
              <td>{song.artist}</td>
              <td>{formatSeconds(song.startSeconds)}</td>
              <td>
                <input
                  key={song.year ?? 'none'}
                  className="year-input"
                  inputMode="numeric"
                  placeholder="–"
                  defaultValue={song.year ?? ''}
                  onBlur={(e) => handleYearChange(song.id, e.currentTarget, song.year)}
                />
              </td>
              <td>
                <button onClick={() => handleDelete(song.id)} className="delete-btn">
                  Löschen
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
