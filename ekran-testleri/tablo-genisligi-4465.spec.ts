import type { Locator, Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-teklifler-4418.veri.ts';

// 4465 (kullanıcı 14.12): tablolar sayfa genişliğiyle büyür. Sayfa alanına px tavanı yoktur (satın almada 1360 px vardı);
// matris tabloları kabını doldurur. Geniş ekranda tablonun sağ kenarı sayfa içeriğinin sağına yakındır; dar ekranda
// kayma yalnız tablo kabındadır, belge yatay taşmaz.
const GENIS = { width: 1920, height: 900 };
// Sayfa iç boşluğu (--b-5) ve kart iç boşluğu payı; tavanlı ya da içerik kadar dar tablo yüzlerce px geride kalır.
const PAY = 56;

const acilis = acilisCevabi.parse({
  kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: TALEPLER, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
});

async function sagBosluk(oge: Locator): Promise<number> {
  await expect(oge).toBeVisible({ timeout: 15_000 });
  return oge.evaluate((e) => {
    const kap = e.closest('.tc-tablo-kap') ?? e;
    const ana = e.closest('main') ?? document.body;
    return Math.round(ana.getBoundingClientRect().right - kap.getBoundingClientRect().right);
  });
}
const genisMi = (bilgi: { project: { name: string } }) => bilgi.project.name === 'g1280';
async function tasmaYok(page: Page): Promise<void> {
  expect((await tasmaOlc(page)).belge, 'belge yatay taşmaz').toBeLessThanOrEqual(0);
}

test.describe('4465 satın alma tabloları sayfa genişliğinde', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('Teklifler tablosu ve satın alma sayfa alanı geniş ekranda sağa kadar; dar ekranda taşma yok', async ({ page, ac }, bilgi) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis }));
    if (genisMi(bilgi)) await page.setViewportSize(GENIS);
    await ac('/satin-alma/teklifler');
    const tablo = page.getByRole('table', { name: 'Teklifler' });
    if (genisMi(bilgi)) {
      expect(await sagBosluk(tablo), 'Teklifler').toBeLessThanOrEqual(PAY);
      await ac('/satin-alma/siparisler');
      expect(await sagBosluk(page.locator('#sa-ekran')), 'Siparişler sayfa alanı').toBeLessThanOrEqual(PAY);
      await ac('/satin-alma/tedarikciler');
      // Yükleme çerçevesi (.sa-icerik) ekran gelince gizlenir; ölçülen, gelen ekranın alanıdır.
      expect(await sagBosluk(page.locator('.sa-kok #sa-ekran:not(:empty)')), 'Tedarikçiler sayfa alanı').toBeLessThanOrEqual(PAY);
    } else {
      await expect(tablo).toBeVisible({ timeout: 15_000 });
      await tasmaYok(page);
    }
  });
});

// Onaylar: onayda bir talep (ORN verisi, karar ORN Rulman Ltd.); karar gönderilmez.
const ONAYDA = {
  ...TALEPLER[1], durum: 'onayda',
  karar: { mod: 'tek', teklifId: '00000000-0000-4000-8000-000044190202', bolunme: [], gerekce: 'ORN en uygun', kararVerenKisiId: null, kararVerenAdi: '', kararTarihi: '2026-12-12', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
};
const onayAcilisi = acilisCevabi.parse({
  kullanici: { id: 3, ad: 'ORN-Deneme Onaycı' }, talepler: [ONAYDA], tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
});

test.describe('4465 Onaylar tablosu sayfa genişliğinde', () => {
  test.use({ hesap: 'ornek.mudur' });

  test('Onaylar tablosu geniş ekranda sağa kadar; dar ekranda belge taşmaz', async ({ page, ac }, bilgi) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: onayAcilisi }));
    if (genisMi(bilgi)) await page.setViewportSize(GENIS);
    await ac('/satin-alma/onaylar');
    const tablo = page.getByRole('table', { name: 'Onaylar' });
    if (genisMi(bilgi)) expect(await sagBosluk(tablo), 'Onaylar').toBeLessThanOrEqual(PAY);
    else {
      await expect(tablo.or(page.getByText(/ORN rulman yenileme/).first())).toBeVisible({ timeout: 15_000 });
      await tasmaYok(page);
    }
  });
});

test.describe('4465 matris tabloları kabını doldurur', () => {
  test.use({ hesap: 'ornek.yonetici' });

  for (const [yol, secici, ad] of [
    ['/vardiya', 'table.tc-vr-matris', 'Haftalık vardiya matrisi'],
    ['/vardiya/personel', 'table.tc-vr-matris', 'Vardiya başına personel'],
    ['/ik-islemlerim/ekip-takvimi', 'table.tc-ikm-cizelge', 'Ekip izin takvimi'],
    ['/uretim-emirleri/hazirlik-listesi', 'table.tc-ih-tablo', 'Hazırlık listesi'],
  ] as const) {
    test(`${ad}: geniş ekranda sağa kadar; dar ekranda belge taşmaz`, async ({ page, ac }, bilgi) => {
      if (genisMi(bilgi)) await page.setViewportSize(GENIS);
      await ac(yol);
      const tablo = page.locator(secici).first();
      if (genisMi(bilgi)) expect(await sagBosluk(tablo), ad).toBeLessThanOrEqual(PAY);
      else {
        // Telefonda hazırlık listesi kart çizer; ölçü sayfa yüklendikten sonra alınır.
        await page.waitForLoadState('networkidle');
        await tasmaYok(page);
      }
    });
  }
});
