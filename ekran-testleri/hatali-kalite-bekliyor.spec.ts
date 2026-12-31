import type { Page } from '@playwright/test';
import { expect, isAdimi, kontrolKutusu, test, yazi130 } from './ortak.ts';
import { EMIR, parca, sahteTerminal } from './sahte-terminal.ts';

// 5427: kalite kararı bekleyen hatalı parça İşim ekranında artan malzeme değildir; kendi başlığında durur ve yalnız kaliteye teslim edilir.
// Stok ve hatalı listesi tarayıcıda uydurulur (ORN- sentetik); sunucuya yazma gitmez.
const BURADA = { durum: 'istasyonda', ad: 'ORN Torna', hedef: null, teslimNo: null, zaman: null, teslim: null };
const hatali = (id: number, ek: object = {}) => ({
  id, lotNo: `ORN-UL-2600042-H0${String(id)}`, opNo: 50, adet: 1, neden: 'ORN çizik', karar: null, zaman: '2026-12-28T10:00:00+03:00', etiket: 'basildi',
  uretimEmri: { id: EMIR, emirNo: 'ORN-UE-009908' }, yer: BURADA, sonraki: null, adimAd: 'Görsel muayene', urunAd: 'ORN burç', ...ek,
});
const yolda = (id: number) => hatali(id, { yer: { ...BURADA, durum: 'yolda', hedef: 'ORN Kalite', teslimNo: `TS-00009${String(id)}`, teslim: { id: 90 + id, surum: 1 } } });
const karantinada = hatali(4, { adet: 3, yer: { ...BURADA, durum: 'karantinada', ad: 'ORN Karantina' } });
const artan = { ...parca, malzemeId: 906, ad: 'ORN çubuk Ø40', partiEtiketi: 'ORN-L6', miktar: '3.000', koken: 'teslim', uretimEmriId: EMIR + 90, emirNo: 'ORN-UE-009998', statuId: null, sonraki: null, sonrakiYok: 'son-adim' };

async function kur(page: Page): Promise<string[]> {
  const yazilan: string[] = [];
  await sahteTerminal(page, {}, { gelen: false, eksik: false, cikan: [parca, artan] });
  await page.route('**/api/stok/hatali-parcalar/teslim-bekleyenler*', (r) => {
    const bekleyen = yazilan.length === 0 ? [hatali(5), hatali(6)] : [];
    return r.fulfill({ json: { hataliParcalar: new URL(r.request().url()).searchParams.has('hepsi') ? [...bekleyen, ...(yazilan.length === 0 ? [] : [yolda(5), yolda(6)]), karantinada] : bekleyen } });
  });
  await page.route('**/api/stok/hatali-parcalar/*/kaliteye-teslim', (r) => {
    yazilan.push(/hatali-parcalar\/(\d+)/.exec(r.request().url())![1]!);
    return r.fulfill({ json: { yer: yolda(Number(yazilan.at(-1))).yer, uyari: null } });
  });
  return yazilan;
}
// Ekrandan taşan, kesilen ya da 44 pikselden küçük düğmeler.
const bozukDugmeler = (page: Page) => page.getByRole('region', { name: 'Hatalı, kalite bekliyor' }).getByRole('button').evaluateAll((l) => l.filter((e) => {
  const r = e.getBoundingClientRect();
  return r.height < 43.5 || r.left < 0 || r.right > window.innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1;
}).map((e) => (e.textContent ?? '').trim()));
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('Hatalı, kalite bekliyor', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const buyuk of [false, true]) {
    test(`hatalı artanda çıkmaz, birlikte kaliteye teslim edilir, sonra yolda yazar${buyuk ? ' (büyük yazı)' : ''}`, async ({ page, ac, ag }, bilgi) => {
      const yazilan = await kur(page);
      if (buyuk) await yazi130(page);
      const resim = (ad: string) => page.screenshot({ path: `/tmp/tmiv2-ekran/5427-${ad}${buyuk ? '-130' : ''}-${bilgi.project.name}.png` });
      await ac('/uretim-terminali');
      await isAdimi(page, 'al').click({ timeout: 20_000 });
      const malzeme = page.locator('.tc-ay1-malzeme').filter({ visible: true });
      const bolum = malzeme.getByRole('region', { name: 'Hatalı, kalite bekliyor' });
      const satirlar = bolum.getByRole('listitem');
      await expect(satirlar).toHaveCount(2);
      await expect(satirlar.first()).toContainText(/2 adet.*H05, H06.*OP 50 Görsel muayene.*Kaliteye teslim edilmedi/s);
      await expect(satirlar.last()).toContainText(/3 adet.*Karantinada.*ORN Karantina/s);
      await malzeme.getByRole('button', { name: /^Artan malzeme/ }).or(malzeme.locator('summary', { hasText: 'Artan malzeme' })).click();
      await expect(malzeme.getByRole('button', { name: /^Geri ver/ })).toHaveCount(1);
      await expect(malzeme.getByRole('button', { name: 'Geri ver: ORN çubuk Ø40, 3 adet' })).toBeVisible();
      await bolum.scrollIntoViewIfNeeded();
      expect([await bozukDugmeler(page), await tasma(page)]).toEqual([[], 0]);
      await resim('1-bekliyor');
      await bolum.getByRole('button', { name: 'Kaliteye teslim et: H05, H06, 2 adet' }).click();
      const kutu = kontrolKutusu(page);
      await expect(kutu.getByRole('list', { name: 'Kontrol et' }).getByRole('listitem')).toHaveCount(2);
      expect(yazilan).toEqual([]);
      await resim('2-kutu');
      await kutu.getByRole('button', { name: /^Teslim et/ }).click();
      await expect(kutu).toHaveCount(0);
      expect(yazilan).toEqual(['5', '6']);
      await expect(satirlar.filter({ hasText: 'Kaliteye yolda' })).toHaveCount(2);
      await expect(bolum.getByRole('button', { name: /geri çek$/ })).toHaveCount(2);
      expect([await bozukDugmeler(page), await tasma(page)]).toEqual([[], 0]);
      await resim('3-yolda');
      expect(ag.hatalar).toEqual([]);
    });
  }
});

