// «Personer»: alle du deler med, og «Inviter person» – deler tjenester og hjem og sender invitasjonen fra
// noreply@ i ett steg. Den inviterte trykker på lenken, lager en passkey og er i gang. API: /api/hjem/konto/personer.
import { useEffect, useState } from 'preact/hooks';
import { kall, S, visMelding } from './felles';
import { Avatar } from './nye';

interface Person { epost: string; navn: string; servere: { id: string; name: string; rolle: string }[]; steder: { id: string; navn: string }[]; invitert: { laget: number; utloper: number } | null }
interface Svar { personer: Person[]; servere: { id: string; name: string; kind: string }[]; steder: { id: string; navn: string }[]; post: boolean }
interface Invitert { ok: boolean; sendt: boolean; grunn?: string; lenke: string }

const PRODUKT: Record<string, string> = {
  'skjold-drive': 'Drive', 'skjold-bilder': 'Bilder', 'skjold-media': 'Media', 'skjold-musikk': 'Musikk', 'skjold-kontor': 'Kontor',
  'skjold-skriv': 'Skriv', 'skjold-notat': 'Notat', 'skjold-backup': 'Backup', 'skjold-stack': 'Stack'
};
const navnPa = (s: { name: string; kind: string }) => { const p = PRODUKT[s.kind]; return p && s.name && s.name !== p && s.name !== 'Skjold ' + p ? `${p} · ${s.name}` : p ? 'Skjold ' + p : s.name; };
const dato = (t: number) => new Date(t * 1000).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' });

function Valg({ pa, tekst, under, endre }: { pa: boolean; tekst: string; under?: preact.ComponentChildren; endre: (v: boolean) => void }) {
  return (
    <label style={`display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:14px;cursor:pointer;border:1px solid ${pa ? '#5a4420' : 'var(--kant)'};background:${pa ? '#1c170d' : '#101011'}`}>
      <input type="checkbox" checked={pa} onChange={(e) => endre(e.currentTarget.checked)} style="accent-color:#f0c46a;width:18px;height:18px" />
      <span style="flex:1;min-width:0;font-size:14.5px">{tekst}</span>{under}
    </label>);
}

