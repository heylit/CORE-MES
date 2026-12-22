import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4707: Fabrika Haritası'nın Türkiye görünümü. Örnek veride dışarıda iş olmadığından iki okuma ucu sabit cevapla beslenir.
const YER = { il: 'Ankara', yurtDisi: false, enlem: 39.96, boylam: 32.75 };
const IS = { malzeme: 'ORN-MIL-01', miktar: '20', birim: 'adet', uretimEmriId: 5, emirNo: 'ORN-UE-001', opNo: 30, adim: 'Kaplama', yer: 'firmada', tur: 'fason', tarih: null, gecikme: null };
const FASONCU = { ad: 'Deneme Kaplama', tur: 'tedarikci', fason: true, ...YER };
const UCLAR = { '**/api/stok/dis-firmalar': { firmalar: [{ firmaId: 7, ...FASONCU, isler: [IS] }], fabrika: { enlem: 38.42, boylam: 27.14 } },
  '**/api/musteri-tedarikci/harita': { firmalar: [{ id: 7, ...FASONCU, ilce: null }], toplam: 1 } };

async function besle(page: Page): Promise<string[]> {
  const istenen: string[] = [];
  for (const [yol, govde] of Object.entries(UCLAR)) await page.route(yol, (r) => { istenen.push(yol); return r.fulfill({ json: govde }); });
  return istenen;
}

// Örnek hesaplardan yalnız bu iki yetkisi eksik olan yok; oturum cevabındaki işlemler sayfa yetkisine indirilir.
async function yetkileriDaralt(page: Page): Promise<void> {
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch();
    const j = await c.json() as { kullanici?: { islemler: string[] } };
    if (j.kullanici) j.kullanici.islemler = ['sayfa.atolye', 'sevkiyat.oku'];
    await r.fulfill({ response: c, json: j });
  });
}

test.describe('Türkiye görünümü', () => {
  test.use({ hesap: 'ornek.kalite' });

  test('fasondaki iş firmanın kutusunda görünür', async ({ page, ag, ac }) => {
    await besle(page);
    await ac('/atolye?bolum=turkiye');
    await page.locator('.tc-turkiye-kutu', { hasText: 'Deneme Kaplama' }).click();
    await expect(page.getByText('ORN-UE-001').first()).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBe(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('firma ve stok okumayan görmez, adresle de açamaz, istek atılmaz', async ({ page, ac }) => {
    await yetkileriDaralt(page);
    const istenen = await besle(page);
    // Boş plan: üç boyutlu sahne yavaş makinede on saniyeyi aşar, denenen ise üst satırdır.
    await page.route('**/api/atolye/fabrika', (r) => r.fulfill({ json: { bolumler: [] } }));
    await ac('/atolye?bolum=turkiye');
    await expect(page.getByText('Henüz fabrika bölümü tanımlı değil.')).toBeVisible();
    await expect(page.getByRole('option', { name: 'Türkiye haritası' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Türkiye', exact: true })).toHaveCount(0);
    await expect(page.locator('.tc-turkiye')).toHaveCount(0);
    expect(istenen).toEqual([]);
  });
});
