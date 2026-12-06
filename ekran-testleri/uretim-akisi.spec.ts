import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4218 dilim 1 + 4219 D4: Üretim emirleri > Üretim akışı. Uç sahte cevapla denenir (sıralama ve süzme sunucu testinde);
// ekran kuralları: reddedilen satır "Reddedildi · sahip <sistem>" etiketini taşır, "Yalnız sorunlu" sunucuya sorunlu=1 gönderir,
// sorunlu aşama çipi sorunlu sayısını gösterir, satır seçilince yan pencere açılır, sayfa taşmaz.
test.use({ hesap: 'ornek.yonetici' });

const sayfaTasmaz = async (page: Page): Promise<void> => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
};
const BOS = { emir: null, parca: null, adim: null, makine: null, istasyon: null, ureten: null, baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null, sahip: null, neden: null };
const SATIRLAR = [
  { ...BOS, id: 'r1', zaman: '2026-12-05T08:10:00Z', asama: 'uretim', islem: 'SmartES kaydı', kaynak: 'smartes', sonuc: 'reddedildi', sahip: 'smartes',
    emir: { id: 7, no: 'ORN-UE-7' }, neden: 'ORN bu emir SmartES üretimidir', makine: { id: 1, ad: 'ORN-TZG-1' } },
  { ...BOS, id: 'k2', zaman: '2026-12-05T07:40:00Z', asama: 'uretim', islem: 'Çalışma', sonuc: 'yazildi', emir: { id: 7, no: 'ORN-UE-7' },
    parca: { no: 'ORN-PRC-1', ad: 'ORN Flanş' }, adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, ureten: { id: 2, ad: 'ORN Operatör' },
    baslangic: '2026-12-05T06:40:00Z', bitis: '2026-12-05T07:40:00Z', sureDk: 60, saglam: 12, hurda: 1 },
  { ...BOS, id: 'r3', zaman: '2026-12-05T07:00:00Z', asama: 'kapanis', islem: 'Emri kapatma', kaynak: 'elle', sonuc: 'reddedildi', neden: 'ORN kayıt bulunamadı' },
];
const say = (toplam: number, sorunlu: number) => ({ toplam, sorunlu });
const cevap = (satirlar: typeof SATIRLAR) => ({
  satirlar, sayfa: 1, sayfaBoyu: 50, toplam: satirlar.length, kesildi: false,
  asamalar: { emir: say(0, 0), hazirlik: say(0, 0), gonderim: say(0, 0), malzeme: say(0, 0), uretim: say(2, 1), kalite: say(0, 0), fason: say(0, 0), stok: say(0, 0), kapanis: say(1, 1) },
});

test('Üretim akışı: ret etiketi sahibi gösterir, yalnız sorunlu sunucuya gider, satır yan pencerede açılır; sayfa taşmaz', async ({ page, ac }) => {
  const istekler: URLSearchParams[] = [];
  await page.route('**/api/akis/uretim-akisi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    istekler.push(q);
    return r.fulfill({ json: cevap(q.get('sorunlu') === '1' ? SATIRLAR.filter((s) => s.sonuc === 'reddedildi') : SATIRLAR) });
  });
  await ac('/uretim-emirleri?gorunum=akis');

  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByText('Reddedildi · sahip SmartES')).toBeVisible();
  await expect(tablo.getByText('Reddedildi', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Üretim 2, 1 sorunlu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kapanış 1, 1 sorunlu' })).toBeVisible();
  // Sonuç kaydırmadan görünür (1280'de tablo, dar ekranda kartın rozeti).
  const rozet = tablo.getByText('Reddedildi · sahip SmartES');
  const kap = await page.locator('.tc-tablo-kap').first().boundingBox();
  const kutu = await rozet.boundingBox();
  expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'sonuç görünür alanda').toBeLessThanOrEqual((kap?.x ?? 0) + (kap?.width ?? 0));
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi.png'), fullPage: true });

  await page.getByLabel('Yalnız sorunlu (2)').check();
  await expect.poll(() => istekler.at(-1)?.get('sorunlu')).toBe('1');
  await expect(tablo.getByText('Çalışma')).toHaveCount(0);

  await tablo.getByText('Reddedildi · sahip SmartES').click();
  const yan = page.getByRole('dialog', { name: /SmartES kaydı · ORN-UE-7/ });
  await expect(yan).toBeVisible();
  await expect(yan.getByText('ORN bu emir SmartES üretimidir')).toBeVisible();
  await expect(yan.getByRole('link', { name: 'Emri aç' })).toHaveAttribute('href', '/uretim-emirleri/7');
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-yan.png'), fullPage: true });

  // Büyük yazıda (360 px'te %130) sahip bilgisi kırpılmaz ve sorunlu aşama çipi ekranda kalır (telefonda çipler sarar).
  await page.getByRole('button', { name: 'Kapat' }).click();
  await page.getByLabel('Yalnız sorunlu (2)').uncheck();
  // 277 px = 360 px'te %130 yazı (dar-tasma.spec.ts ile aynı ölçü).
  const ilk = page.viewportSize()!;
  if (ilk.width === 360) await page.setViewportSize({ width: 277, height: ilk.height });
  for (const metin of ['Reddedildi · sahip SmartES', 'Reddedildi']) {
    const r = tablo.getByText(metin, { exact: true });
    expect(await r.evaluate((e) => {
      const kap = e.closest('td') ?? e.parentElement!;
      return Math.max(e.scrollWidth - e.clientWidth, e.getBoundingClientRect().right - kap.getBoundingClientRect().right);
    }), `${metin} kırpılmaz`).toBeLessThanOrEqual(0);
  }
  const genislik = page.viewportSize()!.width;
  const cip = await page.getByRole('button', { name: 'Kapanış 1, 1 sorunlu' }).boundingBox();
  expect((cip?.x ?? 0) + (cip?.width ?? 0), 'sorunlu çip ekranda').toBeLessThanOrEqual(genislik);
  await sayfaTasmaz(page);
});

