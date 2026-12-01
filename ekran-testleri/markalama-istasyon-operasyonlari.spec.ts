import { mkdirSync } from 'node:fs';
import { expect, test } from './ortak.ts';

const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();

// 4072: markalama istasyonuna giden operasyonlar, tanımı olmasa da Markalama ekranına gelir. Örnek veride markalama rotası
// olmadığından yalnız bu okuma ucu sabit ORN- cevapla beslenir; tanım listesi gerçek sunucudan okunur, yazma ucu çağrılmaz.
const OPERASYONLAR = {
  operasyonlar: [
    { malzemeId: 900001, malzemeKodu: 'ORN-1042', opNo: 40, ad: 'Lazer markalama', istasyonKodu: 'MRK-01', tanimSayisi: 0, tanimId: null },
    { malzemeId: 900002, malzemeKodu: 'ORN-2210', opNo: 30, ad: 'Seri no damga', istasyonKodu: 'MRK-01', tanimSayisi: 0, tanimId: null },
  ],
};

test('Markalama ekranı istasyondaki tanımsız operasyonları listeler, süzer; dar ekranda taşmaz', async ({ page, ac, ag }, bilgi) => {
  await page.route('**/api/markalama/istasyon-operasyonlari', (r) => r.fulfill({ json: OPERASYONLAR }));
  // ORN- malzemenin örnek veride kaydı yok: düzenleyicinin 3B model listesi boş döner.
  await page.route('**/api/cizimler/malzemeler/90000*/belgeler', (r) => r.fulfill({ json: { belgeler: [], oneriler: [], kucukResim: null } }));
  await ac('/markalama');
  const tablo = page.getByRole('table', { name: 'Markalama tanımları' });
  const satir = tablo.getByRole('row', { name: /Lazer markalama/ });
  await expect(satir).toBeVisible();
  await expect(satir.getByText('Tanım yok')).toBeVisible();
  await expect(satir.getByRole('button', { name: /Tanım aç/ })).toBeVisible();
  await expect(tablo.getByRole('row', { name: /Seri no damga/ })).toBeVisible();
  if (GORUNTU) {
    mkdirSync(GORUNTU, { recursive: true });
    await page.screenshot({ path: `${GORUNTU}/markalama-operasyonlari-${bilgi.project.name.replace('g', '')}.png`, fullPage: true });
  }
  await page.getByRole('group', { name: 'Tanım durumu' }).getByRole('button', { name: /^Tanım yok 2$/ }).click();
  await expect(tablo.getByRole('row', { name: /Lazer markalama/ })).toBeVisible();
  expect(await page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth), 'ana içerik yatay taşmaz').toBeLessThanOrEqual(0);
  // Kart görünümünde (dar ekran) tanımsız operasyonun boş alanları satır olarak yazılmaz.
  if ((await page.locator('.tc-mrk-liste .tc-tablo-kap[data-kip="kart"]').count()) > 0) {
    await expect(satir.locator('td[data-sutun="rev"]')).toBeHidden();
    await expect(satir.locator('td[data-sutun="sablon"]')).toBeHidden();
  }
  // Düzenleyici tablonun altında açılır; Tanım aç ona götürmezse düğme bir şey yapmamış görünür (Arayüz bakışı 4072).
  await satir.getByRole('button', { name: /Tanım aç/ }).click();
  await expect(page.getByRole('heading', { name: 'Yeni markalama tanımı' })).toBeInViewport();
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});
