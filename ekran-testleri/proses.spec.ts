import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Proses parça dosyası (3290): adresteki parça seçimsiz açılır, zincir sekiz halkayı, tablo operasyonları gösterir; üç genişlikte
// yatay taşma yok. Cevap sahte veridir: örnek veride rotalı, balonlu ve ölçümlü parça yoktur; biçim sunucu testiyle aynıdır.
test.use({ hesap: 'ornek.yonetici' });

// Kesilen başlık yalnız sayfa içeriğinde ölçülür: kabuğun üst çubuk başlığı 360'ta bildirim rozeti geç yüklenince daralır, bu modülün değildir.
const kesilenIcerikBasliklari = (page: Page): Promise<string[]> => page.locator('main.tc-kabuk-icerik').evaluate((m) => [...m.querySelectorAll('h1, h2')]
  .filter((e) => e instanceof HTMLElement && e.offsetParent !== null && e.scrollWidth > e.clientWidth)
  .map((e) => (e.textContent ?? '').trim()));

const halka = (anahtar: string, durum: string, ozet: string | null, sahip: string, yol: string | null) => ({ anahtar, durum, ozet, sahip, yol });
const CEVAP = {
  malzeme: { no: 1, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı' },
  parcaRevizyonu: 'C',
  rota: { revizyon: 'B', acikTaslak: true },
  halkalar: [
    halka('cizim', 'tamam', 'Rev C alındı', 'Kalite Merkezi', '/kalite-merkezi/parcalar'),
    halka('rota', 'tamam', 'Rev B yürürlükte · 3 op · açık taslak var', 'Reçete ve Rota', '/recete-rota/schema'),
    halka('nc', 'eksik', '2 program · 1 onaysız', 'Proses', null),
    halka('takim', 'tamam', '7 takım satırı', 'Proses', null),
    halka('baglama', 'tamam', '2 aparat satırı', 'Proses', null),
    halka('kurulum', 'kaynak-yok', null, 'CNC Kurulum', null),
    halka('kontrol', 'eksik', '12 karakteristik · numune planı yok: OP 30', 'Kalite Merkezi', '/kalite-merkezi/parcalar'),
    halka('ilk-parca', 'eksik', '1/2 açık emirde karar yok', 'Kalite Merkezi', '/kalite-merkezi'),
  ],
  operasyonlar: [
    { operasyonId: 1, opNo: 10, ad: 'Torna ön işleme', fason: false, tezgah: 'ORN-T01', ayarSuresiDk: '30.00', birimSureDk: '6.5000', gercek: { ortancaDk: '7.2000', n: 4 }, karakteristik: 8, talimat: true, numunePlani: true, olusan: 5, kontrolEdilen: 6 },
    { operasyonId: 2, opNo: 20, ad: 'Isıl işlem', fason: true, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 0 },
    { operasyonId: 3, opNo: 30, ad: 'Freze son işleme', fason: false, tezgah: 'ORN-F02', ayarSuresiDk: '45.00', birimSureDk: '11.0000', gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 3, kontrolEdilen: 2 },
  ],
  revizyonlar: [{ kod: 'C', durum: 'yururlukte' }, { kod: 'B', durum: 'eski' }, { kod: 'A', durum: 'eski' }],
  seciliRevizyon: 'C',
  ncProgramlari: [
    {
      id: 11, operasyonId: 1, opNo: 10, operasyonDurumu: 'rotada', kalkanAdi: null, revizyonKodu: null, ad: 'ORN1042_OP10', kontrol: 'iso', makine: { id: 1, kod: 'ORN-T01' },
      camYazilimi: 'ORN-CAM 2026', camDosyasi: 'ornek/1042/op10.cam', sifirNoktasi: 'Ön yüz merkezi', cevrimSuresiDk: '6.50', durum: 'onayli',
      aciklama: null, surum: 3, guncelleme: '2026-11-20T08:00:00.000Z', onay: '2026-11-21T09:00:00.000Z', onaylayan: 'Deneme Müdür',
      takimlar: [
        { tNo: 'T1', kart: { id: 21, kod: 'ORN-TK-KABA', ad: 'Kaba tornalama ucu' }, tutucu: 'ORN-PCLNR', cikintiMm: '40.00', islem: 'Alın ve dış çap kaba' },
        { tNo: 'T3', kart: { id: 22, kod: 'ORN-TK-FIN', ad: 'Finiş ucu' }, tutucu: 'ORN-SVJBR', cikintiMm: '40.00', islem: 'Dış çap finiş' },
      ],
      aparatlar: [{ kart: { id: 31, kod: 'ORN-APR-AYNA', ad: 'Yumuşak ayna çenesi' }, aciklama: 'Ø80 iç sıkma' }],
      genelYerine: false,
    },
    {
      id: 12, operasyonId: 3, opNo: 30, operasyonDurumu: 'rotada', kalkanAdi: null, revizyonKodu: 'C', ad: 'ORN1042_OP30_RC', kontrol: 'heidenhain', makine: { id: 2, kod: 'ORN-F02' },
      camYazilimi: 'ORN-CAM 2026', camDosyasi: 'ornek/1042/op30-revc.cam', sifirNoktasi: 'G54, üst yüzey merkezi (3B prob)', cevrimSuresiDk: '11.70', durum: 'taslak',
      aciklama: 'Rev C: cep derinliği 12 mm oldu, T12 eklendi.', surum: 1, guncelleme: '2026-11-27T07:30:00.000Z', onay: null, onaylayan: null,
      takimlar: [
        { tNo: 'T5', kart: { id: 23, kod: 'ORN-TK-D63', ad: 'Tarama freze Ø63' }, tutucu: 'SK40 kaba', cikintiMm: '55.00', islem: 'Üst yüzey' },
        { tNo: 'T8', kart: { id: 24, kod: 'ORN-TK-D10', ad: 'Parmak freze Ø10' }, tutucu: 'SK40 pens', cikintiMm: '35.00', islem: 'Cep kaba' },
        { tNo: 'T12', kart: { id: 25, kod: 'ORN-TK-D6', ad: 'Parmak freze Ø6' }, tutucu: 'SK40 pens', cikintiMm: '28.50', islem: 'Cep finiş' },
        { tNo: 'T15', kart: { id: 26, kod: 'ORN-TK-M8', ad: 'Kılavuz M8' }, tutucu: null, cikintiMm: null, islem: 'Diş' },
        { tNo: 'T21', kart: { id: 27, kod: 'ORN-TK-PAH', ad: null }, tutucu: 'SK40 pens', cikintiMm: '30.00', islem: 'Pah' },
      ],
      aparatlar: [{ kart: { id: 32, kod: 'ORN-APR-MNG', ad: 'Hassas mengene 125' }, aciklama: 'Ağız 120 mm, alttan paralel 20' }],
      genelYerine: false,
    },
  ],
};

test('adresteki parçanın proses dosyası açılır: başlıkta parça kodu, sekiz halka, operasyon tablosu; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
  await ac('/proses?malzemeNo=1');
  await expect(page.getByRole('heading', { name: 'ORN-PRC-1042 · Deneme gövde flanşı' })).toBeVisible();
  const zincir = page.getByRole('list', { name: 'Proses zinciri' });
  await expect(zincir.getByRole('listitem')).toHaveCount(8);
  await expect(zincir.getByText('Kaynak yok')).toHaveCount(1);
  await page.getByRole('tab', { name: /Operasyonlar/ }).click();
  const tablo = page.getByRole('table', { name: 'Operasyonlar' });
  await expect(tablo.getByText('ORN-T01')).toBeVisible();
  await expect(tablo.getByText('6,5 dk / 7,2 dk (4)')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kesilenIcerikBasliklari(page)).toEqual([]);
  await page.screenshot({ path: bilgi.outputPath('proses-parca-dosyasi.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'dosya yalnız okur').toEqual([]);
});

// 3848-6: akış şeması sekmesi operasyonları sırayla kutu kutu gösterir; fason kutusu tezgahsızdır; salt okuma.
test('Akış sekmesi: operasyon kutuları sırayla, tezgah ya da fason, oluşturulan ve kontrol edilen sayısı; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
  await ac('/proses?malzemeNo=1');
  await page.getByRole('tab', { name: /Akış/ }).click();
  const akis = page.getByRole('list', { name: 'Proses akış şeması' });
  await expect(akis.getByRole('listitem')).toHaveCount(3);
  await expect(akis.getByRole('listitem').nth(0)).toContainText('ORN-T01');
  await expect(akis.getByRole('listitem').nth(1)).toContainText('Fason');
  await expect(akis.getByRole('listitem').nth(2)).toContainText('Numune planı yok');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kesilenIcerikBasliklari(page)).toEqual([]);
  await page.screenshot({ path: bilgi.outputPath('proses-akis.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'akış yalnız okur').toEqual([]);
});

test('parça seçilmemişken seçim ister ve sunucuya gitmez', async ({ page, ac }) => {
  let istendi = false;
  await page.route('**/api/proses/parca?*', (r) => { istendi = true; return r.fulfill({ json: CEVAP }); });
  await ac('/proses/parca');
  await expect(page.getByText('Proses zincirini görmek için parça seçin.')).toBeVisible();
  expect(istendi).toBe(false);
});

// 3923-5: NC/CAM kendi sayfasında; parçasız açılış kütüphanedir (onay bekleyen önce), parçada operasyona göre programlar ve müdür onayı.
const kutuphaneSatiri = (p: (typeof CEVAP)['ncProgramlari'][number], durum: string) => ({
  id: p.id, malzeme: CEVAP.malzeme, opNo: p.opNo, operasyonDurumu: p.operasyonDurumu, revizyonKodu: p.revizyonKodu, ad: p.ad, kontrol: p.kontrol, makine: p.makine, durum,
  guncelleme: p.guncelleme, onay: durum === 'onayli' ? p.onay : null, onaylayan: durum === 'onayli' ? p.onaylayan : null,
  programKimligi: `O${String(4100 + p.id)}`, onRota: null as { id: number; tanim: string; opNo: number } | null,
});
const KUTUPHANE = { programlar: [kutuphaneSatiri(CEVAP.ncProgramlari[1]!, 'dogrulandi'), kutuphaneSatiri(CEVAP.ncProgramlari[0]!, 'onayli')] };
const DOGRULANMIS = { ...CEVAP, ncProgramlari: CEVAP.ncProgramlari.map((p) => (p.id === 12 ? { ...p, durum: 'dogrulandi' } : p)) };

test('NC/CAM kütüphanesi: onay bekleyen önce, süzgeç sayılı; satır parçanın NC sayfasını açar; parça dosyası buraya bağlanır; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await page.route('**/api/proses/nc-programlari', (r) => r.fulfill({ json: KUTUPHANE }));
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
  await ac('/proses/nc');
  const tablo = page.getByRole('table', { name: 'NC program kütüphanesi' });
  await expect(tablo.getByText('ORN1042_OP30_RC')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Onay bekleyen (1)' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Hepsi (2)' }).click();
  await expect(tablo.getByText('ORN1042_OP10')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kesilenIcerikBasliklari(page)).toEqual([]);
  await page.screenshot({ path: bilgi.outputPath('proses-nc-kutuphane.png'), fullPage: true });
  await tablo.getByText('ORN1042_OP30_RC').click();
  await expect(page).toHaveURL(/\/proses\/nc\?malzemeNo=1&rev=C$/);
  await expect(page.getByRole('button', { name: /ORN1042_OP30_RC/ })).toBeVisible();
  await ac('/proses/parca?malzemeNo=1');
  await page.getByRole('tab', { name: /NC\/CAM/ }).click();
  await page.getByRole('link', { name: /NC\/CAM sayfasında aç/ }).click();
  await expect(page).toHaveURL(/\/proses\/nc\?malzemeNo=1&rev=C$/);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'açıp bakmak yazmaz').toEqual([]);
});

test('NC/CAM sayfası: revizyon seçili, operasyona göre programlar, program kartında takım ve aparat; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
  await ac('/proses/nc?malzemeNo=1');
  await expect(page.getByRole('group', { name: 'Teknik resim revizyonu' }).getByRole('button', { name: /Rev C/ })).toHaveAttribute('aria-pressed', 'true');
  const liste = page.getByRole('button', { name: /ORN1042_OP30_RC/ });
  await expect(liste).toBeVisible();
  // Telefonda önce liste, dokununca kart; genişte ikisi yan yana.
  await liste.click();
  const kart = page.getByRole('region', { name: 'ORN1042_OP30_RC programı' });
  await expect(kart).toBeVisible();
  await expect(kart.getByRole('list', { name: 'Takım listesi' }).getByRole('listitem')).toHaveCount(5);
  await expect(kart.getByText('+0,7 dk')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kesilenIcerikBasliklari(page)).toEqual([]);
  await page.screenshot({ path: bilgi.outputPath('proses-nc-cam.png'), fullPage: true });
  await kart.getByRole('button', { name: 'Düzenle' }).click();
  const form = page.getByRole('dialog', { name: /ORN1042_OP30_RC/ });
  await expect(form).toBeVisible();
  // Seçici dar satırda kodu kesebilir; seçilen kart kod ve adıyla açık yazılır.
  await expect(form.getByText('ORN-TK-D10 · Parmak freze Ø10')).toBeVisible();
  await expect(form.getByText('ORN-APR-MNG · Hassas mengene 125')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'formda yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('proses-nc-form.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'açıp bakmak yazmaz').toEqual([]);
});

