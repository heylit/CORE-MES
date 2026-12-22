import type { Locator, Page } from '@playwright/test';
import { acilisCevabi, type Talebim, type Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4681: satın almacı da herkesin gördüğü talep sayfasını açar (360, 768 ve 1280); satın alma işlemleri o sayfanın menüsündedir ve
// pencereleri sayfanın üstünde açılır. Eski bölümlü adres de bu sayfaya gelir. Menü ekrana sığar, sayfa yana taşmaz.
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

const satir = (t: Talep): Talebim => ({
  id: t.id, no: t.no, baslik: t.baslik, durum: t.durum, ihtiyacTarihi: null, olusturma: t.olusturma, uretimEmriNo: null, kaynak: 'elle', benim: false, talepEdenAdi: t.talepEdenAdi,
  kalemler: t.kalemler.map((k) => ({ id: k.id, ad: k.ad, miktar: k.miktar, birim: k.birim, kartBekliyor: false, uygulanan: null, fasonAdim: null })),
});

async function ayrintiyiAc(page: Page, git: (yol: string) => Promise<void>, t: Talep): Promise<void> {
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(t) }));
  await page.route('**/api/satin-alma-taleplerim?*', (r) => r.fulfill({ json: { talepler: [satir(t)], toplam: 1 } }));
  await page.route(`**/api/satin-alma-taleplerim/${ID}/surec`, (r) => r.fulfill({ json: { talepId: ID, satinAlmaGorur: true, fiyatGorur: true, teklifler: null, siparisler: [], gecmis: [] } }));
  await page.route(`**/api/satin-alma-talepleri/${ID}/**`, (r) => r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } }));
  await git(`/satin-alma/talepler?talep=${ID}&bolum=items`);
  await expect(page.getByRole('heading', { name: `${t.no} · ${t.baslik}` })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: /: diğer işlemler$/ })).toBeVisible({ timeout: 20_000 });
}

// Öğenin ortası başka bir öğenin altında değilse kullanıcı onu görür ve basar.
const ustte = (l: Locator) => l.evaluate((e) => {
  const b = e.getBoundingClientRect();
  const ust = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return ust !== null && (ust === e || e.contains(ust));
});

const KALEM = { id: '00000000-0000-4000-8000-0000004317c1', katalogId: null, ad: 'ORN-Deneme kalem', ozellik: '', miktar: '4', birim: 'adet', kategori: '' };

test.describe('4681 satın almacının talep sayfası', () => {
  test('eski adres güncel talep sayfasını açar; menü ekrana sığar; iptal penceresi sayfanın üstünde açılır, yazmadan kapanır', async ({ page, ac, ag }) => {
    await ayrintiyiAc(page, ac, talep({ kalemler: [KALEM], durum: 'teklif_isteniyor' }));
    await expect(page.locator('.sa-sade-talep')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /Kalemler/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Taleplere dön' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: /: diğer işlemler$/ }).click();
    const ogeler = page.getByRole('menuitem');
    await expect(ogeler.first()).toBeVisible();
    for (const d of await ogeler.all()) await expect(d).toBeInViewport({ ratio: 1 });
    await page.getByRole('menuitem', { name: 'Talebi iptal et' }).click();
    const iptal = page.locator('#modal-root [data-act="cancel-req"]');
    await expect(iptal).toBeVisible();
    expect(await ustte(iptal)).toBe(true);
    await page.locator('#modal-root [data-act="close"]').last().click();
    await expect(iptal).toHaveCount(0);
    expect(ag.yazmalar.filter((x) => !String(x).includes('/incele'))).toEqual([]);
  });

  test('önceki alımlar sekmesi sığar; Teklif al teklif toplama sayfasına gider', async ({ page, ac }) => {
    await ayrintiyiAc(page, ac, talep({ kalemler: [KALEM], durum: 'degerlendirme', teklifIstekleri: [{ firmaId: 1, gonderim: '2026-12-01', sonTarih: '2026-12-05' }] }));
    await page.getByRole('tab', { name: 'Önceki alımlar' }).click();
    await expect(page.getByRole('table', { name: 'ORN-ST-2026-4317 kalemlerinin önceki alımları' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Teklif al' }).click();
    await expect(page).toHaveURL(/\/satin-alma\/teklifler\?talep=/);
    await expect(page.locator('.sa-teklif-toplama')).toBeVisible({ timeout: 20_000 });
  });
});
