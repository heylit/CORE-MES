import { acilisCevabi, type Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';
import { karsilastirmaAcik } from './teklif-ekrani.ts';

// 4454: onay içi tek bakış; karşılaştırma ve yapışık karar çubuğu başta, altında talep ve sipariş bilgisi, kapalı gelen puan ve ölçüt tablosu.
// Talep ağ katmanında uydurmadır (page.route, ORN- veri); karar gönderilmez (notsuz ret, Vazgeç), veritabanına yazılmaz.
test.use({ hesap: 'ornek.mudur' });
const ID = '00000000-0000-4000-8000-000000444010';
const K1 = '00000000-0000-4000-8000-000000444011';
const K2 = '00000000-0000-4000-8000-000000444012';
const teklif = (id: string, ad: string, f1: string, f2: string) => ({
  id, firmaId: null, tedarikciAdi: ad, teklifTarihi: '2026-12-10', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0',
  digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '',
  ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: K1, birimFiyat: f1 }, { kalemId: K2, birimFiyat: f2 }],
});
const QA = '00000000-0000-4000-8000-000000444021';
const TALEP: Talep = {
  id: ID, no: 'ORN-ST-2026-4440', baslik: 'ORN-Deneme onay ici', birim: null, talepEdenKisiId: 4, talepEdenAdi: 'ORN-Deneme Talep Eden', teslimYontemi: null,
  uretimEmriId: null, uretimEmriNo: null, acanKisiId: 4, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'onayda', iptalNedeni: '', agirliklar: null,
  kalemler: [
    { id: K1, katalogId: null, ad: 'ORN-Rulman 6205', ozellik: '', miktar: '40', birim: 'adet', kategori: '' },
    { id: K2, katalogId: null, ad: 'ORN-Rulman 6206', ozellik: '', miktar: '20', birim: 'adet', kategori: '' },
  ],
  teklifIstekleri: [], teklifler: [teklif(QA, 'ORN Tedarik A', '85', '110'), teklif('00000000-0000-4000-8000-000000444022', 'ORN Tedarik B', '92', '105')],
  karar: { mod: 'tek', teklifId: QA, bolunme: [], gerekce: 'ORN en uygun fiyat', kararVerenKisiId: null, kararVerenAdi: '', kararTarihi: '2026-12-12', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
  onaylar: [], hareketler: [], senaryolar: [], surum: 1,
  olusturma: '2026-12-12T08:00:00.000Z', guncelleme: '2026-12-12T08:00:00.000Z',
} as unknown as Talep;
const ACILIS = acilisCevabi.parse({
  kullanici: { id: 3, ad: 'ORN-Deneme Onaycı' }, talepler: [TALEP], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
});

const cubuk = (page: Page) => page.getByRole('region', { name: 'Onay' });
const olcutTablosu = async (page: Page) => {
  const kars = page.locator('table.sa-oi-kars');
  await expect(kars).toBeHidden();
  await page.locator('summary', { hasText: 'Puan ve ölçüt tablosu' }).click();
  await expect(kars).toBeVisible();
  return kars;
};

test.describe('4454 onay ici', () => {
  test('karar çubuğu ilk ekranda; seçilen ve öteki teklif tabloda; talep bilgisi altında; notsuz ret gitmez; taşma yok', async ({ page, ag, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: ACILIS }));
    await ac(`/satin-alma/onaylar?talep=${ID}`);
    const tablo = await karsilastirmaAcik(page);
    await expect(page.getByText('ORN-ST-2026-4440').filter({ visible: true })).toHaveCount(1);
    await expect(tablo.getByRole('button', { name: /^ORN-Rulman 6206: ORN Tedarik A, 110,00 ₺.*seçili/ })).toBeVisible();
    await expect(tablo.getByRole('button', { name: /^ORN-Rulman 6206: ORN Tedarik B, 105,00 ₺/ })).toBeVisible();
    const telefon = page.viewportSize()!.width <= 560;
    const onayla = cubuk(page).getByRole('button', { name: 'Hepsini onayla' }), reddet = cubuk(page).getByRole('button', { name: telefon ? 'Reddet…' : 'Hepsini reddet' });
    await expect(onayla).toBeInViewport({ ratio: 1 });
    await expect(reddet).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

    await reddet.click();
    if (telefon) await page.getByRole('dialog', { name: 'Kararı geri çevir' }).getByRole('button', { name: 'Hepsini reddet' }).click();
    await expect(page.getByText(/^Nedenini yazın/)).toBeVisible();
    if (telefon) await page.keyboard.press('Escape');
    // Verilecek sipariş telefonda bilgi tablosunda, geniş ekranda kendi tablosundadır.
    await expect(page.viewportSize()!.width < 768 ? page.locator('.sa-oi-on-panel table.sa-oi-bilgi').nth(1) : page.getByRole('table', { name: 'Onaydan sonra verilecek siparişler' })).toContainText('ORN Tedarik A');
    // Sayfanın sonu yapışık çubuğun altında kalmaz.
    await page.locator('.tc-kabuk-icerik').evaluate((e) => { e.scrollTo(0, e.scrollHeight); });
    const [o, c] = [(await page.locator('.sa-oi-olcut').boundingBox())!, (await cubuk(page).boundingBox())!];
    expect(o.y + o.height <= c.y + 1 || o.y >= c.y + c.height - 1, 'son bölüm çubuğun altında değil').toBe(true);
    expect(ag.yazmalar).toEqual([]);
  });

  // 5131, 5132: onaylayan farkı kendisi hesaplamaz; rozetler seçilen teklife göredir ve hiçbir ölçüde sayfayı taşırmaz.
  test('fark rozetleri seçilen teklife göre; şeritte firma adı yok; termin ve puan açılımı tabloda; taşma yok', async ({ page, ag, ac }) => {
    await page.clock.setFixedTime('2026-12-25T09:00:00+03:00');
    const uzun = 'ORN Endüstri Malzemeleri Sanayi ve Ticaret Anonim Şirketi';
    const t = { ...TALEP, ihtiyacTarihi: '2026-12-28', karar: { ...TALEP.karar, gerekce: '' }, teklifler: [
      { ...teklif(QA, uzun, '90', '112'), terminGun: 9, vadeGun: 75, teslimSekli: 'Fabrikamıza teslim, nakliye dahil' },
      { ...teklif('00000000-0000-4000-8000-000000444022', 'ORN Tedarik B', '82', '108'), terminGun: 2, vadeGun: 30, teslimSekli: 'Tedarikçi deposu' },
    ] };
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: { ...ACILIS, talepler: [t] } }));
    await ac(`/satin-alma/onaylar?talep=${ID}`);
    await karsilastirmaAcik(page);
    const kars = await olcutTablosu(page);
    await expect(kars.locator('thead th.sa-oi-firma').first()).toContainText(uzun);
    const satir = (ad: string) => kars.locator('tfoot tr', { has: page.getByRole('rowheader', { name: ad }) });
    await expect(satir('Ödeme').locator('.flag.bad')).toHaveText(/45 gün kısa/);
    await expect(satir('Termin').locator('.flag.good').first()).toHaveText(/7 gün erken/);
    await expect(satir('Teslim tarihi').locator('.flag.bad')).toHaveText(/istenenden 6 gün geç/);
    await expect(satir('Toplam puan').locator('.flag')).toHaveText(/puan yüksek/);
    await expect(page.locator('.sa-oy-uyari')).toContainText('Önerilen teklif seçilmedi: puanı');
    await expect(page.locator('.sa-oy-uyari')).not.toContainText('ORN');
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      expect(await page.locator('.sa-oi-kars-kap').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
