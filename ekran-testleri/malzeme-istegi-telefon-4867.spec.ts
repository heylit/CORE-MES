import { izli } from '../istemci/src/moduller/stok/takip-ornek.ts';
import { expect, test } from './ortak.ts';

// Malzeme isteği telefonda yana kayan tabloydu; depocu ne istendiğini ve nereye gideceğini kaydırmadan göremiyordu.
const TELEFON = { width: 360 } as const;

test.use({ hesap: 'ornek.depo' });

test('malzeme isteği telefonda karttır; malzeme, miktar, yer ve Teslim et yana kaydırmadan görünür', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
  await page.route('**/api/stok/malzeme-istekleri?*', (r) => r.fulfill({ json: { toplam: 1, sayfa: 1, sayfaBoyu: 50, satirlar: [izli({
    id: 31, no: 'MI-000031', kaynakKimligi: 'k', malzemeId: 1, malzemeAd: 'ORN uzun adlı deneme sac levha 10 mm', miktar: '3.000', karsilanan: null, istasyonId: 4, istasyonAd: 'ORN Torna 1',
    uretimEmriId: null, aciklama: null, durum: 'acik', acilis: '2026-10-14T08:00:00+03:00', guncelleme: '2026-10-14T08:00:00+03:00', kisiAd: 'ORN Operatör', kapatanKisiAd: null, surum: 2, toplamaId: null, toplamaNo: null,
  })] } }));
  await ac('/stok/hazirlik');
  const kart = page.getByRole('row').filter({ hasText: 'MI-000031' });
  const teslim = kart.getByRole('button', { name: 'Teslim et' });
  await teslim.scrollIntoViewIfNeeded();
  for (const y of [kart.getByText('ORN uzun adlı deneme sac levha 10 mm'), kart.getByText('→ ORN Torna 1'), teslim]) {
    const b = await y.boundingBox();
    expect(b).not.toBeNull();
    expect(b!.x).toBeGreaterThanOrEqual(0);
    expect(b!.x + b!.width).toBeLessThanOrEqual(TELEFON.width);
  }
  expect((await teslim.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.locator('.tc-tablo-kap').filter({ hasText: 'MI-000031' }).evaluate((k) => k.scrollWidth - k.clientWidth)).toBeLessThanOrEqual(0);
});
