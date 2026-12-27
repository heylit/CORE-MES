import type { Harita, HaritaCevabi, NoktalarCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { Page } from '@playwright/test';
import { expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5104 D7: il dışındaki yerler Türkiye görünümünde görünür; fabrikadan km ve süre bir kez yazılır. Noktalar ağ katmanında uydurmadır (ORN- veri).
test.use({ hesap: 'ornek.yonetici' });

const nokta = (id: number, ad: string, tur: 'fabrika' | 'diger', enlem: number, boylam: number) => ({ id, ad, tur, enlem, boylam, adres: null, durakSuresiDakika: 15, aktif: true, firmaId: null, surum: 1, elleKilometre: null, elleDakika: null });
const BOS_HARITA: Harita = {
  sinir: [32, 39.5, 33.5, 40.5], olcek: 1, kentsel: [], sanayi: [], yesil: [], su: [], havalimani: [], demiryolu: [], araSokaklar: [], yerler: [],
  yolSinir: [32, 39.5, 33.5, 40.5], yolOlcek: 1, yolSiniflari: [], kenarSinifi: [], geometriBaslangici: [], geometriUzunlugu: [], geometri: [],
};
async function kur(page: Page): Promise<unknown[]> {
  const yazilan: unknown[] = [];
  const cevap: NoktalarCevabi = { noktalar: [nokta(1, 'ORN Fabrika', 'fabrika', 39.95, 32.75), nokta(2, 'ORN Uzak Yer', 'diger', 40.77, 29.9), nokta(3, 'ORN Yakın Yer', 'diger', 39.9, 32.7)], fabrikaAyardan: true, konumsuzFirmalar: [] };
  await page.route('**/api/sevkiyat/noktalar', (r) => r.fulfill({ json: cevap }));
  await page.route('**/api/sevkiyat/harita', async (r) => {
    // Paketsiz ortamda (bulut) da sınır bilinsin; paket varsa gerçeği çizilir.
    const c = await r.fetch(), g = await c.json() as HaritaCevabi;
    return r.fulfill({ json: { harita: g.harita ?? BOS_HARITA } satisfies HaritaCevabi });
  });
  await page.route('**/api/sevkiyat/noktalar/2/guncelle', (r) => { yazilan.push(r.request().postDataJSON()); return r.fulfill({ json: { nokta: { ...cevap.noktalar[1]!, elleKilometre: 350, elleDakika: 240 } } }); });
  return yazilan;
}

for (const yazi of [100, 130]) {
  test(`il dışındaki yere km ve süre yazılır, Türkiye görünümünde yeri görünür (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    const yazilan = await kur(page);
    await ac('/sevkiyat/noktalar');
    await page.getByRole('button', { name: 'ORN Yakın Yer noktasını düzenle' }).click();
    const form = page.getByRole('form', { name: 'Noktayı düzenle' });
    await expect(form.getByLabel(/^Enlem/)).toHaveValue('39.9');
    await expect(form.getByLabel(/^Fabrikadan km/)).toHaveCount(0);
    await form.getByRole('button', { name: 'Fabrikadan km ve süreyi elle yaz' }).click();
    await expect(form.getByLabel(/^Fabrikadan km/)).toHaveValue('');
    expect(await kutusundanTasanlar(page, '.tc-sevkiyat-form, .tc-sevkiyat-form > *')).toEqual([]);
    await form.getByRole('button', { name: 'Vazgeç' }).click();
    await page.getByRole('button', { name: 'ORN Uzak Yer noktasını düzenle' }).click();
    await form.getByLabel(/^Fabrikadan km/).fill('350');
    await form.getByLabel(/^Gidiş süresi/).fill('240');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await kutusundanTasanlar(page, '.tc-sevkiyat-form, .tc-sevkiyat-form > *')).toEqual([]);
    const harita = page.getByRole('region', { name: 'Harita' });
    await harita.getByRole('button', { name: 'Türkiye · 1 yer il dışında' }).click();
    await expect(harita.getByRole('button', { name: 'Şehre dön' })).toBeVisible();
    // Geniş ölçekte sokak yerine il sınırı çizilir: fabrika ile uzak yerin ikisi de tuvalin içindedir.
    await expect.poll(() => harita.locator('canvas').evaluate((c: HTMLCanvasElement) => {
      const p = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; const renkler = new Set<number>();
      for (let i = 0; i < p.length; i += 400) renkler.add((p[i]! << 16) | (p[i + 1]! << 8) | p[i + 2]!);
      return renkler.size;
    })).toBeGreaterThan(3);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await kutusundanTasanlar(page, '.tc-sevkiyat-harita-aciklama, .tc-sevkiyat-harita-aciklama > *')).toEqual([]);
    await harita.getByRole('button', { name: 'Şehre dön' }).click();
    await form.getByRole('button', { name: 'Kaydet' }).click();
    await expect.poll(() => yazilan).toMatchObject([{ elleKilometre: 350, elleDakika: 240, surum: 1 }]);
  });
}
