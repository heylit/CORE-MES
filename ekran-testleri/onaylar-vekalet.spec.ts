import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';

// 4421 a, 4436 a: Satın alma > Onaylar iki sekme (Onaylar tek tablo, Vekaletler) 360, 768 ve 1280'de. Vekalet listesi cevabı sentetiktir
// (kişiler uydurma); öteki uçlar gerçektir. Sayfa yatay taşmaz, başlık kesilmez, yazma gitmez
// (dokunma boyu ortak düğmenindir: dokunmatik ekranda --dugme-boy 44px).
test.use({ hesap: 'ornek.mudur' });

const vekalet = (id: number, durum: string, iptalEdebilir: boolean) => ({
  id, veren: { id: 2, ad: 'Deneme Müdür' }, vekil: { id: 3, ad: 'Deneme Uzun Adlı Vekil Kişi' }, baslangic: '2026-12-10', bitis: '2026-12-18',
  aciklama: 'Yıllık izin, dönüşte devralınacak', durum, tanimlayanAdi: 'Deneme Müdür', olusturma: '2026-12-09T08:00:00.000Z', iptal: null, surum: 1, iptalEdebilir,
});
const VEKALETLER = { vekaletler: [vekalet(1, 'etkin', true), vekalet(2, 'planli', true)], yeniVerebilir: true, herkesAdina: false, benId: 2 };

test.describe('4421 Onaylar ve vekalet', () => {
  test('Onaylar: tek tablo, dönem çipleri ve Yalnız vekaleten araç satırında; taşma ve kesilen başlık yok', async ({ page, ag, ac }) => {
    await ac('/satin-alma/onaylar');
    const sekmeler = page.getByRole('tablist', { name: 'Onaylar' });
    await expect(sekmeler.getByRole('tab', { name: 'Onaylar', selected: true })).toBeVisible({ timeout: 15_000 });
    await expect(sekmeler.getByRole('tab')).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Son 30 gün' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Yalnız vekaleten' })).toBeVisible();
    await expect(page.locator('section.sa-onay-bolum')).toBeVisible();
    expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
    expect(await kesilenBasliklar(page)).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });

  test('Vekaletler: satırlar ve Yeni vekalet penceresi; taşma yok', async ({ page, ag, ac }) => {
    await page.route('**/api/kisiler/vekaletler', (r) => r.fulfill({ json: VEKALETLER }));
    await ac('/satin-alma/onaylar?bolum=vekalet');
    const bolum = page.getByRole('region', { name: 'Vekaletler' });
    await expect(bolum.getByText('Deneme Uzun Adlı Vekil Kişi').first()).toBeVisible({ timeout: 15_000 });
    const iptal = bolum.getByRole('button', { name: /İptal et/ });
    await expect(iptal).toHaveCount(2);
    expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
    await page.getByRole('button', { name: 'Yeni vekalet' }).click();
    const pencere = page.getByRole('dialog', { name: 'Yeni vekalet' });
    await expect(pencere.getByRole('combobox', { name: /Vekil/ })).toBeVisible();
    await expect(pencere.getByRole('button', { name: /Vekalet ver/ })).toBeDisabled();
    expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
    expect(ag.yazmalar).toEqual([]);
  });
});
