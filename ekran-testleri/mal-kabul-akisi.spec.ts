import type { Locator, Page } from '@playwright/test';
import { islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, test } from './ortak.ts';

// Kart 3676 dilim 2c: telefonda kalem kalem mal kabul. Açık sipariş satırları ve kabul gönderimi sahte yanıtla verilir (örnek veride
// açık sipariş yok). Geniş ekranda akış düğmesi görünmez; form olduğu gibi kalır.
test.use({ hesap: 'ornek.depo' });

// Pencerenin arkasındaki depo işleri listesinde de "Kabul et" olur. Başka testin bıraktığı kayda kalmasın diye satır burada hep vardır;
// düğme ve alanlar bu yüzden pencerede aranır.
const arkadakiIs = islerCevabi.parse({
  satirlar: [{
    anahtar: 'sevk:41', tur: 'sevk', no: 'ORN-UE-0202', ozet: 'Depoya kabul edilecek', malzeme: 'ORN Mil 40', miktar: '9', birim: null, nereden: 'ORN Isıl İşlem', nereye: 'Depo',
    aciklama: 'Gelen kalem mal kabul belgesiyle kapanır.', durum: 'Bekliyor', ton: 'bilgi', zaman: '2026-12-22T09:00:00+03:00', eylemler: [{ anahtar: 'kabul-et', kayitId: null }], etiket: null,
    emir: { id: 9, no: 'ORN-UE-0202', urun: 'ORN Mil 40', opNo: 20 },
  }],
  sayilar: { mal_kabul: 0, sevk: 1, transfer: 0, istek: 0, teslim: 0, fason: 0, sayim: 0, uyari: 0, uretim: 0, fazla: 0 }, okunamayanlar: [],
});
test.beforeEach(async ({ page }) => { await page.route('**/api/stok/isler', (r) => r.fulfill({ json: arkadakiIs })); });
const formu = (page: Page): Locator => page.getByRole('dialog', { name: 'Mal kabul', exact: true });

const satir = (id: number, ad: string, kalan: string) => ({
  id, siparisNo: `ORN-SIP-${String(id)}`, talepNo: '', tedarikciAdi: 'ORN Tedarikçi', malzemeId: 1, malzemeTur: 'hammadde', kalemAdi: ad,
  miktar: kalan, kalanMiktar: kalan, birim: 'adet', beklenenTeslim: '2026-12-01', stokBirimi: 'adet', donusum: null,
});

