import type { Locator, Page } from '@playwright/test';
import { acikSiparisSatirlariCevabi, araCevabi, fasonIsleriCevabi, konumlarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5696: fason hizmet siparişi malzeme siparişinden ayrılır, gönderilmemiş ve iptal iş uyarır, eksik alan adıyla söylenir. Veriler sentetiktir (ORN-),
// sözleşmeye karşı doğrulanır; mal kabul ucu sahtedir, gövdesi ölçülür.
test.use({ hesap: 'ornek.depo' });

const ISLENEN = { no: 921, kod: 'ORN-MM-0040', ad: 'ORN Bağlantı flanşı uzun gövdeli' };
const satir = (id: number, d: object) => ({
  id, siparisNo: `ORN-SA-000${String(id)}`, talepNo: `ORN-ST-000${String(id)}`, tedarikciAdi: 'ORN Tedarikçi', malzemeId: 1, malzemeTur: 'hammadde', kalemAdi: 'ORN Çelik mil', miktar: '10', kalanMiktar: '10', birim: 'adet', beklenenTeslim: '2026-12-24',
  stokBirimi: 'adet', donusum: null, uretimEmriId: 9, emirNo: 'ORN-UE-0202', projeId: null, projeAdi: null, isEmriId: null, ...d,
});
const hizmet = (id: number, isEmriId: number, is: object, d: object = {}) => satir(id, { malzemeId: 800, malzemeTur: 'hizmet', hizmetAdi: 'ORN Isıl işlem', kalemAdi: 'ORN Flanş sertleştirme', isEmriId, uygulananMalzeme: ISLENEN,
  fasonIsi: { emirNo: 'ORN-UE-0202', opNo: 40, adim: 'Isıl işlem', gonderilen: 0, cikacak: 0, donen: 0, hurda: 0, firmada: 0, ...is }, emirIptal: false, ...d });
const siparisler = acikSiparisSatirlariCevabi.parse({ satirlar: [
  satir(301, {}), hizmet(302, 72, {}), hizmet(303, 73, { gonderilen: 10, donen: 4, firmada: 6 }), hizmet(304, 74, { emirNo: 'ORN-UE-0203' }, { emirIptal: true, emirNo: 'ORN-UE-0203' }), satir(305, { malzemeId: null, kalemAdi: 'ORN Lama 20x5' }),
] });
const isler = fasonIsleriCevabi.parse({ isler: [{ isEmriId: 73, emirNo: 'ORN-UE-0202', opNo: 40, adim: 'Isıl işlem', gonderilen: 10, donen: 4, hurda: 0, donenKart: { malzemeId: 921, kod: ISLENEN.kod, ad: ISLENEN.ad, birim: 'adet' }, statulu: false, donusYolu: 'gkk' }] });
const kutular = konumlarCevabi.parse({ toplam: 1, sayfa: 1, sayfaBoyu: 200, satirlar: [{ id: 77, kod: 'ORN-FSN-01', tur: 'fason', ad: 'ORN Isıl işlemci', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null,
  haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 1 }] });
const bulunan = araCevabi.parse({ sonuclar: [{ tur: 'malzeme', malzemeId: 921, ad: ISLENEN.ad, kod: ISLENEN.kod, toplam: '0' }] });

interface Kayit { satirlar: Record<string, unknown>[] }
async function hazirla(page: Page, kabul?: (deneme: number) => object | null): Promise<Kayit[]> {
  const yazilan: Kayit[] = [];
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: siparisler }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: r.request().url().includes('isEmriId=73') ? isler : { isler: [] } }));
  await page.route('**/api/stok/konumlar?tur=fason*', (r) => r.fulfill({ json: kutular }));
  await page.route('**/api/stok/ara?*', (r) => (decodeURIComponent(r.request().url()).includes('flanş') ? r.fulfill({ json: bulunan }) : r.fulfill({ json: { sonuclar: [] } })));
  await page.route('**/api/stok/mal-kabul-taslagi*', (r) => r.fulfill({ json: { taslak: null } }));
  await page.route('**/api/stok/mal-kabul-taslagi/*', (r) => r.fulfill({ json: { surum: 1, guncellendi: '2026-12-22T09:00:00+03:00', silindi: true } }));
  await page.route('**/api/stok/mal-kabul', (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    yazilan.push(r.request().postDataJSON() as Kayit);
    const red = kabul?.(yazilan.length) ?? null;
    return red !== null ? r.fulfill({ status: 400, json: { kod: 'DOGRULAMA', ...red } })
      : r.fulfill({ json: { belge: { id: 4, no: 'MK-ORN-004', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-22T10:00:00+03:00', kisiAd: 'ORN Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [7] } });
  });
  return yazilan;
}
const formu = (page: Page): Locator => page.getByRole('dialog', { name: 'Mal kabul', exact: true });
const kalem = (page: Page, no: number): Locator => formu(page).getByRole('group', { name: `Kalem ${String(no)}`, exact: true });
async function ekle(page: Page, no: number): Promise<void> {
  await formu(page).getByLabel('Sipariş ya da malzeme ara').fill(`ORN-SA-000${String(no)}`);
  await formu(page).getByRole('row', { name: new RegExp(`ORN-SA-000${String(no)}`) }).getByRole('button', { name: 'Ekle', exact: true }).click();
}
async function kutudan(page: Page, k: Locator): Promise<void> {
  await k.getByLabel(/^Fason kutusu/).selectOption('77');
  await k.locator('input').and(k.getByLabel(/^Giden malzeme/)).fill('flanş');
  await k.getByRole('option', { name: /ORN-MM-0040/ }).click();
}
const kabulEt = (page: Page): Locator => formu(page).getByRole('button', { name: /^Kabul et/ });
const tasmaz = async (page: Page): Promise<void> => {
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await formu(page).evaluate((e) => Math.max(0, ...[...e.querySelectorAll('.tc-stok-satir, .tc-stok-mk-siparis, .tc-stok-mk-kartsiz, .tc-stok-bilgi')].map((x) => x.scrollWidth - x.clientWidth)))).toBeLessThanOrEqual(1);
};