// 4996: rota yeniden dizilince eski numaralı onaylı program bugünkü operasyonun onaylı programı gibi görünmez; operasyonuna bağlanır.
const ESKI_NC = {
  ...CEVAP, ncProgramlari: [
    ...CEVAP.ncProgramlari,
    { ...CEVAP.ncProgramlari[0]!, id: 13, operasyonId: 9, operasyonDurumu: 'kalkan', kalkanAdi: 'Silindirik taşlama', ad: 'ORN1042_TASLAMA' },
    { ...CEVAP.ncProgramlari[0]!, id: 14, operasyonId: null, operasyonDurumu: 'belirsiz', ad: 'ORN1042_ESKI' },
  ],
};
test('NC/CAM sayfası: operasyonu belirsiz ve rotadan kalkmış program ayrı grupta; onaylı görünmez, operasyona bağlama penceresi; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: ESKI_NC }));
  await ac('/proses/nc?malzemeNo=1');
  await expect(page.getByRole('region', { name: 'Rotadan kalktı · Silindirik taşlama' })).toBeVisible();
  const grup = page.getByRole('region', { name: 'Eski OP 10 · operasyonu belirsiz' });
  await expect(grup.getByText('Yeniden onay gerekir')).toBeVisible();
  await expect(page.getByRole('region', { name: 'OP 10', exact: true }).getByText('ORN1042_ESKI')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('proses-nc-belirsiz-liste.png'), fullPage: true });
  await grup.getByRole('button', { name: /ORN1042_ESKI/ }).click();
  const kart = page.getByRole('region', { name: 'ORN1042_ESKI programı' });
  await expect(kart.getByText(/Onayı sayılmaz/)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'kartta yatay taşma').toBeLessThanOrEqual(0);
  expect(await kesilenIcerikBasliklari(page)).toEqual([]);
  await page.screenshot({ path: bilgi.outputPath('proses-nc-belirsiz.png'), fullPage: true });
  await kart.getByRole('button', { name: 'Operasyona bağla' }).click();
  const pencere = page.getByRole('dialog', { name: /Operasyona bağla/ });
  await expect(pencere.getByText(/Bağlanınca onay düşer/)).toBeVisible();
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere.getByText('Operasyon seçilmeli.')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'pencerede yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('proses-nc-bagla.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'seçim yapılmadan yazılmaz').toEqual([]);
});

