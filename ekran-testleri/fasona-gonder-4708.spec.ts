import { islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4708: Depo işleri > Fasona gönder penceresinde adet yazılır; firma alırsa bırakma ve yazılan adedin çıkışı aynı hamlededir.
// Veriler sentetiktir (ORN-), sözleşmeye karşı doğrulanır; yazma uçları sahtedir, gövdeleri ölçülür.
test.use({ hesap: 'ornek.depo' });
const isler = (gidecek: number) => islerCevabi.parse({
  satirlar: gidecek === 0 ? [] : [{
    anahtar: 'fasona:77', tur: 'fason', no: 'ORN-SA-000214', ozet: 'Fasona gidecek', malzeme: 'ORN Mil 40', miktar: String(gidecek), birim: 'adet', nereden: 'Depo', nereye: 'ORN Isıl İşlem',
    aciklama: 'ORN-SA-000214 · ORN Isıl İşlem · 60 adet', durum: 'Gidecek', ton: 'bilgi', zaman: null, eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }], birak: 'fason:77', etiket: null,
    emir: { id: 9, no: 'ORN-UE-0202', urun: 'ORN Mil 40', opNo: 20 },
  }],
  sayilar: { mal_kabul: 0, sevk: 0, transfer: 0, istek: 0, teslim: 0, fason: gidecek === 0 ? 0 : 1, sayim: 0, uyari: 0, uretim: 0, fazla: 0 }, okunamayanlar: [],
});

test('4708: 15 üretilmişken 10 yazılıp firma alır denince 10 çıkar, kalan 5 listede bekler; pencere taşmaz', async ({ page, ac }) => {
  let gidecek = 15;
  const yazilan: unknown[] = [];
  await page.route('**/api/stok/isler', (r) => r.fulfill({ json: isler(gidecek) }));
  await page.route('**/api/sevkiyat/tum-isler/serbest-birak', (r) => { yazilan.push(r.request().postDataJSON()); return r.fulfill({ json: { kalemIdleri: [55] } }); });
  await page.route('**/api/stok/depo-sevk/55/cikis', (r) => {
    const govde = r.request().postDataJSON() as { adet: number };
    yazilan.push(govde);
    gidecek -= govde.adet;
    return r.fulfill({ json: { kalemId: 55, hareketIdler: [] } });
  });
  await ac('/stok');
  await page.getByRole('button', { name: 'Fasona gönder' }).first().click();
  const pencere = page.getByRole('dialog', { name: 'Fasona gönder' });
  for (const m of ['ORN-UE-0202-20', 'ORN Mil 40', 'ORN Isıl İşlem', 'ORN-SA-000214']) await expect(pencere.getByText(m, { exact: true })).toBeVisible();
  const adet = pencere.getByRole('textbox', { name: /Gidecek adet/ });
  await expect(adet).toHaveValue('15');
  await adet.fill('16');
  await expect(pencere.getByRole('button', { name: 'Firma alır' })).toBeDisabled();
  await adet.fill('10');
  await expect(pencere.getByText('Kalan 5 adet bu listede bekler.')).toBeVisible();
  for (const ad of ['Biz götürürüz', 'Firma alır']) await expect(pencere.getByRole('button', { name: ad })).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Firma alır' }).click();
  await expect(pencere).toBeHidden();
  expect(yazilan).toEqual([{ anahtarlar: ['fason:77'], tasima: 'firma' }, { adet: 10 }]);
  await expect(page.getByText('5 adet', { exact: true }).first()).toBeVisible();
});

// Dış operasyonlar'dan gelen bağlantı: yalnız o emrin satırı görünür, gönderim aynı pencereden yazılır.
test('4708: tek emre süzülmüş Depo işleri yalnız o emrin fason satırını gösterir, gönderim oradan yapılır', async ({ page, ac }) => {
  const [ornek] = isler(15).satirlar;
  const emirli = (id: number, no: string) => ({ ...ornek!, anahtar: `fasona:${String(id)}`, birak: `fason:${String(id)}`, emir: { id, no, urun: 'ORN Mil 40', opNo: 20 } });
  const depo = islerCevabi.parse({ ...isler(15), satirlar: [emirli(9, 'ORN-UE-0202'), emirli(10, 'ORN-UE-0303')] });
  const yazmalar: string[] = [];
  await page.route('**/api/stok/isler', (r) => r.fulfill({ json: depo }));
  await page.route('**/api/sevkiyat/tum-isler/serbest-birak', (r) => { yazmalar.push(JSON.stringify(r.request().postDataJSON())); return r.fulfill({ json: { kalemIdleri: [55] } }); });
  await ac('/stok?tur=fason&emir=9');
  await expect(page.getByText('Yalnız ORN-UE-0202 emrinin fason işleri gösteriliyor.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fasona gönder' })).toHaveCount(1);
  await expect(page.getByText('ORN-UE-0303')).toHaveCount(0);
  // Telefonda deponun özet kartları satırı ekranın altına itmez.
  await expect(page.getByText('ORN-SA-000214', { exact: true }).first(), 'satır kaydırmadan görünür').toBeInViewport();
  await page.getByRole('button', { name: 'Fasona gönder' }).click();
  await page.getByRole('dialog', { name: 'Fasona gönder' }).getByRole('button', { name: 'Biz götürürüz' }).click();
  await expect.poll(() => yazmalar).toEqual(['{"anahtarlar":["fason:9"],"tasima":"biz"}']);
  await page.getByRole('button', { name: 'Bütün işleri göster' }).click();
  await expect(page.getByRole('button', { name: 'Fasona gönder' })).toHaveCount(2);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
