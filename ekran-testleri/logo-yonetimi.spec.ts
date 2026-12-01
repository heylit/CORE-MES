import type { Locator } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Denetim yatay kaydırmadan görünür mü: kutusu sayfa genişliğinde ve taşmayı kesen (overflow) her atasının içinde kalır.
const kaydirmasizGorunur = (l: Locator) => l.evaluate((e) => {
  const r = e.getBoundingClientRect();
  if (r.width === 0 || r.left < 0 || r.right > document.documentElement.clientWidth + 0.5) return false;
  for (let a = e.parentElement; a; a = a.parentElement) {
    const o = getComputedStyle(a).overflowX;
    if (o === 'visible') continue;
    const k = a.getBoundingClientRect();
    if (r.left < k.left - 0.5 || r.right > k.right + 0.5) return false;
  }
  return true;
});

// 4091 a: Logo sayfasında akışlar tek tabloda; hatalı akış yönüne bakılmaksızın en üstte "Hatalı" grubunda, aç/kapa ve "Şimdi oku"
// satırda; her genişlikte (360, 768, 1280) sayfa yatay taşmaz. Yönetim cevabı yönlendirilir (örnek veride Logo yoktur); veriler uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const zaman = new Date().toISOString();
const akis = (ek: Record<string, unknown>) => ({
  ne: 'ORN belge', acik: true, siklikAyari: null, siklik: null, siklikSecenekleri: [], simdiOkunabilir: false, okunuyor: false,
  sonrakiTur: null, son: null, bekleyen: null, ...ek,
});

test('Logo sayfası: hatalı akış üstte, aç/kapa ve Şimdi oku satırda, taşma yok', async ({ page, ag, ac }) => {
  await page.route('**/api/logo/yonetim', (r) => r.fulfill({ json: {
    baglanti: { anaAyar: 'logo.baglanti', acik: true, tanimli: true, karsiUc: 'Logo yardımcısı (127.0.0.1)', sonTest: { zaman, sonuc: 'tamam', ileti: null } },
    akislar: [
      akis({
        anahtar: 'mal-kabul', ad: 'Mal kabul', yon: 'okuma', acikAyari: 'logo.mal-kabul-okumasi', siklikAyari: 'logo.mal-kabul-sikligi', siklik: '15dk',
        siklikSecenekleri: ['elle', '5dk', '15dk'], simdiOkunabilir: true, son: { zaman, sonuc: 'tamam', ileti: null },
      }),
      akis({
        anahtar: 'irsaliye', ad: 'İrsaliyeler', yon: 'okuma', acikAyari: 'logo.irsaliye-okumasi', siklikAyari: 'logo.irsaliye-sikligi', siklik: '15dk',
        siklikSecenekleri: ['elle', '15dk'], simdiOkunabilir: true, son: { zaman, sonuc: 'hata', ileti: 'ORN yardımcı yanıt vermedi' },
      }),
      akis({ anahtar: 'satin-alma', ad: 'Satın alma talebi ve siparişi', yon: 'yazma', acikAyari: 'logo.satin-alma-gonderimi', bekleyen: 3 }),
      akis({ anahtar: 'belge-aramasi', ad: 'Belge arama', yon: 'istek', acikAyari: 'logo.belge-aramasi', acik: false }),
    ],
    gunluk: [],
    bugunHata: 1,
  } }));
  await page.route('**/api/logo/yonetim/gunluk*', (r) => r.fulfill({ json: { satirlar: [], dahaVar: false } }));
  await ac('/logo');
  const tablo = page.getByRole('table', { name: 'Akışlar' });
  await expect(tablo).toBeVisible();
  const metinler = await tablo.getByRole('row').allTextContents();
  const hatali = metinler.findIndex((m) => m.includes('İrsaliyeler'));
  const malKabul = metinler.findIndex((m) => m.includes('Mal kabul'));
  expect(hatali, 'hatalı akış yönündeki öteki akışlardan önce').toBeGreaterThanOrEqual(0);
  expect(hatali).toBeLessThan(malKabul);
  const satir = tablo.getByRole('row').filter({ hasText: 'İrsaliyeler' });
  await expect(satir.getByRole('switch', { name: 'İrsaliyeler açık' })).toBeVisible();
  await expect(satir.getByRole('button', { name: 'Şimdi oku: İrsaliyeler' })).toBeVisible();
  // Arayüz bakışı 4091: aç/kapa ve "Şimdi oku" her genişlikte yatay kaydırmadan görünür.
  expect(await kaydirmasizGorunur(satir.getByRole('switch', { name: 'İrsaliyeler açık' })), 'anahtar kaydırmadan görünür').toBe(true);
  expect(await kaydirmasizGorunur(satir.getByRole('button', { name: 'Şimdi oku: İrsaliyeler' })), 'Şimdi oku kaydırmadan görünür').toBe(true);
  await expect(page.getByRole('region', { name: 'İrsaliyeler ayrıntısı' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('logo-yonetimi.png'), fullPage: true });
  await page.getByRole('button', { name: 'Tek kayıt oku' }).click();
  await expect(page.getByRole('heading', { name: 'Tek kayıt oku' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
