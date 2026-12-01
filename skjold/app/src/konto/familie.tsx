// Familie på kontosiden: en gruppe kontoer som automatisk deler alle hjemmene sine med hverandre.
// API: /api/hjem/familie (docs/HJEM-FAMILIE-KONTRAKT.md). Eieren lager, gir navn, legger til, fjerner og oppløser.
// Et medlem kan forlate. Eieren kan ikke forlate (400) – eieren oppløser i stedet.
import { useEffect, useState } from 'preact/hooks';
import { kall, S, visMelding } from './felles';
import { Avatar } from './nye';
import { Brukerforslag, filtrer, glemKjente, useKjente } from './brukere';
import { IK, Kort, Logo as Flis, Pille, Prikkmeny, Rad, Sidehode, Statuser, Statuskort } from './ui';

export interface FamilieMedlem { epost: string; navn: string; rolle: 'eier' | 'medlem'; bilde?: string }
export interface Familie { id: string; navn: string; eier: string; rolle: 'eier' | 'medlem'; medlemmer: FamilieMedlem[]; hjem: { id: string; navn: string; eier: string }[] }
export const MAKS_FAMILIE = 12;

const gyldig = (e: string) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e.trim());

/** Hent familien (null = ingen). Brukes også av dashbordet og Hjem-siden. */
export async function hentFamilie(): Promise<Familie | null> {
  const r = await kall<{ familie: Familie | null }>('GET', '/api/hjem/familie');
  return r.familie;
}

