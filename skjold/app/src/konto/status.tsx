// Status for alle boligene: serverne og tjenestene gruppert per bolig, med oppe/nede (hjerteslag), tunnel (sjekket fra
// Cloud hvert 5. minutt), diskplass og siste backup. API: GET /api/hjem/konto/status (skjold/sky, README «Statusside»).
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { kall, S, tid, visMelding } from './felles';
import { IK, Kort, Logo as Flis, Maler, Pille, Rad, Sidehode, Status, Statuser, Statuskort, type Tone } from './ui';

export interface StatusServer {
  id: string; navn: string; kind: string; produkt: string; versjon: string; rolle: string; deltAv: string; sist: number | null; alder: number | null;
  tilstand: 'oppe' | 'nede' | 'stille'; overvaket: boolean; intervall: number | null;
  tunnel: { vert: string; ok: boolean | null; status: number | null; t: number | null; feil: string; ms: number | null } | null;
  disk: { navn: string; brukt: number; total: number; andel: number }[]; backup_sist: number | null; backup_alder: number | null;
  // Oppdateringer (punkt 5): fylles når serveren melder dem
  siste_versjon?: string; ny_versjon?: boolean;
}
export interface StatusSvar { boliger: { id: string; navn: string; servere: StatusServer[] }[]; oppsummering: { servere: number; oppe: number; nede: number; stille: number; tunnelFeil: number; diskFull: number }; t: number }

export const varighet = (s: number | null) => {
  if (s === null) return '–';
  if (s < 90) return 'nå nettopp';
  if (s < 3600) return Math.round(s / 60) + ' min siden';
  if (s < 2 * 86400) return Math.round(s / 3600) + ' t siden';
  return Math.round(s / 86400) + ' døgn siden';
};
const gb = (b: number) => (b >= 1024 ** 4 ? (b / 1024 ** 4).toFixed(1) + ' TB' : Math.round(b / 1024 ** 3) + ' GB');
const TILSTAND: Record<'oppe' | 'nede' | 'stille', [string, Tone]> = { oppe: ['OPPE', 'gronn'], nede: ['NEDE', 'rod'], stille: ['STILLE', 'demp'] };

function ServerRad({ x, ekstra }: { x: StatusServer; ekstra?: ComponentChildren }) {
  const [t, tone] = TILSTAND[x.tilstand] || TILSTAND.stille!;
  const backupTone: Tone = x.backup_alder === null ? 'demp' : x.backup_alder > 2 * 86400 ? 'rod' : x.backup_alder > 86400 ? 'gull' : 'gronn';
  return (
    <Rad ikon={<Flis d={IK.server} tone={x.tilstand === 'nede' ? 'rod' : x.tilstand === 'oppe' ? 'gull' : 'demp'} />} tittel={x.navn}
      status={<>{x.navn !== x.produkt && <Pille>{x.produkt.toUpperCase()}</Pille>}<Status pa={x.tilstand === 'oppe'} tekst={t} tone={tone} />
        {x.tunnel && <Pille tone={x.tunnel.ok === null ? 'demp' : x.tunnel.ok ? 'gronn' : 'rod'} title={x.tunnel.vert + (x.tunnel.t ? ' · sjekket ' + tid(x.tunnel.t) : '')}>
          {x.tunnel.ok === null ? 'TUNNEL ?' : x.tunnel.ok ? 'TUNNEL OK' : 'TUNNEL FEIL'}</Pille>}
        {x.ny_versjon && <Pille tone="gull">NY VERSJON</Pille>}</>}
      linje={[x.versjon ? 'v' + x.versjon : '', 'meldt seg ' + varighet(x.alder), x.tilstand === 'stille' ? 'melder seg ikke jevnlig' : '',
        x.tunnel && x.tunnel.ok === false ? (x.tunnel.feil || 'svar ' + x.tunnel.status) : '', x.deltAv ? 'delt av ' + x.deltAv : ''].filter(Boolean).join(' · ')}
      under={(x.disk.length || x.backup_sist !== null || ekstra) ? <div style="display:flex;flex-direction:column;gap:8px">
        {x.disk.map((d) => <div key={d.navn} style="display:grid;grid-template-columns:minmax(80px,140px) minmax(0,1fr) auto;gap:10px;align-items:center;font-size:12.5px">
          <span class="mono" style="color:var(--demp);overflow:hidden;text-overflow:ellipsis">{d.navn}</span><Maler andel={d.andel} tone={d.andel >= 0.9 ? 'rod' : 'gull'} />
          <span class="mono">{gb(d.brukt)} / {gb(d.total)}</span></div>)}
        {x.backup_sist !== null && <span style={S.liten}><Pille tone={backupTone}>BACKUP</Pille> {x.backup_sist ? 'siste ' + varighet(x.backup_alder) + ' (' + tid(x.backup_sist) + ')' : 'ingen ennå'}</span>}
        {ekstra}
      </div> : undefined} />);
}

export function StatusSide({ ekstra }: { ekstra?: (x: StatusServer, last: () => void) => ComponentChildren }) {
  const [d, setD] = useState<StatusSvar | null>(null);
  const last = async () => { try { setD(await kall<StatusSvar>('GET', '/api/hjem/konto/status')); } catch (e) { visMelding((e as Error).message); } };
  useEffect(() => { void last(); const id = setInterval(() => void last(), 60000); return () => clearInterval(id); }, []);
  if (!d) return <div class="inn k-side"><Sidehode tittel="Status" /><span style={S.liten}>Henter …</span></div>;
  const o = d.oppsummering;
  return (
    <div class="inn k-side">
      <Sidehode tittel="Status" under="Alle serverne og tjenestene, gruppert per bolig. Tunnelene sjekkes fra Skjold Cloud hvert 5. minutt.">
        <button class="k-knapp" onClick={() => void last()}>Oppdater</button>
      </Sidehode>
      <Statuser>
        <Statuskort etikett="Oppe" tone={o.nede ? 'rod' : 'gronn'} verdi={o.oppe + ' / ' + o.servere} under={o.nede ? o.nede + ' nede' : o.stille ? o.stille + ' melder seg ikke jevnlig' : 'Alt svarer'} />
        <Statuskort etikett="Tunneler" tone={o.tunnelFeil ? 'rod' : 'gronn'} verdi={o.tunnelFeil ? o.tunnelFeil + ' feil' : 'OK'} under="Offentlige adresser" />
        <Statuskort etikett="Disk" tone={o.diskFull ? 'gull' : undefined} verdi={o.diskFull ? o.diskFull + ' nesten full' : 'OK'} under="Over 90 % regnes som full" />
      </Statuser>
      {d.boliger.length ? d.boliger.map((b) => (
        <Kort key={b.id || 'ingen'} tittel={b.navn} antall={b.servere.length}
          hjelp={b.id ? 'Serverne på samme internettlinje som Skjold Stack i boligen, eller som har meldt denne boligen selv.' : 'Serverne Cloud ikke vet hvor står. Send bolig: {navn} i hjerteslaget, eller koble en Skjold Stack i boligen.'}>
          {b.servere.map((x) => <ServerRad key={x.id} x={x} ekstra={ekstra?.(x, () => void last())} />)}
        </Kort>))
        : <Kort><span class="k-tom">Ingen servere ennå. Koble en server i Skjold Cloud.</span></Kort>}
      <span style={S.liten}>«Stille» betyr at serveren bare melder seg av og til (eldre versjon). Den varsles ikke som nede. Sist hentet {tid(d.t)}.</span>
    </div>);
}
