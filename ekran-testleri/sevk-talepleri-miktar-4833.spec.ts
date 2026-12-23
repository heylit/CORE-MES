import type { TumIsSatiri, TumIslerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { expect, test } from './ortak.ts';

// 4833: Sevk talepleri'nde miktar rakamın ortasından alt satıra bölünmez ("1.03 / 0 adet" 1,03 gibi okunuyordu). Birim alt satıra inebilir.
// Satırlar ağ katmanında uydurmadır (ORN- veri); veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

const satir = (n: number, adet: string, birim: string): TumIsSatiri => ({
  anahtar: `siparis:${String(n)}`, kaynak: 'siparis', yon: 'gidis', asama: 'hazir', kalemId: null, hazirTarihi: null, istenenTarih: null, uretimEmriId: null,
  emirNo: null, isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: `ORN-SIP-${String(n)}`, malzemeNo: 5, malzemeAd: 'ORN Mil', adet, birim,
  firmaId: 9, firmaAd: 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması', noktaId: 3, tasima: null, elleTuru: null, aciklama: null, is: null, depo: null,
  erken: null, sonYazan: null, bagliAnahtar: null,
});

test('miktarın rakamı bölünmez ve hücresinden taşmaz', async ({ page, ag, ac }) => {
  const cevap: TumIslerCevabi = { satirlar: [satir(1, '412.5', 'adet'), satir(2, '1030', 'adet'), satir(3, '12345.75', 'kg'), satir(4, '1234567', 'adet')] };
  await page.route('**/api/sevkiyat/tum-isler?*', (r) => r.fulfill({ json: cevap }));
  await ac('/sevkiyat/tum-isler');
  const tablo = page.getByRole('table', { name: 'Karar bekleyen kalemler' });
  await expect(tablo.locator('tr[data-is]')).toHaveCount(4);
  const olc = () => tablo.locator('td[data-baslik="Miktar"]').evaluateAll((hucreler) => hucreler.map((h) => {
    const yazi = document.createTreeWalker(h, NodeFilter.SHOW_TEXT).nextNode() as Text;
    const r = document.createRange();
    r.setStart(yazi, 0);
    r.setEnd(yazi, /^[\d.,]+/.exec(yazi.data)![0].length);
    const k = h.getBoundingClientRect();
    const y = r.getBoundingClientRect();
    return { rakam: r.toString(), satir: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size, tasti: y.left < k.left || y.right > k.right + 1 };
  }));
  const beklenen = ['412,5', '1.030', '12.345,8', '1.234.567'].map((rakam) => ({ rakam, satir: 1, tasti: false }));
  const en = page.viewportSize()!;
  // Tablonun en dar hali kart kipinin hemen üstündedir (900).
  for (const width of en.width >= 1280 ? [en.width, 1024, 901] : [en.width]) {
    await page.setViewportSize({ width, height: en.height });
    await expect.poll(olc, `${String(width)} px`).toEqual(beklenen);
  }
  expect(ag.hatalar).toEqual([]);
});
