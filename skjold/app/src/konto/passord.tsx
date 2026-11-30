// Brukernavn og passord på Skjold-kontoen: et alternativ til passkey når man logger inn (/inn).
// Med totrinnsbekreftelse må en ny enhet fortsatt bekrefte med passkey, kode eller godkjenning. API: /api/hjem/konto/passord.
import { useEffect, useState } from 'preact/hooks';
import { kall, S, visMelding } from './felles';

interface Info { brukernavn: string | null; harPassord: boolean; endret: number | null }

export function PassordKort({ epost }: { epost: string }) {
  const [i, setI] = useState<Info | null>(null), [apen, setApen] = useState(false);
  const [navn, setNavn] = useState(''), [gammelt, setGammelt] = useState(''), [nytt, setNytt] = useState(''), [igjen, setIgjen] = useState('');
  const [feil, setFeil] = useState(''), [jobber, setJobber] = useState(false);
  const last = async () => { try { const x = await kall<Info>('GET', '/api/hjem/konto/passord'); setI(x); setNavn(x.brukernavn || (epost.split('@')[0] ?? '').toLowerCase().replace(/[^a-z0-9._-]/g, '')); } catch (e) { setFeil((e as Error).message); } };
  useEffect(() => { void last(); }, []);
  const lagre = async () => {
    setFeil('');
    if (nytt !== igjen) return setFeil('Passordene er ikke like.');
    setJobber(true);
    try {
      await kall('POST', '/api/hjem/konto/passord', { brukernavn: navn.trim().toLowerCase(), ...(nytt ? { passord: nytt } : {}), ...(i?.harPassord ? { gammelt } : {}) });
      visMelding(nytt ? 'Passordet er lagret' : 'Brukernavnet er lagret'); setApen(false); setGammelt(''); setNytt(''); setIgjen(''); await last();
    } catch (e) { setFeil((e as Error).message); } finally { setJobber(false); }
  };
  const fjern = async () => {
    if (!confirm('Fjerne passordet? Da logger du inn med passkey eller e-postkode.')) return;
    try { await kall('DELETE', '/api/hjem/konto/passord'); visMelding('Passordet er fjernet'); await last(); } catch (e) { visMelding((e as Error).message); }
  };
  if (!i) return null;
  return (
    <div style={S.rad + ';flex-direction:column;align-items:stretch;gap:10px'}>
      <span style="display:flex;align-items:center;gap:12px">
        <span style="flex:1"><b>Brukernavn og passord</b><br /><span style={S.liten}>{i.harPassord ? `Du kan logge inn som «${i.brukernavn || epost}» med passord. Med totrinnsbekreftelse må nye enheter fortsatt bekrefte.` : 'Logg inn med brukernavn (eller e-post) og passord når du ikke har passkeyen for hånden.'}</span></span>
        <span class="mono" style={`font-size:11px;color:${i.harPassord ? 'var(--gronn)' : 'var(--demp)'}`}>{i.harPassord ? 'PÅ' : 'AV'}</span>
      </span>
      {!apen ? <span style="display:flex;gap:8px;flex-wrap:wrap">
        <button onClick={() => setApen(true)} style={S.knapp + ';height:36px'}>{i.harPassord ? 'Bytt passord eller brukernavn' : 'Lag brukernavn og passord'}</button>
        {i.harPassord && <button onClick={() => void fjern()} style={S.knapp + ';height:36px;color:#ff9a8a'}>Fjern passordet</button>}
      </span> : (
        <form onSubmit={(e) => { e.preventDefault(); void lagre(); }} style="display:flex;flex-direction:column;gap:8px;max-width:420px">
          <label style="display:flex;flex-direction:column;gap:4px"><span style={S.liten}>Brukernavn (små bokstaver, tall, . - _)</span><input value={navn} onInput={(e) => setNavn(e.currentTarget.value)} autocomplete="username" style={S.felt} /></label>
          {i.harPassord && <input type="password" value={gammelt} onInput={(e) => setGammelt(e.currentTarget.value)} placeholder="Nåværende passord" autocomplete="current-password" style={S.felt} />}
          <input type="password" value={nytt} onInput={(e) => setNytt(e.currentTarget.value)} placeholder={i.harPassord ? 'Nytt passord (tomt = behold)' : 'Passord (minst 10 tegn)'} autocomplete="new-password" style={S.felt} />
          <input type="password" value={igjen} onInput={(e) => setIgjen(e.currentTarget.value)} placeholder="Gjenta passordet" autocomplete="new-password" style={S.felt} />
          {feil && <span style="color:#ff9a8a;font-size:13.5px">ⓘ {feil}</span>}
          <span style="display:flex;gap:8px"><button type="submit" disabled={jobber || !navn.trim() || (!i.harPassord && nytt.length < 10)} class={jobber ? 'jobber' : ''} style={S.gull}>Lagre</button><button type="button" onClick={() => { setApen(false); setFeil(''); }} style={S.knapp}>Avbryt</button></span>
        </form>)}
    </div>);
}