test.describe('depoya girmiş hatalı', () => {
  test.use({ hesap: 'ornek.depo' });
  test('gönderme penceresi hatalının gideceği tek yeri yazar ve hedef yapar', async ({ page, ac, ag }, bilgi) => {
    const yer = (id: number, ad: string) => ({ id, kod: `ORN-${String(id)}`, ad });
    await page.route((u) => u.pathname === '/api/stok/teslim-kutusu', (r) => r.fulfill({ json: {
      gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [], hedefIstasyonlar: [yer(948931, 'ORN Görsel muayene'), yer(948932, 'ORN Montaj')], depoKonumlari: [yer(948933, 'ORN Depo')], araAlanlar: [], buradakiIstasyonId: null, harita: null, zemin: null,
    } }));
    await page.route((u) => u.pathname === '/api/stok/teslim-kutusu/yerdeki-stok', (r) => r.fulfill({ json: { satirlar: [{
      malzemeId: 948940, kod: null, ad: 'ORN burç', partiId: 948941, partiEtiketi: 'ORN-UL-2600042', statuId: null, miktar: '0.000', uretimEmriId: null, emirNo: null, hatali: [{ istasyonId: 948931, ad: 'ORN Görsel muayene', miktar: '2.000' }],
    }] } }));
    await ac('/stok');
    await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
    await page.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button', { name: /^Okut/ }).click();
    await page.getByRole('button', { name: /^Üretim emrine malzeme ver$/ }).click();
    const panel = page.getByRole('dialog', { name: 'Malzeme ver' });
    const secim = async (etiket: string, secenek: RegExp) => {
      await panel.getByRole('button', { name: new RegExp(`^${etiket}: `) }).click();
      await panel.getByRole('group', { name: etiket }).getByRole('button', { name: secenek }).click();
    };
    await secim('Nereden', /ORN Depo/);
    await secim('Malzeme', /ORN burç/);
    const not = panel.getByText('2 hatalı: yalnız ORN Görsel muayene; kaliteye oradan teslim edilir.');
    await expect(not).toBeVisible();
    await expect(panel.getByText(/en çok 2 gönderilir/)).toBeVisible();
    await not.scrollIntoViewIfNeeded();
    expect(await tasma(page)).toBe(0);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/5427-4-depo-${bilgi.project.name}.png` });
    expect(ag.hatalar).toEqual([]);
  });
});