function Inviter({ d, ferdig }: { d: Svar; ferdig: (ok: boolean) => void }) {
  const [epost, setEpost] = useState(''), [melding, setMelding] = useState('');
  const [sv, setSv] = useState<Record<string, 'av' | 'medlem' | 'admin'>>({}), [st, setSt] = useState<Record<string, boolean>>({});
  const [jobber, setJobber] = useState(false), [feil, setFeil] = useState(''), [svar, setSvar] = useState<Invitert | null>(null);
  const ok = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(epost.trim());
  const send = async () => {
    setJobber(true); setFeil('');
    try {
      setSvar(await kall<Invitert>('POST', '/api/hjem/konto/personer', {
        epost: epost.trim(), melding: melding.trim(),
        servere: Object.entries(sv).filter(([, v]) => v !== 'av').map(([id, v]) => ({ id, admin: v === 'admin' })),
        steder: Object.entries(st).filter(([, v]) => v).map(([id]) => id)
      }));
      kjenn([10, 60, 18]);
    } catch (e) { kjenn([30, 50, 30]); setFeil((e as Error).message); } finally { setJobber(false); }
  };
  const kopier = (t: string) => void navigator.clipboard?.writeText(t).then(() => visMelding('Lenken er kopiert'));
  return (
    <div style="position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px;z-index:30;overflow:auto" onClick={(e) => { if (e.target === e.currentTarget) ferdig(!!svar); }}>
      <div style={S.kort + ';max-width:560px;width:100%;gap:14px;max-height:calc(100vh - 32px);overflow:auto'}>
        {svar ? <>
          <span class="mono" style="font-size:11px;letter-spacing:.18em;color:var(--gull)">{svar.sendt ? 'INVITASJONEN ER SENDT' : 'DELT – SEND LENKEN SELV'}</span>
          <b style="font-size:20px">{svar.sendt ? `${epost.trim()} har fått en e-post` : `${epost.trim()} har fått tilgang`}</b>
          <span style={S.liten}>{svar.sendt
            ? 'E-posten kommer fra noreply@. Personen trykker på «Kom i gang», lager en passkey og er inne. Lenken virker i 7 dager og kan brukes én gang.'
            : 'E-post fra Skjold er ikke satt opp, eller sendingen feilet. Send lenken under på SMS eller melding. Den virker i 7 dager og kan brukes én gang.'}</span>
          {!svar.sendt && <div style="display:flex;gap:8px;align-items:center"><input readOnly value={svar.lenke} style={S.felt + ';font-family:var(--mono,monospace);font-size:12.5px'} onFocus={(e) => e.currentTarget.select()} /><button onClick={() => kopier(svar.lenke)} style={S.gull}>Kopier</button></div>}
          <button onClick={() => ferdig(true)} style={S.gull + ';align-self:flex-start'}>Ferdig</button>
        </> : <>
          <b style="font-size:20px">Inviter person</b>
          <span style={S.liten}>Velg hva personen skal få tilgang til. Skjold lager kontoen, deler alt og sender en invitasjon på e-post. Personen logger inn med passkey i alle Skjold-appene.</span>
          <input value={epost} onInput={(e) => setEpost(e.currentTarget.value)} placeholder="E-postadressen til personen" type="email" autoFocus style={S.felt} />
          {d.servere.length > 0 && <>
            <b style="font-size:14px;margin-top:4px">Tjenester</b>
            {d.servere.map((s) => (
              <Valg key={s.id} pa={(sv[s.id] || 'av') !== 'av'} tekst={navnPa(s)} endre={(v) => setSv({ ...sv, [s.id]: v ? 'medlem' : 'av' })}
                under={(sv[s.id] || 'av') !== 'av' && <select value={sv[s.id]} onClick={(e) => e.preventDefault()} onChange={(e) => setSv({ ...sv, [s.id]: e.currentTarget.value as 'medlem' | 'admin' })} style={S.felt + ';width:auto;height:34px;font-size:13px'}><option value="medlem">Medlem</option><option value="admin">Administrator</option></select>} />))}
          </>}
          {d.steder.length > 0 && <>
            <b style="font-size:14px;margin-top:4px">Hjem (Skjold-enhetene)</b>
            {d.steder.map((s) => <Valg key={s.id} pa={!!st[s.id]} tekst={s.navn} endre={(v) => setSt({ ...st, [s.id]: v })} />)}
          </>}
          {!d.servere.length && !d.steder.length && <span style={S.liten}>Du har ingen tjenester eller hjem å dele ennå. Personen får bare en Skjold-konto.</span>}
          <textarea value={melding} onInput={(e) => setMelding(e.currentTarget.value)} placeholder="Melding (valgfritt), f.eks. «Her er bildene fra hytta»" rows={2} maxLength={500} style={S.felt + ';height:auto;padding:12px 14px'} />
          {!d.post && <span style={S.liten}>E-post fra Skjold er ikke satt opp. Du får en lenke du kan sende selv.</span>}
          {feil && <span style="color:#ff9a8a;font-size:13.5px">ⓘ {feil}</span>}
          <div style="display:flex;gap:8px"><button onClick={() => { kjenn(); void send(); }} disabled={!ok || jobber} class={jobber ? 'jobber' : ''} style={S.gull}>{jobber ? 'Inviterer …' : d.post ? 'Send invitasjon' : 'Del og lag lenke'}</button><button onClick={() => ferdig(false)} style={S.knapp}>Avbryt</button></div>
        </>}
      </div>
    </div>);
}

/** Kort vibrasjon der det finnes (Android); iOS Safari har ingen, der er det bare den synlige trykkfølelsen. */
const kjenn = (ms: number | number[] = 12) => { try { navigator.vibrate?.(ms); } catch { /* ingen vibrasjon */ } };

