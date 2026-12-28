import type { Page } from '@playwright/test';
import { expect, isAdimi, kontrolKutusu, test, yazi130 } from './ortak.ts';
import { EMIR, parca, sahteTerminal } from './sahte-terminal.ts';

// 5440: rotası biten parça sevkiyat alanına ya da depoya bırakılır; mal kabul alanı adıyla önerilmez, yanlış bırakan geri alır.
// Stok cevapları tarayıcıda uydurulur (ORN- sentetik); sunucuya yazma gitmez.
const YERLER = [
  { konumId: 71, kod: 'ORN-SVK-1', ad: 'ORN Sevkiyat', tur: 'sevkiyat', yer: 'ORN Salon C4' },
  { konumId: 72, kod: 'KABUL', ad: 'Mal kabul alanı', tur: 'raf', yer: null },
  { konumId: 73, kod: 'ORN-ZEMIN-1', ad: 'ORN Depo zemini', tur: 'zemin', yer: null },
];
const IST = { id: 11, kod: 'ORN-TORNA-1', ad: 'ORN Torna' };
const biten = { ...parca, sonraki: null, sonrakiYok: 'son-adim' };
const birakilan = {
  id: 82, no: 'TS-000082', malzemeId: 905, malzemeAd: 'ORN burç', birim: 'adet', miktar: '4.000', surum: 2, durum: 'teslim', partiId: 5, statuId: 2, uretimEmriId: EMIR, emirNo: 'ORN-UE-009908', istekId: null, aciklama: null,
  alinan: '4.000', redNedeni: null, gonderenAd: 'Örnek Operatör', kapatanAd: 'Örnek Operatör', aliciAd: null, gonderim: '2026-12-28T08:00:00Z', kapanis: '2026-12-28T08:00:00Z', okutarak: true, itirazSonu: '2099-12-31T20:00:00Z',
  kaynak: { konumId: 40, kod: 'ORN-TORNA-1', ad: null, istasyonId: 11 }, hedef: { konumId: 71, kod: 'ORN-SVK-1', ad: 'ORN Sevkiyat', istasyonId: null }, kaliteDurumu: 'serbest',
};

