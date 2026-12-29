import type { EksikListelerCevabi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4935 (SVK-6 a): sevkiyat kontrol listesi. Maddeler uydurmadır (ORN-) ve yalnız yanıtta durur: tanım kuruluşun ortağıdır,
// gerçekten yazılsa aynı anda koşan sevk testlerine liste penceresi açardı.
test.use({ hesap: 'ornek.yonetici' });

test('30 madde ve uzun metin ekranı taşırmaz; kaydet düğmesi görünür kalır', async ({ page, ag, ac }) => {
  const maddeler = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, metin: i === 0 ? `ORN ${'çokuzunboşluksuzmadde'.repeat(5)}` : `ORN madde ${String(i + 1)}` }));
  const cevap: EksikListelerCevabi = { maddeler, eksikler: [{ anahtar: 'durak:1', gun: '2026-12-23', yer: 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması, ORN Merkez Depo', irsaliyeler: ['ORN-IRS-1'], isIdleri: [1], kalemIdleri: [], goturenler: [], durum: 'listesiz', eksik: 0, kayit: null }] };
  await page.route('**/api/sevkiyat/kontrol-listesi/eksikler', (r) => r.fulfill({ json: cevap }));
  await page.route('**/api/sevkiyat/kontrol-maddeleri*', (r) => r.fulfill({ json: { maddeler } }));
  await ac('/sevkiyat/tum-isler?kontrol=eksik');
  await page.getByRole('button', { name: /^Listeyi tamamla/ }).click();
  await expect(page.getByRole('checkbox', { name: 'ORN madde 30' })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Eksik listeyi kaydet' })).toBeInViewport();
  // Pencere yatay taşmayı kendi içinde kaydırır; belge ölçüsü görmez.
  expect(await page.locator('.tc-pencere-govde').last().evaluate((g) => [g, ...g.querySelectorAll('.tc-sevkiyat-kl li, .tc-sevkiyat-kl label')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.tagName))).toEqual([]);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await ac('/sevkiyat/kontrol-listesi');
  await expect(page.getByRole('textbox', { name: /^Madde 30/ })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Madde ekle' })).toBeDisabled();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