export function Personer({ start = false }: { start?: boolean }) {
  const [d, setD] = useState<Svar | null>(null), [inviter, setInviter] = useState(start), [feil, setFeil] = useState('');
  // Hvilken knapp jobber eller er nettopp ferdig: «<epost>|send» / «<epost>|fjern»
  const [jobber, setJobber] = useState(''), [ferdig, setFerdig] = useState('');
  const vis = (n: string) => { setFerdig(n); setTimeout(() => setFerdig((x) => (x === n ? '' : x)), 2200); };
  const last = async () => { try { setD(await kall<Svar>('GET', '/api/hjem/konto/personer')); } catch (e) { setFeil((e as Error).message); } };
  useEffect(() => { void last(); }, []);
  const nyLenke = async (p: Person) => {
    const n = p.epost + '|send';
    kjenn(); setJobber(n);
    try {
      const r = await kall<Invitert>('POST', `/api/hjem/konto/personer/${encodeURIComponent(p.epost)}/invitasjon`);
      setJobber(''); kjenn([10, 60, 18]); vis(n);
      if (r.sendt) visMelding('Ny invitasjon er sendt til ' + p.epost);
      else { void navigator.clipboard?.writeText(r.lenke); prompt('E-post er ikke satt opp. Send denne lenken selv (den er kopiert):', r.lenke); }
      await last();
    } catch (e) { setJobber(''); kjenn([30, 50, 30]); visMelding((e as Error).message); }
  };
  const fjern = async (p: Person) => {
    kjenn();
    if (!confirm(`Fjerne ${p.navn || p.epost}? Personen mister tilgangen til alle tjenestene og hjemmene dine. Kontoen deres slettes ikke.`)) return;
    setJobber(p.epost + '|fjern');
    try { await kall('DELETE', `/api/hjem/konto/personer/${encodeURIComponent(p.epost)}`); kjenn([10, 60, 18]); visMelding('Fjernet ' + (p.navn || p.epost)); await last(); }
    catch (e) { kjenn([30, 50, 30]); visMelding((e as Error).message); }
    finally { setJobber(''); }
  };
  return (
    <div class="inn" style="display:flex;flex-direction:column;gap:18px">
      <div style="display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap">
        <div style="flex:1;min-width:240px"><h1 style="margin:0;font-size:28px">Personer</h1><p style={S.liten}>Alle du deler tjenester og hjem med. Inviter nye personer her, så får de konto, tilgang og en e-post i ett steg.</p></div>
        <button onClick={() => { kjenn(); setInviter(true); }} disabled={!d} style={S.gull}>+ Inviter person</button>
      </div>
      <div style={S.kort}>
        {feil && <span style="color:#ff9a8a;font-size:13.5px">ⓘ {feil}</span>}
        {!d && !feil && <span style={S.liten}>Henter …</span>}
        {d && !d.personer.length && <span style={S.liten}>Du deler ikke med noen ennå. Trykk «Inviter person» for å begynne.</span>}
        {d?.personer.map((p, i) => (
          <div key={p.epost} style={S.rad + (i ? '' : ';border-top:none') + ';flex-wrap:wrap'}>
            <Avatar navn={p.navn || p.epost} px={40} />
            <span style="flex:1;min-width:200px">
              <b style="font-size:15px">{p.navn || p.epost.split('@')[0]}</b>{p.invitert && <span class="mono" style="margin-left:8px;font-size:10.5px;letter-spacing:.12em;color:var(--gull)">INVITERT {dato(p.invitert.laget).toUpperCase()}</span>}<br />
              <span style={S.liten}>{p.epost}</span><br />
              <span style={S.liten}>{[...p.servere.map((s) => s.name + (s.rolle === 'admin' ? ' (admin)' : '')), ...p.steder.map((s) => 'Hjem: ' + s.navn)].join(' · ') || 'Bare invitert'}</span>
            </span>
            <button onClick={() => void nyLenke(p)} disabled={!!jobber} class={jobber === p.epost + '|send' ? 'jobber' : ferdig === p.epost + '|send' ? 'ferdig' : ''} style={S.knapp + ';height:34px'}>
              {jobber === p.epost + '|send' ? 'Sender …' : ferdig === p.epost + '|send' ? '✓ Sendt' : p.invitert ? 'Send på nytt' : 'Send invitasjon'}</button>
            <button onClick={() => void fjern(p)} disabled={!!jobber} class={jobber === p.epost + '|fjern' ? 'jobber' : ''} style={S.knapp + ';height:34px;color:#ff9a8a'}>{jobber === p.epost + '|fjern' ? 'Fjerner …' : 'Fjern'}</button>
          </div>))}
      </div>
      <span style={S.liten}>Vil du endre hva én person har tilgang til, bruker du «Inviter person» med samme e-post (det legger til), eller «Del» på tjenesten i Skjold Cloud.</span>
      {inviter && d && <Inviter d={d} ferdig={(ok) => { setInviter(false); if (ok) void last(); }} />}
    </div>);
}
