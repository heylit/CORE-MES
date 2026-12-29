import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { araclarCevabi, soforlerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { acikSiparisSatirlariCevabi, islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5416: gelen malda "Kabul et" araç planı beklemez. Siparişte yazan getiren işaretli gelir; "Bizim araç"ta araç ve şoför isteğe bağlı seçilir.
// Veriler sentetiktir (ORN-), sözleşmeye karşı doğrulanır; mal kabul ucu sahtedir, gövdesi ölçülür.
test.use({ hesap: 'ornek.depo' });
const isler = (bitti: boolean) => islerCevabi.parse({
  satirlar: bitti ? [] : [{
    anahtar: 'siparis:214', tur: 'mal_kabul', no: 'ORN-SA-000214', ozet: 'Siparişin malı gelecek', malzeme: 'ORN Bağlantı pimi', miktar: '60', birim: 'adet', nereden: 'ORN Tedarikçi', nereye: 'Depo',
    aciklama: 'Beklenen teslim 2026-12-29.', durum: 'Bekliyor', ton: 'bilgi', zaman: null, eylemler: [{ anahtar: 'kabul-et', kayitId: 214 }], etiket: null,
  }],
  sayilar: { mal_kabul: bitti ? 0 : 1, sevk: 0, transfer: 0, istek: 0, teslim: 0, fason: 0, sayim: 0, uyari: 0, uretim: 0, fazla: 0 }, okunamayanlar: [],
});
const SIPARISLER = acikSiparisSatirlariCevabi.parse({ satirlar: [{
  id: 214, siparisNo: 'ORN-SA-000214', talepNo: 'ORN-ST-000190', tedarikciAdi: 'ORN Tedarikçi', malzemeId: 801, malzemeTur: 'ticari_mal', kalemAdi: 'ORN Bağlantı pimi', miktar: '60', kalanMiktar: '60', birim: 'adet',
  beklenenTeslim: '2026-12-29', isEmriId: null, uygulananMalzeme: null, getiren: 'biz',
}] });
const ARACLAR = araclarCevabi.parse({ ornekMaliyetler: null, araclar: [{
  id: 1, ad: 'ORN Uzun Adlı Kapalı Kasa Kamyonet', tur: 'kamyonet', plaka: 'ORN 0001', kapasiteKilogram: '1000', kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00',
  kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null, varsayilanMaliyet: null, aktif: true, surum: 1,
}] });
const SOFORLER = soforlerCevabi.parse({ soforler: [{ id: 9, ad: 'ORN Şoför', yok: false }], sonSoforler: [{ aracId: 1, kisiId: 9 }] });

test('5416: siparişteki getiren işaretli gelir, araç ve şoför seçilip onay beklemeden kabul edilir; pencere taşmaz', async ({ page, ac }) => {
  const yazilan: Record<string, unknown>[] = [];
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch(), j = await c.json() as OturumCevabi;
    await r.fulfill({ response: c, json: { ...j, kullanici: j.kullanici && { ...j.kullanici, islemler: [...new Set([...j.kullanici.islemler, 'stok.giris', 'sevkiyat.oku', 'sevkiyat.plan-yaz'])] } } });
  });
  await page.route('**/api/stok/isler', (r) => r.fulfill({ json: isler(yazilan.length > 0) }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: SIPARISLER }));
  // Hesabın başka testten kalan yarım kabulü bu pencereye karışmaz.
  await page.route('**/api/stok/mal-kabul-taslagi', (r) => r.fulfill({ json: { taslak: null } }));
  await page.route('**/api/stok/mal-kabul-taslagi/*', (r) => r.fulfill({ json: { surum: 1, guncellendi: '2026-12-28T09:45:00+03:00' } }));
  await page.route('**/api/sevkiyat/araclar', (r) => r.fulfill({ json: ARACLAR }));
  await page.route('**/api/sevkiyat/soforler?*', (r) => r.fulfill({ json: SOFORLER }));
  await page.route('**/api/stok/mal-kabul', (r) => {
    yazilan.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ json: { belge: { id: 4, no: 'MK-ORN-004', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-28T10:00:00+03:00', kisiAd: 'ORN Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] } });
  });
  await ac('/stok');
  await page.getByRole('button', { name: 'Kabul et' }).first().click();
  const pencere = page.getByRole('dialog', { name: 'Mal kabul' });
  await expect(pencere.getByRole('radio', { name: 'Bizim araç' })).toBeChecked({ timeout: 15_000 });
  await expect(pencere.getByText('Siparişte böyle yazıyor')).toBeVisible();
  await pencere.getByRole('combobox', { name: 'Araç' }).selectOption('1');
  await pencere.getByRole('combobox', { name: 'Şoför' }).selectOption('9');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Kabul et', exact: true }).click();
  await expect.poll(() => yazilan.length).toBe(1);
  expect(yazilan[0]).toMatchObject({ tur: 'satin_alma', getiren: 'biz', getirenAracId: 1, getirenSoforKisiId: 9, satirlar: [{ malzemeId: 801, miktar: '60', siparisSatirId: 214 }] });
  await expect(page.getByText('MK-ORN-004 kaydedildi.')).toBeVisible();
});
