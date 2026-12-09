"""Skjold Musikk for Skjold-enhetene: finn serveren og bruk den uten eget oppsett.

Målet er at du setter opp ting én gang. Enheten finner Musikk på to måter (den første som virker, brukes):
  1. Innlogging du (eller Skjold-appen) har gitt enheten: adressen og et Musikk-token. Lagres i musikk.json (0600)
     og deles med de andre Skjold-enhetene på nettet (pi/skjold_innlogging.py, tjenesten «musikk»).
  2. Skjold Cloud: enheten er i et hjem på kontoen. GET <sky>/enhet/musikk gir Musikk-serverne til eieren av hjemmet,
     hver med et tjenestetoken (scope musikk.enhet, 5 min). Ingenting å skrive inn.

Det enheten bruker Musikk til:
  * Podme: enheten låner tilgangsnøkkelen fra Musikk (GET /api/skjold/enhet/podme), så Podme-innloggingen bor ett
    sted. Egen innlogging (podmeEmail/podmePass) brukes bare som reserve.
  * Musikk får vite om enheten og Lyrion-serveren (POST /api/skjold/enhet), så du slipper oppsett der også.
  * Skjold-appen henter adressen og en innlogging herfra (POST /api/musikk/app) i stedet for å be deg logge inn.

Tokens logges aldri, står aldri i en adresse og sendes bare i Authorization-headeren.
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

HEI_INTERVALL_S = 600
ADRESSE_TTL_S = 600


class MusikkFeil(RuntimeError):
    def __init__(self, msg, status=502):
        super().__init__(msg)
        self.status = status


def normaliser(url: str) -> str:
    """«musikk.eksempel.no» → https://musikk.eksempel.no, «192.168.1.20» → http://192.168.1.20:4747."""
    u = str(url or "").strip().rstrip("/")
    if not u:
        return ""
    if not u.lower().startswith(("http://", "https://")):
        vert = u.split("/")[0]
        lan = vert[:1].isdigit() or vert.endswith(".local") or "." not in vert.split(":")[0]
        u = ("http://" if lan else "https://") + u
        if lan and ":" not in vert:
            u += ":4747"
    return u


def _http(metode, url, headers=None, body=None, timeout=8.0):
    """(status, json-svar). Feil i nettet gir (0, {})."""
    data = json.dumps(body).encode() if body is not None else None
    h = {"Accept": "application/json", **(headers or {})}
    if data is not None:
        h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=h, method=metode)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            txt = r.read(2_000_000)
            return r.status, (json.loads(txt) if txt else {})
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read(100_000) or b"{}")
        except Exception:
            return e.code, {}
    except Exception:
        return 0, {}


