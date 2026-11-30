import { test } from "node:test";
import assert from "node:assert/strict";
import { lagMiniflare, B } from "./hjelp.mjs";

test("forsiden sender til Skjold Cloud-oversikten, ?app gir Skjold-appen", async () => {
  const mf = lagMiniflare({ serviceBindings: { ASSETS: () => new Response("<html>Skjold-appen</html>", { headers: { "content-type": "text/html" } }) } });
  try {
    const r = await mf.dispatchFetch(B + "/", { redirect: "manual" });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "/konto/?side=cloud");
    const a = await mf.dispatchFetch(B + "/?app", { redirect: "manual" });
    assert.notEqual(a.status, 302);
    await a.text();
  } finally {
    await mf.dispose();
  }
});
