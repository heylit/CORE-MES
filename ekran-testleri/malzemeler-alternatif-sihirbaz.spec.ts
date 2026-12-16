import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4280: alternatif kartı yeni kart sihirbazında açılır ve düzenlenir; üç genişlikte tam işlevli, yatay taşma yok (ORN- örnek veri).
interface KatalogSatiri { no: number; kimlik: string; kayit: { tur?: string; dims?: Record<string, unknown> } | null }

test.describe('4280 alternatif sihirbazı', () => {
  test('Alternatif aç > adımlar > kaydet > Alternatifler tablosunda yeni satır; Düzenle sihirbazı Özet adımında açar', async ({ page, ac, ag }, bilgi) => {
    await ac('/malzemeler');
    const liste = await (await page.request.get(`${ADRES}/api/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=500`)).json() as { satirlar: KatalogSatiri[] };
    const kart = liste.satirlar.find((k) => k.kayit?.tur === 'hammadde' && typeof k.kayit.dims?.['d'] !== 'undefined');
    test.skip(kart === undefined, 'örnek veride çaplı hammadde kartı yok');
    const ad = `ORN Alternatif ${randomUUID().slice(0, 6)}`;

    await ac(`/malzemeler/kart/${kart!.kimlik}?sekme=alternatifler`);
    const tablo = page.getByRole('region', { name: 'Alternatifler tablosu' });
    await tablo.scrollIntoViewIfNeeded().catch(() => undefined);
    await tablo.getByRole('button', { name: 'Alternatif aç' }).click();
    await expect(page.getByText(/için alternatif/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Kalite ve standart' })).toBeVisible();
    await page.getByRole('radiogroup', { name: 'Kalite kipi' }).getByRole('radio', { name: 'Bunlardan biri', exact: true }).click();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4280-kalite.png'), fullPage: true });

    const sihirbaz = page.getByRole('navigation', { name: 'Sihirbaz' });
    await sihirbaz.getByRole('button', { name: 'İleri' }).click();
    await expect(page.getByRole('heading', { name: 'Form, ölçü, tolerans' })).toBeVisible();
    await page.getByRole('radiogroup', { name: 'Çap kipi' }).getByRole('radio', { name: 'Pay', exact: true }).click();
    await page.getByLabel('Çap üst pay (+)').fill('5');
    await expect(page.getByText(/^Kabul: /)).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    for (let i = 0; i < 4; i += 1) await sihirbaz.getByRole('button', { name: 'İleri' }).click();
    await expect(page.getByRole('heading', { name: 'Özet ve kayıt' })).toBeVisible();
    await page.getByLabel('Alternatifin adı').fill(ad);
    await expect(page.getByRole('columnheader', { name: 'Ana kart' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Uyan kartlar' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4280-ozet.png'), fullPage: true });
    await sihirbaz.getByRole('button', { name: 'Alternatifi kaydet' }).click();

    await expect(page).toHaveURL(new RegExp(`/malzemeler/kart/${kart!.kimlik}`));
    const tablo2 = page.getByRole('region', { name: 'Alternatifler tablosu' });
    await tablo2.scrollIntoViewIfNeeded().catch(() => undefined);
    await expect(tablo2.getByText(ad).first()).toBeVisible();
    await tablo2.getByRole('button', { name: `${ad} düzenle` }).click();
    await expect(page.getByRole('heading', { name: 'Özet ve kayıt' })).toBeVisible();
    await expect(page.getByLabel('Alternatifin adı')).toHaveValue(ad);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4280-duzenle.png'), fullPage: true });
    expect(ag.hatalar).toEqual([]);
  });
});