test.describe('NC/CAM yazma yetkisi olmayan hesap', () => {
  // Planlama proses.oku alır, proses.nc-yaz almaz: program okunur, düzenleme ve ekleme çizilmez.
  test.use({ hesap: 'ornek.planlama' });
  test('program kartı okunur; Düzenle, diğer işlemler ve Program ekle yok', async ({ page, ag, ac }) => {
    await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
    await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: DOGRULANMIS }));
    await ac('/proses/nc?malzemeNo=1');
    await page.getByRole('button', { name: /ORN1042_OP30_RC/ }).click();
    const kart = page.getByRole('region', { name: 'ORN1042_OP30_RC programı' });
    await expect(kart.getByRole('list', { name: 'Takım listesi' })).toBeVisible();
    await expect(kart.getByRole('button', { name: 'Düzenle' })).toHaveCount(0);
    await expect(kart.getByRole('button', { name: /diğer işlemler/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Program ekle/ })).toHaveCount(0);
    await expect(kart.getByRole('button', { name: 'Onayla' })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
  // 4077: eBOM görünümünde bağlı program okunur; seçim, Yeni program ve bağ menüsü yalnız proses.nc-yaz ile çizilir.
  test('eBOM görünümü: operasyon dizisi ve bağlı program okunur; kütüphaneden seç, Yeni program ve program menüsü yok', async ({ page, ag, ac }) => {
    const bagli = { ...kutuphaneSatiri(CEVAP.ncProgramlari[0]!, 'taslak'), onRota: { id: 10, tanim: 'Deneme gövde', opNo: 10 } };
    await page.route('**/api/proses/nc-programlari', (r) => r.fulfill({ json: { programlar: [bagli] } }));
    await onRotaYonlendir(page);
    await ac('/proses/nc?gorunum=ebom&onRota=10');
    await page.getByRole('list', { name: 'eBOM ağacı' }).getByRole('button', { name: /Deneme gövde/ }).click();
    const dizi = page.getByRole('region', { name: 'Deneme gövde operasyon dizisi' });
    const op10 = dizi.getByRole('listitem', { name: /^OP 10/ });
    await expect(op10.getByText(bagli.programKimligi)).toBeVisible();
    await expect(dizi.getByRole('listitem', { name: /^OP 30/ }).getByText('Program gerekmez')).toBeVisible();
    await expect(dizi.getByRole('combobox')).toHaveCount(0);
    await expect(dizi.getByRole('button', { name: /Yeni program|Düzenle|diğer işlemler/ })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
  });
});

test.describe('NC/CAM onayı', () => {
  // proses.nc-onayla üretim müdüründe ve yöneticidedir (3923 a); örnek veride üretim müdürü hesabı yok, yönetici dener. Rol ayrımı sunucu testinde.
  test.use({ hesap: 'ornek.yonetici' });
  test('doğrulanmış programda Onayla onay penceresini açar; onaylı programda onaylayan ve zaman yazar; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
    await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: DOGRULANMIS }));
    await ac('/proses/nc?malzemeNo=1');
    await page.getByRole('button', { name: /ORN1042_OP30_RC/ }).click();
    const kart = page.getByRole('region', { name: 'ORN1042_OP30_RC programı' });
    await expect(kart.getByText('Üretim müdürü onayı bekliyor')).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(await kesilenIcerikBasliklari(page)).toEqual([]);
    await page.screenshot({ path: bilgi.outputPath('proses-nc-onay.png'), fullPage: true });
    await kart.getByRole('button', { name: 'Onayla' }).click();
    const pencere = page.getByRole('dialog', { name: /ORN1042_OP30_RC onayla/ });
    await expect(pencere).toBeVisible();
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(pencere).toHaveCount(0);
    if (await page.getByRole('button', { name: 'Liste' }).isVisible()) await page.getByRole('button', { name: 'Liste' }).click();
    await page.getByRole('button', { name: /ORN1042_OP10/ }).click();
    await expect(page.getByRole('region', { name: 'ORN1042_OP10 programı' }).getByText(/^Deneme Müdür · /)).toBeVisible();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'vazgeçmek yazmaz').toEqual([]);
  });
});

