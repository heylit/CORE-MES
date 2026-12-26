import type { SevkiyatIsi, SevkiyatIsleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { yerlesimKusurlari } from './benzetim/tiklama-hata/yerlesim.ts';
import { expect, kutusundanTasanlar, tasmaOlc, test } from './ortak.ts';

// 5158: uzun iş emri numarası Sevkiyat işleri kartını genişletmez; yön etiketi, miktar, seçme kutusu ve düğme kartın içinde kalır,
// birbirini örtmez. Kısa numara bölünmez. Satırlar ağ katmanında uydurmadır (ORN- veri); veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

const satir = (n: number, emirNo: string, ek: Partial<SevkiyatIsi>): SevkiyatIsi => ({
  anahtar: `urun:${String(n)}`, kaynak: 'urun', yon: 'gidis', asama: 'hazir', durum: 'hazir', kalemId: null, hazirTarihi: null, istenenTarih: null, uretimEmriId: n,
  emirNo, isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: 'ORN-SIP-1', malzemeNo: 5, malzemeAd: 'ORN-PARCA-SEVK-KARTI-01', adet: '412.5', birim: 'adet',
  firmaId: 9, firmaAd: 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması', noktaId: 3, tasima: null, elleTuru: null, aciklama: null, is: null, depo: null,
  erken: null, sonYazan: null, bagliAnahtar: null, aractaKaldi: false, olcu: null, belgeNo: null, yer: null, kilogram: null, palet: null, paletOrtak: false, saat: null,
  arac: null, yapilamadi: null, ...ek,
});

test('uzun iş emri numarası kartı ve satırı taşırmaz', async ({ page, ag, ac }) => {
  const uzun = 'ORN.P.UZUNNO.Y15D7-MM-ORN-00001-26-12-005';
  const cevap: SevkiyatIsleriCevabi = { satirlar: [satir(1, uzun, {}), satir(2, 'ORN-26-12', {}), satir(3, uzun.replaceAll(/[.-]/g, ''), {})] };
  await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => r.fulfill({ json: cevap }));
  await ac('/sevkiyat/tum-isler');
  const satirlar = page.getByRole('table', { name: 'Sevkiyat işleri' }).locator('tbody tr').filter({ hasText: 'ORN-PARCA-SEVK-KARTI-01' });
  await expect(satirlar).toHaveCount(3);
  await expect(satirlar.first()).toContainText(uzun);
  const kusurlar = () => satirlar.evaluateAll((l) => l.flatMap((tr, i) => {
    const kap = tr.getBoundingClientRect();
    const gorunur = (e: Element) => e.getBoundingClientRect().width > 0;
    // İşlem sütunu kaydırılan tabloda sağda sabittir; altından geçen sütun örtüşme değildir.
    const hucreler = [...tr.querySelectorAll('td')].filter((h) => gorunur(h) && getComputedStyle(h).position !== 'sticky');
    const icerik = (h: Element) => [...h.querySelectorAll('*')].filter((e) => gorunur(e) && !(e instanceof SVGElement)).map((e) => e.getBoundingClientRect());
    const tasan = hucreler.filter((h) => {
      const k = h.getBoundingClientRect();
      return [k, ...icerik(h)].some((r) => r.left < kap.left - 1 || r.right > kap.right + 1) || icerik(h).some((r) => r.right > k.right + 1);
    }).map((h) => `${String(i)} taştı: ${h.dataset['baslik'] ?? ''}`);
    const kutular = hucreler.flatMap((h) => icerik(h).map((r) => ({ h, r })));
    const orten = kutular.filter((a) => kutular.some((b) => a.h !== b.h && a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1))
      .map((a) => `${String(i)} örtüştü: ${a.h.dataset['baslik'] ?? ''}`);
    return [...new Set([...tasan, ...orten])];
  }));
  await expect.poll(kusurlar).toEqual([]);
  expect(await yerlesimKusurlari(page), 'yerleşim turunun ölçüsü').toEqual([]);
  const kisa = satirlar.nth(1).getByText('ORN-26-12', { exact: true });
  const en = page.viewportSize()!;
  // Telefon kartında numara açılan satırdadır; sütun yalnız geniş ekranda görünür.
  // Numara kutusu blok gibi dizilir, satır sayısı metnin kendi kutularından okunur.
  const satirSayisi = (e: Element): number => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((k) => Math.round(k.top))).size; };
  expect(await kisa.evaluate(satirSayisi), 'kısa numara tek satır').toBe(en.width >= 600 ? 1 : 0);
  await satirlar.first().getByRole('button', { name: /^Aç: / }).click();
  await expect(page.getByRole('list', { name: 'İşin yolu' })).toBeVisible();
  expect(await kutusundanTasanlar(page, '.tc-si-ayrinti, .tc-si-ayrinti section, .tc-si-ayrinti section *'), 'ayrıntıda uzun numara').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'ayrıntı açıkken yatay taşma').toBeLessThanOrEqual(0);
  await satirlar.first().getByRole('button', { name: /^Kapat: / }).click();
  if (en.width >= 1280) {
    await page.setViewportSize({ width: 1024, height: en.height });
    await expect.poll(async () => (await kusurlar()).filter((k) => k.endsWith('Sipariş / emir')), 'sıkışık tabloda numara kendi sütununda').toEqual([]);
  }
  expect(ag.hatalar).toEqual([]);
});
