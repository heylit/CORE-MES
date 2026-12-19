import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADRES, test, yazi130 } from './ortak.ts';
import type { Hesap } from './ortak.ts';
import { tasmaOlc } from './tasma.ts';
import { CALISMA_KLASORU } from './yollar.ts';

// Teslim resmi (4243): bakış için dal kurmadan beş ölçüde resim. Yazar teslimde çeker, Arayüz resimden bakar.
// İstek ortam değişkeniyle değil dosyayla gelir: `.env` varken süreç ortamındaki TMIV2_ değişkeni sunucuyu "Ortam çelişkisi"
// ile durdurur (araclar/ortam.ts). Dosya yoksa test doğmaz; CI'da ve olağan ekran koşusunda hiç test yoktur. Koşu dosyayı siler.
//   echo '{"yollar":["/kokpit"],"klasor":"/mnt/project-files/<kart>/resim"}' > /tmp/tmiv2-ekran/resim.json
//   npx playwright test -c ekran-testleri resim.spec.ts --project g1280
// İsteğe bağlı "hesap" (varsayılan ornek.yonetici): role göre sade ekranı o rolün gözüyle çekmek için.
const ISTEK = join(CALISMA_KLASORU, 'resim.json');
const istek = existsSync(ISTEK) ? JSON.parse(readFileSync(ISTEK, 'utf8')) as { yollar?: unknown; klasor?: unknown; hesap?: unknown } : {};
const yollar = Array.isArray(istek.yollar) ? istek.yollar.filter((y): y is string => typeof y === 'string' && y.startsWith('/')) : [];
const klasor = typeof istek.klasor === 'string' ? istek.klasor : '';
const hesap = (typeof istek.hesap === 'string' ? istek.hesap : 'ornek.yonetici') as Hesap;

// Arayüz rol kartındaki ölçüler: 1280x1000, 1280x800, 768, 360 ve 360 %130 yazı.
const OLCULER = [
  { ad: '1280x1000', width: 1280, height: 1000, yazi: false },
  { ad: '1280x800', width: 1280, height: 800, yazi: false },
  { ad: '768', width: 768, height: 1024, yazi: false },
  { ad: '360', width: 360, height: 780, yazi: false },
  { ad: '360-130', width: 360, height: 780, yazi: true },
] as const;

const dosyaAdi = (yol: string): string => yol.replace(/^\/+/, '').replace(/[^a-z0-9-]+/gi, '-').replace(/-+$/, '') || 'kok';

// 360 ve 360 %130'da taşma ölçüsü resmin yanına "<ölçü>-<ad>.tasma.json" olarak yazılır; teslim-denetle okur (4621 madde 3).
const DAR = new Set<string>(['360', '360-130']);

test.use({ hesap });

test.describe('teslim resmi', () => {
  test.describe.configure({ mode: 'serial' });
  test.afterAll(() => { rmSync(ISTEK, { force: true }); });

  for (const yol of yollar) {
    test(`${yol} beş ölçüde`, async ({ page, ac }, bilgi) => {
      // Ölçüleri test kendisi kurar; tek projede koşması yeter.
      test.skip(klasor === '' || bilgi.project.name !== 'g1280', 'resim.json klasör vermedi ya da g1280 dışı proje');
      test.setTimeout(120_000);
      mkdirSync(klasor, { recursive: true });
      for (const o of OLCULER.filter((x) => !x.yazi)) {
        await page.setViewportSize({ width: o.width, height: o.height });
        await ac(yol);
        await page.screenshot({ path: join(klasor, `${o.ad}-${dosyaAdi(yol)}.png`), fullPage: true });
        if (DAR.has(o.ad)) writeFileSync(join(klasor, `${o.ad}-${dosyaAdi(yol)}.tasma.json`), JSON.stringify(await tasmaOlc(page)));
      }
      // %130 yazı ilk çizimden önce gelmeli (yazi130); aynı oturumla yeni sayfada açılır.
      const yazili = await page.context().newPage();
      await yazi130(yazili);
      for (const o of OLCULER.filter((x) => x.yazi)) {
        await yazili.setViewportSize({ width: o.width, height: o.height });
        await yazili.goto(ADRES + yol, { waitUntil: 'domcontentloaded' });
        await yazili.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => { /* uzun yoklama yapan ekran networkidle'a varmaz */ });
        await yazili.screenshot({ path: join(klasor, `${o.ad}-${dosyaAdi(yol)}.png`), fullPage: true });
        if (DAR.has(o.ad)) writeFileSync(join(klasor, `${o.ad}-${dosyaAdi(yol)}.tasma.json`), JSON.stringify(await tasmaOlc(yazili)));
      }
      await yazili.close();
    });
  }
});
