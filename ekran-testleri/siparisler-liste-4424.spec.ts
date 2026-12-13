import { expect, tasmaOlc, test } from './ortak.ts';
import { satisKaydiAc, type SatisListesi } from './satis-kayitlari.ts';

// 4424: satış listelerinin üstünde ayrı arama ve firma satırı yoktur; durum sekmeleri ve "Tablo seçenekleri" (üç nokta)
// tablonun tek araç satırındadır. Sekmeler sığmazsa kendi içinde kayar, üç nokta alta düşmez; sayfa yatay taşmaz.
// Ölçü genişliğe bağlı değildir: her genişlikte aynı satır ve taşmasızlık beklenir.
test.use({ hesap: 'ornek.yonetici' });

const LISTELER: readonly { yol: string; tablo: string; ilk: string; tur: SatisListesi }[] = [
  { yol: '/siparisler', tablo: 'Satış siparişleri', ilk: 'Sipariş', tur: 'siparis' },
  { yol: '/siparisler/teklifler', tablo: 'Teklifler', ilk: 'Teklif', tur: 'teklif' },
  { yol: '/siparisler/rfq', tablo: 'Satış RFQ', ilk: 'RFQ', tur: 'rfq' },
];

for (const l of LISTELER) {
  test(`${l.tablo}: sekmeler ve üç nokta tek araç satırında, üstte arama satırı yok, taşma yok (4424)`, async ({ page, ag, ac }) => {
    // Liste kendi kaydıyla açılır: boş listede tablo çizilmez, ölçü örnek veriye bağlı kalmasın.
    await satisKaydiAc(page, l.tur);
    await ac(l.yol);
    await expect(page.getByRole('table', { name: l.tablo })).toBeVisible();
    const arac = page.locator('.tc-tablo-arac').filter({ has: page.getByTitle('Tablo seçenekleri') }).first();
    const sekmeler = arac.getByRole('tablist');
    const uc = arac.getByTitle('Tablo seçenekleri');
    await expect(sekmeler).toBeVisible();
    await expect(uc).toBeVisible();
    const s = (await sekmeler.boundingBox())!;
    const u = (await uc.boundingBox())!;
    // Aynı satır: iki kutunun dikey aralıkları örtüşür.
    expect(Math.min(s.y + s.height, u.y + u.height) - Math.max(s.y, u.y), 'üç nokta sekmelerle aynı satırda').toBeGreaterThan(0);
    expect(u.x, 'üç nokta sekmelerin sağında').toBeGreaterThanOrEqual(s.x);
    expect(await arac.evaluate((el) => el.scrollWidth - el.clientWidth), 'araç satırı taşmaz').toBeLessThanOrEqual(0);
    await expect(page.getByRole('searchbox', { name: 'Ara' })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Ara' })).toHaveCount(0);
    // Arama sütun başlığındadır.
    await page.getByRole('button', { name: `${l.ilk} sütunu` }).click();
    await expect(page.getByRole('searchbox', { name: `${l.ilk} süzgeci` })).toBeFocused();
    await page.keyboard.press('Escape');
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
}