// 4248 E2: aynı tablonun iki görünümü. "Emre göre" emir > operasyon başlıklarıyla gruplar; emirde Biten = son operasyonun sağlamı,
// reddedilen satırın adedi toplanmaz; seçim sayfa yenilenince kalır; sayfa taşmaz.
test('Üretim akışı: Saat sırası / Emre göre, grup toplamları, seçim kalır', async ({ page, ac }) => {
  const satirlar = [
    ...SATIRLAR,
    { ...BOS, id: 'k4', zaman: '2026-12-05T06:30:00Z', asama: 'uretim', islem: 'Çalışma', sonuc: 'yazildi', emir: { id: 7, no: 'ORN-UE-7' },
      parca: { no: 'ORN-PRC-1', ad: 'ORN Flanş' }, adim: { id: 2, opNo: 10, ad: 'ORN Kesim' }, saglam: 15, hurda: 2 },
    { ...BOS, id: 'r5', zaman: '2026-12-05T06:20:00Z', asama: 'uretim', islem: 'Sağlam sayım', sonuc: 'reddedildi', emir: { id: 7, no: 'ORN-UE-7' },
      adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, saglam: 9, hurda: 4 },
  ];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(satirlar as typeof SATIRLAR) }));
  await ac('/uretim-emirleri?gorunum=akis');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  const saat = page.getByRole('button', { name: 'Saat sırası' });
  const emre = page.getByRole('button', { name: 'Emre göre' });
  await expect(saat).toHaveAttribute('aria-pressed', 'true');
  await expect(tablo.getByText('Biten 12 · Hurda 3')).toHaveCount(0);

  await emre.click();
  await expect(emre).toHaveAttribute('aria-pressed', 'true');
  await expect(tablo.getByText('Biten 12 · Hurda 3')).toBeVisible();
  await expect(tablo.getByText('Sağlam 12 · Hurda 1')).toBeVisible();
  await expect(tablo.getByText('Sağlam 15 · Hurda 2')).toBeVisible();
  // Kayıt sayısı kendi rozetinde (reddedilen dahil), toplamın devamı değil; toplamların listelenenden olduğu yazılır.
  await expect(tablo.getByText('4 kayıt', { exact: true })).toBeVisible();
  await expect(page.getByText('Toplamlar listelenen kayıtlardan; süzgeç ve sayfa değişince değişir.')).toBeVisible();
  // Emirsiz kayıt da kaybolmaz, sonda kendi başlığıyla durur.
  await expect(tablo.getByText('Emirsiz', { exact: true })).toBeVisible();
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-emre-gore.png'), fullPage: true });

  await page.reload();
  await expect(page.getByRole('button', { name: 'Emre göre' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Saat sırası' }).click();
  await expect(tablo.getByText('Biten 12 · Hurda 3')).toHaveCount(0);
  await sayfaTasmaz(page);
});