/** Siden «Familie». `endret` kalles når hjemmene kan ha endret seg (inn/ut av familien). */
export function FamilieSide({ meg, endret, gaa }: { meg: string; endret: () => void; gaa: (side: string) => void }) {
  const [f, setF] = useState<Familie | null | undefined>(undefined);
  const [navn, setNavn] = useState(''), [epost, setEpost] = useState(''), [opptatt, setOpptatt] = useState(false), [nyttNavn, setNyttNavn] = useState<string | null>(null);
  // Eksisterende brukere (de du deler med) som forslag i feltet for nye medlemmer.
  const kjente = useKjente(); const [fokus, setFokus] = useState(false);
  const last = async () => { try { setF(await hentFamilie()); } catch (e) { visMelding((e as Error).message); setF(null); } };
  useEffect(() => { void last(); }, []);
  const gjor = async (fn: () => Promise<{ familie?: Familie | null } | unknown>, ok: string, hjemEndret = true) => {
    setOpptatt(true);
    try {
      const r = await fn() as { familie?: Familie | null } | undefined;
      if (r && typeof r === 'object' && 'familie' in r) setF(r.familie ?? null); else await last();
      visMelding(ok); if (hjemEndret) endret();
      return true;
    } catch (e) {
      const st = (e as { status?: number }).status;
      visMelding(st === 409 ? (e as Error).message || 'Personen er alt i en annen familie' : st === 403 ? 'Bare eieren av familien kan gjøre det' : (e as Error).message);
      return false;
    } finally { setOpptatt(false); }
  };
  if (f === undefined) return <div class="inn k-side"><Sidehode tittel="Familie" /><span style={S.liten}>Henter …</span></div>;

  // Ingen familie ennå: forklar kort og la deg lage en
  if (!f) return (
    <div class="inn k-side">
      <Sidehode tittel="Familie" under="Del alle hjemmene dine med dem du bor med – automatisk, også hjem du lager senere." />
      <div class="k-to">
        <div class="k-kol">
          <Kort tittel="Lag en familie">
            <div class="fam-hero">
              <span class="fam-ring" aria-hidden="true">{['#f0c46a', '#7a8cff', '#5fb3a1', '#e0705a'].map((c, i) => <i key={i} style={`background:${c}`} />)}</span>
              <span style="display:flex;flex-direction:column;gap:6px;min-width:0">
                <b style="font-size:16px">Alle får tilgang til alle hjemmene</b>
                <span style={S.liten}>Du blir eier av familien og legger til opptil {MAKS_FAMILIE - 1} personer med e-post. Hver person er bare i én familie.</span>
              </span>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <input value={navn} onInput={(e) => setNavn(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && navn.trim()) void gjor(() => kall('POST', '/api/hjem/familie', { navn: navn.trim() }), 'Familien er laget'); }}
                placeholder="Navn, f.eks. Familien Hansen" class="k-felt" style="flex:1;min-width:200px;max-width:340px" data-testid="familie-navn" />
              <button disabled={opptatt || !navn.trim()} onClick={() => void gjor(() => kall('POST', '/api/hjem/familie', { navn: navn.trim() }), 'Familien er laget')} class="k-knapp gull">Lag familie</button>
            </div>
          </Kort>
        </div>
        <div class="k-kol">
          <Kort tittel="Slik virker det">
            <Rad ikon={<Flis d={IK.hjem} tone="gull" />} tittel="Hjemmene deles av seg selv" linje="Alle i familien ser alle hjemmene, også nye" />
            <Rad ikon={<Flis d={IK.personer} tone="demp" />} tittel="Merket «Familie»" linje="Under deling ser du hvem som kom via familien" />
            <Rad ikon={<Flis d={IK.skjold} tone="demp" />} tittel="«Uten hjem» er bare ditt" linje="Enheter uten hjem deles aldri" />
          </Kort>
        </div>
      </div>
    </div>);

  const eier = f.rolle === 'eier', fullt = f.medlemmer.length >= MAKS_FAMILIE;
  const leggTil = async (hvem = epost) => { const e = hvem.trim(); if (!gyldig(e)) return; if (await gjor(() => kall('POST', '/api/hjem/familie/medlemmer', { epost: e }), e + ' er lagt til')) { setEpost(''); glemKjente(); } };
  const forslag = filtrer(kjente, epost, f.medlemmer.map((m) => m.epost));
  return (
    <div class="inn k-side">
      <Sidehode tittel={f.navn} under={eier ? 'Du eier familien. Alle her deler hjemmene sine med hverandre.' : 'Du er med i familien. Alle her deler hjemmene sine med hverandre.'}>
        {eier && (nyttNavn === null ? <button class="k-knapp" onClick={() => setNyttNavn(f.navn)}>Gi nytt navn</button>
          : <><input value={nyttNavn} autoFocus onInput={(e) => setNyttNavn(e.currentTarget.value)} class="k-felt" style="max-width:220px" aria-label="Nytt navn på familien" />
            <button class="k-knapp gull" disabled={!nyttNavn.trim() || nyttNavn.trim() === f.navn} onClick={() => void gjor(() => kall('PATCH', '/api/hjem/familie', { navn: nyttNavn.trim() }), 'Nytt navn er lagret', false).then((ok) => { if (ok) setNyttNavn(null); })}>Lagre</button>
            <button class="k-knapp" onClick={() => setNyttNavn(null)}>Avbryt</button></>)}
      </Sidehode>
      <Statuser>
        <Statuskort etikett="Medlemmer" verdi={f.medlemmer.length} under={`av ${MAKS_FAMILIE} mulige`} maler={f.medlemmer.length / MAKS_FAMILIE} />
        <Statuskort etikett="Delte hjem" tone={f.hjem.length ? 'gronn' : undefined} verdi={f.hjem.length} under="Alle ser alle" onClick={() => gaa('deling')} />
        <Statuskort etikett="Din rolle" verdi={eier ? 'Eier' : 'Medlem'} under={eier ? 'Du styrer familien' : 'Eier: ' + (f.medlemmer.find((m) => m.rolle === 'eier')?.navn || f.eier)} />
      </Statuser>
      <div class="k-to">
        <div class="k-kol">
          <Kort tittel="Medlemmer" antall={f.medlemmer.length}>
            <div class="fam-liste">
              {f.medlemmer.map((m) => (
                <Rad key={m.epost} ikon={<Avatar bilde={m.bilde} navn={m.navn || m.epost} px={38} ring={false} />} tittel={<>{m.navn || m.epost.split('@')[0]}{m.epost === meg ? <span style="color:var(--demp);font-weight:400"> (deg)</span> : null}</>}
                  status={m.rolle === 'eier' ? <Pille tone="gull">EIER</Pille> : <Pille>MEDLEM</Pille>} linje={m.epost}>
                  {eier && m.rolle !== 'eier' && <Prikkmeny valg={[{ tekst: 'Fjern fra familien', fare: true, gjor: () => { if (confirm(`Fjerne ${m.navn || m.epost} fra familien? Hen mister tilgangen til hjemmene som kom via familien.`)) void gjor(() => kall('DELETE', '/api/hjem/familie/medlemmer/' + encodeURIComponent(m.epost)), 'Fjernet fra familien'); } }]} />}
                </Rad>))}
            </div>
            {eier && (fullt ? <span class="k-fot">Familien er full ({MAKS_FAMILIE} personer).</span> : (
              <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px">
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <input type="email" value={epost} onInput={(e) => setEpost(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') void leggTil(); }}
                    onFocus={() => setFokus(true)} onBlur={() => setTimeout(() => setFokus(false), 150)}
                    placeholder={kjente.length ? 'Skriv e-post eller velg en bruker' : 'navn@eksempel.no'} class="k-felt" style="flex:1;min-width:200px" autoCapitalize="off" spellcheck={false} data-testid="familie-epost"
                    role="combobox" aria-expanded={fokus && forslag.length > 0} aria-controls="familie-forslag" />
                  <button disabled={opptatt || !gyldig(epost)} onClick={() => void leggTil()} class="k-knapp gull">Legg til</button>
                </div>
                {fokus && <Brukerforslag id="familie-forslag" forslag={forslag} velg={(p) => void leggTil(p.epost)} hint={() => '+ Legg til'} />}
              </div>))}
            {eier && !fullt && <span class="k-fot">Personen legges rett til og får en e-post. Har hen ikke konto, lager hen den med samme e-postadresse.</span>}
          </Kort>
        </div>
        <div class="k-kol">
          <Kort tittel="Hjem familien deler" antall={f.hjem.length}>
            {f.hjem.length ? f.hjem.map((h) => (
              <Rad key={h.id} ikon={<Flis d={IK.hjem} tone="gull" />} tittel={h.navn} linje={h.eier === meg ? 'Ditt hjem' : 'Eies av ' + (f.medlemmer.find((m) => m.epost === h.eier)?.navn || h.eier)}>
                <a href="/?app" class="k-knapp liten">Åpne</a></Rad>))
              : <span class="k-tom">Ingen hjem ennå. Hjem som lages, deles med familien med en gang.</span>}
            <span class="k-fot">«Uten hjem» deles aldri. Et hjem med 20 medlemmer deles ikke videre.</span>
          </Kort>
          <Kort tittel="Farlig sone" fare>
            {eier
              ? <Rad ikon={<Flis d={IK.soppel} tone="rod" />} tittel="Oppløs familien" linje="Tilgangene som kom via familien, forsvinner. Det du har delt for hånd, blir værende.">
                <button class="k-knapp fare" disabled={opptatt} onClick={() => { if (confirm(`Oppløse ${f.navn}? Alle mister tilgangen de fikk via familien.`)) void gjor(() => kall('DELETE', '/api/hjem/familie'), 'Familien er oppløst'); }}>Oppløs</button></Rad>
              : <Rad ikon={<Flis d={IK.personer} tone="rod" />} tittel="Forlat familien" linje="Du mister tilgangen til hjemmene du fikk via familien.">
                <button class="k-knapp fare" disabled={opptatt} onClick={() => { if (confirm(`Forlate ${f.navn}?`)) void gjor(() => kall('DELETE', '/api/hjem/familie/medlemmer/' + encodeURIComponent(meg)), 'Du har forlatt familien'); }}>Forlat</button></Rad>}
          </Kort>
        </div>
      </div>
    </div>);
}

/** Lite kort for Hjem-siden og dashbordet: familien din, eller en invitasjon til å lage en. */
export function FamilieKort({ f, gaa }: { f: Familie | null | undefined; gaa: () => void }) {
  if (f === undefined) return null;
  return (
    <button class="fam-kort" onClick={gaa} data-testid="familie-kort">
      <span class="fam-stabel">{(f?.medlemmer ?? []).slice(0, 4).map((m) => <span key={m.epost}><Avatar bilde={m.bilde} navn={m.navn || m.epost} px={30} ring={false} /></span>)}
        {!f && <span class="fam-tom"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d={IK.personer} /></svg></span>}</span>
      <span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;text-align:left">
        <b style="font-size:14.5px">{f ? f.navn : 'Lag en familie'}</b>
        <span style={S.liten}>{f ? `${f.medlemmer.length} ${f.medlemmer.length === 1 ? 'person' : 'personer'} · deler ${f.hjem.length} hjem automatisk` : 'Del alle hjemmene med dem du bor med – automatisk'}</span>
      </span>
      <span style="color:var(--gull);font-size:18px">›</span>
    </button>);
}
