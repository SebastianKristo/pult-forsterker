// «Spill på» en ren Lyrion-spiller (Squeezebox, piCorePlayer, Skjold Røst …): når en slik spiller er valgt, går
// Navidrome, YouTube Music, radio, podkaster og NRK dit i stedet for til Skjold-enheten. Selve avspillingen går
// gjennom Skjold (POST /api/lyrion/play, /api/pod/play og /api/nrk/play med «player»), så Navidrome-strømmer blir
// en ren …/<id>.mp3 som Lyrion kjenner igjen, og podkaster fortsetter der du slapp.
import { signal } from '@preact/signals';
import { apiPost } from './api';
import { lms, type LmsSpiller } from './lms';

const KEY = 'skjold-ly-maal';
export interface LyMaal { id: string; name: string }

function les(): LyMaal | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null') as LyMaal | null; return v && v.id ? v : null; } catch { return null; }
}

/** Lyrion-spilleren musikken skal spilles på, null = Skjold-enheten selv. */
export const lyMaal = signal<LyMaal | null>(les());

export function velgLyMaal(m: LyMaal | null): void {
  lyMaal.value = m;
  try { if (m) localStorage.setItem(KEY, JSON.stringify(m)); else localStorage.removeItem(KEY); } catch { /* privat modus */ }
}

/** Spiller-ID-en når en Lyrion-spiller er valgt, ellers undefined (til «player» i /api/pod/play og /api/nrk/play). */
export const lyPlayer = (): string | undefined => lyMaal.value?.id || undefined;

/** Spill en kø (eller én strøm) på den valgte Lyrion-spilleren. Gir navnet på spilleren tilbake. */
export async function spillPaaLyrion(items: { url: string; title: string }[]): Promise<string> {
  const m = lyMaal.value;
  if (!m) throw new Error('ingen Lyrion-spiller valgt');
  await apiPost('/api/lyrion/play', { player: m.id, items: items.filter((x) => /^https?:\/\//.test(x.url)).slice(0, 100) });
  return m.name;
}

/** Lyrion-spillerne på serveren som ikke er Skjold-enheter (dem styrer du som rom). */
export async function lyrionSpillere(utenom: string[]): Promise<LmsSpiller[]> {
  const r = await lms<{ players_loop?: LmsSpiller[] }>('', ['players', 0, 50]);
  const skjold = new Set(utenom.map((x) => x.toLowerCase()));
  return (r.players_loop ?? []).filter((p) => p.playerid && !skjold.has(p.playerid.toLowerCase()));
}
