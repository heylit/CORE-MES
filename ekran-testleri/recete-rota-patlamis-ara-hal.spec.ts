import { expect, test } from './ortak.ts';

// 4340: Patlamış rotada malzemeler kodu ve adıyla görünür; çıktıya eklenen ara hâl (yarı mamul) sonraki adımın ilk girdisidir.
// Örnek verinin önizlemesindeki ilk iki adımlı düğümün ilk adımı ara hâl çıkaracak biçimde değiştirilir (ORN- kart).
test.use({ hesap: 'ornek.yonetici' });

type Kart = { id: number; stokKodu: string | null; ad: string; tur: string; stokBirimi: string; onayDurumu: string };
type Adim = { emirOpNo: number | null; cikti: string; araHal: unknown };
type Onizleme = { dugumler: { adimlar: Adim[] }[] };

test('patlamış rotada ara hâl çıktısı adıyla sonraki adımın girdisi olur', async ({ page, ac, ag }, bilgi) => {
  await page.addInitScript(() => { localStorage.setItem('tc-rr1-gorunum', 'patlamis'); localStorage.setItem('tc-rr1-miktar-kipi', 'baz'); });
  const kart: Kart = { id: 990001, stokKodu: 'ORN-YM-0020', ad: 'ORN gövde ara hâli', tur: 'yari', stokBirimi: 'adet', onayDurumu: 'onayli' };
  await page.route('**/api/rota/revizyonlar/*/patlatma-onizleme*', async (r) => {
    const cevap = await r.fetch();
    const j = await cevap.json() as Onizleme;
    const d = j.dugumler.find((x) => x.adimlar.length >= 2);
    if (d) d.adimlar[0] = { ...d.adimlar[0]!, cikti: 'ara-hal', araHal: { statu: null, kart, stok: null } };
    await r.fulfill({ response: cevap, json: j });
  });
  await ac('/recete-rota/schema');
  const tablo = page.getByRole('table', { name: 'Patlamış rota' }).first();
  await expect(tablo).toBeVisible({ timeout: 30_000 });
  await expect(tablo.getByText(/^Ara hâl: ORN-YM-0020 ORN gövde ara hâli → OP \d+$/)).toBeVisible();
  await expect(tablo.getByText(/^ORN-YM-0020 ORN gövde ara hâli ← OP \d+$/)).toBeVisible();
  await tablo.getByText(/^ORN-YM-0020 ORN gövde ara hâli ← OP/).scrollIntoViewIfNeeded();
  await page.screenshot({ path: bilgi.outputPath('patlamis-ara-hal.png') });
  expect(ag.hatalar).toEqual([]);
});
