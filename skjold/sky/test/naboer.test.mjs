// Skjold Cloud: naboer og tjenestetoken – serverne på samme konto finner og stoler på hverandre uten nøkler.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify as cVerify } from "node:crypto";
import { lagMiniflare, api, B } from "./hjelp.mjs";

let mf;
before(() => { mf = lagMiniflare(); });
after(async () => { await mf.dispose(); });

const kobl = async (epost, kropp) => {
  const { nokkel } = (await api(mf, "POST", "/api/hjem/konto/autokobling", epost, { navn: "Test" })).data;
  const r = await mf.dispatchFetch(B + "/api/cloud/pair/auto", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + nokkel },
    body: JSON.stringify({ version: "1.0", redirect_uris: [], remote: { enabled: false }, ...kropp }) });
  assert.equal(r.status, 200);
  return r.json();
};
const kall = async (srv, metode, sti, kropp, hemmelighet = srv.server_secret) => {
  const r = await mf.dispatchFetch(B + "/api/cloud/servers/" + srv.server_id + sti, { method: metode,
    headers: { authorization: "Basic " + Buffer.from(srv.server_id + ":" + hemmelighet).toString("base64"), ...(kropp ? { "content-type": "application/json" } : {}) },
    body: kropp ? JSON.stringify(kropp) : undefined });
  return { status: r.status, data: await r.json() };
};
const del = (tok) => tok.split(".").map((x, i) => (i < 2 ? JSON.parse(Buffer.from(x, "base64url").toString()) : x));

let backup, musikk, drive, fremmed;
before(async () => {
  backup = await kobl("ola@test.no", { kind: "skjold-backup", name: "Backup hytta", urls: { remote: "", local: ["http://192.168.1.30:8090", "http://100.64.0.20:8090"] } });
  musikk = await kobl("ola@test.no", { kind: "skjold-musikk", name: "Musikk", urls: { remote: "https://musikk.eksempel.no", local: ["http://192.168.1.20:4747"] } });
  drive = await kobl("ola@test.no", { kind: "skjold-drive", name: "Drive", urls: { remote: "", local: ["http://192.168.1.20:8484"] } });
  fremmed = await kobl("kari@test.no", { kind: "skjold-musikk", name: "Karis musikk", urls: { remote: "", local: ["http://192.168.1.40:4747"] } });
});

test("naboer: bare de andre serverne på samme konto, uten hemmeligheter", async () => {
  const r = await kall(backup, "GET", "/naboer");
  assert.equal(r.status, 200);
  const ids = r.data.servers.map((x) => x.server_id).sort();
  assert.deepEqual(ids, [musikk.server_id, drive.server_id].sort());
  const m = r.data.servers.find((x) => x.kind === "skjold-musikk");
  assert.equal(m.navn, "Musikk"); assert.equal(m.produkt, "Skjold Musikk");
  assert.equal(m.urls.remote, "https://musikk.eksempel.no"); assert.deepEqual(m.urls.local, ["http://192.168.1.20:4747"]);
  assert.match(m.sist_sett, /^\d{4}-\d\d-\d\dT/);
  assert.doesNotMatch(JSON.stringify(r.data), /sks_|hemmelighet|kari@|ola@/);
  // Tailscale-adressene skilles ut
  const fraMusikk = await kall(musikk, "GET", "/naboer?kind=skjold-backup");
  assert.equal(fraMusikk.data.servers.length, 1);
  assert.deepEqual(fraMusikk.data.servers[0].urls, { remote: "", local: ["http://192.168.1.30:8090"], tailscale: ["http://100.64.0.20:8090"] });
});

test("naboer: feil nøkkel og en annen servers id avvises", async () => {
  assert.equal((await kall(backup, "GET", "/naboer", undefined, "sks_feil")).status, 401);
  const r = await mf.dispatchFetch(B + "/api/cloud/servers/" + musikk.server_id + "/naboer", { headers: { authorization: "Basic " + Buffer.from(backup.server_id + ":" + backup.server_secret).toString("base64") } });
  assert.equal(r.status, 401);
  assert.equal((await mf.dispatchFetch(B + "/api/cloud/servers/" + backup.server_id + "/naboer")).status, 401);
});

