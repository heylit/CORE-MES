import type { Locator, Page } from '@playwright/test';
import { acilisCevabi, type Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4317 D4, 4438: satın alma talep ayrıntısı 360, 768 ve 1280'de tek sayfadır. Merkezin arama kutusu "Taleplere dön" ve başlığın üstüne
// binmez; bölümler alt alta durur, gelinmemiş bölüm başlığı basılmaz, ulaşılmış bölüm açılıp kapanır, sayfa yana taşmaz.
// Talep sentetiktir (ORN-) ve açılış cevabına eklenir; yazma ucu yoktur, sunucuya gidilmez.
test.use({ hesap: 'ornek.yonetici' });
const ID = '00000000-0000-4000-8000-000000431704';

const talep = (ek: Partial<Talep>): Talep => ({
  id: ID, no: 'ORN-ST-2026-4317', baslik: 'ORN-Deneme ayrıntı talebi', birim: null, talepEdenKisiId: 4, talepEdenAdi: 'ORN-Deneme Kişi', teslimYontemi: null,
  uretimEmriId: null, uretimEmriNo: null, acanKisiId: 4, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
  kalemler: [], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1,
  olusturma: '2026-12-01T08:00:00.000Z', guncelleme: '2026-12-01T08:00:00.000Z', ...ek,
});
const acilis = (t: Talep) => acilisCevabi.parse({
  kullanici: { id: 3, ad: 'ORN-Deneme Yönetici' }, talepler: [t], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
});

async function ayrintiyiAc(page: Page, git: (yol: string) => Promise<void>, t: Talep): Promise<void> {
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(t) }));
  await page.route(`**/api/satin-alma-talepleri/${ID}/**`, (r) => r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } }));
  // 4417: bölümsüz adres talebin sayfasını açar; merkezin ayrıntısı bölümle.
  await git(`/satin-alma/talepler?talep=${ID}&bolum=items`);
  await expect(page.locator('#main [data-tek-bolum]').first()).toBeVisible({ timeout: 20_000 });
}
const bolum = (page: Page, k: string) => page.locator(`#main [data-tek-bolum="${k}"]`);

// Öğenin ortası başka bir öğenin altında değilse kullanıcı onu görür ve basar.
const ustte = (l: Locator) => l.evaluate((e) => {
  const b = e.getBoundingClientRect();
  const ust = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return ust !== null && (ust === e || e.contains(ust));
});
const kesisir = async (a: Locator, b: Locator) => {
  const x = await a.boundingBox(); const y = await b.boundingBox();
  if (x === null || y === null) return false;
  return x.x < y.x + y.width && y.x < x.x + x.width && x.y < y.y + y.height && y.y < x.y + x.height;
};

test.describe('4317 D4 satın alma talep ayrıntısı (4438 tek sayfa)', () => {
  test('Kalemlerle açılan talepte arama kutusu "Taleplere dön" ve başlığa binmez; belge yana taşmaz', async ({ page, ac, ag }) => {
    await ayrintiyiAc(page, ac, talep({}));
    const geri = page.locator('.sa-ekran-tek-sayfa .tc-sbaslik-geri');
    const baslik = page.locator('.sa-ekran-tek-sayfa .tc-sbaslik').first();
    await expect(geri).toBeVisible();
    await page.waitForTimeout(300);
    for (const kutu of await page.locator('.sa-kok .gsearch').all()) {
      if (!(await kutu.isVisible())) continue;
      expect(await kesisir(kutu, geri), 'arama kutusu geri düğmesine biner').toBe(false);
      expect(await kesisir(kutu, baslik), 'arama kutusu başlığa biner').toBe(false);
    }
    // ustte ortadaki noktaya bakar; düğmenin yalnız bir kenarı ekrandaysa ortası ekran dışındadır ve elementFromPoint boş döner.
    if (await geri.evaluate((e) => { const b = e.getBoundingClientRect(), orta = b.top + b.height / 2; return orta > 0 && orta < innerHeight; })) expect(await ustte(geri)).toBe(true);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('değerlendirmedeki talepte altı bölüm alt alta; gelinmemiş Onay basılmaz, biten Kalemler açılıp kapanır; başlıklar sığar', async ({ page, ac }) => {
    await ayrintiyiAc(page, ac, talep({
      durum: 'degerlendirme',
      kalemler: [{ id: '00000000-0000-4000-8000-0000004317c1', katalogId: null, ad: 'ORN-Deneme kalem', ozellik: '', miktar: '4', birim: 'adet', kategori: '' }],
    }));
    await expect(page.locator('#main [data-tek-bolum] .sa-tek-ad')).toHaveText(['Kalemler', 'Tedarikçiler ve teklifler', 'Karar ve onay', 'Sipariş', 'Teslim ve değerlendirme', 'Geçmiş']);
    // Gelinmemiş bölümün başlığı düğme değildir; ne zaman açılacağını yazar.
    await expect(bolum(page, 'onay')).toHaveAttribute('data-hal', 'bekliyor');
    await expect(bolum(page, 'onay').getByRole('button')).toHaveCount(0);
    await expect(bolum(page, 'teklifler')).toHaveAttribute('data-hal', 'simdi');
    const kalemler = bolum(page, 'kalemler').locator('.sa-tek-bas');
    await expect(bolum(page, 'kalemler')).toHaveAttribute('data-hal', 'bitti');
    const ilk = await kalemler.getAttribute('aria-expanded');
    await kalemler.click();
    await expect(kalemler).toHaveAttribute('aria-expanded', ilk === 'true' ? 'false' : 'true');
    await kalemler.click();
    await expect(kalemler).toHaveAttribute('aria-expanded', ilk ?? 'false');
    // Bölüm adı hiçbir genişlikte üç noktayla kesilmez.
    expect(await page.locator('#main .sa-tek-ad').evaluateAll((es) => es.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))).toEqual([]);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
