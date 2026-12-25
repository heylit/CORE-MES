import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4886 D2b: forma fotoğraf ekleme gerçek tarayıcıda. Resim tarayıcıda küçültülür, parça parça gider, sonra forma bağlanır.
// Uçlar sahte cevapla gelir: ekran testi veriyi değiştirmez.
test.use({ hesap: 'ornek.operator1' });

interface Ek { ozet: string; ad: string; boyut: number; tur: string; ekleyen: { id: number; ad: string }; zaman: string }
const kayit = (ekler: Ek[]) => ({
  id: 9061, no: 'FK-2026-9061', durum: 'taslak', cevaplar: {}, olcumSonuclari: {}, ekler: ekler.length > 0 ? { foto: ekler } : {}, ekGecmisi: [],
  sablon: {
    sablonId: 906, surumId: 78, kod: 'ORN-FR-031', ad: 'ORN-Hasar formu', kategori: 'Kalite', yon: 'dikey', revNo: '00', revTarihi: '2026-12-24',
    icerik: { ogeler: [
      { anahtar: 'not', baslik: 'Açıklama', ipucu: null, tur: 'alan', tip: 'cok-satir', zorunlu: false, birim: null, secenekler: [] },
      { anahtar: 'foto', baslik: 'Hasar fotoğrafı', ipucu: null, tur: 'ek', enCok: 2, zorunlu: true },
    ] },
  },
  hazirlayan: { id: 1, ad: 'ORN-Operatör' }, olusturma: '2026-12-24T09:15:00+03:00', guncelleme: null, onaylayan: null, onayZamani: null, yazabilir: true,
  onaylayabilir: false, geriGonderme: null, baglam: null, surum: 1,
});

async function sahteUclar(page: Page): Promise<{ yuklenen: string[] }> {
  const ekler: Ek[] = [];
  const durum = { yuklenen: [] as string[] };
  await page.route('**/api/formlar/kayitlar/9061', (r) => r.fulfill({ json: kayit(ekler) }));
  await page.route('**/api/dosyalar/eksikler', (r) => r.fulfill({ json: { eksikler: (r.request().postDataJSON() as { ozetler: string[] }).ozetler } }));
  await page.route('**/api/dosyalar/*/parca', (r) => { durum.yuklenen.push((r.request().postDataJSON() as { veri: string }).veri); return r.fulfill({ json: { tamam: true } }); });
  await page.route('**/api/formlar/kayitlar/9061/ek-ekle', (r) => {
    const g = r.request().postDataJSON() as { ozet: string; ad: string };
    ekler.push({ ozet: g.ozet, ad: g.ad, boyut: 1000, tur: 'png', ekleyen: { id: 1, ad: 'ORN-Operatör' }, zaman: '2026-12-24T09:20:00+03:00' });
    return r.fulfill({ json: { ekler: { foto: ekler }, ekGecmisi: [] } });
  });
  await page.route('**/api/formlar/kayitlar/9061/ekler/foto/*/dosya', (r) => r.fulfill({ contentType: 'image/png', body: Buffer.from(durum.yuklenen[0] ?? '', 'base64') }));
  return durum;
}

// Tarayıcının çizdiği gerçek bir PNG; testte dosya tutulmaz.
const resim = async (page: Page, w: number, h: number) => Buffer.from(await page.evaluate(([en, boy]) => {
  const t = document.createElement('canvas');
  t.width = en ?? 1;
  t.height = boy ?? 1;
  t.getContext('2d')?.fillRect(0, 0, 40, 40);
  return t.toDataURL('image/png').split(',')[1] ?? '';
}, [w, h]), 'base64');

