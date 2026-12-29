import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// Onaylayan sütunu: hücrede son onaylayan, üzerine gelince ya da basınca bütün onaylar. Balon ekranın içinde kalır, basış satırı açmaz.
// Açılış cevabı sentetiktir (ORN-) ve sözleşmeye karşı doğrulanır; yazma uçları çağrılmaz.
test.use({ hesap: 'ornek.satinalma' });
const onay = (ad: string, zaman: string, vekaleten: string | null = null) => ({ ad, zaman, vekaleten, ne: null });
const ONAYLAR = [onay('ORN Son Onaylayan', '2026-12-03T09:00:00.000Z', 'ORN Müdür'), onay('ORN İlk Onaylayan', '2026-12-01T09:00:00.000Z')];
const onayli = TALEPLER.map((t) => ({
  ...t, siparisOnaylari: ((t['karar'] as { siparisler?: { teklifId: string }[] } | null)?.siparisler ?? []).map((s) => ({ teklifId: s.teklifId, onaylar: ONAYLAR })),
}));

async function siparisleriAc(page: Page, ac: (yol: string) => Promise<void>): Promise<void> {
  const json = acilisCevabi.parse({ kullanici: { id: 2, ad: 'ORN Kullanıcı' }, talepler: onayli, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR });
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json }));
  await ac('/satin-alma/siparisler');
  await expect(page.getByText('SP-ORN-0105', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
}
const telefonMu = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 600;

test('hücrede son onaylayan; balonda hepsi, ekranın içinde; basış satırı açmaz', async ({ page, ac }) => {
  await siparisleriAc(page, ac);
  if (telefonMu(page)) {
    await expect(page.getByText('ORN Son Onaylayan').filter({ visible: true })).toHaveCount(0);
    return;
  }
  const dugme = page.getByRole('button', { name: /^Onaylayan: ORN Son Onaylayan/ }).last();
  await dugme.scrollIntoViewIfNeeded();
  await expect(dugme).toContainText('ORN Son Onaylayan');
  await expect(page.getByText(/ORN İlk Onaylayan/)).toHaveCount(0);

  const ilk = page.getByText(/ORN İlk Onaylayan/);
  const ekranda = () => ilk.evaluate((e) => {
    const k = (e.closest('ul') ?? e).getBoundingClientRect();
    return k.left >= 0 && k.top >= 0 && k.right <= innerWidth && k.bottom <= innerHeight;
  });
  await dugme.hover();
  await expect(ilk).toBeVisible();
  expect(await ekranda()).toBe(true);
  await page.mouse.move(2, 2);
  await expect(ilk).toHaveCount(0);

  const adres = page.url();
  await dugme.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Onaylayanlar' })).toBeVisible();
  await expect(page.getByText(/ORN Son Onaylayan \(vekaleten ORN Müdür adına\)/)).toBeVisible();
  expect(await ekranda()).toBe(true);
  await page.keyboard.press('Escape');
  await expect(ilk).toHaveCount(0);
  expect(page.url(), 'satır açılmadı').toBe(adres);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

test.describe('dokunmatik', () => {
  test.use({ hasTouch: true });
  test('ada dokununca balon açılır, ikinci dokunuşta kapanır; satır açılmaz', async ({ page, ac }) => {
    test.skip(telefonMu(page), 'telefon kartında sütun yoktur');
    await siparisleriAc(page, ac);
    const adres = page.url();
    const dugme = page.getByRole('button', { name: /^Onaylayan: ORN Son Onaylayan/ }).first();
    await dugme.scrollIntoViewIfNeeded();
    await dugme.tap();
    const ilk = page.getByText(/ORN İlk Onaylayan/);
    await expect(ilk).toBeVisible();
    await dugme.tap();
    await expect(ilk).toHaveCount(0);
    await dugme.tap();
    await expect(ilk).toBeVisible();
    await page.touchscreen.tap(5, 5);
    await expect(ilk).toHaveCount(0);
    expect(page.url()).toBe(adres);
  });
});

// İzinler sunucunun kendi cevabıyla: sütun kapalı gelir, "Tablo seçenekleri"nden açılır; tablette liste kart olur, seçilen sütun kartta da
// yazar; telefonda seçenek yoktur.
test.describe('izinler', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('sütun seçimden açılır; üç basamağın onayı balonda', async ({ page, ac }) => {
    await ac('/ik/izinler');
    const dugme = page.getByRole('button', { name: /^Onaylayan: Örnek İK Uzmanı/ });
    await expect(page.getByText('3 onay', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(dugme).toHaveCount(0);
    if (telefonMu(page)) {
      await expect(page.getByRole('checkbox', { name: 'Onaylayan', exact: true, includeHidden: true })).toHaveCount(0);
      return;
    }
    await page.locator('summary[aria-label="Tablo seçenekleri"]').click();
    await page.getByRole('checkbox', { name: 'Onaylayan', exact: true }).check();
    await page.keyboard.press('Escape');
    await dugme.scrollIntoViewIfNeeded();
    await dugme.hover();
    for (const ad of ['Örnek Genel Müdür Yardımcısı', 'Örnek Müdür']) await expect(page.getByText(new RegExp(`^${ad}, `))).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