test('telefonda kalem kalem sayılır, fazla teslim uyarılır, sonuç sunucudan gelince başarı görünür', async ({ page, ag, ac }) => {
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [satir(9001, 'ORN kalem A', '10'), satir(9002, 'ORN kalem B', '5')] } }));
  const govdeler: { satirlar: { siparisSatirId?: number }[] }[] = [];
  let deneme = 0;
  await page.route('**/api/stok/mal-kabul', async (r) => {
    if (r.request().method() !== 'POST') { await r.fallback(); return; }
    deneme += 1;
    if (deneme === 1) { await r.fulfill({ status: 422, json: { hata: { kod: 'gecersiz', mesaj: 'Sunucu kabul etmedi' } } }); return; }
    govdeler.push(r.request().postDataJSON() as (typeof govdeler)[number]);
    await r.fulfill({ json: { belge: { id: 1, no: 'ORN-MK-1', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: new Date().toISOString(), kisiAd: null, satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] } });
  });
  await ac('/stok/mal-kabul');
  const form = formu(page);
  const genislik = page.viewportSize()?.width ?? 0;
  const baslat = form.getByRole('button', { name: 'Kalem kalem say ve kabul et' });
  const secimler = form.getByRole('button', { name: 'Ekle', exact: true });
  await expect(secimler.first()).toBeVisible();
  if (genislik >= 768) {
    await secimler.first().click();
    await expect(baslat).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    return;
  }
  // 4601: eklenen kalemden sonra liste kapanır; ikinci kalem aramayla bulunur.
  await secimler.nth(0).click();
  await form.getByLabel('Sipariş ya da malzeme ara').fill('ORN kalem B');
  await secimler.first().click();
  await baslat.click();
  const akis = page.getByRole('dialog', { name: 'Kalem kalem mal kabul' });
  const sonraki = akis.getByRole('button', { name: 'Sonraki' });
  await expect(akis.getByText('Miktar girin ya da kalem gelmediyse atlayın')).toBeVisible();
  await expect(sonraki).toBeDisabled();
  // Sonraki düğmesi kısa ekranda da görünür.
  await page.setViewportSize({ width: genislik, height: 560 });
  await expect(sonraki).toBeInViewport();
  await page.setViewportSize({ width: genislik, height: 700 });
  for (const t of ['1', '2']) await akis.getByRole('button', { name: t, exact: true }).click();
  await expect(akis.getByRole('alert')).toContainText('fazla teslim olarak yazılır');
  await expect(sonraki).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('akis-fazla.png') });
  await sonraki.click();
  await akis.getByRole('button', { name: 'Gelmedi' }).click();
  await expect(akis.getByText('1 kalem kabul edilecek, 1 kalem gelmedi')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('akis-ozet.png') });
  await akis.getByRole('button', { name: 'Kabul et' }).click();
  await expect(akis.getByText('Kabul kaydedilemedi. Girdiğiniz miktarlar korundu.')).toBeVisible();
  await expect(akis.getByText('Mal kabul kaydedildi')).toHaveCount(0);
  // Hata tek yerde: sayfa içi kutu; bildirim (toast) çıkmaz.
  await expect(page.getByRole('alert')).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath('akis-hata.png') });
  await akis.getByRole('button', { name: 'Tekrar dene' }).click();
  await expect(akis.getByText('Mal kabul kaydedildi')).toBeVisible();
  // Başarı ekranında eski hata yok; başarı bildirimi akış metniyle çiftlenmez.
  await expect(page.getByText('Kabul kaydedilemedi')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(govdeler[0]?.satirlar).toHaveLength(1);
  expect(govdeler[0]?.satirlar[0]?.siparisSatirId).toBe(9001);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('akis-basari.png') });
});

test('telefonda çıkışta girdiler silinsin mi sorulur', async ({ page, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'akış yalnız telefonda');
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [satir(9001, 'ORN kalem A', '10')] } }));
  await ac('/stok/mal-kabul');
  const form = formu(page);
  await form.getByRole('button', { name: 'Ekle', exact: true }).first().click();
  await form.getByRole('button', { name: 'Kalem kalem say ve kabul et' }).click();
  const akis = page.getByRole('dialog', { name: 'Kalem kalem mal kabul' });
  await akis.getByRole('button', { name: '4', exact: true }).click();
  await akis.getByRole('button', { name: 'Kapat' }).click();
  const soru = page.getByRole('dialog', { name: 'Girdiler silinsin mi?' });
  await expect(soru).toBeVisible();
  await soru.getByRole('button', { name: 'Sil ve çık' }).click();
  await expect(akis).toHaveCount(0);
});

