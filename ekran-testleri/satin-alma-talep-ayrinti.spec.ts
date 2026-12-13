import type { Locator, Page } from '@playwright/test';
import { acilisCevabi, type Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4317 D4: satın alma talep ayrıntısı 360, 768 ve 1280'de. Merkezin arama kutusu "Taleplere dön" ve başlığın üstüne binmez (Kalemlerle
// açılan talep adım şeridine kayınca yapışkan arama kutusu üstte kalıyordu); altı adımlı şerit görünür, gelinmemiş adım basılmaz.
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

async function ayrintiyiAc(page: Page, git: (yol: string) => Promise<void>, t: Talep, cizimGecikmesiMs = 0): Promise<void> {
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(t) }));
  await page.route(`**/api/satin-alma-talepleri/${ID}/**`, async (r) => {
    if (cizimGecikmesiMs > 0) await new Promise((bitti) => { setTimeout(bitti, cizimGecikmesiMs); });
    await r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } });
  });
  // 4417: bölümsüz adres talebin sayfasını açar; merkezin ayrıntısı bölümle.
  await git(`/satin-alma/talepler?talep=${ID}&bolum=items`);
  await expect(page.getByRole('list', { name: 'Talebin adımları' })).toBeVisible({ timeout: 20_000 });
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

test.describe('4317 D4 satın alma talep ayrıntısı', () => {
  test('Kalemlerle açılan talepte arama kutusu "Taleplere dön" ve başlığa binmez; şerit görünür; belge yana taşmaz', async ({ page, ac, ag }) => {
    await ayrintiyiAc(page, ac, talep({}));
    const geri = page.locator('[data-sa-geri]');
    const baslik = page.locator('.sa-ekran-talep-ayrinti .tc-sbaslik').first();
    await expect(geri).toBeVisible();
    // Şerit üste kaydırıldıktan sonra da (Kalemler açılışı) geri düğmesi ve başlık bir şeyin altında kalmaz.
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

  test('4373: Kalemlerle açılışta şerit, altındaki gövde sonra çizilse de kökün üstüne (kaydırma payıyla) ya da sayfa sonuna oturur', async ({ page, ac }) => {
    // Çizim listesi geç gelir (yavaş ağ): adım gövdesi şerit kaydırıldıktan sonra büyür.
    await ayrintiyiAc(page, ac, talep({}), 1500);
    // İlk kaydırma sayfa kısayken yapılırsa şerit ~100 px aşağıda kalıyordu (telefonda kök scrollTop 227, olması gereken 329).
    await expect.poll(() => page.locator('.sa-adim-serit-kap').evaluate((e) => {
      const kok = e.closest('.sa-kok');
      if (!kok) return 'kok yok';
      const fark = e.getBoundingClientRect().top - kok.getBoundingClientRect().top - parseFloat(getComputedStyle(e).scrollMarginTop);
      const sonda = kok.scrollTop >= kok.scrollHeight - kok.clientHeight - 1;
      return Math.abs(fark) <= 2 || (sonda && fark > 0) ? 'yerinde' : `fark ${Math.round(fark)}, scrollTop ${kok.scrollTop}/${kok.scrollHeight - kok.clientHeight}`;
    }), { timeout: 8_000 }).toBe('yerinde');
  });

  test('değerlendirmedeki talepte altı adım; gelinmemiş Onay basılmaz, biten Kalemler açılır; şerit ekrana sığar', async ({ page, ac }) => {
    await ayrintiyiAc(page, ac, talep({
      durum: 'degerlendirme',
      kalemler: [{ id: '00000000-0000-4000-8000-0000004317c1', katalogId: null, ad: 'ORN-Deneme kalem', ozellik: '', miktar: '4', birim: 'adet', kategori: '' }],
    }));
    const serit = page.getByRole('list', { name: 'Talebin adımları' });
    await expect(serit.getByRole('button')).toHaveText(['Kalemler', 'Teklif', 'Karar', 'Onay', 'Sipariş', 'Teslim']);
    await expect(serit.getByRole('button', { name: 'Onay' })).toBeDisabled();
    await expect(serit.getByRole('button', { name: 'Karar' })).toHaveAttribute('aria-current', 'step');
    await serit.getByRole('button', { name: 'Kalemler' }).click();
    await expect(serit.getByRole('button', { name: 'Kalemler' })).toHaveAttribute('aria-pressed', 'true');
    const genislik = page.viewportSize()?.width ?? 1280;
    const kutu = await serit.boundingBox();
    expect(kutu !== null && kutu.x >= 0 && kutu.x + kutu.width <= genislik + 1).toBe(true);
    // Adım adı hiçbir genişlikte üç noktayla kesilmez ("Kale..." olmaz).
    expect(await serit.locator('.sa-adim > span').evaluateAll((es) => es.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))).toEqual([]);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
