import type { Page } from '@playwright/test';
import { siparisAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import { siparisAyrintiSemasi } from '#paylasilan/sozlesme/siparisler.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// SIP-78 (4929): ürünü depodan çıkmış ya da sevk işindeki sipariş iptal edilmez; pencere neden sormadan yolu gösterir. Sevkiyat ekranını
// görmeyen kişide işe giden düğme yoktur. Veriler sentetiktir (ORN-), sözleşmeye karşı doğrulanır; yazma yapılmaz.
const ID = 4929;
const SIPARIS = siparisAyrintiSemasi.parse({
  id: ID, no: 'ORN-SS-4929', durum: 'onayli', firmaId: 1, firmaAd: 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması', firmaKodu: null, musteriSiparisNo: null,
  siparisTarihi: '2099-06-01', termin: '2099-07-14', paraBirimi: 'TRY', kdvOrani: '20', odemeKosulu: null, aciklama: null,
  araToplam: null, kdvTutari: null, genelToplam: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null, iptalNedeni: null,
  olusturma: '2099-06-01T08:00:00+03:00', guncelleme: null, onayZamani: '2099-06-01T09:00:00+03:00', surum: 2, arsiv: null,
  satirlar: [{
    id: 1, sira: 1, malzemeNo: 901, malzemeKodu: 'ORN-FLANS', malzemeAdi: 'ORN Flanş', aciklamalar: [], birim: 'adet', miktar: '10',
    birimFiyat: null, tutar: null, termin: null, aciklama: null, partiler: [], karsilama: 'stok', emreBagli: true, revizyon: null, eskiRevizyonGerekcesi: null,
  }],
});
const akis = (engel: 'sevk' | 'sevk-isi') => siparisAkisiCevabi.parse({
  siparisId: ID, asama: engel === 'sevk' ? 'kismi-sevk' : 'onayli', fatura: 'yok', faturaSayisi: 0, terminRiski: null,
  kalemler: [{
    id: 1, sira: 1, malzemeKodu: 'ORN-FLANS', malzemeAdi: 'ORN Flanş', birim: 'adet', miktar: 10, termin: '2099-07-14', uretilir: false, karsilama: 'stok', emirler: [],
    planBitis: null, uretilen: null, sevkEdilen: engel === 'sevk' ? 1 : 0, yolda: engel === 'sevk' ? 3 : 0, terminRiski: null,
  }],
  kapanisEksikleri: [engel === 'sevk' ? 'Kalem 1: teslim edilen 1 / 10, 3 yolda.' : 'Kalem 1: teslim edilen 0 / 10.', 'Fatura kesilmedi.'],
  iptalEngeli: engel, iptalSevkIsleri: engel === 'sevk' ? [] : [{ isId: 14, tarih: '2099-07-10' }],
});
async function kur(page: Page, engel: 'sevk' | 'sevk-isi') {
  await page.route(`**/api/siparisler/${String(ID)}`, (r) => r.fulfill({ json: SIPARIS }));
  await page.route(`**/api/akis/siparisler/${String(ID)}`, (r) => r.fulfill({ json: akis(engel) }));
}
async function iptalPenceresi(page: Page, ad: string) {
  await page.getByRole('button', { name: /diğer işlemler$/i }).click();
  await page.getByRole('menuitem', { name: 'Siparişi iptal et' }).click();
  const pencere = page.getByRole('dialog', { name: ad });
  await expect(pencere).toBeVisible();
  await expect(pencere.getByRole('textbox')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  return pencere;
}

test.describe('sevkiyatı gören kişi', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('4929: gideni kalem kalem yazar ve gerekçeli kapatmaya götürür', async ({ page, ag, ac }) => {
    await kur(page, 'sevk');
    await ac(`/siparisler/${String(ID)}`);
    const engel = await iptalPenceresi(page, 'Sipariş iptal edilemez');
    await expect(engel.getByText('Kalem 1: 4 / 10 adet depodan çıktı (1 teslim edildi, 3 yolda)')).toBeVisible();
    await engel.getByRole('button', { name: 'Kapatma penceresini aç' }).click();
    const kapat = page.getByRole('dialog', { name: 'Siparişi tamamlandı olarak kapat' });
    await expect(kapat.getByText('Kalem 1: teslim edilen 1 / 10, 3 yolda.')).toBeVisible();
    await expect(kapat.getByRole('textbox', { name: /Kapanış gerekçesi/ })).toBeVisible();
    expect(ag.yazmalar).toEqual([]);
  });

  test('4929: sevk işindeyken işin numarasını yazar ve işe götürür', async ({ page, ag, ac }) => {
    await kur(page, 'sevk-isi');
    await ac(`/siparisler/${String(ID)}`);
    const engel = await iptalPenceresi(page, 'Sipariş şimdi iptal edilemez');
    await expect(engel.getByText('Sevk işi #14, 10.07.2099')).toBeVisible();
    await engel.getByRole('button', { name: '#14 işine git' }).click();
    // Sevkiyatın kökü günün planına yönlendirir; ara adres yoklamaya denk gelmeyebilir, son adrese bakılır.
    await expect(page).toHaveURL(/\/sevkiyat\/hafta\?tarih=2099-07-10/);
    expect(ag.yazmalar).toEqual([]);
  });
});

test.describe('sevkiyatı görmeyen kişi', () => {
  test.use({ hesap: 'ornek.mudur' });

  test('4929: düğme yerine işin iptalinin kimden isteneceğini yazar', async ({ page, ag, ac }) => {
    // Örnek rollerin hepsi Sevkiyat ekranını görür; rol matrisinden çıkarılmış hâli oturum cevabından düşülerek kurulur.
    await page.route('**/api/oturum', async (r) => {
      const cevap = await r.fetch();
      const govde = await cevap.json() as { kullanici: { islemler: string[] } };
      govde.kullanici.islemler = govde.kullanici.islemler.filter((i) => i !== 'sayfa.sevkiyat');
      await r.fulfill({ response: cevap, json: govde });
    });
    await kur(page, 'sevk-isi');
    await ac(`/siparisler/${String(ID)}`);
    const engel = await iptalPenceresi(page, 'Sipariş şimdi iptal edilemez');
    await expect(engel.getByText(/işin iptalini sevkiyat sorumlusundan isteyin/)).toBeVisible();
    await expect(engel.getByRole('button', { name: /işine git/ })).toHaveCount(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
