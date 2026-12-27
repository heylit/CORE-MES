import type { SevkiyatIsi, SevkiyatIsleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5104 D1: bütün sevkiyat işleri tek tabloda. Satırlar ağ katmanında uydurmadır (ORN- veri); veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

const UZUN = 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması';
const satir = (n: number, ek: Partial<SevkiyatIsi> = {}): SevkiyatIsi => ({
  anahtar: `kalem:${String(n)}`, kaynak: 'urun', yon: 'gidis', asama: 'planlandi', durum: 'aracta', kalemId: n, hazirTarihi: null, istenenTarih: null, uretimEmriId: 60 + n,
  emirNo: `ORN-UE-${String(n)}`, isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: `ORN-SIP-${String(n)}`, malzemeNo: 5, malzemeAd: 'ORN Mil', adet: '10', birim: 'adet',
  firmaId: 9, firmaAd: UZUN, noktaId: 3, tasima: 'biz', elleTuru: null, aciklama: null, is: { id: n, tarih: '2026-12-01', durum: 'planlandi', tetiklendi: null }, depo: null, erken: null,
  sonYazan: { zaman: '2026-12-01T08:00:00+03:00', kisiAd: 'ORN Planlama Görevlisi', yer: 'tum-isler' }, bagliAnahtar: null, aractaKaldi: false, olcu: 'Ø40 x 210', belgeNo: null,
  yer: { noktaId: 3, ad: UZUN, adres: 'ORN Organize Sanayi Bölgesi 12. Cadde No: 34' }, kilogram: '248.00', palet: 1, paletOrtak: false, saat: { enErken: '10:00', enGec: '12:00' },
  arac: { id: 1, ad: 'ORN Kamyonet', plaka: null, sira: 1, onayli: false, sofor: null, yolaCikis: null, seferNo: 1 }, yapilamadi: null, ...ek,
});
const HAZIR = { asama: 'hazir', durum: 'hazir', kalemId: null, is: null, arac: null, tasima: null, saat: null, kilogram: null, palet: null, sonYazan: null } as const;
const cevap: SevkiyatIsleriCevabi = { satirlar: [
  satir(1, { ...HAZIR, anahtar: 'siparis:1', kaynak: 'siparis', emirNo: null, uretimEmriId: null, adet: '412.5' }),
  satir(2, { ...HAZIR, anahtar: 'siparis:2', kaynak: 'siparis', emirNo: null, uretimEmriId: null, adet: '1030' }),
  satir(3, { ...HAZIR, anahtar: 'siparis:3', kaynak: 'siparis', emirNo: null, uretimEmriId: null, adet: '12345.75', birim: 'kg' }),
  satir(4, { adet: '1234567', arac: { id: 2, ad: 'ORN Uzun Adlı Kamyonet 06', plaka: null, sira: 12, onayli: false, sofor: null, yolaCikis: null, seferNo: 2 } }),
  // 5158: uzun iş emri numarası telefonda kartı taşırmaz.
  satir(5, { emirNo: 'ORN-UE-2026-000123/12-PARTI-UZUN-NUMARA', kaynak: 'fason', opNo: 40, adim: 'Isıl işlem ve taşlama', asama: 'depoda', durum: 'onayli' }),
  satir(6, { asama: 'tamamlandi', durum: 'yuklendi', aractaKaldi: true, depo: { kisiAd: 'ORN Depo Görevlisi', zaman: '2026-12-01T08:20:00+03:00', kabulAdet: null }, arac: null, yapilamadi: { sayi: 1, not: 'ORN kapalıydı', aracAd: 'ORN Kamyonet' } }),
] };

test.beforeEach(async ({ page }) => { await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => r.fulfill({ json: cevap })); });

