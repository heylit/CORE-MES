import { expect, test } from './ortak.ts';

// 4711: Hazırlık listesi (Üretim Emirleri ikinci menüsü). Satır emrin sıradaki işidir; geniş ekranda tablo, telefonda kart.
// Örnek emirler ORN tohumundandır; tabloda uzun söz ve düğme taşması sahte cevapla sınanır.
const madde = (ad: string, hal: string) => ({ madde: ad, hal, ham: hal, elle: null });
const UZUN = {
  yazabilir: true,
  emirler: [{
    emirId: 9001, emirNo: 'ORN-UE-2612-9001', urun: { kod: 'ORN-P-9001', ad: 'ORNEK uzun adlı flanşlı mil yatağı gövdesi' }, durum: 'planli', teslim: '2026-12-30',
    adimlar: [{
      isEmriId: 90011, opNo: 10, ad: 'CNC freze, ikinci bağlama', durum: 'bekliyor', hedef: 120, yapilan: 0, yuzde: 0, sistemStatusu: 'siparis', elle: null, sablondanFark: 0,
      istasyon: 'ORN Freze', makine: 'ORN-CNC-02', fason: false, planBaslangic: '2026-01-05T06:00:00.000Z', beklenen: [],
      tedarik: [{ asama: 'siparis', fason: false, talepNo: 'ORN-T1', siparisNo: 'ORN-S1', termin: '2026-12-24' }],
      maddeler: [madde('malzeme', 'eksik'), madde('cnc', 'eksik'), madde('ayna', 'eksik'), madde('sifir-noktasi', 'eksik'), madde('olcu-aleti', 'eksik'), madde('yayin', 'eksik')],
    }],
  }],
};
const telefonMu = (page: { viewportSize: () => { width: number } | null }) => (page.viewportSize()?.width ?? 1280) < 768;

