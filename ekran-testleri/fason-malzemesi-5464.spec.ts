import { mkdirSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { acikSiparisSatirlariCevabi, depoSevkCevabi, fasonIsleriCevabi, fasonMalzemesiAyrintisi, hareketlerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5464: ilk operasyonu fason olan işin dönüşünde malzeme sorusu ve yanlış cevabın Yapılanlar'dan düzeltilmesi. Veriler sentetiktir (ORN-),
// sözleşmeye karşı doğrulanır; yazan uçlar sahtedir, gövdeleri ölçülür. Çekimler TMIV2_EKRAN_GORUNTU verilirse yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
if (GORUNTU) test.use({ deviceScaleFactor: 2 });
async function cek(page: Page, ad: string, proje: string): Promise<void> {
  if (!GORUNTU) return;
  mkdirSync(GORUNTU, { recursive: true });
  await page.screenshot({ path: `${GORUNTU}/${ad}-${proje.replace('g', '')}.png` });
}

const yer = (konumId: number, konum: string, parti: string | null, kaliteDurumu: 'serbest' | 'sartli', miktar: string) => ({ konumId, konum, partiId: parti === null ? null : konumId + 100, parti, kaliteDurumu, miktar });
const soru = (malzemeler: unknown[]) => ({ kod: 'ONAY_GEREKLI', mesaj: 'ORN soru.', ayrinti: fasonMalzemesiAyrintisi.parse({ fasonMalzemesi: [{ satir: 0, isEmriId: 77, emirNo: 'ORN-UE-0202', opNo: 10, adet: 9, malzemeler }] }) });
const CUBUK = {
  malzemeId: 1, kod: 'ORN-HM-0001', ad: 'ORN Yuvarlak çubuk çelik 60 mm sertleştirilmiş', birim: 'kg', gereken: '45', eksik: '5',
  satirlar: [yer(3, 'ORN-A-01-02', 'ORN-LOT-2026-0012', 'serbest', '30'), yer(4, 'ORN-B-04-01', 'ORN-LOT-2026-0015', 'sartli', '10')],
};
const CIVATA = { malzemeId: 2, kod: 'ORN-SF-0002', ad: 'ORN Cıvata M8', birim: 'adet', gereken: '18', eksik: '0', satirlar: [yer(5, 'ORN-C-02', null, 'serbest', '18')] };
const dussun = (m: typeof CUBUK | typeof CIVATA) => ({ malzemeId: m.malzemeId, karar: 'dussun', satirlar: m.satirlar.map((s) => ({ konumId: s.konumId, partiId: s.partiId, kaliteDurumu: s.kaliteDurumu, miktar: s.miktar })) });
const secenekleriOlc = async (kutu: Locator): Promise<number> => Math.min(...await kutu.locator('label').evaluateAll((l) => l.map((x) => x.getBoundingClientRect().height)));

test.describe('5464 fason dönüşünün malzemesi', () => {
  test.use({ hesap: 'ornek.depo' });
  test('mal kabulde soru: yerler, şart ve eksik okunur, seçilmeden kaydedilmez, cevap dönüşle gider, pencere taşmaz', async ({ page, ac }, bilgi) => {
    const yazilan: { satirlar: { fasonIsi: unknown }[] }[] = [];
    const TASINAN = { ...CUBUK, satirlar: [yer(6, 'ORN-B-05-01', 'ORN-LOT-2026-0012', 'serbest', '30'), CUBUK.satirlar[1]!] };
    await page.route('**/api/stok/depo-sevk', (r) => r.fulfill({ json: depoSevkCevabi.parse({ satirlar: [{
      kalemId: 41, is: 'kabul', kaynak: 'fason-donus', uretimEmriId: 9, emirNo: 'ORN-UE-0202', isEmriId: 77, opNo: 10, malzemeId: 921, malzemeAd: 'ORN Mil 40', adet: '9', kabulAdet: null,
      firmaId: 5, firmaAd: 'ORN Kesim', tasima: 'firma', tetiklendi: '2026-12-22T09:00:00+03:00', erken: false, siparisSatirId: null,
    }] }) }));
    await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsleriCevabi.parse({ isler: [{
      isEmriId: 77, emirNo: 'ORN-UE-0202', opNo: 10, adim: 'Kesim', gonderilen: 9, donen: 0, hurda: 0, donenKart: { malzemeId: 921, kod: 'ORN-MM-0040', ad: 'ORN Mil 40', birim: 'adet' }, statulu: true, donusYolu: 'gkk',
    }] }) }));
    await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: acikSiparisSatirlariCevabi.parse({ satirlar: [] }) }));
    await page.route('**/api/stok/mal-kabul', (r) => {
      const g = r.request().postDataJSON() as { satirlar: { fasonIsi: { malzemeler?: unknown } }[] };
      yazilan.push(g);
      return g.satirlar[0]!.fasonIsi.malzemeler === undefined ? r.fulfill({ status: 409, json: soru([CUBUK, CIVATA]) })
        : yazilan.length === 2 ? r.fulfill({ status: 409, json: soru([TASINAN]) })
        : r.fulfill({ json: { belge: { id: 4, no: 'MK-ORN-004', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-12-22T10:00:00+03:00', kisiAd: 'ORN Depocu', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] } });
    });
    await ac('/stok/mal-kabul?sevkKalemi=41');
    const form = page.getByRole('dialog', { name: 'Mal kabul' });
    await expect(form.getByRole('textbox', { name: /Dönen adet/ })).toHaveValue('9', { timeout: 15_000 });
    await form.getByRole('button', { name: 'Kabul et', exact: true }).click();
    const p = page.getByRole('dialog', { name: 'Malzeme stoktan düşülsün mü?' });
    await expect(p.getByText('ORN-B-04-01 · ORN-LOT-2026-0015 · şartlı')).toBeVisible();
    await expect(p.getByText(/^5 kg stokta bulunamadı/)).toBeVisible();
    await expect(p.getByRole('button', { name: 'Dönüşü kaydet' })).toBeDisabled();
    // Düğmenin neden kapalı olduğu, pencere kaydırılmadan görünür.
    await expect(p.getByText('Kaydetmek için 2 malzemede seçim yapın.')).toBeInViewport({ ratio: 1 });
    await cek(page, 'mal-kabul-soru', bilgi.project.name);
    await p.getByRole('radio', { name: 'Şimdi stoktan düşülsün' }).first().check();
    await p.getByRole('radio', { name: /Zaten düşülmüş/ }).last().check();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await p.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await secenekleriOlc(p), 'seçenek dokunma boyu').toBeGreaterThanOrEqual(40);
    await cek(page, 'mal-kabul-secili', bilgi.project.name);
    await p.getByRole('button', { name: 'Dönüşü kaydet' }).click();
    await expect.poll(() => yazilan.length).toBe(2);
    expect(yazilan[1]!.satirlar[0]!.fasonIsi).toEqual({ isEmriId: 77, malzemeler: [dussun(CUBUK), { malzemeId: 2, karar: 'dusuldu' }] });
    // Stok arada değişti: yalnız yeri değişen malzeme, nedeni söylenerek yeniden sorulur.
    await expect(p.getByText('Stok bu arada değişti')).toBeInViewport({ ratio: 1 });
    await expect(p.getByText('ORN-B-05-01 · ORN-LOT-2026-0012')).toBeVisible();
    await expect(p.getByText('Kaydetmek için 1 malzemede seçim yapın.')).toBeInViewport({ ratio: 1 });
    expect(await p.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await cek(page, 'mal-kabul-yeniden', bilgi.project.name);
    await p.getByRole('radio', { name: 'Şimdi stoktan düşülsün' }).check();
    await p.getByRole('button', { name: 'Dönüşü kaydet' }).click();
    await expect.poll(() => yazilan.length).toBe(3);
    expect(yazilan[2]!.satirlar[0]!.fasonIsi).toEqual({ isEmriId: 77, malzemeler: [{ malzemeId: 2, karar: 'dusuldu' }, dussun(TASINAN)] });
    await expect(p).toHaveCount(0);
  });
});