test('4820: telefonda akış siparişi aşan kabulü kaydetmeden önce sorar; Düzelt akışı olduğu yerde bırakır', async ({ page, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'akış yalnız telefonda');
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [satir(9001, 'ORN kalem A', '10')] } }));
  const govdeler: { asimOnayi?: unknown }[] = [];
  await page.route('**/api/stok/mal-kabul', async (r) => {
    if (r.request().method() !== 'POST') { await r.fallback(); return; }
    const g = r.request().postDataJSON() as (typeof govdeler)[number];
    govdeler.push(g);
    if (g.asimOnayi === undefined) {
      await r.fulfill({ status: 409, json: { kod: 'ONAY_GEREKLI', mesaj: 'Mal kabul onay bekliyor.', ayrinti: { kabulAsimi: [
        { siparisSatirId: 9001, siparisNo: 'ORN-SIP-9001', kalemAdi: 'ORN kalem A', birim: 'adet', siparis: '10.0000', onceki: '0.0000', simdiki: '12.0000', fazla: '2.0000', tekrar: false }] } } });
      return;
    }
    await r.fulfill({ json: { belge: { id: 1, no: 'ORN-MK-1', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-23T10:00:00+03:00', kisiAd: null, satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] } });
  });
  await ac('/stok/mal-kabul');
  const form = formu(page);
  await form.getByRole('button', { name: 'Ekle', exact: true }).first().click();
  await form.getByRole('button', { name: 'Kalem kalem say ve kabul et' }).click();
  const akis = page.getByRole('dialog', { name: 'Kalem kalem mal kabul' });
  for (const t of ['1', '2']) await akis.getByRole('button', { name: t, exact: true }).click();
  await akis.getByRole('button', { name: 'Özete geç' }).click();
  await akis.getByRole('button', { name: 'Kabul et' }).click();
  const soru = page.getByRole('dialog', { name: 'Siparişten fazla mal kabul' });
  const duzelt = soru.getByRole('button', { name: 'Düzelt' });
  const kaydet = soru.getByRole('button', { name: 'Yine de kaydet' });
  await expect(duzelt).toBeFocused();
  await expect(kaydet).toBeInViewport();
  // Pencere akışın üstündedir ve odak ondan çıkmaz; soru hata gibi yazılmaz.
  for (let i = 0; i < 4; i += 1) { await page.keyboard.press('Tab'); expect(await soru.evaluate((e) => e.contains(document.activeElement))).toBe(true); }
  await expect(page.getByText('Kabul kaydedilemedi')).toHaveCount(0);
  await duzelt.click();
  await expect(soru).toHaveCount(0);
  await expect(akis.getByText('1 kalem kabul edilecek')).toBeVisible();
  await expect(akis.getByText('12 adet')).toBeVisible();
  await expect(page.getByText('Kabul kaydedilemedi')).toHaveCount(0);
  // Esc yalnız soruyu kapatır; akışın "Girdiler silinsin mi?" sorusu açılmaz.
  await akis.getByRole('button', { name: 'Kabul et' }).click();
  await expect(duzelt).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(soru).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Girdiler silinsin mi?' })).toHaveCount(0);
  await akis.getByRole('button', { name: 'Kabul et' }).click();
  await kaydet.click();
  await expect(akis.getByText('Mal kabul kaydedildi')).toBeVisible();
  expect(govdeler.map((g) => g.asimOnayi)).toEqual([undefined, undefined, undefined, [{ siparisSatirId: 9001, fazla: '2.0000', tekrar: false }]]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('4820: formda siparişi aşan kabul sayılarıyla sorulur; Düzelt formu bırakır, onay bir kez kaydeder', async ({ page, ac }) => {
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [satir(9001, 'ORN kalem A', '10')] } }));
  const govdeler: { asimOnayi?: unknown }[] = [];
  await page.route('**/api/stok/mal-kabul', async (r) => {
    if (r.request().method() !== 'POST') { await r.fallback(); return; }
    const g = r.request().postDataJSON() as (typeof govdeler)[number];
    govdeler.push(g);
    if (g.asimOnayi === undefined) {
      await r.fulfill({ status: 409, json: { kod: 'ONAY_GEREKLI', mesaj: 'Mal kabul onay bekliyor.', ayrinti: { kabulAsimi: [
        { siparisSatirId: 9001, siparisNo: 'ORN-SIP-9001', kalemAdi: 'ORN kalem A', birim: 'adet', siparis: '10.0000', onceki: '0.0000', simdiki: '12.0000', fazla: '2.0000', tekrar: false }] } } });
      return;
    }
    await r.fulfill({ json: { belge: { id: 1, no: 'ORN-MK-1', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-23T10:00:00+03:00', kisiAd: null, satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] } });
  });
  await ac('/stok/mal-kabul');
  const form = formu(page);
  await form.getByRole('button', { name: 'Ekle', exact: true }).first().click();
  const miktar = form.getByLabel(/Sayılan miktar/).first();
  await miktar.fill('12');
  const kabulEt = form.getByRole('button', { name: 'Kabul et', exact: true });
  await kabulEt.click();
  const soru = page.getByRole('dialog', { name: 'Siparişten fazla mal kabul' });
  await expect(soru.getByRole('definition')).toHaveText(['10', '0', '12', '2 adet']);
  await expect(soru.getByRole('button', { name: 'Düzelt' })).toBeFocused();
  await expect(soru.getByRole('button', { name: 'Yine de kaydet' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await soru.getByRole('button', { name: 'Düzelt' }).click();
  await expect(soru).toHaveCount(0);
  await expect(miktar).toHaveValue('12');
  await kabulEt.click();
  await soru.getByRole('button', { name: 'Yine de kaydet' }).click();
  await expect(page.getByText('ORN-MK-1 kaydedildi.')).toBeVisible();
  expect(govdeler.map((g) => g.asimOnayi)).toEqual([undefined, undefined, [{ siparisSatirId: 9001, fazla: '2.0000', tekrar: false }]]);
});

test('4841: aynı sipariş kalemi iki lotla tek kabulde girilir; telefonda akış kalanı lotlara böler', async ({ page, ac }) => {
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [satir(9001, 'ORN kalem A', '7')] } }));
  const govdeler: { satirlar: { siparisSatirId?: number; miktar: string; parti: { tedarikciPartiNo: string } | null }[] }[] = [];
  await page.route('**/api/stok/mal-kabul', async (r) => {
    if (r.request().method() !== 'POST') { await r.fallback(); return; }
    govdeler.push(r.request().postDataJSON() as (typeof govdeler)[number]);
    await r.fulfill({ json: { belge: { id: 1, no: 'ORN-MK-1', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-23T10:00:00+03:00', kisiAd: null, satirSayisi: 2, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1, 2] } });
  });
  await ac('/stok/mal-kabul');
  const form = formu(page);
  await form.getByRole('button', { name: 'Ekle', exact: true }).first().click();
  const baskaLot = form.getByRole('button', { name: 'Kalem 1: başka lot ekle' });
  // Sona kaydırınca düğme telefondaki sabit "Kabul et"in altında kalmaz; dokunuş kendisine gider.
  await expect(baskaLot).toBeVisible();
  await form.locator('.tc-pencere-govde').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  await expect.poll(() => baskaLot.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
  await baskaLot.click();
  const [bir, iki] = [form.getByRole('group', { name: 'Kalem 1', exact: true }), form.getByRole('group', { name: 'Kalem 2', exact: true })];
  const lot = iki.getByLabel('Tedarikçi parti no');
  await expect(lot).toBeFocused();
  await expect(iki.getByLabel(/Sayılan miktar/)).toHaveValue('');
  await bir.getByLabel(/Sayılan miktar/).fill('4');
  await expect(iki.getByLabel(/Sayılan miktar/)).toHaveValue('3');
  await expect(iki.getByText('2. lot', { exact: false }).first()).toBeVisible();
  await bir.getByLabel('Tedarikçi parti no').fill('ORN-LOT-A');
  await lot.fill('ORN-LOT-B');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await form.getByRole('button', { name: 'Kalem kalem say ve kabul et' }).click();
    const akis = page.getByRole('dialog', { name: 'Kalem kalem mal kabul' });
    await expect(akis.getByText('ORN kalem A · ORN-LOT-A')).toBeVisible();
    await akis.getByRole('button', { name: '4', exact: true }).click();
    await akis.getByRole('button', { name: 'Sonraki', exact: true }).click();
    await expect(akis.getByText('ORN kalem A · ORN-LOT-B')).toBeVisible();
    await akis.getByRole('button', { name: 'Kalan 3 adet ile doldur' }).click();
    await akis.getByRole('button', { name: 'Özete geç' }).click();
    await expect(akis.getByText('fazla', { exact: false })).toHaveCount(0);
    await akis.getByRole('button', { name: 'Kabul et' }).click();
    await expect(akis.getByText('Mal kabul kaydedildi')).toBeVisible();
  } else {
    await form.getByRole('button', { name: 'Kabul et', exact: true }).click();
    await expect(page.getByText('ORN-MK-1 kaydedildi.')).toBeVisible();
  }
  expect(govdeler.map((g) => g.satirlar.map((s) => [s.siparisSatirId, s.miktar, s.parti?.tedarikciPartiNo]))).toEqual([[[9001, '4', 'ORN-LOT-A'], [9001, '3', 'ORN-LOT-B']]]);
});