class Musikk:
    def __init__(self, fil: str, sky=None, info=None, http=None, clock=time.time, endret=None):
        """fil: musikk.json (adresse og token). sky() → {url, id, noekkel} eller {} (enheten er ikke i et hjem).
        info() → {navn, base, lyrion} om denne enheten. http(metode, url, headers, body) → (status, json) (tester).
        endret() kalles når adressen/innloggingen endres her (så den deles med de andre enhetene)."""
        self.fil, self.sky, self.info = fil, sky or (lambda: {}), info or (lambda: {})
        self.http, self.clock, self.endret = http or _http, clock, endret or (lambda: None)
        self.lock = threading.RLock()
        self._lagret = self._les()
        self._sky: dict = {"t": 0.0, "servere": []}     # svaret fra Skjold Cloud (med tokens), mellomlagret til de går ut
        self._adresse: dict = {}                         # server_id → (tid, adressen som svarte)
        self._podme: dict = {}                           # lånt Podme-nøkkel (bare i minnet)
        self.siste: dict = {}                            # siste svar fra Musikk på «hei» (ingen hemmeligheter)
        self.sist_feil = ""

    # ---------- lagring (manuelt / fra appen) ----------
    def _les(self) -> dict:
        try:
            with open(self.fil) as fh:
                d = json.load(fh) or {}
            return {"url": normaliser(d.get("url")), "token": str(d.get("token") or ""), "fra": str(d.get("fra") or "")}
        except Exception:
            return {"url": "", "token": "", "fra": ""}

    def _skriv(self, d):
        try:
            os.makedirs(os.path.dirname(self.fil) or ".", exist_ok=True)
            tmp = self.fil + ".tmp"
            with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as fh:
                json.dump(d, fh)
            os.replace(tmp, self.fil)
        except OSError as e:
            print("Skjold Musikk: fikk ikke lagret innloggingen:", e, flush=True)

    def delt_les(self) -> dict:
        """For pi/skjold_innlogging.py (tjenesten «musikk»)."""
        with self.lock:
            return {"url": self._lagret["url"], "token": self._lagret["token"]}

    def delt_skriv(self, data: dict):
        """Mottatt fra en annen Skjold-enhet: bruk den uten å dele den videre."""
        with self.lock:
            d = {"url": normaliser((data or {}).get("url")), "token": str((data or {}).get("token") or ""), "fra": "deling"}
            self._lagret = d if d["url"] and d["token"] else {"url": "", "token": "", "fra": ""}
            self._skriv(self._lagret)
            self.siste = {}

    def sett(self, url: str, token: str, fra: str = "app"):
        """POST /api/musikk {url, token}: fra Skjold-appen eller web-UI-et. Tom adresse glemmer innloggingen."""
        url, token = normaliser(url), str(token or "").strip()
        if url and not token:
            raise MusikkFeil("Mangler innlogging til Skjold Musikk", 400)
        if url and not url.lower().startswith(("http://", "https://")):
            raise MusikkFeil("Ugyldig adresse", 400)
        with self.lock:
            self._lagret = {"url": url, "token": token, "fra": fra} if url else {"url": "", "token": "", "fra": ""}
            self._skriv(self._lagret)
            self.siste, self._podme = {}, {}
        self.endret()

    # ---------- Skjold Cloud ----------
    def _sky_servere(self, tving=False) -> list:
        """Musikk-serverne fra Skjold Cloud, med gyldige tokens. Tom liste uten hjem eller når Cloud ikke svarer."""
        sky = self.sky() or {}
        if not all(sky.get(k) for k in ("url", "id", "noekkel")):
            return []
        with self.lock:
            nå = self.clock()
            if not tving and self._sky["servere"] and nå < self._sky["t"]:
                return self._sky["servere"]
            st, j = self.http("GET", sky["url"].rstrip("/") + "/enhet/musikk",
                              {"Authorization": f"Bearer {sky['id']}.{sky['noekkel']}"}, None)
            if st != 200 or not isinstance(j, dict):
                self.sist_feil = f"Skjold Cloud svarte {st}" if st else "fikk ikke kontakt med Skjold Cloud"
                self._sky = {"t": nå + 60, "servere": []}   # prøv igjen om et minutt
                return []
            servere = [s for s in (j.get("servers") or []) if isinstance(s, dict) and s.get("token")]
            levetid = min([int(s.get("expires_in") or 300) for s in servere] or [300])
            self._sky = {"t": nå + max(30, levetid - 60), "servere": servere}
            return servere

    def _nar(self, s: dict) -> str | None:
        """Adressen til en Musikk-server fra Cloud som svarer herfra: LAN først, så Tailscale, så den offentlige."""
        sid = str(s.get("server_id") or s.get("id") or "")
        hit = self._adresse.get(sid)
        if hit and self.clock() - hit[0] < ADRESSE_TTL_S:
            return hit[1]
        u = s.get("urls") or {}
        for kand in [*(u.get("local") or []), *(u.get("tailscale") or []), *([u["remote"]] if u.get("remote") else [])]:
            kand = normaliser(kand)
            if kand and self.http("GET", kand + "/api/health", {}, None)[0] == 200:
                self._adresse[sid] = (self.clock(), kand)
                return kand
        return None

    # ---------- kobling ----------
    def kobling(self, tving=False) -> dict | None:
        """{url, auth, kilde, navn, offentlig} for kallene, eller None. Innloggingen du har gitt enheten vinner."""
        with self.lock:
            lagret = dict(self._lagret)
        if lagret["url"] and lagret["token"]:
            return {"url": lagret["url"], "auth": "Bearer " + lagret["token"], "kilde": "innlogging", "navn": "", "offentlig": lagret["url"],
                    "fra": lagret.get("fra") or "app"}
        for s in self._sky_servere(tving):
            url = self._nar(s)
            if url:
                return {"url": url, "auth": "Bearer " + s["token"], "kilde": "skjold-cloud", "navn": str(s.get("navn") or s.get("name") or ""),
                        "offentlig": normaliser((s.get("urls") or {}).get("remote")) or url, "fra": "skjold-cloud"}
        return None

    def kall(self, metode, sti, body=None):
        """Kall Musikk. 401 med token fra Cloud: hent et nytt og prøv én gang til."""
        for forsok in range(2):
            k = self.kobling(tving=forsok > 0)
            if not k:
                raise MusikkFeil("Fant ikke Skjold Musikk", 404)
            st, j = self.http(metode, k["url"] + sti, {"Authorization": k["auth"]}, body)
            if st == 401 and k["kilde"] == "skjold-cloud" and forsok == 0:
                continue
            if st == 0:
                with self.lock:
                    self._adresse.clear()
                raise MusikkFeil("Fikk ikke kontakt med Skjold Musikk")
            if st >= 300:
                raise MusikkFeil((j or {}).get("error") or f"Skjold Musikk svarte {st}", st)
            return j, k
        raise MusikkFeil("Skjold Musikk godtok ikke innloggingen", 401)

    # ---------- bruk ----------
    def hei(self) -> dict:
        """Meld enheten til Musikk (Lyrion og enheten fylles inn der når de mangler). Gir statusen."""
        try:
            j, k = self.kall("POST", "/api/skjold/enhet", {k_: v for k_, v in (self.info() or {}).items() if k_ in ("navn", "base", "lyrion")})
        except MusikkFeil as e:
            self.sist_feil = str(e)
            self.siste = {}
            return self.status()
        self.sist_feil = ""
        self.siste = {"versjon": str(j.get("version") or ""), "bruker": str(j.get("bruker") or ""), "kilde": k["kilde"], "fra": k.get("fra"),
                      "navn": k.get("navn") or "", "url": k["offentlig"], "podme": bool((j.get("podme") or {}).get("configured")),
                      "lyrion": j.get("lyrion") or "", "fylt": [x for x in (j.get("fylt") or []) if isinstance(x, str)], "t": self.clock()}
        if self.siste["fylt"]:
            print("Skjold Musikk: fylte inn", ", ".join(self.siste["fylt"]), "der", flush=True)
        return self.status()

    def har_podme(self) -> bool:
        """Har Musikk Podme? Fra siste «hei» (ingen nettkall her)."""
        return bool(self.siste.get("podme"))

    def podme_tilgang(self) -> dict | None:
        """Lånt Podme-tilgangsnøkkel {access_token, expiration_time}, eller None. Mellomlagret til den går ut."""
        with self.lock:
            p = self._podme
            if p and p.get("expiration_time", 0) - 60 > self.clock():
                return dict(p)
        try:
            j, _ = self.kall("GET", "/api/skjold/enhet/podme")
        except MusikkFeil:
            return None
        if not j.get("configured"):
            self.siste["podme"] = False
            return None
        if not j.get("access_token"):
            return None
        p = {"access_token": str(j["access_token"]), "expiration_time": int(j.get("expiration_time") or self.clock() + 300)}
        with self.lock:
            self._podme = p
        return dict(p)

    def app_innlogging(self, navn="") -> dict:
        """For Skjold-appen (bare på hjemmenettet): {url, token, kilde, navn}. Med Cloud lager Musikk en ny innlogging."""
        k = self.kobling()
        if not k:
            raise MusikkFeil("Fant ikke Skjold Musikk. Logg inn i Skjold-appen, eller koble enheten til Skjold Cloud.", 404)
        if k["kilde"] == "innlogging":
            with self.lock:
                return {"url": self._lagret["url"], "token": self._lagret["token"], "kilde": "innlogging", "navn": ""}
        j, k = self.kall("POST", "/api/skjold/enhet/innlogging", {"navn": navn})
        if not j.get("token"):
            raise MusikkFeil("Skjold Musikk ga ingen innlogging")
        return {"url": normaliser(j.get("url")) or k["offentlig"], "lan": k["url"], "token": str(j["token"]), "kilde": "skjold-cloud", "navn": k.get("navn") or ""}

    def status(self) -> dict:
        """GET /api/musikk: uten tokens."""
        with self.lock:
            lagret = dict(self._lagret)
        sky = self.sky() or {}
        return {"koblet": bool(self.siste), "kilde": self.siste.get("kilde") or ("innlogging" if lagret["url"] else ("skjold-cloud" if sky.get("id") else "")),
                "fra": self.siste.get("fra") or lagret.get("fra") or "", "url": self.siste.get("url") or lagret["url"], "navn": self.siste.get("navn", ""),
                "bruker": self.siste.get("bruker", ""), "versjon": self.siste.get("versjon", ""), "podme": self.har_podme(),
                "lyrion": self.siste.get("lyrion", ""), "manuell": bool(lagret["url"]), "i_hjem": bool(sky.get("id")), "feil": self.sist_feil}

    def lokke(self, forste=60):
        """Bakgrunnstråd: «hei» til Musikk hvert 10. minutt (oppdager Musikk, holder Podme-statusen fersk)."""
        time.sleep(forste)
        while True:
            try:
                self.hei()
            except Exception as e:
                print("Skjold Musikk:", type(e).__name__, flush=True)
            time.sleep(HEI_INTERVALL_S)
