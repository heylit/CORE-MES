import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 5266: Satın alma merkezi içerik alanını tam kaplar ve kendi içinde kayar; sayfa ayrıca kaymaz. Açılış cevabı sentetiktir (ORN-).
test.use({ hesap: 'ornek.satinalma' });

test('Siparişler tek yerden kayar: listede ve sipariş sayfasında dış sayfa kaymaz, merkez alanı tam kaplar', async ({ page, ac, ag }, bilgi) => {
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilisCevabi.parse({
    kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: TALEPLER, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
  }) }));
  await page.route('**/api/satin-alma-talepleri/*/siparis-takibi', (r) => r.fulfill({ json: { siparisler: [] } }));
  const olc = () => page.locator('main.tc-kabuk-icerik').evaluate((ana) => {
    const kok = ana.querySelector('.sa-kok')!, a = ana.getBoundingClientRect(), k = kok.getBoundingClientRect();
    return { sayfaKayar: ana.scrollHeight - ana.clientHeight, ust: Math.round(k.top - a.top), alt: Math.round(k.bottom - a.bottom), icKayar: kok.scrollHeight - kok.clientHeight };
  });
  await ac('/satin-alma/siparisler');
  const satir = page.locator('tbody tr', { hasText: 'SP-ORN-0105' }).first();
  await expect(satir).toBeVisible({ timeout: 15_000 });
  await expect.poll(olc).toMatchObject({ sayfaKayar: 0, ust: 0, alt: 0 });
  if (bilgi.project.name === 'g360') expect((await olc()).icKayar, 'liste ekrandan uzun olmalı, yoksa kaydırma ölçülmez').toBeGreaterThan(100);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5266-${bilgi.project.name}.png` });
  await satir.click();
  await expect(page.locator('[data-sp-sayfa]')).toBeVisible({ timeout: 15_000 });
  await expect.poll(olc).toMatchObject({ sayfaKayar: 0, ust: 0, alt: 0 });
  expect(ag.hatalar).toEqual([]);
});
