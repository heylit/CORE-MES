import type { Page } from '@playwright/test';
import { islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, kontrolKutusu, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5812: bitmiş işin eksisi Depo işlerinde işin adıyla durur; "Gönder" pencereyi raf, lot, iş, adım, istasyon ve miktar seçili açar.
// Okumalar tarayıcıda uydurulur (ORN-), sunucuya yazma gitmez.
test.use({ hesap: 'ornek.depo' });
const [HM, RAF, LOT, EMIR, TORNA] = [948940, 948933, 948941, 948950, 948931];
const eksi = (n: number, ek: object) => ({
  anahtar: `kapali-eksi:${String(n)}:${String(HM)}:21:0`, tur: 'uyari', no: `ORN-UE-0${String(n)}`, ozet: 'Bitmiş işin malzemesi verilmemiş', malzeme: 'ORN çelik mil Ø40', malzemeKod: 'ORN-K-1', kalite: 'ORN C45', olcu: 'Ø40', miktar: '25', birim: 'kg',
  nereden: null, nereye: 'ORN Torna 1', aciklama: '', durum: 'Eksi', ton: 'hata', zaman: '2026-12-10T08:00:00Z', kimden: 'ORN Planlamacı', eylemler: [{ anahtar: 'incele', kayitId: HM }], etiket: null,
  proje: { id: 1, kod: '26-ORN-001', ad: 'ORN proje' }, emir: { id: n, no: `ORN-UE-0${String(n)}`, urun: 'ORN mil', opNo: null }, ...ek,
});
const iseGonder = { konumId: RAF, konumKod: 'ORN-R1-04', malzemeId: HM, partiId: LOT, uretimEmriId: EMIR, istasyonId: TORNA, miktar: '20.5' };
const CEVAP = islerCevabi.parse({
  satirlar: [
    eksi(201, { nereden: 'ORN-R1-04', aciklama: 'Depodan bu iş adına gönderilip alınınca kapanır.', iseGonder, eylemler: [{ anahtar: 'ise-gonder', kayitId: EMIR }], miktar: '20.5' }),
    eksi(202, { nereden: 'ORN-R1-04', iseGonder, neden: 'Önce istasyondaki 5 kg malzemeyi depoya geri gönderin.', eylemler: [{ anahtar: 'ise-gonder', kayitId: EMIR }, { anahtar: 'incele', kayitId: HM }],
      aciklama: 'İstasyonda iş yazılmadan gelmiş malzeme var. Bu iş için geldiyse önce 5 kg malzemeyi depoya geri gönderin, sonra bu iş adına gönderin. Malzeme işlendiyse taşınmaz, yalnız kaydı düzelir. Kalan 20 kg depodan bu iş adına gönderilir.' }),
    eksi(203, { ozet: 'İptal edilen işin malzemesi verilmemiş', neden: 'Depodaki malzeme başka işlere ayrılı.', aciklama: 'Depodaki malzeme başka işlere ayrılı. Bu işe gönderilemiyor.' }),
    eksi(204, { durum: 'Yolda', ton: 'bilgi', aciklama: 'Malzeme yolda; istasyonda alınınca kapanır.', eylemler: [] }),
    eksi(205, { anahtar: 'pano:eksi', no: '1', ozet: '1 malzeme eksi bakiyede', malzeme: null, malzemeKod: null, miktar: null, birim: null, emir: null, zaman: null, kimden: null, eylemler: [{ anahtar: 'incele', kayitId: null }] }),
  ],
  sayilar: { mal_kabul: 0, sevk: 0, transfer: 0, istek: 0, teslim: 0, fason: 0, sayim: 0, uyari: 5, uretim: 0, fazla: 0 }, okunamayanlar: [],
});
const lot = { malzemeId: HM, kod: 'ORN-K-1', ad: 'ORN çelik mil Ø40', partiId: LOT, partiEtiketi: 'ORN-L-9', statuId: null, miktar: '40', birim: 'kg' };
async function kur(page: Page): Promise<void> {
  const oku = (yol: string, json: object) => page.route((u) => u.pathname === `/api${yol}`, (r) => r.fulfill({ json }));
  await oku('/stok/isler', CEVAP);
  await oku('/stok/teslim-kutusu', { gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [], hedefIstasyonlar: [{ id: TORNA, kod: 'ORN-T1', ad: 'ORN Torna 1' }], depoKonumlari: [{ id: 948934, kod: 'ORN-KABUL', ad: 'ORN Mal kabul' }],
    araAlanlar: [], buradakiIstasyonId: null, harita: null, zemin: null });
  await oku('/stok/teslim-kutusu/yerdeki-stok', { satirlar: [lot, { ...lot, miktar: '20.5', uretimEmriId: EMIR, emirNo: 'ORN-UE-0201', rezervPayi: true, kapaliIs: 'bitti' }] });
  await oku(`/adimli-emirler/${String(EMIR)}`, { emir: { emirNo: 'ORN-UE-0201', isEmirleri: [{ id: 948960, opNo: 10, ad: 'ORN tornalama', istasyon: { id: TORNA, ad: 'ORN Torna 1' }, durum: 'tamam' }] } });
}

for (const buyuk of [false, true]) test(`5812: satır işi, miktarı ve nedeni söyler; Gönder hazır açılır${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
  const tablo = bilgi.project.name !== 'g360';
  await kur(page);
  const giden: unknown[] = [];
  await page.route('**/api/stok/teslimler/gonder', (r) => { giden.push(r.request().postDataJSON()); return r.fulfill({ status: 400, json: { kod: 'DOGRULAMA', mesaj: 'Bu iş bitti; seçilen istasyonda bu hammaddeden eksiği yok.' } }); });
  if (buyuk) await yazi130(page);
  await ac('/stok');
  const satir = (n: number) => page.locator(`tr[data-satir="kapali-eksi:${String(n)}:${String(HM)}:21:0"]`);
  await expect(satir(201)).toBeVisible();
  const resim = async (ad: string) => { await page.screenshot({ path: `/tmp/tmiv2-ekran/5812-${bilgi.project.name}-${ad}${buyuk ? '-130' : ''}.png` }); };
  // Kimin olduğu, nedeni ve düğme yana kaydırmadan görünür.
  for (const [n, metinler, dugme] of [[201, [tablo ? 'Bitmiş işin malzemesi verilmemiş · ORN-K-1' : 'Bitmiş işin malzemesi verilmemiş', '20,5 kg'], 'Gönder'], [202, ['Önce istasyondaki 5 kg malzemeyi depoya geri gönderin.'], 'Gönder'], [203, ['Depodaki malzeme başka işlere ayrılı.'], 'Aç']] as const) {
    await satir(n).scrollIntoViewIfNeeded();
    for (const m of metinler) await expect(satir(n).getByText(m, { exact: tablo }).filter({ visible: true }).first()).toBeInViewport();
    await expect(satir(n).getByRole('button', { name: dugme, exact: true }).first()).toBeInViewport();
  }
  await expect(satir(204).getByRole('button', { name: /Gönder|Aç/ })).toHaveCount(0);
  if (tablo) expect(await page.locator('.tc-tablo-kap').first().evaluate((e) => e.scrollLeft)).toBe(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim('1-liste');
  await satir(201).getByRole('button', { name: 'Gönder', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Malzeme ver' });
  for (const [etiket, secili] of [['Üretim emri', 'ORN-UE-0201'], ['Operasyon', 'OP 10'], ['Nereden', 'ORN-R1-04'], ['Malzeme', '20,5 kg']] as const) await expect(panel.getByRole('button', { name: new RegExp(`^${etiket}: (?!QR)`) })).toContainText(secili);
  await expect(panel.getByRole('textbox', { name: /^Miktar/ })).toHaveValue('20,5');
  await expect(panel.getByText('Burada 20,5 kg var')).toBeVisible();
  await expect(panel.getByText(/Bu iş bitti ama eksiği kaldı/)).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await panel.getByRole('textbox', { name: /^Miktar/ }).scrollIntoViewIfNeeded();
  await resim('2-pencere');
  const yenile = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/stok/isler');
  await panel.getByRole('button', { name: 'Etiket bas ve teslim et' }).click();
  await kontrolKutusu(page).getByRole('button', { name: 'Etiket bas ve teslim et' }).click();
  await yenile;
  await expect(page.getByText(/seçilen istasyonda bu hammaddeden eksiği yok/).first()).toBeVisible();
  expect(giden).toMatchObject([{ malzemeId: HM, partiId: LOT, miktar: '20.5', kaynak: { konumId: RAF }, hedef: { istasyonId: TORNA }, uretimEmriId: EMIR, isEmriId: 948960 }]);
});

// Eksinin işleri miktar sütununu genişletmez: uzun emir numarasında ve büyük yazıda eksi yana kaydırmadan okunur.
const BAKIYE = { malzemeId: HM, malzemeAd: 'ORN çelik mil Ø40', ilkGiris: '2026-12-10T08:00:00+03:00', ambalaj: null, statuId: null };
const KART = {
  satir: { malzemeId: HM, ad: 'ORN çelik mil Ø40', stokKodu: 'ORN-K-1', tur: 'hammadde', birim: 'kg', toplam: '20', serbest: '20', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'eksi', konumSayisi: 2, konumlar: [{ kod: 'IST-1', katNo: null, miktar: '-20' }], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null },
  bakiyeler: [
    { ...BAKIYE, id: 13, konumId: 9, konumKod: 'IST-1', partiId: null, partiEtiketi: null, miktar: '-20.000', eksiIsler: [{ uretimEmriId: 201, emirNo: 'ORN-MM-00001-26-12-004', durum: 'bitti', miktar: '20.5' }, { uretimEmriId: 209, emirNo: 'ORN-MM-00001-26-12-009', durum: 'acik', miktar: '4.5' }] },
    { ...BAKIYE, id: 14, konumId: RAF, konumKod: 'ORN-R1-04', partiId: LOT, partiEtiketi: 'ORN-L-9', miktar: '40.000' },
  ],
  ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [], statuKirilimi: [], tanimliStatuler: [], rezerveler: [], bekleyenler: [],
};
for (const [en, buyuk] of [[0, false], [0, true], [280, false]] as const) test(`5812: malzeme kartında eksi ve işleri görünür${en === 0 ? '' : ` (${String(en)})`}${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
  test.skip(en === 280 && bilgi.project.name !== 'g360');
  if (en !== 0) await page.setViewportSize({ width: en, height: 800 });
  await page.route((u) => u.pathname === `/api/stok/malzemeler/${String(HM)}`, (r) => r.fulfill({ json: KART }));
  if (buyuk) await yazi130(page);
  await ac(`/stok/malzemeler/${String(HM)}`);
  const tablo = page.getByRole('table', { name: 'Bakiye satırları' });
  for (const m of ['-20', '40']) { const h = tablo.getByText(m, { exact: true }); await h.scrollIntoViewIfNeeded(); await expect(h).toBeInViewport({ ratio: 1 }); }
  expect(await page.locator('.tc-tablo-kap').filter({ has: tablo }).evaluate((e) => e.scrollLeft)).toBe(0);
  const isi = page.getByText('ORN-MM-00001-26-12-004 (bitti): 20,5 kg eksik');
  await isi.scrollIntoViewIfNeeded();
  await expect(isi).toBeInViewport({ ratio: 0.95 });
  await expect(page.getByText('Toplam eksik 25 kg. Burada başka işin 5 kg malzemesi durduğu için -20 kg görünüyor.')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