test.describe('yetkili', () => {
  test.use({ hesap: 'ornek.planlama' });

  test('ikinci menüden açılır; tablo ya da kart, sayfa yatay taşmaz, açılış yazmaz', async ({ page, ag, ac }) => {
    await ac('/uretim-emirleri');
    await page.getByRole('link', { name: 'Hazırlık listesi' }).first().click();
    await expect(page).toHaveURL(/\/uretim-emirleri\/hazirlik-listesi$/);
    if (telefonMu(page)) {
      await expect(page.getByRole('article').first()).toBeVisible();
      await expect(page.getByRole('table', { name: 'Hazırlık listesi' })).toHaveCount(0);
    } else await expect(page.getByRole('table', { name: 'Hazırlık listesi' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Gönderilmeye hazır/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'okuma yazmaz').toEqual([]);
  });

  test('uzun emir numarası, parça, operasyon ve makine adı satıra bölünür: kart sayfayı yana taşırmaz, tabloda yandaki sütunun üstüne binmez', async ({ page, ac }) => {
    const uzunNo = 'ORN.P.UZUNPROJE.00026-MM-ORNEKPARCA-00001-26-12-007';
    // Boşluksuz ve tiresiz ad: tarayıcı kendiliğinden bölecek yer bulamaz.
    const is = {
      ...UZUN.emirler[0]!, emirNo: uzunNo, urun: { kod: 'ORN-P-9001', ad: 'ORNEK_PARCA_00011_REV_A_UZUN_KOD_ORNEGI_0123456789' },
      adimlar: UZUN.emirler[0]!.adimlar.map((a) => ({ ...a, ad: 'ORNEK_TORNALAMA_IKINCI_BAGLAMA_0123456789', makine: 'ORN_MAK_UZUN_ADLI_TEZGAH_0123456789_00004' })),
    };
    await page.route('**/api/adimli-emirler/adim-matrisi', (r) => r.fulfill({ json: { ...UZUN, emirler: [is] } }));
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByText(uzunNo).first()).toBeVisible();
    expect(await page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth)).toBeLessThanOrEqual(0);
    for (const sinif of ['.tc-ih-kimlik', '.tc-ih-zaman']) {
      const tasma = await page.locator(sinif).first().evaluate((d) => {
        const yazi = document.createRange();
        yazi.selectNodeContents(d);
        return yazi.getBoundingClientRect().right - d.closest('th, td, article')!.getBoundingClientRect().right;
      });
      expect(tasma, `${sinif}: yazı kendi sütununda kalır`).toBeLessThanOrEqual(0);
    }
  });

  test('geniş ekranda kısa makine adı tek satırda kalır', async ({ page, ac }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1280, 'dar tabloda ad satıra bölünebilir');
    const is = { ...UZUN.emirler[0]!, adimlar: UZUN.emirler[0]!.adimlar.map((a) => ({ ...a, makine: 'ORN CNC Torna 1' })) };
    await page.route('**/api/adimli-emirler/adim-matrisi', (r) => r.fulfill({ json: { ...UZUN, emirler: [is] } }));
    await ac('/uretim-emirleri/hazirlik-listesi');
    const satir = await page.locator('.tc-ih-zaman small').first().evaluate((d) => {
      const yazi = document.createRange();
      yazi.selectNodeContents(d);
      return new Set([...yazi.getClientRects()].map((r) => Math.round(r.top))).size;
    });
    expect(satir).toBe(1);
  });

  test('uzun ad ve sipariş sözüyle tablo kabına sığar, düğme parmak boyundadır', async ({ page, ac }) => {
    await page.route('**/api/adimli-emirler/adim-matrisi', (r) => r.fulfill({ json: UZUN }));
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByText(/Siparişte, 24\.12/).first()).toBeAttached();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (!telefonMu(page)) expect(await page.locator('.tc-ih-kap').evaluate((e) => e.scrollWidth - e.clientWidth), 'tablo sağa kaymaz').toBeLessThanOrEqual(1);
    for (const b of await page.locator('.tc-ih-ozet button').all()) expect((await b.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  });

  test('işe dokununca pencere açılır, Esc kapatır; Şablon düğmesi şablonu açar', async ({ page, ag, ac }) => {
    await page.route('**/api/adimli-emirler/adim-matrisi', (r) => r.fulfill({ json: UZUN }));
    await ac('/uretim-emirleri/hazirlik-listesi');
    await page.getByRole('button', { name: /ORN-UE-2612-9001/ }).first().click();
    const pencere = page.getByRole('dialog', { name: /ORN-UE-2612-9001 OP 10/ });
    await expect(pencere.getByRole('region', { name: 'Takım ve bağlama' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pencere).toHaveCount(0);
    expect(ag.yazmalar, 'işe dokunmak yazmaz').toEqual([]);
    await page.getByRole('button', { name: 'Şablon' }).click();
    await expect(page).toHaveURL(/sekme=sablon/);
    await expect(page.getByRole('button', { name: 'Listeye dön' })).toBeVisible();
  });

  test('yüklenirken "Yükleniyor"', async ({ page, ac }) => {
    let birak: () => void = () => undefined;
    const bekle = new Promise<void>((r) => { birak = r; });
    await page.route('**/api/adimli-emirler/adim-matrisi', async (r) => { await bekle; await r.fallback(); });
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByRole('status').filter({ hasText: 'Yükleniyor' }).first()).toBeVisible();
    birak();
    await expect(page.getByRole('button', { name: /Gönderilmeye hazır/ })).toBeVisible();
  });
});

// İki iş: ORN-UE-9101'in malzemesi, ORN-UE-9102'nin yalnız terminale gönderilmesi eksik.
const isOrnegi = (emirId: number, eksik: string) => ({
  emirId, emirNo: `ORN-UE-${String(emirId)}`, urun: { kod: 'ORN-P-1', ad: 'ORN Flanş' }, durum: 'planli', teslim: '2026-12-30',
  adimlar: [{
    ...UZUN.emirler[0]!.adimlar[0]!, isEmriId: emirId * 10 + 1, ad: 'CNC freze', tedarik: [],
    maddeler: ['malzeme', 'cnc', 'ayna', 'yayin'].map((m) => madde(m, m === eksik || m === 'yayin' ? 'eksik' : 'tamam')),
  }],
});
const EMIR_YOLU = (emirId: number) => ({
  emirId, emirNo: `ORN-UE-${String(emirId)}`, urun: 'ORN Flanş', firma: null, adet: 10, uretilen: null, asama: { tur: 'malzeme', metin: 'Malzeme bekliyor', ton: 'bilgi' },
  siradaki: { anahtar: 'malzeme-hazirla', kayitId: emirId }, konumlar: [], sevk: null, operasyonlar: [], isler: [], birak: null,
  malzeme: { opNo: 10, istasyon: 'ORN-IST-1', durum: 'Malzeme bekliyor', ton: 'bilgi', kalemler: [{ ad: 'ORN çubuk', birim: 'kg', ihtiyac: '12.5', verilen: '0', rezerve: '0' }], rezerveFisNo: null, istek: null, siparis: null },
});
const PAKET = (isEmriId: number) => ({
  id: `orn-${String(isEmriId)}`, no: 'ORN-UE-9102', opType: 'cnc', st: {}, partNo: 'ORN-P-1', part: 'ORN Flanş', rev: 'A', op: 'Op 10', machine: '', target: 10, cycle: 30, due: '', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], steps: [], status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'ORN', tmi: { emirId: 9102, isEmriId, opNo: 10 },
});