// PFMEA (3848-2): biçim sunucu testiyle (sunucu/moduller/proses/pfmea.test.ts) aynı, veri uydurmadır.
const pfmeaSatiri = (sira: number, ek: Record<string, unknown>) => ({
  sira, zincirNo: sira, operasyonId: 1, opNo: 10, islev: null, hataTuru: '', etki: null, siddet: null, neden: null, olasilik: null, onleme: null, tespit: null, tespitPuani: null,
  balonNo: null, nedenIsOgesiSira: null, aksiyonlar: [], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, gerekce: null, oncelik: null, sonraOncelik: null, ...ek,
});
const PFMEA = {
  pfmea: {
    surum: 3, guncelleme: '2026-11-28T08:00:00.000Z', guncelleyen: 'Deneme Proses',
    yayinlar: [{ revizyon: 1, pfmeaSurum: 2, yayin: '2026-11-27T10:00:00.000Z', yayinlayan: 'Deneme Kalite' }], bosOperasyonlar: [], rotadanKalkanlar: [],
    kapsam: 'OP 10 ve OP 30 talaşlı işlemler; ısıl işlem fasonda, kapsam dışı.', baslangic: '2026-12-01', hedefTarih: '2026-12-20',
    ekip: [{ ad: 'Deneme Proses', gorev: 'Lider' }, { ad: 'Deneme Kalite', gorev: null }],
    isOgeleri: [
      { sira: 1, operasyonId: 1, opNo: 10, tur: 'makine', ad: 'ORN-T01 torna' }, { sira: 2, operasyonId: 1, opNo: 10, tur: 'insan', ad: 'Operatör' },
      { sira: 3, operasyonId: 3, opNo: 30, tur: 'makine', ad: 'ORN-F02 freze' }, { sira: 4, operasyonId: 3, opNo: 30, tur: 'olcum', ad: 'Derinlik mikrometresi' },
    ],
    islevler: [
      { sira: 1, operasyonId: 3, opNo: 30, isOgesiSira: null, metin: 'Cebi 12 mm derinlikte işle', balonNo: 3 },
      { sira: 2, operasyonId: 3, opNo: 30, isOgesiSira: 3, metin: 'Takım boyunu ölçülü tut', balonNo: null },
    ],
    satirlar: [
      pfmeaSatiri(1, { hataTuru: 'Ön yüzde çapak', etki: 'Montajda takılma', siddet: 4, neden: 'Pah takımı aşınmış', olasilik: 3, tespit: 'Gözle', tespitPuani: 3, oncelik: 'dusuk' }),
      pfmeaSatiri(2, {
        operasyonId: 3, opNo: 30, islev: 'Cep derinliği 12 mm', hataTuru: 'Cep derinliği üst sınır dışı', etki: 'Conta sızdırır', siddet: 9, neden: 'Takım boyu ölçülmedi', olasilik: 4,
        onleme: 'Takım ön ayarı', tespit: 'Derinlik mikrometresi', tespitPuani: 5, balonNo: 3, oncelik: 'yuksek',
      }),
      pfmeaSatiri(3, {
        hataTuru: 'Ø42 H7 yüzey pürüzlülüğü', etki: 'Aşınma', siddet: 7, neden: 'Finiş ucu aşınması', olasilik: 3, tespit: 'Pürüzlülük ölçer', tespitPuani: 4, balonNo: 4,
        oncelik: 'orta', sonraSiddet: 7, sonraOlasilik: 2, sonraTespit: 4, sonraOncelik: 'dusuk',
        aksiyonlar: [
          { tur: 'onleme', metin: 'Uç ömrü 120 parça', sorumlu: 'Deneme Kalite', sorumluKisiId: null, gorevId: null, gorevDurumu: null, sonGun: '2026-12-15', durum: 'tamam', tamamlanma: '2026-12-10', kanit: 'Talimat rev 3' },
          { tur: 'tespit', metin: 'Her 20 parçada pürüzlülük ölçümü', sorumlu: 'Deneme Kalite', sorumluKisiId: null, gorevId: null, gorevDurumu: null, sonGun: '2026-12-20', durum: 'acik', tamamlanma: null, kanit: null },
        ],
      }),
    ],
  },
  apKurallari: [
    { siddet: [9, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'yuksek' },
    { siddet: [5, 8], olasilik: [3, 10], tespit: [1, 10], oncelik: 'orta' },
    { siddet: [1, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'dusuk' },
  ],
  apVarsayilan: true,
  balonlar: [{ no: 3, nominal: '12 +0,1', sinif: null, kritik: false }, { no: 4, nominal: 'Ra 0,8', sinif: 'SC', kritik: false }],
};

test('PFMEA sayfası (4053): planlama, rota ve hata zincirleri tek sayfada; fason adım matriste; geniş ekranda tablo, telefonda kart; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
  await page.route('**/api/proses/pfmea?*', (r) => r.fulfill({ json: PFMEA }));
  await ac('/proses/pfmea?malzemeNo=1');
  const dar = bilgi.project.name === 'g360';
  await expect(page.getByRole('heading', { name: /1 · Planlama/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /3 · Hata zincirleri/ })).toBeVisible();
  const rota = page.getByRole('list', { name: 'Rota adımları' });
  await expect(rota.getByRole('listitem')).toHaveCount(3);
  await expect(rota.getByRole('listitem').filter({ hasText: 'Isıl işlem' }).getByText('Fason', { exact: true })).toBeVisible();
  const zincirler = dar ? page.locator('[aria-label="PFMEA zincirleri"]') : page.getByRole('table', { name: 'PFMEA matrisi' });
  await expect(zincirler.getByText('OP 30 · Freze son işleme').first()).toBeVisible();
  await expect(zincirler.getByText('OP 20 · Isıl işlem').first(), 'fason adım matriste').toBeVisible();
  await expect(zincirler.getByText('Cep derinliği üst sınır dışı')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Öncelik tablosu' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kesilenIcerikBasliklari(page)).toEqual([]);
  const genislik = page.viewportSize()!.width;
  for (const d of await page.getByRole('group', { name: 'Göster' }).getByRole('button').all()) {
    const k = await d.boundingBox();
    expect(k!.x + k!.width, 'süzgeç düğmesi ekranda').toBeLessThanOrEqual(genislik);
  }
  await page.screenshot({ path: bilgi.outputPath('proses-pfmea.png'), fullPage: true });
  if (dar) {
    // Arayüz bakışı 4053-2: %130 yazıda (277 px) zincir kartı ve rota kartı taşmaz.
    await page.setViewportSize({ width: 277, height: 780 });
    await expect.poll(() => page.locator('main.tc-kabuk-icerik').evaluate((m) => [...m.querySelectorAll('.tc-proses-pf-zk, .tc-proses-pf-adim')]
      .filter((e) => e.scrollWidth > e.clientWidth).map((e) => `${(e.textContent ?? '').slice(0, 30)} ${String(e.scrollWidth)}>${String(e.clientWidth)}`)), { message: 'kart yatay taşıyor' }).toEqual([]);
    await page.screenshot({ path: bilgi.outputPath('proses-pfmea-277.png'), fullPage: true });
    await page.setViewportSize({ width: 360, height: 780 });
  } else {
    // Arayüz bakışı 4053-2: öncelik (AP) sütunu kaydırmadan görünür; kaydırınca sabit iş öğesi sütununun altından metin görünmez.
    const kaydir = page.getByRole('region', { name: 'PFMEA matrisi, sağa kayar' });
    const [k, ap] = await Promise.all([kaydir.boundingBox(), zincirler.getByRole('columnheader', { name: 'AP' }).first().boundingBox()]);
    expect(ap!.x + ap!.width, 'AP sütunu ilk ekranda').toBeLessThanOrEqual(k!.x + k!.width + 1);
    await kaydir.screenshot({ path: bilgi.outputPath('proses-pfmea-tablo.png') });
    await kaydir.evaluate((e) => { e.scrollLeft = 300; });
    await kaydir.screenshot({ path: bilgi.outputPath('proses-pfmea-kaydir.png') });
    await kaydir.evaluate((e) => { e.scrollLeft = 0; });
  }
  await page.getByRole('group', { name: 'Göster' }).getByRole('button', { name: /^Fason/ }).click();
  await expect(zincirler.getByText('Cep derinliği üst sınır dışı'), 'fason süzgeci yalnız fason adım').toHaveCount(0);
  await page.getByRole('group', { name: 'Göster' }).getByRole('button', { name: /^Hepsi/ }).click();
  if (dar) {
    await zincirler.getByRole('article').filter({ hasText: 'Cep derinliği üst sınır dışı' }).getByRole('button', { name: 'Düzenle' }).click();
  } else {
    await zincirler.getByRole('button', { name: 'Aksiyon · Cep derinliği üst sınır dışı · tam formda düzenle' }).click();
  }
  const form = page.getByRole('dialog', { name: /Hata zinciri · Cep derinliği/ });
  await expect(form.getByText('Öncelik Yüksek ama aksiyon ya da aksiyonsuz bırakma gerekçesi yazılmadı.').first()).toBeVisible();
  await expect(form.getByRole('button', { name: 'Şiddet (1-10): 9' })).toHaveAttribute('aria-pressed', 'true');
  const puan = await form.getByRole('button', { name: 'Şiddet (1-10): 9' }).boundingBox();
  expect(puan!.width, 'puan düğmesi genişliği').toBeGreaterThanOrEqual(24);
  await form.getByRole('button', { name: 'Aksiyon ekle' }).click();
  await expect(form.getByRole('group', { name: 'Aksiyon 1' })).toBeVisible();
  const tarih = await form.getByRole('group', { name: 'Aksiyon 1' }).getByLabel('Son gün').boundingBox();
  expect(tarih!.width, 'son gün alanı genişliği').toBeGreaterThanOrEqual(140);
  expect((await tasmaOlc(page)).belge, 'formda yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('proses-pfmea-form.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'açıp bakmak yazmaz').toEqual([]);
});

// 4991: rota yeniden dizilince kayıt numaraya değil operasyona bağlı kalır; operasyonu bilinmeyen ve rotadan kalkan grup tek pencereden bağlanır.
const PFMEA_DAGINIK = { ...PFMEA, pfmea: { ...PFMEA.pfmea,
  satirlar: [...PFMEA.pfmea.satirlar,
    pfmeaSatiri(8, { operasyonId: null, opNo: 20, hataTuru: 'Sertlik düşük', siddet: 7, olasilik: 3, tespitPuani: 4, oncelik: 'orta' }),
    pfmeaSatiri(9, { operasyonId: 9, opNo: 10, hataTuru: 'Yüzey yanığı', siddet: 5, olasilik: 2, tespitPuani: 3, oncelik: 'dusuk' })],
  rotadanKalkanlar: [{ operasyonId: 9, opNo: 10, ad: 'Silindirik taşlama' }],
} };
test('PFMEA operasyonu belirsiz ve rotadan kalkmış grup: kendi başlığında durur, seçilen operasyona birlikte bağlanır (4991)', async ({ page, ac }, bilgi) => {
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
  await page.route('**/api/proses/pfmea?*', (r) => r.fulfill({ json: PFMEA_DAGINIK }));
  let govde: unknown = null;
  await page.route('**/api/proses/pfmea/1/operasyon-tasi', (r) => { govde = r.request().postDataJSON(); return r.fulfill({ json: { surum: 5 } }); });
  await ac('/proses/pfmea?malzemeNo=1');
  const rota = page.getByRole('list', { name: 'Rota adımları' });
  await expect(rota.getByRole('listitem')).toHaveCount(5);
  const zincirler = bilgi.project.name === 'g360' ? page.locator('[aria-label="PFMEA zincirleri"]') : page.getByRole('table', { name: 'PFMEA matrisi' });
  await expect(zincirler.getByText('Rotadan kalktı · Silindirik taşlama').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  const kesilen = await rota.locator('.tc-proses-pf-adim').evaluateAll((l) => l.filter((k) => [k, ...k.querySelectorAll('button, button *')]
    .some((e) => e.getBoundingClientRect().right > k.getBoundingClientRect().right || e.scrollWidth > e.clientWidth + 1 && e.tagName === 'BUTTON')).map((e) => e.textContent));
  expect(kesilen, 'rota kutusunda taşan düğme').toEqual([]);
  await page.screenshot({ path: bilgi.outputPath('proses-pfmea-daginik.png'), fullPage: true });
  await zincirler.getByRole('button', { name: 'Eski OP 20 · operasyonu belirsiz: operasyona bağla' }).click();
  const pencere = page.getByRole('dialog', { name: 'Operasyona bağla · Eski OP 20 · operasyonu belirsiz' });
  await expect(pencere.getByText(/1 zincir, 0 iş öğesi ve 0 işlev/)).toBeVisible();
  await pencere.getByLabel('Operasyon', { exact: true }).selectOption({ label: 'OP 20 · Isıl işlem · fason' });
  await page.screenshot({ path: bilgi.outputPath('proses-pfmea-bagla.png') });
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere).toBeHidden();
  expect(govde).toEqual({ surum: PFMEA.pfmea.surum, kaynak: { operasyonId: null, opNo: 20 }, hedefOperasyonId: 2 });
});

test.describe('PFMEA yazma yetkisi olmayan hesap', () => {
  // Planlama proses.oku alır, proses.pfmea-yaz ve proses.pfmea-ap-ayar almaz (3848-2 a): PFMEA okunur, ekleme ve düzenleme çizilmez.
  test.use({ hesap: 'ornek.planlama' });
  test('planlama, rota ve zincirler okunur; zincir ekle, hücre düzenleme, diğer işlemler, Öncelik tablosu, yapı ve yayınlama yok', async ({ page, ag, ac }, bilgi) => {
    await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
    await page.route('**/api/proses/pfmea?*', (r) => r.fulfill({ json: PFMEA }));
    await ac('/proses/pfmea?malzemeNo=1');
    const zincirler = bilgi.project.name === 'g360' ? page.locator('[aria-label="PFMEA zincirleri"]') : page.getByRole('table', { name: 'PFMEA matrisi' });
    await expect(zincirler.getByText('Ön yüzde çapak')).toBeVisible();
    await expect(page.getByText('Deneme Proses (Lider), Deneme Kalite')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zincir ekle' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /için zincir ekle/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /· düzenle$|tam formda düzenle/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /diğer işlemler/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Öncelik tablosu' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /yapı ve işlev/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Düzenle', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Revizyonlar' }).click();
    const yayin = page.getByRole('dialog', { name: 'Yayın ve revizyonlar' });
    await expect(yayin.getByRole('heading', { name: 'Revizyonlar', exact: true })).toBeVisible();
    await expect(yayin.getByRole('button', { name: /olarak yayınla/ })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

// 3923-1: proses panosu girişte; parçalar PFMEA ve NC özetiyle, süzgeç sayılı; satır parça dosyasını açar; salt okuma.
const PANO = {
  apVarsayilan: true,
  satirlar: [
    { malzeme: { no: 1, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı' }, rotaRevizyonu: 'B', acikEmir: 2,
      pfmea: { zincir: 4, yuksek: 1, orta: 2, dusuk: 0, yuksekAcik: 1, oncelikYok: 1, acikAksiyon: 1, gecikenAksiyon: 0 }, nc: { program: 2, onaysiz: 1 } },
    { malzeme: { no: 2, kod: 'ORN-PRC-0877', ad: 'Deneme bağlantı pimi' }, rotaRevizyonu: null, acikEmir: 1, pfmea: null, nc: null },
  ],
};

test('Proses panosu: parçalar özetle ve sekiz halkayla, varsayılan AP notu, satır parça dosyasını açar; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await page.route('**/api/proses/pano', (r) => r.fulfill({ json: PANO }));
  await page.route('**/api/proses/pano/halkalar', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 1, halkalar: CEVAP.halkalar.map(({ anahtar, durum, ozet }) => ({ anahtar, durum, ozet })) }] } }));
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
  await ac('/proses');
  const tablo = page.getByRole('table', { name: 'Proses panosu' });
  await expect(tablo.getByText('1 Yüksek açık')).toBeVisible();
  await expect(tablo.getByRole('img', { name: /^Çizim: Tamam/ })).toBeVisible();
  await expect(page.getByText(/varsayılan AP tablosuyla/)).toBeVisible();
  // Kullanıcı 01.12: parça pano satırından seçilir; ikinci menüde ayrı "Parça dosyası" sekmesi yok.
  const serit = page.getByRole('navigation', { name: 'Proses menüsü' });
  await expect(serit.getByRole('link', { name: /^Ön rota/ })).toBeAttached();
  await expect(serit.getByRole('link', { name: /Parça dosyası/ })).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('proses-panosu.png'), fullPage: true });
  await tablo.getByText('ORN-PRC-1042').click();
  await expect(page).toHaveURL(/\/proses\/parca\?malzemeNo=1$/);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'pano yalnız okur').toEqual([]);
});

