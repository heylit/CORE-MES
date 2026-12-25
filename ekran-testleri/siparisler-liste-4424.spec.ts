import { expect, tasmaOlc, test } from './ortak.ts';
import { satisKaydiAc, type SatisListesi } from './satis-kayitlari.ts';

// 4424: durum sekmeleri ve "Tablo seçenekleri" (üç nokta) tablonun tek araç satırındadır. 5045: sipariş ve teklif listesinde arama
// kutusu bu araç satırındadır; RFQ listesinde arama sütun başlığındadır. Sekmeler sığmazsa kendi içinde kayar, üç nokta alta düşmez; sayfa yatay taşmaz.
// Tek istisna telefondaki satış siparişleridir: Süzgeç düğmesi de geldiği için düğmeler sekmelerin alt satırındadır (4867).
test.use({ hesap: 'ornek.yonetici' });

const LISTELER: readonly { yol: string; tablo: string; ilk: string; tur: SatisListesi; ara?: string }[] = [
  { yol: '/siparisler', tablo: 'Satış siparişleri', ilk: 'Sipariş', tur: 'siparis', ara: 'Siparişlerde ara' },
  { yol: '/siparisler/teklifler', tablo: 'Teklifler', ilk: 'Teklif', tur: 'teklif', ara: 'Tekliflerde ara' },
  { yol: '/siparisler/rfq', tablo: 'Satış RFQ', ilk: 'RFQ', tur: 'rfq' },
];

for (const l of LISTELER) {
  test(`${l.tablo}: sekmeler ve üç nokta araç satırında, arama kutusu yerinde, taşma yok (4424, 5045)`, async ({ page, ag, ac }) => {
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
    const kartta = l.tur === 'siparis' && page.viewportSize()!.width < 768;
    if (kartta) {
      expect(u.y, 'üç nokta sekmelerin altında').toBeGreaterThanOrEqual(s.y + s.height);
      const z = (await arac.getByRole('button', { name: 'Süzgeç', exact: true }).boundingBox())!;
      expect(Math.min(z.y + z.height, u.y + u.height) - Math.max(z.y, u.y), 'Süzgeç ile üç nokta aynı satırda').toBeGreaterThan(0);
    } else {
      // Aynı satır: iki kutunun dikey aralıkları örtüşür.
      expect(Math.min(s.y + s.height, u.y + u.height) - Math.max(s.y, u.y), 'üç nokta sekmelerle aynı satırda').toBeGreaterThan(0);
    }
    expect(u.x, 'üç nokta sekmelerin sağında').toBeGreaterThanOrEqual(s.x);
    expect(await arac.evaluate((el) => el.scrollWidth - el.clientWidth), 'araç satırı taşmaz').toBeLessThanOrEqual(0);
    if (l.ara === undefined) await expect(arac.getByRole('searchbox')).toHaveCount(0);
    else {
      const kutu = arac.getByRole('searchbox', { name: l.ara });
      await expect(kutu).toBeVisible();
      expect((await kutu.boundingBox())!.width, 'arama kutusu yazılacak kadar geniş').toBeGreaterThanOrEqual(180);
    }
    // 4867: satış siparişleri telefonda karttır; sütun başlığı olmadığı için süzgeç araç satırındaki düğmeyle açılır.
    if (kartta) {
      await arac.getByRole('button', { name: 'Süzgeç', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Sütun süzgeçleri' }).getByText(l.ilk, { exact: true })).toBeVisible();
    } else {
      await page.getByRole('button', { name: `${l.ilk} sütunu` }).click();
      await expect(page.getByRole('searchbox', { name: `${l.ilk} süzgeci` })).toBeFocused();
    }
    await page.keyboard.press('Escape');
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
}
