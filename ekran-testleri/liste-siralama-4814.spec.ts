import { expect, test } from './ortak.ts';

// 4814 D2a: sayfalı listede sütun başlığı sıralamayı sunucudan ister; sayfanın içini dizmek yanlış sıra gösterirdi. Ekranın izin verdiği
// her sütun sunucunun kabul ettiği bir alandır (kabul edilmeyen alan 400 döner).
test.use({ hesap: 'ornek.yonetici' });

const LISTELER = [
  { yol: '/siparisler', uc: '/api/siparisler', tablo: 'Satış siparişleri', alanlar: ['no', 'firma', 'firmaKodu', 'siparisTarihi', 'termin', 'tutar', 'durum'] },
  { yol: '/siparisler/teklifler', uc: '/api/siparisler/teklifler', tablo: 'Teklifler', alanlar: ['no', 'durum', 'firma', 'firmaKodu', 'istenen', 'surum', 'olusturma'] },
  { yol: '/siparisler/rfq', uc: '/api/siparisler/rfq', tablo: 'Satış RFQ', alanlar: ['no', 'durum', 'firma', 'musteriRfqNo', 'kalem', 'son', 'olusturma'] },
  { yol: '/projeler', uc: '/api/projeler', tablo: 'Projeler', alanlar: ['kod', 'kategori', 'ad', 'firma', 'firmaKodu', 'baslangic', 'bitis', 'durum'] },
  { yol: '/musteri-tedarikci/musteriler', uc: '/api/musteri-tedarikci/firmalar', tablo: 'Firmalar', alanlar: ['kod', 'ad', 'il', 'adres'] },
] as const;

for (const l of LISTELER) {
  test(`${l.tablo}: her sıralanan sütun sunucudan istenir ve kabul edilir`, async ({ page, ag, ac }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1280, 'sütun başlıkları geniş ekrandadır');
    await ac(l.yol);
    const tablo = page.getByRole('table', { name: l.tablo, exact: true });
    await expect(tablo.locator('tbody tr').first()).toBeVisible();
    const istenen = new Set<string>();
    const basliklar = tablo.locator('thead .tc-tablo-sirala');
    const sayi = await basliklar.count();
    for (let i = 0; i < sayi; i++) {
      const cevap = page.waitForResponse((c) => new URL(c.url()).pathname === l.uc && new URL(c.url()).searchParams.has('sirala') && !istenen.has(new URL(c.url()).searchParams.get('sirala')!));
      await basliklar.nth(i).click();
      const c = await cevap;
      expect(c.status()).toBe(200);
      istenen.add(new URL(c.url()).searchParams.get('sirala')!);
    }
    expect([...istenen].filter((a) => !(l.alanlar as readonly string[]).includes(a))).toEqual([]);
    expect(istenen.size, 'sıralanan sütun sayısı').toBeGreaterThanOrEqual(l.alanlar.length - 1);
    expect(ag.hatalar).toEqual([]);
  });
}
