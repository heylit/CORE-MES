import type { DegerlendirmeCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { OnayliListeCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5579: kalite onayı ve hatalı parça oranı en uzun değerleriyle 1280'de tabloyu karta düşürmez; kartta da oran görünür, kesilmez.
test.use({ hesap: 'ornek.satinalma' });

test('kalite onayı, sertifika ve hatalı parça oranı her genişlikte görünür; 1280 genişlikte tablo kalır', async ({ page, ac }) => {
  // Hazırlanan veritabanında satın alma tedarikçisi yoktur: onaylı listeyi değerlendirmedeki firmalardan test kurar.
  let firmalar: { firmaId: number; ad: string }[] = [];
  await page.route('**/api/musteri-tedarikci/degerlendirme', async (r) => {
    const c = await (await r.fetch()).json() as DegerlendirmeCevabi;
    firmalar = c.satirlar.map((s) => ({ firmaId: s.firmaId, ad: s.ad }));
    await r.fulfill({ json: { ...c, satirlar: c.satirlar.map((s) => ({ ...s, hataliParca: { lot: 6, gelen: 1250, hatali: 3, milyonda: 2400 } })) } });
  });
  await page.route('**/api/satin-alma-onayli-liste', async (r) => {
    await expect.poll(() => firmalar.length, { timeout: 15_000 }).toBeGreaterThan(0);
    const cevap: OnayliListeCevabi = {
      kaliteBagli: true, kategoriler: [], malzemeKategorileri: [], projeMusterileri: [],
      firmalar: firmalar.map((f) => ({
        ...f, satinAlmaTedarikcisi: true, sonYil: { siparis: 0, teslim: 0, zamanindaYuzde: null, yetersizVeri: true },
        kalite: { durum: 'Onaylı', firmaAskida: null, adIleEslendi: false, kritiklik: null, sertifikalar: ['ISO 9001', 'EN 9100'], sertifikaBitisi: '2020-01-31', sonDenetim: null, kategoriler: [], onaylar: [] },
      })),
    };
    await r.fulfill({ json: cevap });
  });
  await ac('/musteri-tedarikci/degerlendirme');
  const oran = page.locator('.tc-mt-ppm').first();
  await expect(oran).toHaveText('2.400 PPM', { timeout: 20_000 });
  await expect(oran).toBeVisible();
  await expect(page.getByText(/ISO 9001, EN 9100/).first()).toBeVisible();
  const genis = page.viewportSize()!.width >= 1280;
  await expect(page.locator('[data-kip="kart"]').filter({ has: oran })).toHaveCount(genis ? 0 : 1);
  const tasan = await page.locator('.tc-mt-ppm, .tc-mt-onay').evaluateAll((l) => l.filter((e) => e.getBoundingClientRect().right > e.closest('tr')!.getBoundingClientRect().right + 1).length);
  expect(tasan).toBe(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
