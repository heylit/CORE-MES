import { expect, test } from './ortak.ts';
import { tasmaOlc } from './tasma.ts';

// 4621 madde 3: teslim kapısının taşma ölçüsü (tasma.ts) kendi sayfasında sınanır; ölçü bozulursa kapı sessizce yeşil kalmasın.
// Uygulama sayfası açılmaz, setContent ile sabit HTML; tek projede koşar.
const sayfa = (ic: string, ana = true): string => `<html><body style="margin:0">${ana ? `<main class="tc-kabuk-icerik" style="overflow:auto;width:100%">${ic}</main>` : ic}</body></html>`;
const KIRPIK = 'display:block;width:80px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
const GIZLI = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';

test('taşma ölçüsü: temiz sayfa sıfır; geniş öğe ana içeriği, geniş belge belgeyi taşırır; kırpık metin sayılır, ipuçlu ve gizli etiket sayılmaz', async ({ page }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'ölçüler test kendi kurar; tek proje yeter');
  await page.setViewportSize({ width: 360, height: 780 });
  await page.setContent(sayfa('<p>kısa</p>'));
  expect(await tasmaOlc(page)).toEqual({ pencere: 360, belgeFazla: 0, anaFazla: 0, kirpilan: [] });
  await page.setContent(sayfa(`<div style="width:500px">geniş</div><span class="a" style="${KIRPIK}">ORN çok uzun bir metin burada</span>`
    + `<span title="tam" style="${KIRPIK}">ORN ipuçlu uzun metin</span><span class="tc-gizli-etiket" style="${GIZLI}">ORN ekran okuyucu etiketi uzun</span>`
    + `<label style="${KIRPIK};clip-path:inset(50%)">ORN kırpılarak gizlenen alan etiketi</label>`));
  const o = await tasmaOlc(page);
  expect(o.anaFazla).toBe(140);
  expect(o.belgeFazla).toBe(0);
  expect(o.kirpilan).toEqual([{ etiket: 'span.a', metin: 'ORN çok uzun bir metin burada' }]);
  await page.setContent(sayfa('<div style="width:600px">belge</div>', false));
  expect((await tasmaOlc(page)).belgeFazla).toBe(240);
});