for (const yazi of [100, 130]) {
  test(`tablo ve açılan satır taşmaz, miktarın rakamı bölünmez (yazı %${String(yazi)})`, async ({ page, ag, ac }) => {
    if (yazi === 130) await yazi130(page);
    await ac('/sevkiyat/tum-isler');
    const tablo = page.getByRole('table', { name: 'Sevkiyat işleri' });
    await expect(page.getByRole('group', { name: 'Gün' }).getByRole('button', { name: 'Bugün 6' })).toBeVisible();
    await expect(tablo.getByText('ORN Mil', { exact: true })).toHaveCount(6);
    // 4833: "1.03 / 0 adet" 1,03 gibi okunuyordu.
    for (const rakam of ['412,5 adet', '1.030 adet', '12.345,8 kg', '1.234.567 adet']) {
      const satirSayisi = await tablo.getByText(rakam).first().evaluate((h, uzunluk) => {
        const r = document.createRange();
        r.setStart(h.firstChild!, 0); r.setEnd(h.firstChild!, uzunluk);
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
      }, rakam.indexOf(' '));
      expect(satirSayisi, rakam).toBe(1);
    }
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await tablo.getByRole('button', { name: /^Aç: / }).first().click();
    await expect(page.getByRole('list', { name: 'İşin yolu' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'ayrıntı açıkken yatay taşma').toBeLessThanOrEqual(0);
    expect(await kutusundanTasanlar(page, '.tc-si-iki, .tc-si-durum *, .tc-si-eylem, .tc-si-ayrinti, .tc-si-ayrinti section, .tc-si-suzgec > *'), 'kutusundan taşan').toEqual([]);
    // Komşu sütunun üstüne binen uzun yazı belge ölçüsünde görünmez.
    expect(await page.locator('.tc-si-ayrinti section').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)), 'ayrıntıda taşan bölüm').toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
}

for (const yazi of [100, 130]) {
  test(`bütün işlem düğmeleri ve üç nokta menüleri tablo kaydırmadan görünür (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    await ac('/sevkiyat/tum-isler');
    const dugmeler = page.getByRole('table', { name: 'Sevkiyat işleri' }).locator('.tc-si-eylem button');
    await expect(page.getByRole('button', { name: /: diğer işlemler$/ }).first()).toBeAttached();
    for (const dugme of await dugmeler.all()) {
      await dugme.scrollIntoViewIfNeeded();
      const kesik = await dugme.evaluate((d) => { const k = d.closest('.tc-tablo-kap')!; k.scrollLeft = 0; const b = d.getBoundingClientRect(), s = k.getBoundingClientRect(); return Math.round(Math.max(0, b.right - s.right, s.left - b.left)); });
      expect(kesik, await dugme.evaluate((d) => d.getAttribute('aria-label') ?? d.textContent)).toBe(0);
    }
  });
}

test('işlem düğmesi tabloyu kaydırmadan görünür ve basılır', async ({ page, ac }) => {
  await ac('/sevkiyat/tum-isler');
  const dugme = page.getByRole('button', { name: 'Araca ver' }).first();
  await dugme.scrollIntoViewIfNeeded();
  await expect(dugme).toBeInViewport({ ratio: 1 });
  expect(await page.locator('.tc-tablo-kap').first().evaluate((k) => k.scrollLeft)).toBe(0);
  await dugme.click();
  await expect(page.getByRole('dialog', { name: /işini araca ver$/ })).toBeVisible();
});

// 5276: tablo telefonda kartlara döner, başlıktaki seçim kutusu görünmez; aynı iş çubuktaki düğmeyle yapılır.
for (const yazi of [100, 130]) {
  test(`toplu seçim: bütün işler seçilir ve araca verme penceresi hepsini alır; çubuk taşmaz (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    await ac('/sevkiyat/tum-isler');
    const tablo = page.getByRole('table', { name: 'Sevkiyat işleri' });
    await expect(tablo.getByText('ORN Mil', { exact: true })).toHaveCount(6);
    const kutular = tablo.locator('tbody').getByRole('checkbox');
    await kutular.first().check();
    const cubuk = page.getByRole('toolbar', { name: 'Sevkiyat işleri: toplu işlem' });
    const dugme = page.getByRole('button', { name: 'Tümünü seç (6)' });
    if (page.viewportSize()!.width === 360) {
      await expect(page.getByRole('checkbox', { name: /Tümünü seç/ })).toHaveCount(0);
      await expect(dugme).toBeInViewport({ ratio: 1 });
      const once = (await cubuk.boundingBox())!.height;
      await dugme.click();
      await expect(dugme).toBeDisabled();
      expect((await cubuk.boundingBox())!.height, 'seçince çubuğun boyu').toBe(once);
    } else {
      await expect(dugme).toHaveCount(0);
      await page.getByRole('checkbox', { name: /Tümünü seç/ }).check();
    }
    for (const k of await kutular.all()) await expect(k).toBeChecked();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    // Yazma sayısıyla sorulur; vazgeçince istek gitmez ve seçim durur.
    let yazma = 0;
    await page.route('**/api/sevkiyat/tum-isler/serbest-birak', (r) => { yazma += 1; return r.abort(); });
    await cubuk.getByRole('button', { name: 'Firma taşır', exact: true }).click();
    const onay = page.getByRole('dialog', { name: '3 iş firma taşır diye yazılsın mı?' });
    await expect(onay.getByText(/^3 iş atlanacak/)).toBeInViewport({ ratio: 1 });
    await expect(onay.getByRole('button', { name: 'Firma taşır', exact: true })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge, 'onay açıkken yatay taşma').toBeLessThanOrEqual(0);
    await onay.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(onay).toHaveCount(0);
    expect(yazma).toBe(0);
    for (const k of await kutular.all()) await expect(k).toBeChecked();
    const ver = cubuk.getByRole('button', { name: 'Araca ver', exact: true });
    await expect(ver).toBeInViewport({ ratio: 1 });
    await ver.click();
    await expect(page.getByRole('dialog', { name: /işi araca ver$/ })).toBeVisible();
  });
}
