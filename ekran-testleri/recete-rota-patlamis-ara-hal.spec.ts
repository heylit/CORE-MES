import type { Locator, Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4340: Patlamış rotada malzemeler kodu ve adıyla görünür; çıktıya eklenen ara hâl (yarı mamul) sonraki adımın ilk girdisidir.
// Örnek verinin önizlemesindeki ilk iki adımlı düğümün ilk adımı ara hâl çıkaracak biçimde değiştirilir (ORN- kart ya da yalnız statü).
test.use({ hesap: 'ornek.yonetici' });

type Kart = { id: number; stokKodu: string | null; ad: string; tur: string; stokBirimi: string; onayDurumu: string };
type AraHal = { statu: { id: number; ad: string } | null; kart: Kart | null; stok: null };
type Adim = { emirOpNo: number | null; cikti: string; araHal: unknown };
type Onizleme = { dugumler: { adimlar: Adim[] }[] };

const KART: Kart = { id: 990001, stokKodu: 'ORN-YM-0020', ad: 'ORN gövde ara hâli', tur: 'yari', stokBirimi: 'adet', onayDurumu: 'onayli' };

async function patlamisAc(page: Page, ac: (yol: string) => Promise<unknown>, araHal: AraHal) {
  await page.addInitScript(() => { localStorage.setItem('tc-rr1-gorunum', 'patlamis'); localStorage.setItem('tc-rr1-miktar-kipi', 'baz'); });
  await page.route('**/api/rota/revizyonlar/*/patlatma-onizleme*', async (r) => {
    const cevap = await r.fetch();
    const j = await cevap.json() as Onizleme;
    const d = j.dugumler.find((x) => x.adimlar.length >= 2);
    if (d) d.adimlar[0] = { ...d.adimlar[0]!, cikti: 'ara-hal', araHal };
    await r.fulfill({ response: cevap, json: j });
  });
  await ac('/recete-rota/schema');
  const tablo = page.getByRole('table', { name: 'Patlamış rota' }).first();
  await expect(tablo).toBeVisible({ timeout: 30_000 });
  return tablo;
}

// Arayüz bakışı resmi için: hücreyi tablonun yatay kaydırmasıyla sabit Emir OP sütununun hemen sağına (sol) ya da kabın sağ kenarına (sag) getirir.
async function hizala(hucre: Locator, yan: 'sol' | 'sag') {
  await hucre.scrollIntoViewIfNeeded();
  await hucre.evaluate((el, y) => {
    const td = el.closest('td')!, kap = td.closest<HTMLElement>('.tc-tablo-kap')!;
    const sabit = kap.querySelector('td.tc-tablo-sabit-sol')?.getBoundingClientRect().right ?? kap.getBoundingClientRect().left;
    const r = td.getBoundingClientRect();
    // Hücre görünen alandan genişse sol kenarı (yazının başı) sabit sütunun altında kalmaz.
    kap.scrollLeft += y === 'sol' ? r.left - sabit : Math.min(r.right - kap.getBoundingClientRect().right, r.left - sabit);
  }, yan);
}

test('patlamış rotada ara hâl çıktısı adıyla sonraki adımın girdisi olur', async ({ page, ac, ag }, bilgi) => {
  const tablo = await patlamisAc(page, ac, { statu: null, kart: KART, stok: null });
  const cikti = tablo.getByText(/^Ara hâl: ORN-YM-0020 ORN gövde ara hâli → OP \d+$/);
  const girdi = tablo.getByText(/^ORN-YM-0020 ORN gövde ara hâli ← OP \d+$/);
  await expect(cikti).toBeVisible();
  await expect(girdi).toBeVisible();
  // Arayüz bakışı için: çıktı hücresi tam görünür (tablo yatay kayar); büyük ekranda iki yükseklik.
  await hizala(cikti, 'sag');
  await page.screenshot({ path: bilgi.outputPath('patlamis-cikti.png') });
  if (bilgi.project.name === 'g1280') {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await hizala(cikti, 'sag');
    await page.screenshot({ path: bilgi.outputPath('patlamis-cikti-1000.png') });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  // Hazır "Malzeme" görünümü girdi ve çıktıyı yakın getirir: girdi hücresi solda.
  await page.getByRole('group', { name: 'Patlamış rota görünümleri' }).getByRole('button', { name: 'Malzeme', exact: true }).click();
  await expect(cikti).toBeVisible();
  await hizala(girdi, 'sol');
  await page.screenshot({ path: bilgi.outputPath('patlamis-malzeme-girdi.png') });
  await hizala(cikti, 'sag');
  await page.screenshot({ path: bilgi.outputPath('patlamis-malzeme-cikti.png') });
  expect(ag.hatalar).toEqual([]);
});

test('patlamış rotada kartsız ara hâl statü adıyla yazılır', async ({ page, ac, ag }, bilgi) => {
  const tablo = await patlamisAc(page, ac, { statu: { id: 990002, ad: 'ORN taşlama öncesi' }, kart: null, stok: null });
  const cikti = tablo.getByText(/^Ara hâl: ORN taşlama öncesi → OP \d+$/);
  await expect(cikti).toBeVisible();
  await expect(tablo.getByText(/^ORN taşlama öncesi ← OP \d+$/)).toBeVisible();
  await page.getByRole('group', { name: 'Patlamış rota görünümleri' }).getByRole('button', { name: 'Malzeme', exact: true }).click();
  await hizala(cikti, 'sag');
  await page.screenshot({ path: bilgi.outputPath('patlamis-statu.png') });
  expect(ag.hatalar).toEqual([]);
});
