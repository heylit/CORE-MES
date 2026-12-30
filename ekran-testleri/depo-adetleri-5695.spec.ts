import { islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5695: Depo işlerinde Hazır, Giden, Dönen, Firmada ve hep yazılı duran "Gönder" ile "Kabul et". Okuma sahtedir (ORN-), sözleşmeye karşı
// doğrulanır; adetlerin kendisi sunucu testindedir (is-adetleri.test.ts).
test.use({ hesap: 'ornek.depo' });
const adet = (hazir: number, giden: number, donen: number | null, firmada: number | null, ek: object = {}) => ({ hazir, giden, donen, hurda: donen === null ? null : 0, firmada, ...ek });
const GONDER = { anahtar: 'fasona-gonder', kayitId: null }, KABUL = { anahtar: 'kabul-et', kayitId: 108 }, ALAN = { anahtar: 'alana-al', kayitId: 77 };
const pasif = (anahtar: string, neden: string) => ({ anahtar, neden });
const IPTAL = 'Emir iptal, parça gönderilmedi; siparişi satın alma kapatır.';
const is = (n: number, ek: object) => ({
  anahtar: `fason:${String(n)}`, tur: 'fason', no: `ORN-SA-00021${String(n)}`, ozet: 'ORN Isıl işlem', malzeme: `ORN Mil ${String(n)}0`, malzemeKod: `ORN-K-${String(n)}`, kalite: 'ORN C45', olcu: 'Ø40', miktar: '10', birim: 'adet',
  nereden: 'Depo', nereye: 'ORN Isıl İşlem', aciklama: 'ORN-SA · 10 adet', durum: 'Gidecek', ton: 'bilgi', zaman: `2026-12-1${String(n)}T08:00:00Z`, kimden: 'ORN Freze', eylemler: [], birak: `fason:${String(n)}`, etiket: null,
  emir: { id: n, no: `ORN-UE-020${String(n)}`, urun: 'ORN Mil', opNo: 20 }, ...ek,
});
const CEVAP = islerCevabi.parse({
  satirlar: [
    is(1, { adetler: adet(4, 0, 0, 0), eylemler: [GONDER, ALAN], pasifEylemler: [pasif('kabul-et', 'Önce gönderilir.')] }),
    is(2, { durum: 'Fasonda', ton: 'uyari', adetler: adet(0, 4, 1, 3), eylemler: [KABUL], pasifEylemler: [pasif('fasona-gonder', 'Hazır parça kalmadı.')] }),
    is(3, { durum: 'Fasonda', ton: 'uyari', adetler: adet(6, 4, 1, 3), eylemler: [GONDER, KABUL, ALAN] }),
    is(4, { adetler: adet(0, 0, 0, 0), emirIptal: true, pasifEylemler: [pasif('fasona-gonder', IPTAL), pasif('kabul-et', IPTAL)] }),
    is(5, { durum: 'Teslim alınacak', adetler: adet(7, 0, 0, 0), birakilan: { adet: 4, bilgi: null, yerler: [] }, eylemler: [{ anahtar: 'fason-teslim-al', kayitId: 5 }, GONDER, ALAN], pasifEylemler: [pasif('kabul-et', 'Önce gönderilir.')] }),
    is(6, { anahtar: 'urun:6', tur: 'sevk', birak: 'urun:6', urunCikisi: true, durum: 'Hazır', ton: 'tamam', nereye: 'ORN Müşteri', adetler: adet(7, 3, null, null), enCokGonderilir: 7, eylemler: [{ anahtar: 'sevkiyata-birak', kayitId: null }] }),
    is(7, { anahtar: 'siparis:7', tur: 'mal_kabul', birak: undefined, emir: undefined, durum: 'Bekliyor', miktar: '51', birim: 'kg', eylemler: [{ anahtar: 'kabul-et', kayitId: 7 }] }),
  ],
  sayilar: { mal_kabul: 1, sevk: 1, transfer: 0, istek: 0, teslim: 0, fason: 5, sayim: 0, uyari: 0, uretim: 0, fazla: 0 }, okunamayanlar: [],
});

for (const buyuk of [false, true]) test(`5695: iki düğme kaydırmadan okunur ve basılır, pasif düğme iş açmaz${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
  await page.route('**/api/stok/isler', (r) => r.fulfill({ json: CEVAP }));
  if (buyuk) await yazi130(page);
  await ac('/stok');
  const satir = (n: number) => page.locator(`tr[data-satir="fason:${String(n)}"]`);
  await expect(satir(1)).toBeVisible();
  if (buyuk) expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), 'yazı gerçekten büyüdü').toBe('20.8px');
  const telefon = bilgi.project.name === 'g360';
  const ekran = page.viewportSize()!;
  for (const n of [1, 2, 3, 4, 5]) {
    const [gonder, kabul] = [satir(n).getByRole('button', { name: 'Gönder', exact: true }), satir(n).getByRole('button', { name: 'Kabul et', exact: true })];
    await gonder.scrollIntoViewIfNeeded();
    const [g, k] = [(await gonder.boundingBox())!, (await kabul.boundingBox())!];
    if (telefon) expect(k.y, 'telefonda alt alta').toBeGreaterThanOrEqual(g.y + g.height);
    else expect([Math.abs(k.y - g.y) < 2, k.x >= g.x + g.width], 'yan yana, önce Gönder').toEqual([true, true]);
    for (const d of [g, k]) {
      expect([d.x >= 0, d.x + d.width <= ekran.width], `satır ${String(n)} düğmesi ekranda`).toEqual([true, true]);
      if (telefon) expect(d.height).toBeGreaterThanOrEqual(44);
    }
    for (const d of [gonder, kabul]) expect(await d.evaluate((e) => e.scrollWidth <= e.clientWidth), 'düğme yazısı kesilmez').toBe(true);
  }
  // Aynı düğme her satırda aynı yerdedir.
  const xler = await Promise.all((telefon ? [1, 2, 3, 4] : [1, 2, 3, 4, 5]).map(async (n) => Math.round((await satir(n).getByRole('button', { name: 'Kabul et', exact: true }).boundingBox())!.x)));
  expect(new Set(xler).size).toBe(1);
  if (telefon) await expect(satir(2).getByText('Hazır 0')).toBeVisible();
  else {
    await expect(satir(2).locator('td[data-sutun="firmada"]')).toHaveText('3');
    const kisa = satir(2).getByText('Hazır 0 · Firmada 3', { exact: true });
    await satir(2).getByRole('button', { name: 'Gönder', exact: true }).scrollIntoViewIfNeeded();
    expect([(await kisa.boundingBox())!.x + (await kisa.boundingBox())!.width <= ekran.width, await kisa.evaluate((e) => e.scrollWidth <= e.clientWidth)], 'adet satırı yana kaydırmadan okunur').toEqual([true, true]);
  }
  const kapali = satir(1).getByRole('button', { name: 'Kabul et', exact: true });
  await expect(kapali).toHaveAccessibleDescription('Önce gönderilir.');
  await kapali.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(satir(4).locator(telefon ? '.tc-kisa-not' : '.tc-stok-neden').last()).toHaveText(IPTAL);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
