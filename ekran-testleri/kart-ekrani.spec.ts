import type { Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';

// 4704 (karar a): operatör kartı ya da malzeme etiketini okutunca kendi adımı, sayıları ve tek ana düğme açılır. Düğme 360, 768 ve 1280'de
// kaydırmadan görünür; bastığı adım terminal adresindedir ve iş başlatılmaz. Okutma cevabı sahtedir (ORN-); sunucuya yazma gitmez.
test.use({ hesap: 'ornek.operator1' });

const FREZE = { id: 3, kod: 'ORN-FREZE-1', ad: 'Örnek Freze 1' };
const TORNA = { id: 1, kod: 'ORN-TORNA-1', ad: 'Örnek Torna 1 uzun istasyon adı' };
const uc = (konumId: number, i: typeof FREZE) => ({ konumId, kod: i.kod, ad: i.ad, istasyonId: i.id });
const HM = { malzemeId: 901, malzemeKod: 'HM-ORN-00901', malzemeAd: 'ORN Yuvarlak çubuk Ø50', birim: 'adet' };
const KART = {
  id: 912, qr: 'RP:912', etiket: 'ORN-UE-004704-P1', uretimEmriId: 4704, emirNo: 'ORN-UE-004704', sira: 1, ...HM, partiId: 40, lotNo: 'LT-000040', tedarikciPartiNo: null, dokumNo: null,
  sertifikaNo: null, lotaBaglanmaZamani: null, verilen: '20', adet: 20, durum: 'acik', surum: 1, kayitZamani: '2026-12-22T07:40:00+03:00', ust: null, birlestigi: null, birlesmeZamani: null,
};
const adim = (isEmriId: number, opNo: number, ad: string, istasyon: typeof FREZE, ek: Record<string, unknown> = {}) => ({
  isEmriId, opNo, ad, istasyon: { id: istasyon.id, ad: istasyon.ad }, fason: false, durum: 'bekliyor', hedef: 20, biten: 0, hatali: 0, kalan: 20, baslatilabilir: false, calisma: null, ...ek,
});
const TORNALAMA = adim(41, 10, 'Tornalama', TORNA, { durum: 'tamam', biten: 20 });
const emir = (hedefAdimlar: number[], adimlar: unknown[]) => ({
  uretimEmriId: 4704, parcaNo: 'ORN-PRC-0025', parcaAd: 'ORN Flanş gövdesi, sağ, uzun parça adı', revizyon: 'A', adet: 60, durum: 'basladi', adimlar, kartAdedi: 20, hedefAdimlar, engel: null,
});
const TEK = emir([42], [TORNALAMA, adim(42, 20, 'Frezeleme', FREZE, { baslatilabilir: true }), adim(43, 30, 'Delik ve kılavuz', TORNA)]);
const IKI = emir([42, 43], [TORNALAMA, adim(42, 20, 'Frezeleme', FREZE, { baslatilabilir: true }), adim(43, 30, 'Delik ve kılavuz', FREZE, { baslatilabilir: true })]);
const YOLDAKI = {
  id: 1204, no: 'TS-001204', malzemeId: 901, malzemeAd: HM.malzemeAd, miktar: '20', partiId: 40, statuId: 9010, kaliteDurumu: 'serbest', kaynak: uc(61, TORNA), hedef: uc(63, FREZE), uretimEmriId: 4704, istekId: null,
  aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Örnek Operatör 2', kapatanAd: null, aliciAd: null, gonderim: '2026-12-22T10:12:00+03:00', kapanis: null, surum: 1,
};
const satir = {
  konumId: 63, konumKod: FREZE.kod, konumAd: FREZE.ad, konumTur: 'istasyon', istasyonId: 3, ...HM, partiId: 40, partiEtiketi: 'LT-000040', statuId: 9010, kaliteDurumu: 'serbest', miktar: '20', yolda: '0', alinabilir: '20',
};
const cevap = (kartEmri: unknown, yolda = false) => ({
  tur: 'malzeme', malzeme: { id: 901, kod: HM.malzemeKod, ad: HM.malzemeAd, birim: 'adet', tur: 'hammadde' }, parti: { id: 40, etiket: 'LT-000040', uretimEmriId: null },
  yerler: [], digerIstasyonlar: [], refakat: KART, gelenler: yolda ? [YOLDAKI] : [], kartSatirlari: yolda ? [] : [satir], anaEylem: yolda ? 'teslim-al' : 'isi-ac', kartEmri,
});

async function kartiOkut(page: Page, coz: unknown) {
  await page.route('**/api/stok/teslim-kutusu/kod-coz?**', (r) => r.fulfill({ json: coz }));
  await page.route('**/api/stok/refakat-partileri/912/akis', (r) => r.fulfill({ json: { teslimler: [], ortakIdler: [], sinirda: false } }));
  await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri?**', (r) => r.fulfill({ json: { istasyon: FREZE, gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [] } }));
  await page.route('**/api/stok/teslim-kutusu/is-malzemeleri?**', (r) => r.fulfill({ json: { isler: [{
    uretimEmriId: 4704, emirNo: KART.emirNo, opNo: 20, adimAd: 'Frezeleme', calisiyor: false, kalanAdet: 20,
    malzemeler: [
      { malzemeId: 901, kod: HM.malzemeKod, ad: HM.malzemeAd, birim: 'adet', birAdet: '1', gereken: '20', istasyonda: '20', eksik: false, yerler: [], istek: null, tasinan: true },
      { malzemeId: 933, kod: 'HM-ORN-00933', ad: 'ORN Helicoil M6 uzun malzeme adı', birim: 'adet', birAdet: '2', gereken: '40', istasyonda: '12', eksik: true, yerler: [], istek: null, tasinan: false },
    ],
  }] } }));
  await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
  const panel = page.getByRole('dialog', { name: 'Okut' });
  const alan = panel.getByRole('textbox', { name: /Kod/ }).first();
  await alan.fill('RP:912');
  await alan.press('Enter');
  const kart = panel.getByRole('article', { name: /^Malzeme kartı/ });
  await expect(kart).toBeVisible();
  return { panel, kart };
}
async function ilkBakista(page: Page, dugme: ReturnType<Page['getByRole']>) {
  await expect(dugme).toBeInViewport({ ratio: 1 });
  // Üstünü örten başka öğe yok: düğmenin ortasındaki öğe kendisidir.
  expect(await dugme.evaluate((e) => { const k = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(k.x + k.width / 2, k.y + k.height / 2)); })).toBe(true);
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.tc-pencere-govde')].every((e) => e.scrollWidth <= e.clientWidth)), 'yana taşma').toBe(true);
}

