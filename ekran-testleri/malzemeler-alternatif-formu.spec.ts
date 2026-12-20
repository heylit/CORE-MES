import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4629 D3 (4280'in yerine): malzemenin alternatifi kartın Alternatifler sekmesinde tek ekran formla açılır ve düzenlenir; üç
// genişlikte tam işlevli, yatay taşma yok (ORN- örnek veri).
interface KatalogSatiri { no: number; kimlik: string; kayit: { tur?: string; dims?: Record<string, unknown> } | null }

const ozetAc = async (p: Page, ad: string) => { await p.getByRole('dialog').locator('summary', { hasText: ad }).click(); };

test.describe('4629 alternatif formu', () => {
  test('Alternatif ekle > kalite, çap aralığı, ad > Kaydet > Alternatifler tablosunda yeni satır; Düzenle aynı formu dolu açar', async ({ page, ac, ag }, bilgi) => {
    await ac('/malzemeler');
    const liste = await (await page.request.get(`${ADRES}/api/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=500`)).json() as { satirlar: KatalogSatiri[] };
    const kart = liste.satirlar.find((k) => k.kayit?.tur === 'hammadde' && typeof k.kayit.dims?.['d'] === 'number');
    test.skip(kart === undefined, 'örnek veride çaplı hammadde kartı yok');
    const cap = kart!.kayit!.dims!['d'] as number;
    const ad = `ORN Alternatif ${randomUUID().slice(0, 6)}`;

    await ac(`/malzemeler/kart/${kart!.kimlik}?sekme=alternatifler`);
    const tablo = page.getByRole('region', { name: 'Alternatifler tablosu' });
    await tablo.scrollIntoViewIfNeeded().catch(() => undefined);
    await tablo.getByRole('button', { name: 'Alternatif ekle' }).click();
    const form = page.getByRole('dialog', { name: 'Alternatif ekle' });
    await expect(form.getByRole('group', { name: 'Kalite' })).toBeVisible();
    await form.getByRole('group', { name: 'Çap kabulü' }).getByRole('button', { name: 'Aralık' }).click();
    await form.getByRole('textbox', { name: 'En az (mm)' }).fill(String(cap));
    await form.getByRole('textbox', { name: 'En çok (mm)' }).fill(String(cap + 5));
    await ozetAc(page, 'Tür, ad ve nerede kullanılır');
    await form.getByRole('textbox', { name: 'Ad', exact: true }).fill(ad);
    await expect(form.getByRole('region', { name: 'Uyan kartlar' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4629-form.png'), fullPage: true });
    await form.getByRole('button', { name: 'Kaydet' }).click();
    await expect(form).toBeHidden();

    await expect(tablo.getByText(ad).first()).toBeVisible();
    await tablo.getByRole('button', { name: `${ad} düzenle` }).click();
    const duzen = page.getByRole('dialog', { name: 'Alternatifi değiştir' });
    await expect(duzen.getByRole('textbox', { name: 'En çok (mm)' })).toHaveValue(String(cap + 5));
    await ozetAc(page, 'Tür, ad ve nerede kullanılır');
    await expect(duzen.getByRole('textbox', { name: 'Ad', exact: true })).toHaveValue(ad);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4629-duzenle.png'), fullPage: true });
    expect(ag.hatalar).toEqual([]);
  });
});
