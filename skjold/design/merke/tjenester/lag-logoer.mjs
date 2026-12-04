// Lager logoene til Skjold Drive, Skjold Kontor, Skjold Skriv og Skjold Notat i Skjold-appen og på nettsiden.
// Tegningene ligger i logoer.mjs (samme fil som i skjold-repoet, latex-editor og notat-program).
//   node skjold/design/merke/tjenester/lag-logoer.mjs   (trenger Playwright med Chromium, lokalt eller globalt)
//   skjold/app/public/logo/tjenester/<navn>.png   flisene i Cloud (128 px, runde hjørner)
//   skjold/nettside/assets/img/sw/skjold-<navn>-logo.svg   Skriv og Notat på programvaresiden
// glimt.png er Glimt-merket fra Skjoldlab og lages av glimt/merke/lag-merke.mjs i skjold-repoet (ikon(), 128 px).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ikon, tegner } from './logoer.mjs';

const R = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const t = await tegner();
for (const n of ['drive', 'kontor', 'skriv', 'notat']) {
  const fil = `skjold/app/public/logo/tjenester/${n}.png`;
  await t.png(ikon(n), 128, join(R, fil));
  console.log(fil);
}
await t.lukk();
for (const n of ['skriv', 'notat']) {
  const fil = `skjold/nettside/assets/img/sw/skjold-${n}-logo.svg`;
  writeFileSync(join(R, fil), ikon(n, { str: 200 }) + '\n');
  console.log(fil);
}