test.describe('5464 yanlış cevabın düzeltilmesi', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test("Yapılanlar'da malzeme sonradan düşülür ve geri konur; pencereler taşmaz", async ({ page, ac }, bilgi) => {
    const satir = (id: number, eylem: 'dus' | 'geri_koy') => ({
      id, zaman: '2026-12-22T10:00:00+03:00', tur: eylem === 'dus' ? 'giris' : 'transfer', malzemeId: 1, malzemeAd: 'ORN Yuvarlak çubuk çelik 60 mm', birim: 'kg', partiId: null, partiEtiketi: null,
      kaynakKonumKod: eylem === 'dus' ? null : 'ORN-A-01-02', hedefKonumKod: 'ORN-F-01', miktar: '45', onayliEksi: false, girisKaynagi: eylem === 'dus' ? 'uretim' : null, cikisNedeni: null, uretimEmriId: 9, emirNo: 'ORN-UE-0202',
      geriAlinanId: null, geriAlindi: false, fisId: null, fisNo: null, kisiAd: 'ORN Depocu', aciklama: null, kaynakStatuId: null, hedefStatuId: null, otomatik: true, fasonMalzemesi: { eylem, kalan: '45' },
    });
    const yazilan: unknown[] = [];
    await page.route(/\/api\/stok\/hareketler(\?|$)/, (r) => r.fulfill({ json: hareketlerCevabi.parse({ satirlar: [satir(5, 'dus'), satir(6, 'geri_koy')], toplam: 2, sayfa: 1, sayfaBoyu: 50 }) }));
    await page.route('**/api/stok/hareketler/*/fason-malzemesi', (r) => {
      const g = r.request().postDataJSON() as { malzemeler?: unknown };
      yazilan.push(g);
      return r.request().url().includes('/5/') && g.malzemeler === undefined ? r.fulfill({ status: 409, json: soru([CUBUK]) }) : r.fulfill({ json: { hareketIdler: [9], onayliEksi: false } });
    });
    await ac('/stok?bolum=yapilanlar');
    await page.getByRole('button', { name: 'Malzemeyi düş' }).click({ timeout: 15_000 });
    const dus = page.getByRole('dialog', { name: 'Malzemeyi stoktan düş' });
    await dus.getByRole('button', { name: 'Yerleri göster' }).click();
    await expect(dus.getByText('ORN-A-01-02 · ORN-LOT-2026-0012')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, 'yapilanlar-dus', bilgi.project.name);
    await dus.getByRole('button', { name: 'Stoktan düş' }).click();
    await expect(dus).toHaveCount(0);
    await page.getByRole('button', { name: 'Malzemeyi geri koy' }).click();
    const koy = page.getByRole('dialog', { name: 'Malzemeyi geri koy' });
    await expect(koy.getByText('Boş bırakılırsa düştüğü yere konur: ORN-A-01-02.')).toBeVisible();
    await cek(page, 'yapilanlar-geri-koy', bilgi.project.name);
    await koy.getByRole('button', { name: 'Geri koy', exact: true }).click();
    await expect(koy).toHaveCount(0);
    expect(yazilan).toEqual([{}, { malzemeler: [dussun(CUBUK)] }, {}]);
  });
});
