import { acilisCevabi, type Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4454, 4539: onay içi tek bakış; ön tablo (talep ve sipariş bilgisi, karar) başta, altında tam genişlikte kalem x tedarikçi
// karşılaştırması. Onayla ve Reddet ilk ekranda (360'ta altta sabit çubukta); Ayrıntılar bölümü yok; karşılaştırma masaüstünde yana kaymaz.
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

test.describe('4454 onay ici on tablo ve karsilastirma', () => {
  test('Onayla ve Reddet ilk ekranda; talep no başlıkta bir kez, ön tabloda seçilen firma; karşılaştırmada iki firma, yana kaymaz; Ayrıntılar yok; notsuz ret gitmez; taşma yok', async ({ page, ag, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: ACILIS }));
    await ac(`/satin-alma/onaylar?talep=${ID}`);
    const on = page.locator('.sa-oi-on-panel');
    await expect(on).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.sa-kimlik-no')).toHaveText('ORN-ST-2026-4440');
    await expect(page.locator('.sa-geri-no')).toHaveCount(0);
    await expect(on.locator('table.sa-oi-bilgi').first()).not.toContainText('ORN-ST-2026-4440');
    await expect(on.locator('table.sa-oi-bilgi').nth(1)).toContainText('ORN Tedarik A');
    const kars = page.locator('table.sa-oi-kars');
    await expect(kars.locator('thead th.sa-oi-firma')).toHaveCount(2);
    await expect(kars.locator('tbody tr', { hasText: 'ORN-Rulman 6206' }).locator('td.sa-oi-secilen')).toContainText('2.200');
    await expect(kars.locator('tbody tr', { hasText: 'ORN-Rulman 6206' }).locator('td.sa-oi-enaz')).toContainText('2.100');
    await expect(page.locator('details.sa-oi-ayrinti')).toHaveCount(0);
    // 4539: masaüstünde karşılaştırma kabına sığar (yatay kaydırma yok).
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      const kap = page.locator('.sa-oi-kars-kap');
      expect(await kap.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    }
    const telefon = (page.viewportSize()?.width ?? 0) <= 560;
    const kutu = telefon ? page.locator('.sa-oy-alt') : page.locator('.sa-oi-karar');
    const onayla = kutu.getByRole('button', { name: /Onayla/ });
    const reddet = kutu.getByRole('button', { name: 'Reddet' });
    await expect(onayla).toBeInViewport();
    await expect(reddet).toBeInViewport();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

    // Notsuz ret gitmez: masaüstünde kartın notu boşken, telefonda ret penceresi açılıp Vazgeç.
    await reddet.click();
    if (telefon) {
      const pencere = page.locator('#modal-root');
      await expect(pencere.getByRole('button', { name: 'Vazgeç' })).toBeVisible();
      await pencere.getByRole('button', { name: 'Vazgeç' }).click();
      // Sayfanın sonu sabit çubuğun altında kalmaz: en alta inince karşılaştırmanın son satırı çubuğun üstünde.
      await page.locator('.tc-kabuk-icerik').evaluate((e) => e.scrollTo(0, e.scrollHeight));
      const son = page.locator('.sa-oi-kars-panel').last();
      const [o, c] = await Promise.all([son.boundingBox(), page.locator('.sa-oy-alt').boundingBox()]);
      expect((o?.y ?? 0) + (o?.height ?? 0)).toBeLessThanOrEqual(c?.y ?? 0);
    }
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
    const kars = page.locator('table.sa-oi-kars');
    await expect(kars.locator('thead th.sa-oi-firma').first()).toContainText(uzun, { timeout: 20_000 });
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