test("tjenestetoken: samme konto gir et signert token som kan sjekkes mot JWKS", async () => {
  const r = await kall(backup, "POST", "/tjenestetoken", { til: musikk.server_id, scope: "backup.les" });
  assert.equal(r.status, 200);
  assert.equal(r.data.expires_in, 300); assert.equal(r.data.aud, "skjold-server:" + musikk.server_id);
  assert.equal(r.data.til.urls.remote, "https://musikk.eksempel.no");
  const [h, c, sig] = del(r.data.token);
  assert.equal(h.alg, "ES256");
  assert.equal(c.iss, B); assert.equal(c.typ, "skjold-tjeneste");
  assert.equal(c.aud, "skjold-server:" + musikk.server_id); assert.equal(c.sub, "skjold-server:" + backup.server_id);
  assert.equal(c.kind_fra, "skjold-backup"); assert.equal(c.scope, "backup.les");
  assert.equal(c.konto, backup.account.sub); assert.doesNotMatch(JSON.stringify(c), /@/);
  assert.equal(c.exp - c.iat, 300);
  const jwks = await (await mf.dispatchFetch(B + "/.well-known/jwks.json")).json();
  const jwk = jwks.keys.find((k) => k.kid === h.kid);
  const [a, bb] = r.data.token.split(".");
  assert.ok(cVerify("sha256", Buffer.from(a + "." + bb), { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")));
  // Kan ikke brukes som OIDC-access_token
  const ui = await mf.dispatchFetch(B + "/oauth/userinfo", { headers: { authorization: "Bearer " + r.data.token } });
  assert.equal(ui.status, 401);
});

test("tjenestetoken: en server på en annen konto finnes ikke", async () => {
  const r = await kall(backup, "POST", "/tjenestetoken", { til: fremmed.server_id, scope: "backup.les" });
  assert.equal(r.status, 404);
  assert.equal(r.data.error, "unknown_server");
  assert.equal((await kall(backup, "POST", "/tjenestetoken", { til: "srv_finnesikke", scope: "backup.les" })).status, 404);
  assert.equal((await kall(backup, "POST", "/tjenestetoken", { til: backup.server_id, scope: "backup.les" })).status, 404);
});

test("tjenestetoken: feil scope for typen avvises", async () => {
  const ukjent = await kall(backup, "POST", "/tjenestetoken", { til: musikk.server_id, scope: "alt" });
  assert.equal(ukjent.status, 400); assert.equal(ukjent.data.error, "invalid_scope");
  // Backup kan ikke lage snarveier i Drive, og Drive kan ikke lese fra Musikk
  assert.equal((await kall(backup, "POST", "/tjenestetoken", { til: drive.server_id, scope: "drive.snarvei" })).status, 403);
  assert.equal((await kall(drive, "POST", "/tjenestetoken", { til: musikk.server_id, scope: "backup.les" })).status, 403);
  assert.equal((await kall(backup, "POST", "/tjenestetoken", { til: musikk.server_id, scope: "musikk.klynge" })).status, 403);
  assert.equal((await kall(backup, "GET", "/tjenestetoken")).status, 405);
});

test("tjenestetoken logges i kontoens aktivitet, én gang per par og time", async () => {
  await kall(backup, "POST", "/tjenestetoken", { til: drive.server_id, scope: "backup.les" });
  await kall(backup, "POST", "/tjenestetoken", { til: drive.server_id, scope: "backup.les" });
  const a = (await api(mf, "GET", "/api/hjem/konto/aktivitet", "ola@test.no")).data;
  const l = (a.hendelser || a).filter((h) => h.type === "cloud_tjenestetoken");
  assert.equal(l.filter((h) => /Drive/.test(h.tekst)).length, 1);
  assert.ok(l.some((h) => h.tekst === "Backup hytta → Musikk (backup.les)"));
});

test("tjenestetoken: grense per time", async () => {
  const s = await kobl("per@test.no", { kind: "skjold-backup", name: "B", urls: { remote: "", local: [] } });
  const t = await kobl("per@test.no", { kind: "skjold-drive", name: "D", urls: { remote: "", local: [] } });
  let siste;
  for (let i = 0; i < 241; i++) siste = await kall(s, "POST", "/tjenestetoken", { til: t.server_id, scope: "backup.les" });
  assert.equal(siste.status, 429);
});
