import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4280 D5: talep formunda alternatif kartının koşul sonucu (müşteri onaylı kart rozet ve açıklamayla, varsayılan işaretsiz);
// üç genişlikte taşma yok (ORN- örnek veri).
interface KatalogSatiri { no: number; kimlik: string; kayit: { tur?: string; dims?: Record<string, unknown>; com?: { kod?: string } } | null }

test.describe('4280 talepte alternatif koşulu', () => {
  test('müşteri onaylı alternatif kartı "Müşteri onayıyla" rozeti ve üretimde aranır notuyla, işaretsiz gelir', async ({ page, ac, ag }, bilgi) => {
    await ac('/taleplerim?bolum=yeni');
    const liste = await (await page.request.get(`${ADRES}/api/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=500`)).json() as { satirlar: KatalogSatiri[] };
    const kart = liste.satirlar.find((k) => k.kayit?.tur === 'hammadde' && typeof k.kayit.dims?.['d'] !== 'undefined' && typeof k.kayit.com?.kod === 'string');
    test.skip(kart === undefined, 'örnek veride çaplı hammadde kartı yok');
    const ad = `ORN Onaylı ${randomUUID().slice(0, 6)}`;
    const k = await page.request.post(`${ADRES}/api/malzeme-alternatifleri/setler/kaydet`, {
      data: {
        anaNo: kart!.no, ad, tur: 'tam', kullanimYerleri: ['talep'], notu: null, genisOnay: true,
        nitelikler: [{ nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 5 }],
        kosul: { kosullar: [], ekIslem: null, onayGerekir: true, bitis: null, miktarSiniri: null },
      },
    });
    expect(k.status(), await k.text()).toBe(200);

    const malzeme = page.getByRole('combobox', { name: 'Malzeme' });
    await malzeme.fill(kart!.kayit!.com!.kod!);
    await page.getByRole('option', { name: new RegExp(kart!.kayit!.com!.kod!) }).first().click();
    await page.getByRole('button', { name: 'Kalem 1: alternatif sınırını değiştir' }).click();
    const grup = page.getByRole('group', { name: 'Kalem 1: kabul edilen alternatif kartları' });
    const satir = grup.locator('label', { hasText: ad });
    await expect(satir.getByText('Müşteri onayıyla')).toBeVisible();
    // Arayüz D5 notu: onay açıklaması listenin altında bir kez.
    await expect(grup.getByText(/Müşteri onayı üretimde aranır/)).toHaveCount(1);
    await expect(satir.getByText(/Müşteri onayı üretimde aranır/)).toHaveCount(0);
    await expect(satir.getByRole('checkbox')).not.toBeChecked();
    await satir.scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4280-talep-kosul.png'), fullPage: true });
    expect(ag.hatalar).toEqual([]);
  });
});