test('aramada rozetler ayırır; gönderilmemiş işte neden okunur, onaydan sonra bir istek gider', async ({ page, ac }) => {
  const yazilan = await hazirla(page);
  await ac('/stok/mal-kabul');
  const satiri = (no: number) => formu(page).getByRole('row', { name: new RegExp(`ORN-SA-000${String(no)}`) });
  await expect(satiri(301).locator('.tc-rozet')).toHaveText(['Malzeme'], { timeout: 15_000 });
  await expect(satiri(302).locator('.tc-rozet')).toHaveText(['Fason hizmet']);
  await expect(satiri(304).locator('.tc-rozet')).toHaveText(['Fason hizmet', 'Emri iptal']);
  await expect(satiri(302)).toContainText(/ORN Isıl işlem.*ORN Flanş sertleştirme.*ORN-MM-0040/);
  await tasmaz(page);
  await page.screenshot({ path: test.info().outputPath('arama.png') });
  await ekle(page, 302);
  const k = kalem(page, 1);
  await expect(k.getByText('Bu iş için fasona parça gönderilmedi; dönecek parça görünmüyor.', { exact: false })).toBeVisible();
  await expect(k.getByText('Dönen kart işlenen malzemeyle eşleşiyor.')).toHaveCount(0);
  await expect(kabulEt(page)).toBeDisabled();
  await expect(formu(page).getByText('Giden malzemeyi seçin.', { exact: false })).toBeInViewport({ ratio: 1 });
  await tasmaz(page);
  await page.screenshot({ path: test.info().outputPath('gonderilmedi.png') });
  await kutudan(page, k);
  await expect(formu(page).getByText('Fason işinin uyarısını onaylayın.', { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(kabulEt(page)).toBeDisabled();
  await k.getByRole('button', { name: 'Yine de kabul et' }).click();
  await kabulEt(page).click();
  await expect(page.getByText('MK-ORN-004 kaydedildi.')).toBeVisible();
  expect(yazilan.map((x) => x.satirlar)).toEqual([[expect.objectContaining({ siparisSatirId: 302, malzemeId: 921, fason: expect.objectContaining({ malzemeId: 921, konumId: 77 }) })]]);
});

test('gönderilmiş işte sayılar yazar, ek onay yok; iptal emirde uyarı var, bağlantı yetkisize çıkmaz', async ({ page, ac }) => {
  const yazilan = await hazirla(page);
  await ac('/stok/mal-kabul');
  await ekle(page, 303);
  await expect(kalem(page, 1).getByText('Fason işi: ORN-UE-0202 · OP 40 Isıl işlem · giden 10, dönen 4, firmada kalan 6')).toBeVisible();
  await expect(kabulEt(page)).toBeEnabled();
  await expect(formu(page).getByRole('button', { name: 'Yine de kabul et' })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('gonderilmis.png') });
  await ekle(page, 304);
  await expect(kalem(page, 2).getByText('ORN-UE-0203 emri iptal edildi.', { exact: false })).toBeVisible();
  await expect(kalem(page, 2).getByRole('link', { name: 'Siparişi aç' })).toHaveCount(0);
  await expect(kabulEt(page)).toBeDisabled();
  await expect(formu(page).getByText('2. kalemde giden malzemeyi seçin.', { exact: false })).toBeInViewport({ ratio: 1 });
  await kalem(page, 2).scrollIntoViewIfNeeded();
  await tasmaz(page);
  await page.screenshot({ path: test.info().outputPath('iptal.png') });
  expect(yazilan).toEqual([]);
});

test('sunucunun reddettiği alan kapalı bölümü açar ve alanın altında adıyla yazar; kartsız kalemde kart seçilir', async ({ page, ac }) => {
  const yazilan = await hazirla(page, (n) => (n === 1 ? { alan: 'satirlar.0.parti.dokumNo', mesaj: 'Döküm no zorunlu.' } : null));
  await ac('/stok/mal-kabul');
  await ekle(page, 305);
  const k = kalem(page, 1);
  await expect(k.getByText('Siparişte malzeme kartı yok: ORN Lama 20x5.', { exact: false })).toBeVisible();
  await kabulEt(page).click();
  await expect(k.locator('input').and(k.getByLabel(/^Malzeme/))).toBeFocused();
  await tasmaz(page);
  await page.screenshot({ path: test.info().outputPath('kartsiz.png') });
  await formu(page).getByRole('button', { name: 'Kalem 1: kaldır' }).click();
  await ekle(page, 301);
  await expect(kalem(page, 1).locator('details')).not.toHaveAttribute('open');
  await kabulEt(page).click();
  await expect(kalem(page, 1).getByText('Döküm no: Döküm no zorunlu.')).toBeInViewport({ ratio: 1 });
  await expect(kalem(page, 1).getByLabel('Döküm no')).toBeFocused();
  await tasmaz(page);
  await page.screenshot({ path: test.info().outputPath('alan-hatasi.png') });
  await kalem(page, 1).getByLabel('Döküm no').fill('ORN-D-1');
  await expect(formu(page).getByText('Döküm no zorunlu.', { exact: false })).toHaveCount(0);
  await kabulEt(page).click();
  await expect.poll(() => yazilan.length).toBe(2);
});

test('telefonda kalem kalem sayım, gönderilmemiş fason kalemini onaysız göndermez', async ({ page, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'akış yalnız telefonda');
  const yazilan = await hazirla(page);
  await ac('/stok/mal-kabul');
  await ekle(page, 301);
  await ekle(page, 302);
  await kutudan(page, kalem(page, 2));
  const say = async (): Promise<Locator> => {
    await formu(page).getByRole('button', { name: 'Kalem kalem say ve kabul et' }).click();
    const akis = page.getByRole('dialog', { name: 'Kalem kalem mal kabul' });
    await akis.getByRole('button', { name: '9', exact: true }).click();
    await akis.getByRole('button', { name: /Sonraki|Özet/ }).click();
    return akis;
  };
  let akis = await say();
  await expect(akis.getByRole('alert')).toHaveText('2. kalemde fason işinin uyarısını onaylayın. Bu sayımda görünmeyen: 2. kalem ORN-SA-000302.');
  await expect(akis.getByRole('button', { name: 'Kabul et', exact: true })).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('akis-engel.png') });
  await akis.getByRole('button', { name: 'Ayrıntılı gir' }).click();
  expect(yazilan).toEqual([]);
  await kalem(page, 2).getByRole('button', { name: 'Yine de kabul et' }).click();
  akis = await say();
  await akis.getByRole('button', { name: 'Kabul et', exact: true }).click();
  await expect(akis.getByText('Mal kabul kaydedildi')).toBeVisible();
  expect(yazilan.map((x) => x.satirlar.map((s) => s.siparisSatirId))).toEqual([[301, 302]]);
});
