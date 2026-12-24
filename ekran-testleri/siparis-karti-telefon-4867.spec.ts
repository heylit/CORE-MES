import { expect, test } from './ortak.ts';

// Tabloda tek satırda duran uzun müşteri numarası ve proje adı telefonda kartın dışına taşıp kesiliyordu.
const NO = 'ORN-PO-2026-000123-UZUN-NUMARA';
const PROJE = 'ORN uzun adlı deneme projesi, ikinci faz gövde parçaları';

for (const buyuk of [false, true]) test(`sipariş kartında uzun müşteri sipariş no ve proje adı kesilmez${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
  await page.route('**/api/siparisler/birlesik?*', (r) => r.fulfill({ json: { toplam: 1, sayfa: 1, sayfaBoyu: 50, kumeler: [], senkronOncesi: 0, satirlar: [{
    kaynak: 'core', eksik: null, id: 11, no: 'SS-ORN-0011', durum: 'onayli', firmaId: 7, firmaAd: 'ORN Müşteri A', firmaKodu: null, musteriSiparisNo: NO, proje: { id: 1, kod: 'ORN-PRJ-1', ad: PROJE },
    siparisTarihi: '2026-10-01', termin: '2026-10-20', paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null,
    araToplam: '600.00', kdvTutari: '120.00', genelToplam: '720.00', iptalNedeni: null, olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, onayZamani: '2026-10-01T10:00:00+03:00', surum: 2, arsiv: null,
    kalemler: [{ id: 1, sira: 1, malzemeKodu: 'ORN-KOD-1', malzemeAdi: 'ORN Parça', birim: 'adet', miktar: '20.000', birimFiyat: '10.0000', tutar: '200.00', termin: null, siparisBirimi: null }],
  }] } }));
  await ac('/siparisler');
  if (buyuk) await page.addStyleTag({ content: 'html { font-size: 130%; }' });
  const kart = page.getByRole('row').filter({ hasText: 'SS-ORN-0011' });
  for (const metin of [NO, PROJE]) {
    const yazi = kart.getByText(metin, { exact: true });
    await yazi.scrollIntoViewIfNeeded();
    // Yazının kendi genişliği ölçülür: taşan yazıda kutunun ölçüsü kartta kalır.
    const { sag, kartSag, kesik } = await yazi.evaluate((e) => {
      const r = document.createRange(); r.selectNodeContents(e);
      return { sag: r.getBoundingClientRect().right, kartSag: e.closest('tr')!.getBoundingClientRect().right, kesik: e.scrollWidth - e.clientWidth };
    });
    expect(sag, metin).toBeLessThanOrEqual(kartSag);
    expect(kesik, metin).toBeLessThanOrEqual(1);
  }
});
