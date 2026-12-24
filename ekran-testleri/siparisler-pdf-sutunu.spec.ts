import { readFile } from 'node:fs/promises';
import { expect, tasmaOlc, test } from './ortak.ts';
import { satisKaydiAc } from './satis-kayitlari.ts';

// 4423-D5: satış Siparişler, Teklifler ve RFQ tablolarında satır başına PDF sütunu; sağa sabitli, sayfa taşmaz. 1024 ve üstünde yana
// kaydırmadan görünür; daha darda sağa sabitli sütun satırla akar ve yana kaydırınca gelir (ortak kural, kayan-tablo.css).
// Sipariş satırının PDF'i kayıttan basılıp iner; liste yerinde kalır. Veri örnek veriden.
test.use({ hesap: 'ornek.yonetici' });

test('Satış siparişleri: PDF sütunu görünür, satırın PDF\'i iner, liste yerinde kalır (4423-D5)', async ({ page, ag, ac }) => {
  // Test kendi siparişini açar (boş listede tablo çizilmez; ölçü örnek veriye bağlı kalmasın).
  const kayit = await satisKaydiAc(page, 'siparis');
  await ac('/siparisler');
  const tablo = page.getByRole('table', { name: 'Satış siparişleri' });
  await expect(tablo).toBeVisible();
  const dugme = tablo.getByRole('button', { name: `${kayit.no} sipariş PDF` });
  // 4867: telefonda sipariş karttır, sütun başlığı çizilmez; düğme kartın içindedir.
  if (page.viewportSize()!.width >= 768) await expect(tablo.getByRole('columnheader', { name: 'PDF' })).toBeVisible();
  if (page.viewportSize()!.width >= 1024) await expect(dugme).toBeInViewport();
  const inen = page.waitForEvent('download');
  await dugme.scrollIntoViewIfNeeded();
  await dugme.click();
  const dosya = await inen;
  // POSIX yerelli Linux'ta Chromium Türkçe harfli adı "download" yapar; ad siparis-pdf.test.ts'de ölçülür (siparisler-formu.spec.ts gibi).
  expect(dosya.suggestedFilename()).toMatch(/^(Satış siparişi .+\.pdf|download)$/);
  expect((await readFile(await dosya.path())).subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page).toHaveURL(/\/siparisler$/);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

for (const l of [{ yol: '/siparisler/teklifler', tablo: 'Teklifler', tur: 'teklif', ad: 'teklif formu PDF' }, { yol: '/siparisler/rfq', tablo: 'Satış RFQ', tur: 'rfq', ad: 'RFQ formu PDF' }] as const) {
  test(`${l.tablo}: PDF sütunu sağa sabitli ve görünür, sayfa taşmaz (4423-D5)`, async ({ page, ag, ac }) => {
    const kayit = await satisKaydiAc(page, l.tur);
    await ac(l.yol);
    const tablo = page.getByRole('table', { name: l.tablo });
    await expect(tablo).toBeVisible();
    await expect(tablo.getByRole('columnheader', { name: 'PDF' })).toBeVisible();
    const dugme = tablo.getByRole('button', { name: `${kayit.no} ${l.ad}` });
    await expect(dugme).toHaveCount(1);
    if (page.viewportSize()!.width >= 1024) await expect(dugme).toBeInViewport();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
}
