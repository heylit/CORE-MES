import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4280 D3: alternatifin Koşullar adımı ve müşteri onayı; üç genişlikte tam işlevli, yatay taşma yok (ORN- örnek veri).
interface KatalogSatiri { no: number; kimlik: string; kayit: { tur?: string; dims?: Record<string, unknown> } | null }

test.describe('4280 alternatif koşulları', () => {
  test('Koşullar: müşteri ve üretim adımı seçilir, Özet koşulu gösterir; Düzenle ile müşteri onayı girilir ve listede görünür', async ({ page, ac, ag }, bilgi) => {
    await ac('/malzemeler');
    const liste = await (await page.request.get(`${ADRES}/api/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=500`)).json() as { satirlar: KatalogSatiri[] };
    const kart = liste.satirlar.find((k) => k.kayit?.tur === 'hammadde' && typeof k.kayit.dims?.['d'] !== 'undefined');
    test.skip(kart === undefined, 'örnek veride çaplı hammadde kartı yok');
    const secenek = await (await page.request.get(`${ADRES}/api/malzeme-alternatifleri/kosul-secenekleri`)).json() as { musteriler: { id: number; ad: string }[] };
    test.skip(secenek.musteriler.length === 0, 'örnek veride müşteri yok');
    const musteri = secenek.musteriler[0]!;
    const ad = `ORN Koşullu ${randomUUID().slice(0, 6)}`;
    const onayNo = `ORN-ONAY-${randomUUID().slice(0, 6)}`;

    await ac(`/malzemeler/yeni?alternatif=${kart!.kimlik}`);
    await expect(page.getByRole('heading', { name: 'Kalite ve standart' })).toBeVisible();
    const sihirbaz = page.getByRole('navigation', { name: 'Sihirbaz' });
    for (let i = 0; i < 4; i += 1) await sihirbaz.getByRole('button', { name: 'İleri' }).click();
    await expect(page.getByRole('heading', { name: 'Koşullar ve kullanım' })).toBeVisible();
    await page.getByRole('radiogroup', { name: 'Müşteri kipi' }).getByRole('radio', { name: 'Yalnız bunlarda' }).click();
    await page.getByLabel('Müşteri ekle').selectOption(String(musteri.id));
    await expect(page.getByRole('group', { name: 'Seçili müşteriler' }).getByRole('button', { name: musteri.ad })).toBeVisible();
    await page.getByRole('radiogroup', { name: 'Üretim adımı kipi' }).getByRole('radio', { name: 'Yalnız bu adımlarda' }).click();
    await page.getByLabel('Listede olmayan adım').fill('ORN kaba tornalama');
    await page.getByRole('button', { name: 'Adım ekle' }).click();
    await page.getByLabel('Müşteri onayı gerekir').check();
    await expect(page.getByText(/Onaylar alternatif kaydedildikten sonra/)).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4280-kosullar.png'), fullPage: true });

    await sihirbaz.getByRole('button', { name: 'İleri' }).click();
    await expect(page.getByRole('heading', { name: 'Özet ve kayıt' })).toBeVisible();
    await page.getByLabel('Alternatifin adı').fill(ad);
    await expect(page.getByText(`Koşul: müşteri ${musteri.ad} · adım ORN kaba tornalama · müşteri onayıyla`)).toBeVisible();
    await sihirbaz.getByRole('button', { name: 'Alternatifi kaydet' }).click();
    await expect(page).toHaveURL(new RegExp(`/malzemeler/kart/${kart!.kimlik}`));

    const tablo = page.getByRole('region', { name: 'Alternatifler tablosu' });
    await tablo.scrollIntoViewIfNeeded().catch(() => undefined);
    await tablo.getByRole('button', { name: `${ad} düzenle` }).click();
    await expect(page.getByRole('heading', { name: 'Özet ve kayıt' })).toBeVisible();
    await sihirbaz.getByRole('button', { name: 'Geri' }).click();
    await page.getByRole('button', { name: 'Onay ekle' }).click();
    const form = page.getByRole('group', { name: 'Yeni müşteri onayı' });
    await form.getByLabel('Onay no').fill(onayNo);
    await form.getByLabel('İzin verilen miktar (kg)').fill('120');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4280-onay-formu.png'), fullPage: true });
    await form.getByRole('button', { name: 'Onayı kaydet' }).click();
    const onaylar = page.getByRole('list', { name: 'Müşteri onayları' });
    await expect(onaylar.getByText(onayNo)).toBeVisible();
    await expect(onaylar.getByText('Geçerli')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4280-onaylar.png'), fullPage: true });
    expect(ag.hatalar).toEqual([]);
  });
});