// 4075: PFMEA sayfası parça seçilmeden PFMEA listesiyle açılır; satır matrisi açar, "PFMEA listesi" geri döner.
const PFMEA_LISTESI = {
  apVarsayilan: false,
  satirlar: [
    ...PANO.satirlar,
    { malzeme: { no: 3, kod: 'ORN-PRC-2210', ad: 'Deneme yatak kapağı' }, rotaRevizyonu: 'A', acikEmir: 0,
      pfmea: { zincir: 7, yuksek: 0, orta: 3, dusuk: 4, yuksekAcik: 0, oncelikYok: 0, acikAksiyon: 2, gecikenAksiyon: 1 }, nc: null },
    { malzeme: { no: 4, kod: 'ORN-PRC-3105', ad: 'Deneme mil burcu' }, rotaRevizyonu: 'C', acikEmir: 3,
      pfmea: { zincir: 0, yuksek: 0, orta: 0, dusuk: 0, yuksekAcik: 0, oncelikYok: 0, acikAksiyon: 0, gecikenAksiyon: 0 }, nc: { program: 1, onaysiz: 0 } },
    { malzeme: { no: 5, kod: 'ORN-PRC-4410', ad: 'Deneme pompa gövdesi' }, rotaRevizyonu: 'B', acikEmir: 1,
      pfmea: { zincir: 12, yuksek: 3, orta: 5, dusuk: 4, yuksekAcik: 2, oncelikYok: 1, acikAksiyon: 4, gecikenAksiyon: 2 }, nc: { program: 3, onaysiz: 0 } },
  ],
};

