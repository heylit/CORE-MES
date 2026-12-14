import type { Locator, Page } from '@playwright/test';
import { acilisCevabi, type Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4317 D4, 4467 D4b: satın alma talep ayrıntısı 360, 768 ve 1280'de sade sayfadır (başlık, işlemler menüsü, kalemler, geçmiş). Merkezin
// arama kutusu "Taleplere dön" ve başlığın üstüne binmez; menü ekrana sığar, sayfa yana taşmaz.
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
  await expect(page.locator('#main .sa-sade-talep')).toBeVisible({ timeout: 20_000 });
}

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

test.describe('4317 D4 satın alma talep ayrıntısı (4467 D4b sade sayfa)', () => {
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

  test('değerlendirmedeki talep: adım ve bölüm yok, kalemler ve geçmiş; menü ekrana sığar, Teklifleri aç teklif toplamaya gider', async ({ page, ac }) => {
    await ayrintiyiAc(page, ac, talep({
      durum: 'degerlendirme',
      kalemler: [{ id: '00000000-0000-4000-8000-0000004317c1', katalogId: null, ad: 'ORN-Deneme kalem', ozellik: '', miktar: '4', birim: 'adet', kategori: '' }],
      teklifIstekleri: [{ firmaId: 1, gonderim: '2026-12-01', sonTarih: '2026-12-05' }],
    }));
    await expect(page.locator('#main [data-tek-bolum]')).toHaveCount(0);
    await expect(page.locator('#main .sa-sade-talep')).toContainText('ORN-Deneme kalem');
    await expect(page.locator('#main [data-sa-gecmis] h2')).toHaveText('Geçmiş');
    await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
    const ogeler = page.getByRole('menuitem');
    await expect(ogeler.first()).toBeVisible();
    for (const d of await ogeler.all()) { await d.evaluate((e) => { e.scrollIntoView({ block: 'center' }); }); await expect(d).toBeInViewport({ ratio: 1 }); }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.getByRole('menuitem', { name: 'Teklifleri aç' }).click();
    await expect(page).toHaveURL(/\/satin-alma\/teklifler\?talep=/);
    await expect(page.locator('.sa-teklif-toplama')).toBeVisible({ timeout: 20_000 });
  });
});
