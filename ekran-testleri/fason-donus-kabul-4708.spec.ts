import { acikSiparisSatirlariCevabi, depoSevkCevabi, fasonIsleriCevabi, islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4708: Depo işlerinde gelen fason dönüşünün "Kabul et"i. Form fason işini, kalemi ve varsa siparişi sunucuya yazar; siparişsiz dönüş de alınır.
// Veriler sentetiktir (ORN-), sözleşmeye karşı doğrulanır; mal kabul ucu sahtedir, gövdesi ölçülür.
test.use({ hesap: 'ornek.depo' });
const isler = (bitti: boolean) => islerCevabi.parse({
  satirlar: bitti ? [] : [{
    anahtar: 'sevk:41', tur: 'sevk', no: 'ORN-UE-0202', ozet: 'Depoya kabul edilecek', malzeme: 'ORN Mil 40', miktar: '9', birim: null, nereden: 'ORN Isıl İşlem', nereye: 'Depo',
    aciklama: 'Gelen kalem mal kabul belgesiyle kapanır.', durum: 'Bekliyor', ton: 'bilgi', zaman: '2026-12-22T09:00:00+03:00', eylemler: [{ anahtar: 'kabul-et', kayitId: null }], etiket: null,
    emir: { id: 9, no: 'ORN-UE-0202', urun: 'ORN Mil 40', opNo: 20 },
  }],
  sayilar: { mal_kabul: 0, sevk: bitti ? 0 : 1, transfer: 0, istek: 0, teslim: 0, fason: 0, sayim: 0, uyari: 0, uretim: 0, fazla: 0 }, okunamayanlar: [],
});
const kalemler = depoSevkCevabi.parse({
  satirlar: [{
    kalemId: 41, is: 'kabul', kaynak: 'fason-donus', uretimEmriId: 9, emirNo: 'ORN-UE-0202', isEmriId: 77, opNo: 20, malzemeId: 921, malzemeAd: 'ORN Mil 40', adet: '9', kabulAdet: null,
    firmaId: 5, firmaAd: 'ORN Isıl İşlem', tasima: 'firma', tetiklendi: '2026-12-22T09:00:00+03:00', erken: false, siparisSatirId: null,
  }],
});
const fasonIsleri = fasonIsleriCevabi.parse({
  isler: [{
    isEmriId: 77, emirNo: 'ORN-UE-0202', opNo: 20, adim: 'Isıl işlem', gonderilen: 9, donen: 0, hurda: 0, donenKart: { malzemeId: 921, kod: 'ORN-MM-0040', ad: 'ORN Mil 40', birim: 'adet' }, statulu: true, donusYolu: 'gkk',
  }],
});
const siparisler = (var_: boolean) => acikSiparisSatirlariCevabi.parse({
  satirlar: var_ ? [{
    id: 214, siparisNo: 'ORN-SA-000214', talepNo: 'ORN-ST-000190', tedarikciAdi: 'ORN Isıl İşlem', malzemeId: 800, malzemeTur: 'hizmet', kalemAdi: 'ORN Isıl işlem hizmeti', miktar: '60', kalanMiktar: '60', birim: 'adet',
    beklenenTeslim: '2026-12-24', isEmriId: 77, uygulananMalzeme: { no: 921, kod: 'ORN-MM-0040', ad: 'ORN Mil 40' },
  }] : [],
});

for (const siparisli of [false, true]) {
  test(`4708: Depo işlerinde ${siparisli ? 'siparişli' : 'siparişsiz'} fason dönüşü 7 adet kabul edilir; gövde işi ve kalemi taşır, pencere taşmaz`, async ({ page, ac }) => {
    const yazilan: { tur: string; satirlar: unknown[] }[] = [];
    await page.route('**/api/stok/isler', (r) => r.fulfill({ json: isler(yazilan.length > 0) }));
    await page.route('**/api/stok/depo-sevk', (r) => r.fulfill({ json: kalemler }));
    await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsleri }));
    await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: siparisler(siparisli) }));
    await page.route('**/api/stok/mal-kabul', (r) => {
      yazilan.push(r.request().postDataJSON() as { tur: string; satirlar: unknown[] });
      return r.fulfill({ json: { belge: { id: 4, no: 'MK-ORN-004', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-22T10:00:00+03:00', kisiAd: 'ORN Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [7] } });
    });
    await ac('/stok');
    await page.getByRole('button', { name: 'Kabul et' }).first().click();
    const pencere = page.getByRole('dialog', { name: 'Mal kabul' });
    const adet = pencere.getByRole('textbox', { name: /Dönen adet/ });
    await expect(adet).toHaveValue('9', { timeout: 15_000 });
    await expect(pencere.getByText(/Satın alma siparişine bağlı değil; kabulden sonra/)).toHaveCount(siparisli ? 0 : 1);
    await expect(pencere.getByText(/her satır bir sipariş satırına bağlanır/)).toHaveCount(0);
    await expect(pencere.getByText('Sipariş satırı: ORN-SA-000214')).toHaveCount(siparisli ? 1 : 0);
    await adet.fill('7');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Kabul et', exact: true }).click();
    await expect.poll(() => yazilan.length).toBe(1);
    expect([yazilan[0]!.tur, yazilan[0]!.satirlar]).toEqual(['satin_alma', [{
      malzemeId: 921, miktar: '7', parti: null, ...(siparisli ? { siparisSatirId: 214 } : {}), fasonIsi: { isEmriId: 77 }, ambalaj: null, sevkKalemiId: 41,
    }]]);
    await expect(page.getByText('MK-ORN-004 kaydedildi.')).toBeVisible();
  });
}