test('PFMEA listesi (4075): parçasız açılışta tablo, süzgeç sayılı, satır matrisi açar, geri dönülür; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await page.route('**/api/proses/pano', (r) => r.fulfill({ json: PFMEA_LISTESI }));
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: CEVAP }));
  await page.route('**/api/proses/pfmea?*', (r) => r.fulfill({ json: PFMEA }));
  await ac('/proses/pfmea');
  const tablo = page.getByRole('table', { name: 'PFMEA listesi' });
  await expect(tablo.getByText('ORN-PRC-4410')).toBeVisible();
  await expect(tablo.getByText('Başlatılmadı')).toBeVisible();
  await expect(page.getByRole('button', { name: /Yüksek AP açık \(2\)/ }).or(page.getByRole('radio', { name: /Yüksek AP açık \(2\)/ })).first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('proses-pfmea-listesi.png'), fullPage: true });
  await tablo.getByText('ORN-PRC-1042').click();
  await expect(page.getByText('Cep derinliği üst sınır dışı').first()).toBeVisible();
  await page.getByRole('button', { name: 'PFMEA listesi' }).click();
  await expect(tablo).toBeVisible();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

// Ön rota (3958): matris ağaç sırasında, satır ayrıntıyı adresle açar. Cevap sahte veridir; biçim on-rota.test.ts ile aynıdır.
const OR_OZET = {
  operasyon: 3, torna: 1, freze: 1, besEksen: 0, dis: { sayi: 1, islemler: ['Sertleştirme'] }, isilIslem: ['Sertleştirme'], yuzeyKaplama: [],
  yeniAparat: 1, yeniTakim: 0, yeniNc: null, olcumAleti: 0, bilinmiyor: 1, ayarDk: '45', birimDk: '12.5', sureEksik: 1,
  makineler: [{ id: 1, kod: 'ORN-T01' }, { id: 2, kod: 'ORN-F02' }], standartlar: ['ORN-STD-1'],
};
const orBaslik = (id: number, tanim: string, ek: Record<string, unknown> = {}) => ({
  id, tanim, malzeme: { id: 1, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı' }, hamMalzeme: 'ORN-C45', hamOlcu: 'Ø60x120', sartnameNotu: null,
  ustId: null, seviye: 0, balonNo: null, miktar: null, teminTipi: 'uretim', sertifikalar: ['en10204-3.1'], notlar: null, durum: 'taslak', surum: 2,
  guncelleme: '2026-11-30T05:00:00.000Z', guncelleyen: 'Deneme Mühendis', onay: null, onaylayan: null, ozet: OR_OZET, ...ek,
});
const OR_LISTE = { onRotalar: [
  orBaslik(10, 'Deneme gövde'),
  orBaslik(11, 'Deneme pim', { malzeme: null, ustId: 10, seviye: 1, balonNo: 2, miktar: '4.000', teminTipi: 'alim', sertifikalar: [], ozet: { ...OR_OZET, operasyon: 0, torna: 0, freze: 0, dis: { sayi: 0, islemler: [] }, isilIslem: [], yeniAparat: 0, bilinmiyor: 0, ayarDk: null, birimDk: null, sureEksik: 0, makineler: [], standartlar: [] } }),
] };
const OR_AYRINTI = { onRota: { ...orBaslik(10, 'Deneme gövde'), operasyonlar: [
  { opNo: 10, sinif: 'torna', operasyonTipi: null, tanim: 'Kaba torna', disIslem: null, disTur: null, standart: null, istasyon: { id: 1, kod: 'ORN-TRN', ad: 'Torna' },
    makineler: [{ id: 1, kod: 'ORN-T01' }], aparat: 'mevcut', takim: 'mevcut', takimNotu: null, olcumAleti: null, ayarDk: '30', birimDk: '8', onayliNc: false },
  { opNo: 30, sinif: 'dis', operasyonTipi: null, tanim: null, disIslem: 'Sertleştirme', disTur: 'isil-islem', standart: 'ORN-STD-1', istasyon: null,
    makineler: [], aparat: null, takim: null, takimNotu: null, olcumAleti: null, ayarDk: null, birimDk: null, onayliNc: null },
] } };
// eBOM madde listesi (4187): ayrıntı açılınca istenir; bu testler maddelere bakmaz, boş liste yeter.
const OR_MADDELER = { id: 10, surum: 2, durum: 'taslak', maddeler: [] };
const onRotaYonlendir = async (page: Page) => {
  await page.route('**/api/proses/on-rotalar', (r) => r.fulfill({ json: OR_LISTE }));
  await page.route('**/api/proses/on-rotalar/10', (r) => r.fulfill({ json: OR_AYRINTI }));
  await page.route('**/api/proses/on-rotalar/10/maddeler', (r) => r.fulfill({ json: OR_MADDELER }));
};

test('Ön rota: matris ağaç sırasında, satır ayrıntıyı ve operasyonlar tablosunu açar, yazarda düğmeler; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await onRotaYonlendir(page);
  await ac('/proses/on-rota');
  const tablo = page.getByRole('table', { name: 'Ön rota matrisi' });
  await expect(tablo.getByText('2 · Deneme pim')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yeni ön rota' })).toBeVisible();
  // Arayüz bakışı 3958-1: 768 ve üstünde matris tablodur (sütun başlıklı), telefonda kart; parça kodu ad altında ayrı satır.
  if (bilgi.project.name !== 'g360') await expect(tablo.getByRole('columnheader', { name: 'Parça' })).toBeVisible();
  const ad = await tablo.getByText('Deneme gövde', { exact: true }).boundingBox();
  const kod = await tablo.getByText(/^ORN-PRC-1042 · seviye 0/).boundingBox();
  expect(kod!.y, 'kod satırı adın altında').toBeGreaterThanOrEqual(ad!.y + ad!.height - 1);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kesilenIcerikBasliklari(page)).toEqual([]);
  await page.screenshot({ path: bilgi.outputPath('proses-on-rota.png'), fullPage: true });
  await tablo.getByText('Deneme gövde', { exact: true }).click();
  await expect(page).toHaveURL(/\/proses\/on-rota\?id=10$/);
  const ayrinti = page.getByRole('region', { name: 'Deneme gövde ön rotası' });
  // Yazanda operasyonlar ve maddeler tek tablodadır (4313 B).
  await expect(ayrinti.getByRole('table', { name: 'Operasyonlar ve maddeler' }).getByRole('button', { name: /^OP 10 Tanım \/ açıklama: Kaba torna/ })).toBeVisible();
  await expect(ayrinti.getByRole('button', { name: 'Onayla' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('proses-on-rota-ayrinti.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'açıp bakmak yazmaz').toEqual([]);
});

// Rotaya aktar (3958-6 b): solda ön rota ağacı, sağda açılacak rota adımları; dar ekranda alt alta, taşma yok.
const OR_AKTARIM = {
  red: null, hedef: { rotaId: 5, acikTaslakVar: false, sonrakiHarf: 'B' }, hatalar: [], uyarilar: ['Deneme pim: parça kartı yok, girdi olarak aktarılmaz.'],
  adimlar: [
    { opNo: 10, ad: 'Kaba torna', kaynak: 'ORN-TRN', ayarDk: 30, islemDk: 8, makineler: ['ORN-T01'], bilesenler: [{ kod: 'ORN-PRC-2088', miktar: 8.5 }] },
    { opNo: 20, ad: 'Sertleştirme', kaynak: 'Fason', ayarDk: null, islemDk: null, makineler: [], bilesenler: [] },
  ],
};
test('Ön rota: onaylı ön rota Rotaya aktar penceresinde ağaç ve rota taslağıyla açılır; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  // Ağaçta kök satırın adı uzun: Arayüz fark bakışı 3958-3 rozetin sıkışıp kesildiğini gördü ("Onayl").
  const UZUN = 'Deneme gövde uzun adlı hidrolik silindir ön kapak montaj grubu';
  await page.route('**/api/proses/on-rotalar', (r) => r.fulfill({ json: { onRotalar: OR_LISTE.onRotalar.map((x) => (x.id === 10 ? { ...x, tanim: UZUN, durum: 'onayli' } : x)) } }));
  await page.route('**/api/proses/on-rotalar/10', (r) => r.fulfill({ json: { onRota: { ...OR_AYRINTI.onRota, durum: 'onayli', onay: '2026-11-30T05:10:00.000Z', onaylayan: 'Deneme Müdür' } } }));
  await page.route('**/api/proses/on-rotalar/10/aktarim', (r) => r.fulfill({ json: OR_AKTARIM }));
  await page.route('**/api/proses/on-rotalar/10/maddeler', (r) => r.fulfill({ json: { ...OR_MADDELER, durum: 'onayli' } }));
  await ac('/proses/on-rota?id=10');
  await page.getByRole('region', { name: 'Deneme gövde ön rotası' }).getByRole('button', { name: 'Rotaya aktar' }).click();
  const pencere = page.getByRole('dialog', { name: 'Deneme gövde · rotaya aktar' });
  await expect(pencere.getByRole('region', { name: 'Ön rota ağacı' }).getByText('2 · Deneme pim')).toBeVisible();
  await expect(pencere.getByRole('table', { name: 'Açılacak rota adımları' }).getByText('Kaba torna')).toBeVisible();
  const kokRozet = pencere.locator('.tc-proses-or-agac > li[data-secili] > :last-child');
  await expect(kokRozet).toHaveText('Onaylı');
  const rozetTasma = await kokRozet.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(rozetTasma, 'uzun adlı satırda durum rozeti kesilmez').toBeLessThanOrEqual(0);
  // Arayüz bakışı 3958-3: girdi (bileşen) her genişlikte görünür; pencere dar olduğundan tablo kart kipinde de çizilir.
  await expect(pencere.getByText('ORN-PRC-2088 × 8,5')).toBeVisible();
  await expect(pencere.getByRole('button', { name: 'Rotaya aktar' })).toBeEnabled();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('proses-on-rota-aktar.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'pencereyi açmak yazmaz').toEqual([]);
});

test.describe('Ön rota yazma yetkisi olmayan hesap', () => {
  // Müdür proses.oku alır, proses.on-rota-yaz almaz: matris ve ayrıntı okunur, ekleme, düzenleme ve onay çizilmez.
  test.use({ hesap: 'ornek.mudur' });
  test('matris ve ayrıntı okunur; Yeni ön rota, Alt parça ekle, Düzenle ve Onayla yok', async ({ page, ag, ac }) => {
    await onRotaYonlendir(page);
    await ac('/proses/on-rota?id=10');
    const ayrinti = page.getByRole('region', { name: 'Deneme gövde ön rotası' });
    await expect(ayrinti.getByRole('table', { name: 'Operasyon sırası' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Yeni ön rota' })).toHaveCount(0);
    await expect(ayrinti.getByRole('button', { name: /Alt parça ekle|Düzenle|Onayla|Rotaya aktar/ })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
});

// 4099: Şartname ve talimatlar Proses menüsündedir; kütüphaneler rota modülünden okunur (göçle gelen hazır kütüphane, KPL-GLV).
test('Şartname ve talimatlar Proses menüsünde açılır; iki kütüphane sekmesi, yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  await ac('/proses/tanimlar/sartnameler');
  const serit = page.getByRole('navigation', { name: 'Proses menüsü' });
  await expect(serit.getByRole('link', { name: 'Tanımlar' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Şartname ve talimatlar', level: 2 })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Şartnameler/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Talimat şablonları/ })).toBeVisible();
  await expect(page.getByText('Sıcak daldırma galvaniz').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('proses-sartnameler.png'), fullPage: false });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'sayfayı açmak yazmaz').toEqual([]);
});
