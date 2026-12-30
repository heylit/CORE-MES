import { siparisAyrintiSemasi } from '#paylasilan/sozlesme/siparisler.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// Onaylı siparişin başlığında "Sipariş formu", "Onayı geri al", "Tamamlandı olarak kapat" ve menü düğmesi tek satıra sığmayınca
// alt satıra inmeyip sayfanın sağından taşıyordu; en sağdaki "Diğer işlemler" yarım görünüyordu.
const siparis = siparisAyrintiSemasi.parse({
  id: 11, no: 'ORN-SIP-2099-066', durum: 'onayli', firmaId: 1, firmaAd: 'ORN-Müşteri A', firmaKodu: 'ORN-MUS-01', musteriSiparisNo: null,
  siparisTarihi: '2026-10-01', termin: '2026-10-20', paraBirimi: 'TRY', kdvOrani: '20', odemeKosulu: null, aciklama: null,
  araToplam: '400.00', kdvTutari: '80.00', genelToplam: '480.00', cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null, iptalNedeni: null,
  olusturma: '2026-10-01T08:00:00+03:00', guncelleme: null, onayZamani: '2026-10-01T09:00:00+03:00', surum: 2, arsiv: null,
  satirlar: [{
    id: 1, sira: 1, malzemeNo: 1, malzemeKodu: 'ORN-MIL-100', malzemeAdi: 'Örnek mil', aciklamalar: [], birim: 'adet', miktar: '40',
    birimFiyat: '10.00', tutar: '400.00', termin: null, aciklama: null, partiler: [], karsilama: 'uret', emreBagli: false, revizyon: null, eskiRevizyonGerekcesi: null,
  }],
});

for (const buyuk of [false, true]) test(`onaylı siparişin başlık düğmeleri sayfadan taşmaz${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
  if (buyuk) await yazi130(page);
  await page.route('**/api/siparisler/11', (r) => r.fulfill({ json: siparis }));
  await ac('/siparisler/11');
  const eylemler = page.locator('.tc-sp-ic > .tc-sbaslik > .tc-sbaslik-eylem');
  for (const ad of ['Sipariş formu', 'Onayı geri al', 'Tamamlandı olarak kapat', /: diğer işlemler$/]) await expect(eylemler.getByRole('button', { name: ad })).toBeVisible();
  const tasan = await eylemler.evaluate((e) => {
    const sayfa = e.closest('.tc-sp-ic')!.getBoundingClientRect();
    return [...e.querySelectorAll('button')].map((d) => d.getBoundingClientRect()).filter((k) => k.right > sayfa.right + 0.5 || k.left < sayfa.left - 0.5).length;
  });
  expect(tasan, 'sayfanın dışına çıkan düğme').toBe(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
});