test('fotoğraf eklenir, açılır, yazılan cevap kalır; bozuk resim nedeniyle yazar; sayfa taşmaz', async ({ page, ac }) => {
  const { yuklenen } = await sahteUclar(page);
  await ac('/formlar/kayitlar/9061');
  await page.getByRole('textbox', { name: /^Açıklama/ }).fill('ORN-Kenar ezik');
  const sec = page.getByLabel('Hasar fotoğrafı: dosya seç');
  const uzunAd = `ORN-${'uzun-dosya-adi-'.repeat(6)}.png`;
  await sec.setInputFiles({ name: uzunAd, mimeType: 'image/png', buffer: await resim(page, 5000, 1000) });
  const satir = page.getByRole('button', { name: new RegExp(`^${uzunAd} `) });
  await expect(satir).toBeVisible();
  // Uzun kenar 4000'e iner: PNG başlığındaki en ve boy (16-24. bayt).
  const png = Buffer.from(yuklenen[0] ?? '', 'base64');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([4000, 800]);
  await expect(page.getByRole('textbox', { name: /^Açıklama/ })).toHaveValue('ORN-Kenar ezik');
  await satir.click();
  const pencere = page.getByRole('dialog');
  await expect.poll(() => pencere.getByRole('img', { name: uzunAd }).evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(4000);
  await page.keyboard.press('Escape');
  await expect(pencere).toHaveCount(0);

  await sec.setInputFiles({ name: 'ORN-bozuk.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('ORN') });
  await expect(page.getByRole('alert')).toHaveText('Eklenmedi. Resim açılamadı; dosya bozuk olabilir.');
  const gonder = page.getByRole('button', { name: 'Onaya gönder' });
  await expect(gonder).toBeDisabled();
  // Nedeni düğmeyle birlikte ekrandadır (geniş ekranda çubuk sabit değildir).
  if ((page.viewportSize()?.width ?? 0) >= 768) await gonder.scrollIntoViewIfNeeded();
  await expect(page.getByText('Eklenmeyen dosya var: yeniden deneyin ya da vazgeçin.')).toBeInViewport({ ratio: 1 });
  const [not, dugme] = await Promise.all([page.getByText('Eklenmeyen dosya var').boundingBox(), gonder.boundingBox()]);
  expect(Math.abs((not?.y ?? 0) - (dugme?.y ?? 0))).toBeLessThan(90);
  await page.getByRole('button', { name: 'ORN-bozuk.jpg: vazgeç' }).click();
  await expect(page.getByRole('button', { name: 'Onaya gönder' })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
});

test('PDF indir fotoğrafı kâğıda basar, kaydedilmemiş cevabı söyler', async ({ page, ac }) => {
  await sahteUclar(page);
  await ac('/formlar/kayitlar/9061');
  const indir = async () => {
    const bekle = page.waitForEvent('download');
    await page.getByRole('button', { name: 'PDF indir' }).click();
    const parcalar: Buffer[] = [];
    for await (const p of await (await bekle).createReadStream()) parcalar.push(p as Buffer);
    return Buffer.concat(parcalar).toString('latin1');
  };
  expect(await indir()).not.toContain('/Subtype /Image');
  const uyari = page.getByText('PDF son kaydedilen hâliyle indi; kaydedilmemiş cevaplar içinde yok.');
  await expect(uyari).toHaveCount(0);
  await page.getByRole('textbox', { name: /^Açıklama/ }).fill('ORN-Kenar ezik');
  await indir();
  await expect(uyari).toBeVisible();
  await page.getByLabel('Hasar fotoğrafı: dosya seç').setInputFiles({ name: 'ORN-foto.png', mimeType: 'image/png', buffer: await resim(page, 300, 200) });
  await expect(page.getByRole('button', { name: /^ORN-foto\.png / })).toBeVisible();
  expect(await indir()).toContain('/Subtype /Image');
});

test.describe('dokunmatik', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('telefonda "Fotoğraf çek" kamerayı açar', async ({ page, ac }) => {
    await sahteUclar(page);
    await ac('/formlar/kayitlar/9061');
    const bekle = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Fotoğraf çek' }).click();
    await expect((await bekle).element().getAttribute('capture')).resolves.toBe('environment');
  });
});
