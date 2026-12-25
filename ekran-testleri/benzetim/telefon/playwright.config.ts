import { join } from 'node:path';
import tiklama from '../tiklama/playwright.config.ts';
import { CALISMA_KLASORU } from '../../yollar.ts';

// Telefon ve tablet turu: npx playwright test -c ekran-testleri/benzetim/telefon [--grep kısa|uzun]. Hazırlığı tıklayan operatörünkidir (BENIOKU.md).
export default {
  ...tiklama,
  outputDir: join(CALISMA_KLASORU, 'telefon-sonuc'),
  projects: [
    { name: 'oturum', testMatch: 'oturum.kurulum.ts' },
    { name: 'sinav', testMatch: 'benzetim/telefon/sinav.telefon.ts' },
    { name: 'telefon', testMatch: 'benzetim/telefon/kosu.telefon.ts', dependencies: ['oturum', 'sinav'] },
  ],
};
