import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { aracSecimiCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { depoGonderimBilgisi, islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5416: Depo işleri'nde işaretlenen satırlar araç ve şoför bir kez seçilerek, onayla birlikte tek istekte gider.
// Veriler sentetiktir (ORN-), sözleşmeye karşı doğrulanır; yazma ucu sahtedir, gövdesi ölçülür.
test.use({ hesap: 'ornek.depo' });
const satir = (id: number) => ({
  anahtar: `fasona:${String(id)}`, tur: 'fason', no: `ORN-SA-${String(id)}`, ozet: 'Fasona gidecek', malzeme: `ORN Mil ${String(id)}`, miktar: '15', birim: 'adet', nereden: 'Depo', nereye: 'ORN Isıl İşlem Uzun Ünvanlı Sanayi A.Ş.',
  aciklama: '60 adet', durum: 'Gidecek', ton: 'bilgi', zaman: null, eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }], birak: `fason:${String(id)}`, etiket: null, emir: { id, no: `ORN-UE-${String(id)}`, urun: 'ORN Mil', opNo: 20 },
});
const ISLER = islerCevabi.parse({ satirlar: [satir(41), satir(42), satir(43)], sayilar: { mal_kabul: 0, sevk: 0, transfer: 0, istek: 0, teslim: 0, fason: 3, sayim: 0, uyari: 0, uretim: 0, fazla: 0 }, okunamayanlar: [] });
const BILGI = depoGonderimBilgisi.parse({ tasima: 'biz', secen: null, is: null, araclar: [], maddeler: [], teslim: null });
const secim = (tarih: string) => aracSecimiCevabi.parse({
  tarih, surum: 4, engel: null, soforler: [{ id: 9, ad: 'ORN Şoför', yok: false }],
  araclar: [{ id: 1, ad: 'ORN Uzun Adlı Kapalı Kasa Kamyonet', plaka: 'ORN 0001', durum: 'onayli', engel: null, yeniSefer: false, soforKisiId: 9, cikisSaati: null, sonSoforKisiId: 9,
    yukler: [{ isId: 31, ad: 'ORN Gövde flanşı', firmaAd: 'ORN Alıcı', adet: '24', birim: null, hazir: false, onayiDurdurur: false, cikti: false }] }],
});

test('5416: iki satır seçilir, araç ve şoför bir kez seçilir; gönderilemeyen satır çıkarılıp kalan gider; pencere taşmaz', async ({ page, ac }) => {
  const yazilan: { satirlar: unknown[] }[] = [];
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch(), j = await c.json() as OturumCevabi;
    await r.fulfill({ response: c, json: { ...j, kullanici: j.kullanici && { ...j.kullanici, islemler: [...new Set([...j.kullanici.islemler, 'stok.cikis', 'sevkiyat.plan-yaz', 'sevkiyat.onayla'])] } } });
  });
  await page.route('**/api/stok/isler', (r) => r.fulfill({ json: ISLER }));
  await page.route('**/api/stok/depo-gonderim?*', (r) => r.fulfill({ json: BILGI }));
  await page.route('**/api/sevkiyat/planlar/*/arac-secimi', (r) => r.fulfill({ json: secim(/planlar\/([\d-]+)/.exec(r.request().url())![1]!) }));
  await page.route('**/api/stok/depo-gonderim/aracla', (r) => {
    yazilan.push(r.request().postDataJSON() as { satirlar: unknown[] });
    return yazilan.length > 1 ? r.fulfill({ json: { kalemIdler: [55] } })
      : r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: '1 satır gönderilemiyor; hiçbiri yazılmadı.', ayrinti: { satirlar: [{ sira: 1, neden: 'ORN depoda 3 adet var.' }], arac: null } } });
  });
  await ac('/stok');
  await expect(page.getByText('ORN-SA-41', { exact: true }).first()).toBeVisible();
  // Telefonda seçim tablo menüsünden açılır.
  if (page.viewportSize()!.width < 768) {
    await page.getByLabel('Tablo seçenekleri').first().click();
    await page.getByRole('button', { name: 'Toplu seç' }).click();
  }
  for (const no of ['ORN-SA-41', 'ORN-SA-42']) await page.getByRole('checkbox', { name: new RegExp(`^Seç: .*${no}`) }).check();
  await page.getByRole('button', { name: 'Araçla gönder' }).click();
  const pencere = page.getByRole('dialog', { name: /Araçla gönder/ });
  const gonder = pencere.getByRole('button', { name: 'Aracı onayla ve gönder' });
  await expect(gonder).toBeDisabled();
  await pencere.getByRole('combobox', { name: 'Araç' }).selectOption('1');
  await expect(pencere.getByRole('combobox', { name: 'Şoför' })).toHaveValue('9');
  await expect(pencere.getByRole('list', { name: 'Araçtaki öteki işler' }).getByText('Hazır değil')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await gonder.click();
  await expect(pencere.getByText('ORN depoda 3 adet var.')).toBeVisible();
  await pencere.getByRole('button', { name: 'Gönderilemeyen 1 satırı çıkar' }).click();
  await gonder.click();
  await expect(pencere).toBeHidden();
  const hedef = (id: number) => ({ birak: `fason:${String(id)}`, gorulenIsId: null, adet: 15 });
  expect(yazilan.map((g) => g.satirlar)).toEqual([[hedef(41), hedef(42)], [hedef(41)]]);
  expect(yazilan[1]).toMatchObject({ aracId: 1, soforKisiId: 9, surum: 4, yeniSefer: false });
});
