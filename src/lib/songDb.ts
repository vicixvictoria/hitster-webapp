import songsData from '../data/songs.json';

export interface SongDbEntry {
  trackId: string;
  startSeconds: number;
  title: string;
  artist: string;
  /** Erscheinungsjahr – optional; ohne Jahr wird auf der Auflösungskarte nichts angezeigt. */
  year?: number;
}

const songs = songsData as SongDbEntry[];

const byTrackId = new Map<string, SongDbEntry>(songs.map((s) => [s.trackId, s]));

export function lookupSong(trackId: string): SongDbEntry | undefined {
  return byTrackId.get(trackId);
}

export function allSongs(): SongDbEntry[] {
  return songs;
}