test.describe('satırın düğmesi o işi açar', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/adimli-emirler/adim-matrisi', (r) => r.fulfill({ json: { yazabilir: true, emirler: [isOrnegi(9101, 'malzeme'), isOrnegi(9102, 'yayin')] } }));
    await page.route('**/api/arkon/belgeler/pkgs**', (r) => (r.request().method() === 'GET'
      ? r.fulfill({ json: { belgeler: [91011, 91021].map((k) => ({ kimlik: `orn-${String(k)}`, surum: 1, govde: PAKET(k) })) } }) : r.fulfill({ json: { sonuc: 'yazildi', surum: 2 } })));
  });

  test('Malzeme hazırla: Stok Merkezi yalnız o emirle açılır, hazırlama düğmesi hazırdır', async ({ page, ag, ac }) => {
    await page.route('**/api/stok/uretim-emri-isleri', (r) => r.fulfill({ json: { satirlar: [EMIR_YOLU(9101), EMIR_YOLU(9102)], okunamayanlar: [] } }));
    await ac('/uretim-emirleri/hazirlik-listesi');
    await page.getByRole('link', { name: 'ORN-UE-9101 OP 10: Malzeme hazırla' }).click();
    await expect(page.getByText('Yalnız ORN-UE-9101 gösteriliyor.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Malzeme hazırla' })).toHaveCount(1);
    await expect(page.getByText('ORN-UE-9102')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(ag.yazmalar, 'açılış yazmaz').toEqual([]);
  });

  test('Terminale gönder: gönderme penceresi yalnız o işle açılır; onaylanmadan yenilenirse yine o işi sorar, hiçbir şey gönderilmez', async ({ page, ag, ac }) => {
    await ac('/uretim-emirleri/hazirlik-listesi');
    await page.getByRole('link', { name: 'ORN-UE-9102 OP 10: Terminale gönder' }).click();
    const pencere = page.getByRole('dialog', { name: 'Terminale gönder · 1 iş seçildi' });
    await expect(pencere).toBeVisible();
    await page.reload();
    await expect(pencere).toBeVisible();
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(page).toHaveURL(/\/uretim-emirleri\/hazirlik-listesi$/);
    expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
  });

  test('Kartı bas: Etiket Merkezi o malzeme kartıyla açılır; tablo ve sayfa taşmaz', async ({ page, ag, ac }) => {
    const kartli = { ...isOrnegi(9102, 'yayin'), malzemeKartlari: [{ lotNo: 'UL-2612001', basilacak: { tur: 'malzeme-karti', id: 990001 } }] };
    await page.route('**/api/adimli-emirler/adim-matrisi', (r) => r.fulfill({ json: { yazabilir: true, emirler: [kartli] } }));
    await ac('/uretim-emirleri/hazirlik-listesi');
    if (telefonMu(page)) {
      await expect(page.getByRole('article').getByText('Kart basılmadı')).toBeVisible();
      await page.getByRole('button', { name: /ORN-UE-9102/ }).first().click();
      await expect(page.getByRole('dialog').getByRole('region', { name: 'Malzeme kartı' })).toBeVisible();
    } else expect(await page.locator('.tc-ih-kap').evaluate((e) => e.scrollWidth - e.clientWidth), 'tablo sağa kaymaz').toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const bas = page.getByRole('link', { name: 'ORN-UE-9102 OP 10: Kartı bas' });
    expect((await bas.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(ag.yazmalar, 'açılış yazmaz').toEqual([]);
    const okuma = page.waitForRequest((r) => /tur=malzeme-karti&id=990001/.test(r.url()) && r.url().includes('/api/'));
    await bas.click();
    await expect(page).toHaveURL(/\/etiket-merkezi\?tur=malzeme-karti&id=990001$/);
    await okuma;
  });

  test('Terminale gönder penceresinden vazgeçince listeye dönülür; adresle açılanda Üretim tablosuna gidilir', async ({ page, ac }) => {
    await ac('/uretim-emirleri/hazirlik-listesi');
    await page.getByRole('link', { name: 'ORN-UE-9102 OP 10: Terminale gönder' }).click();
    const pencere = page.getByRole('dialog', { name: 'Terminale gönder · 1 iş seçildi' });
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(page).toHaveURL(/\/uretim-emirleri\/hazirlik-listesi$/);
    await expect(page.getByRole('link', { name: 'ORN-UE-9102 OP 10: Terminale gönder' })).toBeVisible();
    await page.goto('/arkon/hazirlik?gonder=91021');
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(pencere).toHaveCount(0);
    await expect(page).toHaveURL(/\/arkon\/uretim\?bolum=tablo&sutunlar=hazirlik$/);
  });
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('Adım Durumu yetkisi olmayan kişi listeyi göremez', async ({ page, ac }) => {
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByRole('alert').or(page.getByText(/yetki/i)).first()).toBeVisible();
    await expect(page.getByRole('table', { name: 'Hazırlık listesi' })).toHaveCount(0);
    await expect(page.getByRole('article')).toHaveCount(0);
  });
});
