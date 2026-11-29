// Skjold Cloud: koble en server med kode (start → /koble → poll), oppdatering og fjerning med serverens nøkkel.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { lagMiniflare, api, B } from "./hjelp.mjs";

let mf;
before(() => { mf = lagMiniflare(); });
after(async () => { await mf.dispose(); });
const send = (sti, { metode = "POST", kropp, bruker, cookie, headers = {} } = {}) => mf.dispatchFetch(B + sti, { method: metode, redirect: "manual",
  headers: { ...(bruker ? { "x-skjold-user": bruker } : {}), ...(cookie ? { cookie } : {}), ...(kropp && typeof kropp !== "string" ? { "content-type": "application/json" } : {}), ...headers },
  body: kropp === undefined ? undefined : typeof kropp === "string" ? kropp : JSON.stringify(kropp) });
const vent = (ms) => new Promise((r) => setTimeout(r, ms));

test("koble Skjold Media: kode, godkjenning, poll én gang, oppdatering og fjerning", async () => {
  assert.equal((await send("/api/cloud/pair/start", { kropp: { kind: "Ugyldig kind!" } })).status, 400);
  const start = await (await send("/api/cloud/pair/start", { kropp: { kind: "skjold-media", name: "Media hjemme", version: "1.2.0",
    urls: { remote: "https://media.eksempel.no", local: ["http://192.168.1.20:7979"] },
    redirect_uris: ["https://media.eksempel.no/api/auth/skjold/callback", "http://192.168.1.20:7979/api/auth/skjold/callback"] } })).json();
  assert.match(start.user_code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(start.verification_uri_complete, B + "/koble?kode=" + start.user_code);
  const poll = () => send("/api/cloud/pair/poll", { kropp: { device_code: start.device_code } });
  assert.equal((await poll()).status, 428);
  assert.equal((await poll()).status, 429);   // for tett
  // godkjenningssiden
  const s = await send("/koble?kode=" + start.user_code.toLowerCase().replace("-", ""), { metode: "GET", bruker: "per@test.no" });
  assert.equal(s.status, 200);
  const side = await s.text();
  assert.match(side, /Media hjemme/); assert.match(side, /media\.eksempel\.no/);
  const cookie = (s.headers.get("set-cookie") || "").split(";")[0];
  const felt = Object.fromEntries([...side.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const ja = await send("/koble", { bruker: "per@test.no", cookie, headers: { "content-type": "application/x-www-form-urlencoded", origin: B }, kropp: new URLSearchParams({ ...felt, svar: "ja" }).toString() });
  assert.equal(ja.status, 200); assert.match(await ja.text(), /er koblet til/);
  await vent(3100);
  const r = await poll();
  assert.equal(r.status, 200);
  const svar = await r.json();
  assert.match(svar.server_id, /^srv_/); assert.match(svar.server_secret, /^sks_/);
  assert.equal(svar.oidc.issuer, B); assert.match(svar.oidc.client_id, /^skjold_/); assert.match(svar.oidc.client_secret, /^skh_/);
  assert.equal(svar.account.email, "per@test.no");
  assert.equal((await poll()).status, 400);   // svaret gis bare én gang
  // flisen i Skjold Cloud og appen under Tilkoblede apper (allerede godkjent)
  const t = (await api(mf, "GET", "/api/hjem/konto/tjenester", "per@test.no")).data.tjenester;
  assert.equal(t.length, 1); assert.equal(t[0].id, svar.server_id); assert.equal(t[0].type, "medier"); assert.equal(t[0].url, "https://media.eksempel.no");
  const apper = (await api(mf, "GET", "/api/hjem/konto/apper", "per@test.no")).data;
  assert.equal(apper.klienter[0].id, svar.oidc.client_id); assert.equal(apper.samtykker.length, 1);
  // oppdatering med serverens nøkkel
  const auth = { authorization: "Basic " + Buffer.from(svar.server_id + ":" + svar.server_secret).toString("base64") };
  assert.equal((await send("/api/cloud/servers/" + svar.server_id, { metode: "PUT", kropp: { name: "X" }, headers: { authorization: "Basic " + Buffer.from(svar.server_id + ":feil").toString("base64") } })).status, 401);
  const put = await send("/api/cloud/servers/" + svar.server_id, { metode: "PUT", headers: auth, kropp: { name: "Media på hytta", version: "1.3.0",
    urls: { remote: "https://hytta.eksempel.no", local: [] }, redirect_uris: ["https://hytta.eksempel.no/api/auth/skjold/callback"] } });
  assert.equal(put.status, 200);
  const t2 = (await api(mf, "GET", "/api/hjem/konto/tjenester", "per@test.no")).data.tjenester;
  assert.equal(t2[0].navn, "Media på hytta"); assert.equal(t2[0].url, "https://hytta.eksempel.no");
  assert.deepEqual((await api(mf, "GET", "/api/hjem/konto/apper", "per@test.no")).data.klienter[0].redirects, ["https://hytta.eksempel.no/api/auth/skjold/callback"]);
  // fjerning
  assert.equal((await send("/api/cloud/servers/" + svar.server_id, { metode: "DELETE", headers: auth })).status, 200);
  assert.equal((await api(mf, "GET", "/api/hjem/konto/tjenester", "per@test.no")).data.tjenester.length, 0);
  assert.equal((await api(mf, "GET", "/api/hjem/konto/apper", "per@test.no")).data.klienter.length, 0);
});

test("avvist og ukjent kode", async () => {
  const start = await (await send("/api/cloud/pair/start", { kropp: { kind: "skjold-musikk", name: "Musikk" } })).json();
  const s = await send("/koble?kode=" + start.user_code, { metode: "GET", bruker: "kari@test.no" });
  const side = await s.text(), cookie = (s.headers.get("set-cookie") || "").split(";")[0];
  const felt = Object.fromEntries([...side.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  await send("/koble", { bruker: "kari@test.no", cookie, headers: { "content-type": "application/x-www-form-urlencoded", origin: B }, kropp: new URLSearchParams({ ...felt, svar: "nei" }).toString() });
  const p = await (await send("/api/cloud/pair/poll", { kropp: { device_code: start.device_code } })).json();
  assert.equal(p.error, "access_denied");
  const u = await (await send("/koble?kode=AAAA-BBBB", { metode: "GET", bruker: "kari@test.no" })).text();
  assert.match(u, /ukjent eller utløpt/);
});
