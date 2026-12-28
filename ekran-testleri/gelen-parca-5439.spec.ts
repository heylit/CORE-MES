import { expect, test, yazi130 } from './ortak.ts';
import { EMIR, sahteTerminal } from './sahte-terminal.ts';

// 5439: biten operasyona sonradan gelen parça terminalde yeni iş değil, ana emrin devamıdır. İşler tarayıcıda uydurulur (ORN- sentetik).
test.use({ hesap: 'ornek.operator1' });
const GELEN = { no: 'UE-ORN-000123-1', part: 'ORN burç', op: 'Op 30 · Taşlama', target: 1, tmi: { emirId: EMIR, isEmriId: 99800, opNo: 30, devam: { anaEmirNo: 'UE-ORN-000123', onceki: 6 } } };

for (const buyuk of [false, true]) {
  const ek = buyuk ? '-130' : '';
  test(`gelen parça listede ve iş ekranında ana emrin devamı olarak yazar${buyuk ? ' (büyük yazı)' : ''}`, async ({ page, ac, ag }, bilgi) => {
    if (buyuk) await yazi130(page);
    const tasma = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const resim = (ad: string) => page.screenshot({ path: `/tmp/tmiv2-ekran/5439-${ad}${ek}-${bilgi.project.name}.png` });
    await sahteTerminal(page, GELEN, { durum: 'queued', gelen: false, cikan: [], eksik: false, digerleri: [{ ek: { no: 'UE-ORN-IKI', part: 'ORN mil' } }] });
    await ac('/uretim-terminali');
    const bant = page.locator('.tc-ie-bant');
    await expect(bant.getByRole('heading', { name: 'UE-ORN-000123 UE-ORN-000123-1' })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.tc-ie-sayac').getByText('1 parça daha geldi. Önceden 6 bitti')).toBeVisible();
    await expect(page.locator('.tc-ie-buyuk').getByText('Devam et')).toBeVisible();
    expect(await tasma()).toBe(0);
    await resim('1-is-ekrani');
    await page.getByRole('button', { name: /^Sıradaki/ }).first().click();
    // Büyük yazıda geniş ekranın listesi İşler penceresindeki tablodur.
    if (buyuk && bilgi.project.name === 'g1280') {
      await expect(page.getByRole('dialog', { name: /^İş ayrıntısı/ }).getByText('1 parça daha geldi').first()).toBeVisible();
      await resim('2-liste');
      return;
    }
    const kart = page.locator('.tc-sk').filter({ hasText: '1 parça daha geldi' }).filter({ visible: true }).first();
    await kart.scrollIntoViewIfNeeded();
    await expect(kart.locator('.tc-sk-emir')).toHaveText('UE-ORN-000123 UE-ORN-000123-1');
    await expect(kart).toContainText('Önceden 6 bitti');
    expect(await tasma()).toBe(0);
    await resim('2-liste');
    expect(ag.hatalar).toEqual([]);
  });
}
