import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ADRES, test, yazi130 } from './ortak.ts';
import type { Hesap } from './ortak.ts';

// Teslim resmi (4243): bakış için dal kurmadan beş ölçüde resim. Yazar teslimde bir komutla çeker, Arayüz resimden bakar.
// Yalnız ortam değişkeni verilince test doğar; CI'da ve olağan ekran koşusunda hiç test yoktur.
//   TMIV2_RESIM_YOLLAR=/kokpit,/plan TMIV2_RESIM_KLASOR=/mnt/project-files/<kart>/resim \
//     npx playwright test -c ekran-testleri resim.spec.ts --project g1280
// İsteğe bağlı TMIV2_RESIM_HESAP (varsayılan ornek.yonetici): role göre sade ekranı o rolün gözüyle çekmek için.
const yollar = (process.env['TMIV2_RESIM_YOLLAR'] ?? '').split(',').map((y) => y.trim()).filter((y) => y.startsWith('/'));
const klasor = process.env['TMIV2_RESIM_KLASOR']?.trim() ?? '';
const hesap = (process.env['TMIV2_RESIM_HESAP']?.trim() || 'ornek.yonetici') as Hesap;

// Arayüz rol kartındaki ölçüler: 1280x1000, 1280x800, 768, 360 ve 360 %130 yazı.
const OLCULER = [
  { ad: '1280x1000', width: 1280, height: 1000, yazi: false },
  { ad: '1280x800', width: 1280, height: 800, yazi: false },
  { ad: '768', width: 768, height: 1024, yazi: false },
  { ad: '360', width: 360, height: 780, yazi: false },
  { ad: '360-130', width: 360, height: 780, yazi: true },
] as const;

const dosyaAdi = (yol: string): string => yol.replace(/^\/+/, '').replace(/[^a-z0-9-]+/gi, '-').replace(/-+$/, '') || 'kok';

test.use({ hesap });

test.describe('teslim resmi', () => {
  for (const yol of yollar) {
    test(`${yol} beş ölçüde`, async ({ page, ac }, bilgi) => {
      // Ölçüleri test kendisi kurar; tek projede koşması yeter.
      test.skip(klasor === '' || bilgi.project.name !== 'g1280', 'TMIV2_RESIM_KLASOR yok ya da g1280 dışı proje');
      mkdirSync(klasor, { recursive: true });
      for (const o of OLCULER.filter((x) => !x.yazi)) {
        await page.setViewportSize({ width: o.width, height: o.height });
        await ac(yol);
        await page.screenshot({ path: join(klasor, `${o.ad}-${dosyaAdi(yol)}.png`), fullPage: true });
      }
      // %130 yazı ilk çizimden önce gelmeli (yazi130); aynı oturumla yeni sayfada açılır.
      const yazili = await page.context().newPage();
      await yazi130(yazili);
      for (const o of OLCULER.filter((x) => x.yazi)) {
        await yazili.setViewportSize({ width: o.width, height: o.height });
        await yazili.goto(ADRES + yol, { waitUntil: 'domcontentloaded' });
        await yazili.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => { /* uzun yoklama yapan ekran networkidle'a varmaz */ });
        await yazili.screenshot({ path: join(klasor, `${o.ad}-${dosyaAdi(yol)}.png`), fullPage: true });
      }
      await yazili.close();
    });
  }
});