async function kur(page: Page, satir: object, yerler: readonly object[] = YERLER): Promise<{ yol: string; govde: Record<string, unknown> }[]> {
  const yazilan: { yol: string; govde: Record<string, unknown> }[] = [];
  let durum: 'burada' | 'birakildi' = 'burada', hedef: object = birakilan.hedef;
  await sahteTerminal(page, {}, { gelen: false, eksik: false, durum: 'running', iyi: 30, cikan: [satir] });
  const cikan = () => (durum === 'burada' ? [satir] : []);
  await page.route((u) => u.pathname === '/api/stok/teslim-kutusu', (r) => r.fulfill({ json: {
    gelenler: [], gonderdiklerim: durum === 'birakildi' ? [{ ...birakilan, hedef }] : [], isteklerim: [], istasyonlar: [IST], hedefIstasyonlar: [], depoKonumlari: [{ id: 72, kod: 'KABUL', ad: 'Mal kabul alanı' }], araAlanlar: [], sonAdimYerleri: yerler, buradakiIstasyonId: 11, harita: null, zemin: null,
  } }));
  await page.route((u) => u.pathname === '/api/stok/teslim-kutusu/sepet', (r) => r.fulfill({ json: { istasyon: IST, emirler: [], satirlar: cikan() } }));
  await page.route((u) => u.pathname === '/api/stok/teslim-kutusu/istasyon-sepetleri', (r) => r.fulfill({ json: { istasyon: IST, gelen: { bekleyen: [], yolda: [] }, cikan: cikan(), edilen: [] } }));
  await page.route('**/api/stok/teslimler/gonder', (r) => {
    const govde = r.request().postDataJSON() as { hedef: { konumId: number } };
    yazilan.push({ yol: 'gonder', govde });
    durum = 'birakildi';
    // Depoya geçen parçanın yerini sunucu böyle adlandırır.
    if (govde.hedef.konumId === 72) hedef = { konumId: 72, kod: 'KABUL', ad: 'Depo (rafa konacak)', istasyonId: null };
    return r.fulfill({ json: { teslim: { ...birakilan, hedef } } });
  });
  await page.route('**/api/stok/teslimler/82/geri-al', (r) => {
    yazilan.push({ yol: 'geri-al', govde: r.request().postDataJSON() as Record<string, unknown> });
    durum = 'burada';
    return r.fulfill({ json: { teslim: { ...birakilan, surum: 3 } } });
  });
  return yazilan;
}
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('5440 son adımda teslim yeri', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const buyuk of [false, true]) {
    const ek = buyuk ? '-130' : '';
    test(`sevkiyat alanı ve "Depo rafa koysun" çıkar, bırakılan geri alınır${buyuk ? ' (büyük yazı)' : ''}`, async ({ page, ac, ag }, bilgi) => {
      const yazilan = await kur(page, biten);
      if (buyuk) await yazi130(page);
      const resim = (ad: string) => page.screenshot({ path: `/tmp/tmiv2-ekran/5440-${ad}${ek}-${bilgi.project.name}.png` });
      await ac('/uretim-terminali');
      await isAdimi(page, 'et').click({ timeout: 20_000 });
      const malzeme = page.locator('.tc-ay1-malzeme').filter({ visible: true });
      await malzeme.getByRole('button', { name: /^Teslim et/ }).first().click();
      const kutu = kontrolKutusu(page);
      const secici = kutu.getByRole('button', { name: /^Teslim yeri: / }).first();
      await secici.scrollIntoViewIfNeeded();
      await resim('1-secilmedi');
      await secici.click();
      const secenekler = kutu.getByRole('group', { name: 'Teslim yeri' }).getByRole('button');
      await expect(secenekler.filter({ hasText: 'ORN Sevkiyat' })).toBeVisible();
      await expect(secenekler.filter({ hasText: 'Depo rafa koysun' })).toBeVisible();
      await expect(secenekler.filter({ hasText: 'ORN Depo zemini' })).toBeVisible();
      await expect(kutu.getByText('Mal kabul alanı')).toHaveCount(0);
      expect(await tasma(page)).toBe(0);
      await resim('2-yerler');
      await secenekler.filter({ hasText: 'ORN Sevkiyat' }).click();
      await expect(kutu.getByText('ORN Sevkiyat').first()).toBeVisible();
      await resim('3-kontrol');
      await kutu.locator('.tc-pencere-alt').getByRole('button').last().click();
      await expect.poll(() => yazilan.map((y) => y.yol)).toEqual(['gonder']);
      expect(yazilan[0]!.govde).toMatchObject({ hedef: { konumId: 71 }, birak: true, uretimEmriId: EMIR });
      await page.keyboard.press('Escape');
      await malzeme.getByLabel(/^Bıraktım 1/).or(malzeme.locator('summary', { hasText: 'Bıraktım' })).first().click();
      const geriAl = malzeme.getByRole('button', { name: /^Geri al/ });
      await expect(geriAl).toBeVisible();
      await geriAl.scrollIntoViewIfNeeded();
      expect(await tasma(page)).toBe(0);
      await resim('4-biraktim');
      await geriAl.click();
      await kontrolKutusu(page).locator('.tc-pencere-alt').getByRole('button').last().click();
      await expect.poll(() => yazilan.map((y) => y.yol)).toEqual(['gonder', 'geri-al']);
      expect(ag.hatalar).toEqual([]);
    });
  }
  test('"Depo rafa koysun" ile bırakılan parça hiçbir yerde mal kabul alanında görünmez', async ({ page, ac, ag }, bilgi) => {
    const yazilan = await kur(page, biten);
    await ac('/uretim-terminali');
    await isAdimi(page, 'et').click({ timeout: 20_000 });
    const malzeme = page.locator('.tc-ay1-malzeme').filter({ visible: true });
    await malzeme.getByRole('button', { name: /^Teslim et/ }).first().click();
    const kutu = kontrolKutusu(page);
    await kutu.getByRole('button', { name: /^Teslim yeri: / }).first().click();
    await kutu.getByRole('group', { name: 'Teslim yeri' }).getByRole('button').filter({ hasText: 'Depo rafa koysun' }).click();
    await expect(kutu.getByText('Onay: düğmeye bas.')).toBeVisible();
    await kutu.locator('.tc-pencere-alt').getByRole('button').last().click();
    await expect.poll(() => yazilan.map((y) => y.govde)).toMatchObject([{ hedef: { konumId: 72 }, birak: true }]);
    await page.keyboard.press('Escape');
    await malzeme.getByLabel(/^Bıraktım 1/).or(malzeme.locator('summary', { hasText: 'Bıraktım' })).first().click();
    await expect(malzeme.getByText('Yeri: Depo (rafa konacak)')).toBeVisible();
    const geriAl = malzeme.getByRole('button', { name: /^Geri al/ });
    await geriAl.scrollIntoViewIfNeeded();
    expect(await tasma(page)).toBe(0);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/5440-7-rafa-${bilgi.project.name}.png` });
    await geriAl.click();
    await expect(kontrolKutusu(page).getByText('Depo (rafa konacak)').first()).toBeVisible();
    await expect(page.getByText('Mal kabul alanı')).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
  test('depo istasyonunda teslim istenmez, sevkiyat alanına taşıma ikinci düğmedir; yer yoksa ne yapılacağı yazar', async ({ page, ac, ag }, bilgi) => {
    await kur(page, { ...biten, depoda: { sevkiyatAlani: true } });
    await ac('/uretim-terminali');
    await expect(isAdimi(page, 'et')).toContainText('4 depoda', { timeout: 20_000 });
    await isAdimi(page, 'et').click();
    const malzeme = page.locator('.tc-ay1-malzeme').filter({ visible: true });
    await expect(malzeme.getByText("Parçalar depoda; rafa yerleştirme Depo işleri'nde.").first()).toBeVisible();
    await expect(malzeme.getByRole('button', { name: /^Sevkiyat alanına taşı/ })).toBeVisible();
    expect(await tasma(page)).toBe(0);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/5440-5-depoda-${bilgi.project.name}.png` });
    expect(ag.hatalar).toEqual([]);
  });
  test('bırakılacak yer yoksa boş liste yerine ne yapılacağı yazar', async ({ page, ac, ag }, bilgi) => {
    await kur(page, biten, []);
    await ac('/uretim-terminali');
    await isAdimi(page, 'et').click({ timeout: 20_000 });
    const malzeme = page.locator('.tc-ay1-malzeme').filter({ visible: true });
    await malzeme.getByRole('button', { name: /^Teslim et/ }).first().click();
    await expect(page.getByText(/Bırakılacak yer tanımlı değil/).first()).toBeVisible();
    await page.screenshot({ path: `/tmp/tmiv2-ekran/5440-6-yer-yok-${bilgi.project.name}.png` });
    expect(ag.hatalar).toEqual([]);
  });
});
