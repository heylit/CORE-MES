import type { Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';

// 4808: iş bitince "İş emri tamamlandı" özeti, biten emrin bu istasyona yoldaki alınmamış teslimini gösterir. Paket, durum ve teslim
// tarayıcıda uydurulur (ORN- sentetik); teslim al ve sonuç yazmaları yakalanır, önizleme veritabanına yazma gitmez.
const EMIR = 9908;
const paket = {
  id: 'ekran-4808', no: 'UE-ORN-4808', opType: 'cnc', st: {}, partNo: 'ORN-PRC-8', part: 'ORN gövde', rev: 'A', op: 'Op 20 · Freze (CNC)', machine: 'ORN-TORNA-1',
  target: 8, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [],
  tmi: { emirId: EMIR, oncullu: true, saglam: 8 }, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
const uc = (kod: string, ad: string, istasyonId: number) => ({ tur: 'istasyon', konumId: istasyonId, kod, ad, istasyonId });
const teslim = (id: number, malzemeAd: string, miktar: string) => ({
  id, no: `TS-ORN-${String(id)}`, malzemeId: 8, malzemeAd, miktar, partiId: null, statuId: null, kaynak: uc('ORN-TESTERE-1', 'ORN Testere', 2), hedef: uc('ORN-TORNA-1', 'ORN Torna 1', 1),
  uretimEmriId: EMIR, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'ORN Operatör', kapatanAd: null, aliciAd: null,
  gonderim: '2026-12-22T08:00:00.000Z', kapanis: null, surum: 1,
});
const cikan = { malzemeId: 9, kod: 'ORN-PRC-8', ad: 'ORN gövde', partiId: null, partiEtiketi: null, statuId: null, miktar: '8', yolda: '0', uretimEmriId: EMIR, getiren: null, gelis: null,
  koken: 'uretim', sonraki: null, sonrakiYok: 'son-adim' };

async function ozetiAc(page: Page, ac: (yol: string) => Promise<void>, id: string, teslimVar = true): Promise<{ govdeler: unknown[] }> {
  const h = { yolda: !teslimVar ? [] : [teslim(1, 'ORN çok uzun adlı yarı mamul gövde parçası, ön işlenmiş ve çapağı alınmış', '5'), teslim(2, 'ORN çubuk', '3')], govdeler: [] as unknown[] };
  const p = { ...paket, id };
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await page.route('**/api/arkon/belgeler/results/*/yaz', (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: Date.now() } }));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => r.fulfill({ json: { eklenen: 0, reddedilen: [], uyarilar: [] } }));
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: p.id, surum: 1, govde: p }] } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: p.id, surum: 1,
    govde: { id: p.id, no: p.no, state: 'running', good: 8, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } }] } }));
  await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: {
    istasyon: { id: 1, kod: 'ORN-TORNA-1', ad: 'ORN Torna 1' }, gelen: { bekleyen: [], yolda: h.yolda }, cikan: [cikan], edilen: [] } }));
  // İlk alma sunucunun onay istediği hâl (eksiye düşecek stok); onayla ikinci istekte geçer.
  await page.route('**/api/stok/teslimler/*/teslim-al', (r) => {
    const g = r.request().postDataJSON() as { onay?: boolean };
    h.govdeler.push(g);
    if (h.govdeler.length === 1) return r.fulfill({ status: 409, json: { kod: 'ONAY_GEREKLI', mesaj: 'ORN stok eksiye düşer', ayrinti: { mevcut: '2' } } });
    h.yolda = h.yolda.slice(1);
    return r.fulfill({ json: { teslim: teslim(1, 'ORN', '5') } });
  });
  await ac('/uretim-terminali');
  const bitir = page.getByRole('button', { name: /bitir/i }).first();
  await expect(bitir).toBeEnabled();
  const b = (await bitir.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1600);
  await page.mouse.up();
  await expect(page.getByText('İş emri tamamlandı')).toBeVisible();
  return h;
}