for (const buyuk of [false, true]) {
  test(`4704: kart okutulunca adımın adını yazan düğme kaydırmadan görünür; kamera ve modlar kapanır${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ag, ac }) => {
    test.skip(buyuk && page.viewportSize()?.width !== 360, 'yazı %130 yalnız telefonda');
    if (buyuk) await yazi130(page);
    await ac('/');
    const { panel, kart } = await kartiOkut(page, cevap(TEK));
    const dugme = kart.getByRole('button', { name: /OP 20 · Frezeleme işini aç/ });
    await ilkBakista(page, dugme);
    await expect(kart.getByRole('heading', { name: /ORN Flanş gövdesi/ })).toBeInViewport();
    await expect(panel.getByRole('textbox', { name: /Kod/ })).toHaveCount(0);
    await dugme.click();
    await expect(page).toHaveURL(/\/uretim-terminali/);
    expect(ag.yazmalar.filter((y) => !y.includes('/oturum'))).toEqual([]);
  });
}

// Okut penceresi kabuktadır: iş açılınca kapanmazsa terminal arkasında kalır ve düğme çalışmamış görünür.
for (const sayfa of ['/', '/uretim-terminali']) {
  test(`4704: iş açılınca Okut penceresi kapanır, terminal önde kalır (${sayfa} sayfasından)`, async ({ page, ac }) => {
    await ac(sayfa);
    const { panel, kart } = await kartiOkut(page, cevap(TEK));
    await kart.getByRole('button', { name: /OP 20 · Frezeleme işini aç/ }).click();
    await expect(page).toHaveURL(/\/uretim-terminali/);
    await expect(panel).toHaveCount(0);
    // Ekranın ortasında pencere ya da perdesi değil, sayfanın kendisi vardır.
    expect(await page.evaluate(() => Boolean(document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('main')))).toBe(true);
  });
}

test('4704: açılabilen iki adımda iki düğme de ilk bakışta; ikincisi terminale ikinci adımı götürür', async ({ page, ac }) => {
  await ac('/');
  const { kart } = await kartiOkut(page, cevap(IKI));
  await ilkBakista(page, kart.getByRole('button', { name: /OP 20 · Frezeleme/ }));
  const ikinci = kart.getByRole('button', { name: /OP 30 · Delik ve kılavuz/ });
  await ilkBakista(page, ikinci);
  const gidilen: string[] = [];
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) gidilen.push(f.url()); });
  await ikinci.click();
  await expect(page).toHaveURL(/\/uretim-terminali/);
  // Terminal adresteki seçimi alıp siler; gidilen ilk adres seçimi taşır.
  expect(gidilen.find((u) => u.includes('emir='))).toMatch(/\?emir=4704&is=43&kart=912$/);
});

test('4704: yoldaki malzemede düğme önce teslim alır, sonra işi açar; "Yeni okut" okuyucuyu geri getirir', async ({ page, ac }) => {
  await ac('/');
  const { panel, kart } = await kartiOkut(page, cevap(TEK, true));
  await ilkBakista(page, kart.getByRole('button', { name: /OP 20 · Frezeleme işini aç.*Önce 20 adet teslim alınır/ }));
  await expect(kart.getByRole('button', { name: 'Yalnız teslim al' })).toBeVisible();
  await panel.getByRole('button', { name: 'Yeni okut' }).click();
  await expect(kart).toHaveCount(0);
  await expect(panel.getByRole('textbox', { name: /Kod/ }).first()).toBeVisible();
});

test('4704: çalışan adımın durumu ve süresi büyük yazıda da adım kutusunun içinde kalır', async ({ page, ac }) => {
  await yazi130(page);
  await ac('/');
  // saat-serbest: geçen sürenin değeri değil, sığması ölçülür
  const calisan = adim(42, 20, 'Frezeleme', FREZE, { durum: 'calisiyor', biten: 12, hatali: 1, kalan: 7, calisma: { durum: 'calisiyor', an: '2026-12-22T08:00:00+03:00' } });
  const { kart } = await kartiOkut(page, cevap(emir([42], [TORNALAMA, calisan])));
  const kutu = kart.getByRole('region', { name: 'Bu istasyondaki adım' });
  await expect(kutu.getByText(/Çalışıyor/)).toBeVisible();
  expect(await kutu.evaluate((k) => { const sag = k.getBoundingClientRect().right; return [...k.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > sag).map((e) => e.textContent); })).toEqual([]);
});

// Etiket basmaya giden düğmeler: Etiket Merkezi önde açılır, Okut ve üstündeki refakat kartı penceresi arkada kalmaz.
test.describe('Okut penceresinden Etiket Merkezi', () => {
  test.use({ hesap: 'ornek.yonetici' });
  const merkezOnde = async (page: Page) => {
    await expect(page).toHaveURL(/\/etiket-merkezi/);
    // Kayıt seçili gelir: geniş ekranda sağdaki "Seçili etiket" bölümünde, dar ekranda tek açık pencere olan "Etiket"te; ikisi de üstü örtülmeden durur.
    const dar = (page.viewportSize()?.width ?? 0) < 900;
    const secili = dar ? page.getByRole('dialog', { name: 'Etiket' }) : page.getByRole('complementary', { name: 'Seçili etiket' });
    await expect(secili).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(dar ? 1 : 0);
    expect(await secili.evaluate((e) => { const k = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(k.x + k.width / 2, k.y + 20)); })).toBe(true);
  };

  test('4704: refakat kartı penceresinden basmaya gidince iki pencere de kapanır', async ({ page, ac }) => {
    await page.route('**/api/stok/refakat-partileri/912/kart', (r) => r.fulfill({ json: { refakat: KART, kart: {
      emirId: 4704, qr: 'UE:4704', emirNo: KART.emirNo, urun: { kod: 'ORN-PRC-0025', ad: 'ORN Flanş gövdesi' }, revizyon: 'A', adet: 60, teslim: null, parti: { ustEmirNo: null, bolunmeSira: null }, adimlar: [],
    } } }));
    await page.route('**/api/stok/refakat-partileri/912/iz', (r) => r.fulfill({ json: { refakat: KART, ustler: [], altlar: [], birlesenler: [], ayniLot: [], ciktilar: [], sevkler: [] } }));
    await ac('/');
    const { kart } = await kartiOkut(page, cevap(TEK));
    await kart.getByText('Kart, lot ve diğer işlemler').click();
    await kart.getByRole('button', { name: 'Refakat kartı', exact: true }).click();
    await page.getByRole('dialog', { name: /^Refakat kartı/ }).getByRole('button', { name: /Etiket Merkezi/ }).click();
    await merkezOnde(page);
  });

  test('4704: açılış sayımında kaydedilen paleti basmaya gidince Okut penceresi kapanır', async ({ page, ac }) => {
    const oturum = { id: 943470, yer: 'Raf ORNA', durum: 'acik' };
    const cevapla = (yol: string, json: unknown) => page.route((u) => u.pathname === `/api/stok/${yol}`, (r) => r.fulfill({ json }));
    await cevapla('acilis-yerleri', { yerler: [{ tur: 'raf', id: 4, haritaRafi: true, kod: 'ORNA', ad: null, depoId: 1, depoKod: 'ORN-D', gozSayisi: 1, acikSayimId: null }] });
    await cevapla('acilis-sayimlari', { oturum, satirlar: [], baskiKipi: 'hemen' });
    await cevapla('acilis-sayimlari/943470', { oturum, satirlar: [], baskiKipi: 'hemen' });
    await cevapla('acilis-sayimlari/943470/konumlar', { sonuclar: [{ tur: 'konum', konumId: 5, kod: 'ORNA1', ad: null, satirSayisi: 0 }] });
    await cevapla('acilis-sayimlari/943470/satirlar', { oturum, satir: { id: 11, konumId: 5, konumKod: 'ORNA1', lotNo: 'LT-000011', paletNo: 1, durum: 'yazildi', basildi: false } });
    await cevapla('acilis-kartlari', { kartlar: [{ id: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'kg', tur: 'hammadde', onayBekliyor: false }] });
    await page.route((u) => u.pathname === '/api/stok/kod-coz', (r) => {
      const kod = new URL(r.request().url()).searchParams.get('kod');
      return r.fulfill({ json: kod === 'ORNA1' ? { tur: 'konum', konum: { id: 5, kod }, bakiyeler: [] }
        : kod === 'ORN-0001' ? { tur: 'malzeme', ozet: { id: 7, kod, ad: 'ORN mil', birim: 'kg' }, toplam: '0', bakiyeler: [], kesit: null } : { tur: 'bilinmiyor', kod: kod ?? '' } });
    });
    await ac('/');
    await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
    const panel = page.getByRole('dialog', { name: 'Okut' });
    await panel.getByRole('button', { name: /^Mod: / }).click();
    await panel.getByRole('radio', { name: /^Açılış say/ }).click();
    const okut = async (kod: string, sonra: RegExp) => {
      const alan = panel.getByRole('textbox', { name: /Kod/ }).first();
      await alan.fill(kod);
      await alan.press('Enter');
      await expect(panel.getByText(sonra).first()).toBeVisible();
    };
    await okut('ORNA', /sayımı başladı/);
    await okut('ORNA1', /Malzemeyi okutun/);
    await okut('ORN-0001', /ORN mil/);
    await panel.getByLabel('Miktar (kg)').fill('5');
    await panel.getByRole('button', { name: 'Kaydet ve bas' }).click();
    await panel.getByRole('button', { name: "Etiket Merkezi'nde bas" }).click();
    await merkezOnde(page);
  });
});
