# Uten hjem, flytting, enkel deling og familie – kontrakten

Felles avtale for skyen (`skjold/sky`), enheten (`pi/`), web-appen (`skjold/app`) og iOS-appen (`skjold/ios`).
Alle API-er er under `https://hjem.skjold-lab.com` og bruker samme innlogging som resten av `/api/hjem/*`.

## 1. «Uten hjem» (kontoens egne enheter)

Hver konto har ett eget, skjult sted («Uten hjem»). Enheter som er satt opp med kontoen, men ikke er gitt et hjem,
ligger der og vises **med sitt eget navn** i lista (ikke som et hjem).

- Stedet lages første gang det trengs. `Konto` husker id-en (`egetSted`). Stedet har `egen: true`, navnet «Uten hjem»,
  `autoLegg: false`, og kan ikke deles, få familie, slettes eller gis nytt navn.
- `GET /api/hjem/steder` tar med det egne stedet **bare hvis det har enheter**, med `egen: true` i oversikten.
  Klientene viser det ikke som et hjem, men som en seksjon «Uten hjem» der hver enhet står med sitt navn.
  Nye felt i hver oversikt: `egen` (bool), `familie` (bool: delt via familien).
- `GET /api/hjem/uten-hjem` → `{ id, enheter: [{ id, navn, produkt, rom, online, lagtTil }] }` (lager stedet om det mangler).

## 2. Koble en ny enhet i oppsettet

Appen (telefonen) er logget inn og ber skyen om en kode, og gir den til enheten (`POST <enhet>:8765/api/sky {kode}`),
som før. Nytt: ett kall som også kan bruke «Uten hjem».

- `POST /api/hjem/kobl-ny { sted?: string }` → `201 { kode, utloper, sted, stedNavn, egen }`.
  Uten `sted` (eller `sted: "uten-hjem"`) brukes kontoens «Uten hjem». Med `sted` må du være medlem av stedet.

## 3. Flytte en enhet til et annet hjem (eller til «Uten hjem»)

- `POST /api/hjem/steder/{sted}/enheter/{id}/flytt { til: string }` (`til` = sted-id eller `"uten-hjem"`).
  Du må være medlem av begge stedene. Enheten må være på nett.
  → `202 { ok: true, til, tilNavn }`; `409 { feil }` hvis enheten ikke er på nett.
- Skyen lager en kode i målstedet og sender over enhetens WebSocket:
  `{"t":"flytt","kode":"ABC234","stedNavn":"Hytta"}`.
  Enheten kaller `POST /enhet/kobl { kode, id, navn, produkt }` (som ved vanlig kobling), lagrer ny `sky.json`
  og kobler WebSocketen til det nye stedet. Kildestedet fjerner enheten når meldingen er sendt.

## 4. Enklere deling av et hjem

Som før (`POST/DELETE /api/hjem/steder/{sted}/medlemmer`), pluss:
- `POST /api/hjem/steder/{sted}/medlemmer { epost, inviter?: true }`: med `inviter` sendes også e-post med lenke
  (samme invitasjon som «Inviter person»), slik at personen kan lage konto. Svar som før.
- `GET …/medlemmer` → hvert medlem har også `familie: true` når det er lagt til av familien.

## 5. Familie

En familie er en gruppe kontoer. Alle i familien får automatisk tilgang til **alle hjemmene** til alle i familien,
også hjem som lages senere. Én konto kan være i én familie. Maks 12 medlemmer. Rollene er `eier` (den som laget den)
og `medlem`.

- `GET /api/hjem/familie` → `{ familie: null | { id, navn, eier, rolle, medlemmer: [{ epost, navn, rolle, bilde? }], hjem: [{ id, navn, eier }] } }`
- `POST /api/hjem/familie { navn }` → `201 { familie }` (409 hvis du alt er i en familie).
- `PATCH /api/hjem/familie { navn }` (eier).
- `POST /api/hjem/familie/medlemmer { epost }` (eier) → `201 { familie }`. Personen legges rett til (som deling av hjem)
  og får e-post. 409 hvis personen er i en annen familie.
- `DELETE /api/hjem/familie/medlemmer/{epost}` (eier, eller deg selv = forlat familien).
- `DELETE /api/hjem/familie` (eier) → familien oppløses.

Virkning: når noen kommer inn, blir de medlem av alle hjemmene til de andre (merket `familie`), og de andre blir medlem
av deres hjem. Når noen går ut, fjernes bare tilgangene som kom fra familien (ikke det som var delt for hånd).
Nye hjem (`POST /api/hjem/steder`) deles straks med familien. «Uten hjem» deles aldri.

## Presiseringer fra skyen (`skjold/sky`)

- `kobl-ny` med et sted du ikke er medlem av → `403`. Ukjent sted → `404`.
- `flytt`: `403` hvis du ikke er medlem av begge stedene, `404` for ukjent enhet eller sted, `400` hvis `til` er samme
  sted. Kildestedet lukker WebSocketen med kode `4005` («flyttet») rett etter meldingen. Enheten skal ikke slette
  `sky.json` på 4005, men vente på at koblingen til det nye stedet lykkes. Enheten havner i kildestedets `utelatt`,
  så den ikke meldes inn der igjen automatisk.
- `POST …/medlemmer { epost, inviter: true }` svarer som før, pluss `invitasjon: { sendt, grunn?, lenke }`.
  Høyst 20 invitasjoner i timen per konto (samme grense som «Inviter person»); over grensen deles hjemmet likevel,
  men `invitasjon.sendt` er `false` og `grunn` er `"for_mange"`.
- Familie: eieren kan ikke gå ut (`400`) – eieren oppløser familien med `DELETE /api/hjem/familie`.
  `DELETE …/familie/medlemmer/{epost}` for deg selv og `DELETE /api/hjem/familie` svarer `{ ok: true, familie: null }`;
  når eieren fjerner en annen, er svaret `{ familie }`. `PATCH`/`DELETE` fra et medlem → `403`; uten familie → `404`.
- Manuell deling av et hjem med en som alt har det via familien, fjerner `familie`-merket. Da blir tilgangen
  værende om personen går ut av familien.
- Familiedelingen følger grensen på 20 medlemmer per hjem; hjem som er fulle, deles ikke videre.
- Sletting av konto: et vanlig medlem går ut av familien først. Eier du en familie med andre i, må den oppløses først
  (`409`). «Uten hjem» slettes sammen med kontoen.
