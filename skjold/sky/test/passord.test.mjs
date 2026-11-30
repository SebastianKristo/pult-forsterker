// Brukernavn og passord på Skjold-kontoen.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { lagMiniflare, api, B } from "./hjelp.mjs";

let mf;
before(() => { mf = lagMiniflare(); });
after(async () => { await mf.dispose(); });

const inn = (bruker, passord) => mf.dispatchFetch(B + "/api/inn/passord", { method: "POST", headers: { "content-type": "application/json", origin: B }, body: JSON.stringify({ bruker, passord }) });

test("passord: sett brukernavn og passord, og logg inn med begge", async () => {
  assert.equal((await api(mf, "POST", "/api/hjem/konto/passord", "kari@test.no", { brukernavn: "Kari", passord: "kort" })).status, 400);
  assert.equal((await api(mf, "POST", "/api/hjem/konto/passord", "kari@test.no", { brukernavn: "kari", passord: "kari" + "x".repeat(0) })).status, 400);
  const r = await api(mf, "POST", "/api/hjem/konto/passord", "kari@test.no", { brukernavn: "kari", passord: "lang og trygg 2027" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual((await api(mf, "GET", "/api/hjem/konto/passord", "kari@test.no")).data.brukernavn, "kari");
  // brukernavnet er unikt
  assert.equal((await api(mf, "POST", "/api/hjem/konto/passord", "ola@test.no", { brukernavn: "kari" })).status, 409);

  assert.equal((await inn("kari", "feil passord!!")).status, 401);
  assert.equal((await inn("ukjent", "lang og trygg 2027")).status, 401);
  for (const hvem of ["kari", "Kari@Test.no"]) {
    const ok = await inn(hvem, "lang og trygg 2027");
    assert.equal(ok.status, 200);
    const j = await ok.json(); assert.equal(j.epost, "kari@test.no"); assert.equal(j.tofa, false);
    const cookies = ok.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const meg = await (await mf.dispatchFetch(B + "/api/hjem/meg", { headers: { cookie: cookies } })).json();
    assert.equal(meg.epost, "kari@test.no"); assert.equal(meg.tofaOk, true);
  }
  // nytt passord krever det gamle
  assert.equal((await api(mf, "POST", "/api/hjem/konto/passord", "kari@test.no", { passord: "enda lengre passord 1", gammelt: "feil" })).status, 401);
  assert.equal((await api(mf, "POST", "/api/hjem/konto/passord", "kari@test.no", { passord: "enda lengre passord 1", gammelt: "lang og trygg 2027" })).status, 200);
  assert.equal((await inn("kari", "lang og trygg 2027")).status, 401);
  assert.equal((await inn("kari", "enda lengre passord 1")).status, 200);
  // fjernet: virker ikke lenger
  await api(mf, "DELETE", "/api/hjem/konto/passord", "kari@test.no");
  assert.equal((await inn("kari", "enda lengre passord 1")).status, 401);
});

test("passord: feil opphav avvises", async () => {
  const r = await mf.dispatchFetch(B + "/api/inn/passord", { method: "POST", headers: { "content-type": "application/json", origin: "https://ond.eksempel.no" }, body: "{}" });
  assert.equal(r.status, 403);
});
