import { expect, test, YAZI_130 } from './ortak.ts';

// 4015: kayan tabloda yapışık sol sütun, sona kaydırılınca son sütundaki eylem düğmesini örtmez: kimlik ve son sütun kaba birlikte
// sığmazsa kimlik satırla akar. 360 px'te %100 ve %130 yazı, 277 px (360 x %130 yakınlaştırma), 768 ve 1280.
// Örnek veride fason iş yok: Dış operasyonlar okuma ucu sabit, uydurma cevapla beslenir; yazma ucu çağrılmaz.
const cevap = (govde: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(govde) });
const satir = (isEmriId: number, emirNo: string) => ({
  isEmriId, uretimEmriId: 10 + isEmriId, emirNo, urun: 'ORN Deneme flanş uzun ürün adı', opNo: 30, adim: 'Kaplama', firmaId: 3, firmaAdi: 'ORN Deneme Kaplama',
  teslimYeri: null, kaynaktaMuayene: false, planlananGidis: '2026-11-26', gerceklesenGidis: null, termin: '2026-11-30', ilkDonus: null, sonDonus: null,
  gonderilen: null, donen: null, hurda: null, gecikmeGun: 0, gecikmeSonDonus: 0, gecikmeAgirlikli: 0, siparisSatirId: null, fasonKonumId: null, sirada: true,
  dieId: null, dieNo: null, durum: null,
});

test('Dış operasyonlar: sona kaydırınca yapışık Emir sütunu Depo işi bağlantısını örtmez', async ({ page, ag, ac }) => {
  await page.route('**/api/satin-alma-dis-operasyonlar', (r) => (r.request().method() === 'GET'
    ? r.fulfill(cevap({ hazir: true, operasyonlar: [satir(1, 'ORN-UE-001'), satir(2, 'ORN-UE-002')], partiOperasyonlari: [] }))
    : r.continue()));
  await ac('/satin-alma/dis-operasyonlar');
  const dugme = page.getByRole('link', { name: 'ORN-UE-001 Op 30: Depo işini aç' });
  await expect(dugme).toBeVisible({ timeout: 15_000 });
  const ilk = page.viewportSize()!;
  const olculer = ilk.width === 360 ? ['360', '360 %130', '277'] : [String(ilk.width)];
  for (const g of olculer) {
    if (g === '360 %130') await page.addStyleTag({ content: YAZI_130 });
    await page.setViewportSize({ width: parseInt(g, 10), height: ilk.height });
    const olcu = await dugme.evaluate(async (d) => {
      const kap = d.closest('.tc-tablo-kap')!;
      kap.scrollLeft = kap.scrollWidth;
      await new Promise((b) => { requestAnimationFrame(() => { requestAnimationFrame(b); }); });
      const r = d.getBoundingClientRect();
      const sol = d.closest('tr')!.querySelector('td.tc-tablo-sabit-sol')!.getBoundingClientRect();
      const ortada = d.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
            return { genislik: r.width, gorunen: r.right - Math.max(r.left, sol.right), ortada };
    });
    expect(olcu.gorunen, `${g} px'te düğmenin ${String(Math.round(olcu.gorunen))} px'i görünüyor`).toBeGreaterThanOrEqual(olcu.genislik - 1);
    expect(olcu.ortada, `${g} px'te düğmenin ortasında başka öğe var`).toBe(true);
  }
  expect(ag.hatalar).toEqual([]);
});

// 4465 (Arayüz bakışı): telefonda uzun emir kodu sabit sütunda tek satırda kalınca Firma hücresinin üstüne biniyordu; kod sütun içinde kırılır.
test('Dış operasyonlar: uzun emir kodu yapışık sütunun içinde kalır, Firma hücresine binmez', async ({ page, ac }) => {
  const kod = 'MM-ORN-00002-26-12-002';
  await page.route('**/api/satin-alma-dis-operasyonlar', (r) => (r.request().method() === 'GET'
    ? r.fulfill(cevap({ hazir: true, operasyonlar: [satir(1, kod)], partiOperasyonlari: [] }))
    : r.continue()));
  await ac('/satin-alma/dis-operasyonlar');
  const kodu = page.getByText(kod, { exact: true });
  await expect(kodu).toBeVisible({ timeout: 15_000 });
  const ilk = page.viewportSize()!;
  for (const g of ilk.width === 360 ? ['360', '360 %130'] : [String(ilk.width)]) {
    if (g === '360 %130') await page.addStyleTag({ content: YAZI_130 });
    const tasan = await kodu.evaluate((k) => {
      const r = document.createRange(); r.selectNodeContents(k);
      return Math.round(r.getBoundingClientRect().right - k.closest('td')!.getBoundingClientRect().right);
    });
    expect(tasan, `${g} px'te kod hücreden ${String(tasan)} px taşıyor`).toBeLessThanOrEqual(0);
  }
});
