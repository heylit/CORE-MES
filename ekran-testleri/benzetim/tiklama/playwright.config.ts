import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { GOC_KIMLIGI, ortamiYukle } from '../../../araclar/ortam.ts';
import { kosuEngeli } from '../ayar.ts';
import temel from '../../playwright.config.ts';
import { CALISMA_KLASORU } from '../../yollar.ts';
import { ADRES } from './istemci.ts';

const DEPO_KOKU = fileURLToPath(new URL('../../../', import.meta.url));
ortamiYukle(DEPO_KOKU, process.env, undefined, GOC_KIMLIGI);
kosuEngeli(process.env);

// Tıklayan operatörün kısa turu: npx playwright test -c ekran-testleri/benzetim/tiklama. Hazırlığı robotunkiyle aynıdır (BENIOKU.md).
export default defineConfig({
  ...temel,
  testDir: '../..',
  outputDir: join(CALISMA_KLASORU, 'tiklama-sonuc'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // Telefon turu bu ayarı kendi klasöründen devralır; göreli yol orada aranırdı.
  reporter: [['list'], [fileURLToPath(new URL('./gosterim-raporcusu.ts', import.meta.url))]],
  use: { ...temel.use, baseURL: ADRES, trace: 'off', screenshot: 'off' },
  webServer: { ...temel.webServer, url: `${ADRES}/api/oturum`, cwd: DEPO_KOKU } as NonNullable<typeof temel.webServer>,
  projects: [
    { name: 'oturum', testMatch: 'oturum.kurulum.ts' },
    { name: 'tiklama', testMatch: 'benzetim/tiklama*/kosu.*.ts', dependencies: ['oturum'] },
  ],
});