test.describe('bitiş özetinde alınmamış teslim (4808)', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const [ad, en, boy, buyuk] of [['1280x1000', 1280, 1000, false], ['1280x800', 1280, 800, false], ['768', 768, 1024, false], ['360', 360, 780, false], ['360-130', 360, 780, true]] as const) {
    test(`${ad}: teslimler taşmadan görünür, kontrol ve onay penceresi özetin üstünde açılır`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      const h = await ozetiAc(page, ac, `${paket.id}-${bilgi.testId}-${String(bilgi.retry)}-${String(bilgi.repeatEachIndex)}`);
      const ozet = page.getByRole('dialog', { name: 'İş emri tamamlandı' });
      const bolum = ozet.getByRole('region', { name: 'Alınmamış teslim' });
      await expect(bolum.getByRole('listitem')).toHaveCount(2);
      const tasma = () => page.locator('.tc-ozet-perde').evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(await tasma()).toBeLessThanOrEqual(0);
      // Odak alttaki "Sıradaki işe geç"tedir ama özet başından açılır: teslim başlığı kaydırmadan görünür.
      await expect(bolum.getByRole('heading')).toBeInViewport({ ratio: 1 });
      await expect(ozet.getByRole('button', { name: 'Sıradaki işe geç' })).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: bilgi.outputPath(`${ad}-ozet.png`) });
      // Sayı ve red kutuları açıkken de taşma yok; sıradaki işe geçiş kaydırınca erişilir.
      const ikinci = bolum.getByRole('listitem').nth(1);
      await ikinci.getByRole('button', { name: 'Sayıyı düzelt' }).click();
      await ikinci.getByRole('button', { name: 'Reddet' }).click();
      await expect(ikinci.getByLabel('Red nedeni')).toBeVisible();
      expect(await tasma()).toBeLessThanOrEqual(0);
      // Almadan önce sorulan kutu da özetin üstünde açılır; tıklama kutuya gider.
      const kontrol = page.getByRole('dialog', { name: 'Teslim alıyor musunuz?' }).getByRole('button', { name: 'Teslim al' });
      const sonraki = ozet.getByRole('button', { name: 'Sıradaki işe geç' });
      await sonraki.scrollIntoViewIfNeeded();
      await expect(sonraki).toBeInViewport({ ratio: 1 });
      await bolum.getByRole('button', { name: /Teslim al, 5/ }).click();
      await kontrol.click();
      const onay = page.getByRole('dialog', { name: 'Yetersiz stok' });
      const vazgec = onay.getByRole('button', { name: 'Vazgeç' });
      await expect(vazgec).toBeVisible();
      expect(await vazgec.evaluate((d) => { const r = d.getBoundingClientRect(); return d.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })).toBe(true);
      await vazgec.click();
      await expect(onay).toHaveCount(0);
      await expect(bolum.getByRole('listitem')).toHaveCount(2);
      await bolum.getByRole('button', { name: /Teslim al, 5/ }).click();
      await kontrol.click();
      await expect(bolum.getByRole('listitem')).toHaveCount(1);
      expect(h.govdeler).toHaveLength(2);
      await expect(ozet.getByRole('region', { name: 'Çıkan sepet' })).toBeVisible();
    });
    test(`${ad}: teslim yokken özet başından açılır, "Sıradaki işe geç" kaydırmadan görünür`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      await ozetiAc(page, ac, `${paket.id}-${bilgi.testId}-${String(bilgi.retry)}-${String(bilgi.repeatEachIndex)}`, false);
      const ozet = page.getByRole('dialog', { name: 'İş emri tamamlandı' });
      await expect(ozet.getByRole('region', { name: 'Çıkan sepet' })).toBeVisible();
      await expect(ozet.getByRole('region', { name: 'Alınmamış teslim' })).toHaveCount(0);
      await expect(ozet.getByRole('heading', { name: 'İş emri tamamlandı' })).toBeInViewport({ ratio: 1 });
      await expect(ozet.getByRole('button', { name: 'Sıradaki işe geç' })).toBeInViewport({ ratio: 1 });
      // Sona kaydırınca sepetin son satırı düğmelerin altında kalmaz.
      const perde = page.locator('.tc-ozet-perde');
      await perde.evaluate((e) => { e.scrollTop = e.scrollHeight; });
      const alt = (await ozet.locator('.tc-ozet-ek').boundingBox())!;
      const eylem = (await ozet.locator('.tc-ozet-eylemler').boundingBox())!;
      expect(alt.y + alt.height).toBeLessThanOrEqual(eylem.y + 1);
      const kayar = await perde.evaluate((e) => e.scrollHeight > e.clientHeight);
      if (kayar) expect(eylem.y + eylem.height, 'düğme satırının altından içerik görünmez').toBeGreaterThanOrEqual(boy - 1);
    });
  }
});
