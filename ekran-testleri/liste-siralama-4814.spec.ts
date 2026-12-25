import { expect, test } from './ortak.ts';
import { projeAc, satisKaydiAc } from './satis-kayitlari.ts';

// 4814 D2a: sayfalı listede sütun başlığı sıralamayı sunucudan ister; sayfanın içini dizmek yanlış sıra gösterirdi. Ekranın izin verdiği
// her sütun sunucunun kabul ettiği bir alandır (kabul edilmeyen alan 400 döner).
test.use({ hesap: 'ornek.yonetici' });

// `bossaGizli`: yalnız o alanı dolu satır varken çizilen sütunlar; sıralanabilirler ama çıkmaları örnek veriye bağlı olduğundan sayılmazlar.
const LISTELER = [
  { yol: '/siparisler', uc: '/api/siparisler/birlesik', tablo: 'Satış siparişleri', kayit: 'siparis', alanlar: ['no', 'firma', 'firmaKodu', 'siparisTarihi', 'termin', 'tutar', 'durum', 'kaynak', 'musteriSiparisNo', 'proje'], bossaGizli: ['odemeKosulu', 'aciklama'] },
  { yol: '/siparisler/teklifler', uc: '/api/siparisler/teklifler/birlesik', tablo: 'Teklifler', kayit: 'teklif', alanlar: ['no', 'durum', 'firma', 'firmaKodu', 'istenen', 'surum', 'olusturma', 'kaynak', 'proje', 'tutar'], bossaGizli: ['siparis', 'musteriSiparisNo', 'musteriRfqNo'] },
  { yol: '/siparisler/rfq', uc: '/api/siparisler/rfq', tablo: 'Satış RFQ', kayit: 'rfq', alanlar: ['no', 'durum', 'firma', 'musteriRfqNo', 'kalem', 'son', 'olusturma'] },
  { yol: '/projeler', uc: '/api/projeler', tablo: 'Projeler', kayit: 'proje', alanlar: ['kod', 'kategori', 'ad', 'firma', 'firmaKodu', 'baslangic', 'bitis', 'durum'] },
  { yol: '/musteri-tedarikci/musteriler', uc: '/api/musteri-tedarikci/firmalar', tablo: 'Firmalar', alanlar: ['kod', 'ad', 'il', 'adres'] },
  { yol: '/finans/firmalar', uc: '/api/musteri-tedarikci/firmalar', tablo: 'Firmalar', alanlar: ['kod', 'tur', 'il'], acilis: 'Ad' },
  { yol: '/uretim-emirleri?gorunum=bitenler', uc: '/api/uretim-emirleri/bitenler', tablo: 'Biten üretim emirleri', alanlar: ['emirNo', 'parca', 'termin', 'adet', 'saglam'] },
  { yol: '/stok/malzemeler', uc: '/api/stok/malzemeler', tablo: 'Malzeme stokları', alanlar: ['serbest', 'toplam', 'kritik', 'son'] },
  { yol: '/stok/depo', uc: '/api/stok/konumlar', tablo: 'Konumlar', alanlar: ['kod', 'tur', 'ad', 'satir', 'sayim'] },
  { yol: '/stok/mal-kabul?sekme=yapilanlar', uc: '/api/stok/mal-kabul-satirlari', tablo: 'Mal kabulü yapılanlar', alanlar: ['zaman', 'kisi', 'irsaliye', 'lot', 'tedarikciParti', 'gkk', 'belge', 'tur'] },
  { yol: '/stok?bolum=yapilanlar', uc: '/api/stok/hareketler', tablo: 'Yapılan depo işleri', alanlar: ['zaman'] },
  { yol: '/stok?pencere=belgeler', uc: '/api/stok/malzeme-fisleri', tablo: 'Belgeler', alanlar: ['acilis'] },
  { yol: '/stok?pencere=istekler', uc: '/api/stok/malzeme-istekleri', tablo: 'Malzeme istekleri', alanlar: ['no', 'durum', 'kim', 'acilis'] },
] as const;

for (const l of LISTELER) {
  test(`${l.tablo} (${l.yol}): her sıralanan sütun sunucudan istenir ve kabul edilir`, async ({ page, ag, ac }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1280, 'sütun başlıkları geniş ekrandadır');
    // Satırlar 1280'e sığmayınca tablo karta düşer ve başlığı kalmaz; sığıp sığmaması örnek veriye bağlı olmasın.
    await page.setViewportSize({ width: 1920, height: 900 });
    // Boş listede tablo çizilmez; örnek verinin doldurmadığı liste kendi kaydıyla açılır.
    if ('kayit' in l) await (l.kayit === 'proje' ? projeAc(page) : satisKaydiAc(page, l.kayit));
    await ac(l.yol);
    const tablo = page.getByRole('table', { name: l.tablo, exact: true });
    await expect(tablo.locator('tbody tr').first()).toBeVisible();
    const istenen = new Set<string>();
    const basliklar = tablo.locator('thead .tc-tablo-sirala');
    const sayi = await basliklar.count();
    for (let i = 0; i < sayi; i++) {
      // Açılıştaki sıra zaten istenmiştir; önbellekten gelir, yeni istek çıkmaz.
      if ('acilis' in l && (await basliklar.nth(i).textContent()) === l.acilis) continue;
      const cevap = page.waitForResponse((c) => new URL(c.url()).pathname === l.uc && new URL(c.url()).searchParams.has('sirala') && !istenen.has(new URL(c.url()).searchParams.get('sirala')!));
      await basliklar.nth(i).click();
      const c = await cevap;
      expect(c.status()).toBe(200);
      istenen.add(new URL(c.url()).searchParams.get('sirala')!);
    }
    const bossaGizli: readonly string[] = 'bossaGizli' in l ? l.bossaGizli : [];
    const beklenen = [...istenen].filter((a) => !bossaGizli.includes(a));
    expect(beklenen.filter((a) => !(l.alanlar as readonly string[]).includes(a))).toEqual([]);
    expect(beklenen.length, 'sıralanan sütun sayısı').toBeGreaterThanOrEqual(Math.max(1, l.alanlar.length - 1));
    expect(ag.hatalar).toEqual([]);
  });
}
