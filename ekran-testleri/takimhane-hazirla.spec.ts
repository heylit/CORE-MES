import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { EmirTakimListesi, EmirTakimOzeti, EmirTakimOzetleriCevabi } from '../paylasilan/sozlesme/takimhane.ts';
import { ADRES, expect, tasmaOlc, test, YAZI_130 } from './ortak.ts';

// 4090-5 Hazırla: emrin takım listesi raftan hangi gözden toplanır, "Hazırlandı" işareti, sonra tezgâha tek tuşla gönderim.
// Örnek veride iki açık emir var; üç genişlik paralel koşar. Bu yüzden görünüm (üç genişlik) sahte emirle (ORN-, sunucuya yazmadan) sınanır;
// gerçek akış (liste yaz, Envanter'den Hazırla, işaret, gönderim) yalnız 1280'de, yerleşim testinin kartıyla (SF-ORN-00007) ve emir 2'de koşar.
test.use({ hesap: 'ornek.yonetici' });
const SAHTE = 9001;
const satir = (s: Partial<EmirTakimListesi['satirlar'][number]>): EmirTakimListesi['satirlar'][number] => ({
  cep: 'T1', kod: 'SF-ORN-00001', ad: 'ORN Karbür parmak freze Ø10 uzun boy', adet: 2, durum: 'rafta', eksik: 0, gozler: [], baskaYerde: [], ...s,
});
const sahteListe = (hazirlik: EmirTakimListesi['hazirlik']): EmirTakimListesi => ({
  emirNo: 'ORN-UE-118', parca: 'ORN Flanş gövdesi', istasyon: 'ORN-CNC-02 Dik işleme', hazir: true, hazirlik,
  satirlar: [
    satir({ adet: 4, gozler: [{ kod: 'ORN-TH-A1-03', adet: 1 }, { kod: 'ORN-TH-A1-04', adet: 1 }, { kod: 'ORN-TH-A2-11', adet: 1 }, { kod: 'ORN-TH-A2-12', adet: 1 }] }),
    satir({ cep: 'T2', kod: 'SF-ORN-00003', ad: 'ORN Matkap Ø6,8', adet: 1, gozler: [{ kod: 'ORN-TH-B2-01', adet: 1 }] }),
    satir({ cep: 'T3', kod: 'SF-ORN-00005', ad: 'ORN Pah kırıcı 90°', adet: 1, durum: 'tezgahta' }),
  ],
});
// Gönderimden sonra raftan alınacak satır kalmaz: verilen takım yoldadır.
const gonderilmisListe = (hazirlik: EmirTakimListesi['hazirlik']): EmirTakimListesi => {
  const l = sahteListe(hazirlik);
  return { ...l, satirlar: l.satirlar.map((s) => (s.durum === 'rafta' ? { ...s, durum: 'yolda', gozler: [] } : s)) };
};
const eksikListe = (): EmirTakimListesi => {
  const l = sahteListe(null);
  return { ...l, hazir: false, satirlar: l.satirlar.map((s) => (s.cep === 'T3' ? { ...s, durum: 'eksik', eksik: 1, baskaYerde: [{ yer: 'ORN-CNC-05 Yatay işleme', adet: 1 }] } : s)) };
};

const sahteOzet = (o: Partial<EmirTakimOzeti>): EmirTakimOzeti => ({
  id: SAHTE, emirNo: 'ORN-UE-118', parca: 'ORN Flanş gövdesi', istasyon: 'ORN-CNC-02 Dik işleme', baslangic: '2026-11-24T06:00:00.000Z', durum: 'toplanacak', takim: 3, eksikCepler: [], ...o,
});
async function sahteEmir(page: Page, liste: () => EmirTakimListesi, ozetler: readonly EmirTakimOzeti[] = [sahteOzet({})]): Promise<void> {
  await page.route('**/api/takimhane/emirler', async (r) => {
    const c = await r.fetch();
    const g = await c.json() as EmirTakimOzetleriCevabi;
    await r.fulfill({ response: c, json: { emirler: [...ozetler, ...g.emirler] } });
  });
  await page.route(`**/api/takimhane/emirler/${String(SAHTE)}/takimlar`, (r) => r.fulfill({ json: liste() }));
  await page.route(`**/api/takimhane/emirler/${String(SAHTE)}/aparat`, (r) => r.fulfill({ json: { emirNo: 'ORN-UE-118', parca: 'ORN Flanş gövdesi', hazir: true, satirlar: [], olcuAletleri: [] } }));
}

test('Hazırla görünümü: toplama gözü, Hazırlandı, tezgâha gönder ve gönderildi; dokunma boyu, taşma yok', async ({ page, ac }) => {
  const genislik = page.viewportSize()?.width ?? 0;
  const klasor = process.env['TMIV2_EKRAN_GORUNTU_KLASORU'];
  const resim = async (ad: string): Promise<void> => {
    await expect(page.getByRole('combobox', { name: 'Üretim emri' })).toBeVisible();
    if (klasor) await page.screenshot({ path: `${klasor}/${ad}-${String(genislik)}.png`, fullPage: true });
  };
  let hazirlik: EmirTakimListesi['hazirlik'] = null;
  let ver = sahteListe;
  await sahteEmir(page, () => ver(hazirlik));
  const bolum = page.getByRole('region', { name: 'ORN-UE-118 takım listesi' });
  const tasmaYok = async (goz = 5): Promise<void> => {
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await kirilmaz(goz);
    if (genislik < 768) {
      await page.addStyleTag({ content: YAZI_130 });
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await kirilmaz(goz);
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    }
  };
  // Göz kodu ortasından kırılmaz; hazırlık satırında simge metnin yanında kalır (dar ekranda %130 yazıda da).
  const kirilmaz = async (goz: number): Promise<void> => {
    const bolunen = await bolum.evaluate((b) => [...b.querySelectorAll<HTMLElement>('.tc-tkm-goz-parca')]
      .filter((x) => x.offsetParent !== null && x.getClientRects().length > 1).map((x) => x.textContent));
    expect(bolunen).toEqual([]);
    // Sahte listede beş göz var: her biri ayrı, bölünmez parça olarak görünür.
    expect(await bolum.evaluate((b) => [...b.querySelectorAll<HTMLElement>('.tc-tkm-goz-parca')].filter((x) => x.offsetParent !== null).length)).toBe(goz);
    const ayrik = await bolum.evaluate((b) => [...b.querySelectorAll<HTMLElement>('.tc-tkm-hazirlik li')].filter((li) => {
      const s = li.querySelector('svg'); const m = li.querySelector('.tc-tkm-hazirlik-metin');
      return s !== null && m !== null && s.getBoundingClientRect().bottom <= m.getBoundingClientRect().top + 1;
    }).length);
    expect(ayrik).toBe(0);
  };
  const dokunma = async (ad: string | RegExp): Promise<void> => {
    if (genislik < 1280) expect((await bolum.getByRole('button', { name: ad }).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  };

  await ac(`/takimhane/emirler?emir=${String(SAHTE)}`);
  await expect(bolum).toBeVisible();
  await expect(bolum.getByText(/ORN-TH-A1-03 × 1, ORN-TH-A1-04 × 1, ORN-TH-A2-11 × 1/).filter({ visible: true }).first()).toBeVisible();
  await expect(bolum.getByRole('button', { name: 'Hazırlandı' })).toBeVisible();
  await dokunma('Hazırlandı');
  await tasmaYok();
  await resim('24-hazirla');

  hazirlik = { hazirlayan: 'Örnek Depo', hazirlandi: '2026-11-24T07:40:00.000Z', teslimEden: null, teslimEdildi: null, surum: 1 };
  await page.reload();
  await expect(bolum.getByRole('list', { name: 'Hazırlık' }).getByText(/Hazırlayan Örnek Depo/)).toBeVisible();
  await expect(bolum.getByRole('button', { name: 'Hazırlandı' })).toHaveCount(0);
  const gonder = 'ORN-CNC-02 Dik işleme tezgâhına gönder';
  await expect(bolum.getByRole('button', { name: gonder })).toBeVisible();
  await dokunma(gonder);
  await tasmaYok();
  await resim('25-hazirla-gonder');

  hazirlik = { ...hazirlik, teslimEden: 'Örnek Depo', teslimEdildi: '2026-11-24T08:00:00.000Z', surum: 2 };
  ver = gonderilmisListe;
  await page.reload();
  await expect(bolum.getByText('Tezgâha gönderildi')).toBeVisible();
  await expect(bolum.getByRole('list', { name: 'Hazırlık' }).getByText(/Gönderen Örnek Depo/)).toBeVisible();
  await expect(bolum.getByRole('button', { name: gonder })).toHaveCount(0);
  await expect(bolum.getByText('Yolda', { exact: true }).filter({ visible: true })).toHaveCount(2);
  await tasmaYok(0);
  await resim('26-hazirla-gonderildi');

  // Başka tezgâhta duran takım bu emre eksiktir; yeri satırda yazar, hazırlama düğmesi çıkmaz.
  hazirlik = null;
  ver = eksikListe;
  await page.reload();
  await expect(bolum.getByText('Başka yerde: ORN-CNC-05 Yatay işleme: 1').filter({ visible: true })).toBeVisible();
  await expect(bolum.getByRole('button', { name: 'Hazırlandı' })).toHaveCount(0);
  await tasmaYok();
  await resim('27-hazirla-eksik');

  // Envanter satırındaki eylem düğmeleri (Hazırla, Teslim et, Açılış) 1280 altında dokunma boyunda.
  if (genislik < 1280) {
    await ac('/takimhane');
    const dugmeler = page.getByRole('main').locator('.tc-tkm-satir-eylem button').filter({ visible: true });
    await expect(dugmeler.first()).toBeVisible();
    const kisa = await dugmeler.evaluateAll((l) => l.filter((d) => d.getBoundingClientRect().height < 44).length);
    expect(kisa).toBe(0);
  }
});

// 4968: bütün açık emirler takım durumuyla listelenir; süzgeç, emri açma ve listeye dönüş. Emirler okunamazsa nedeni görünür.
test('Emir listesi: eksik emir ve cepleri açmadan görünür; süzülür, açılır, geri dönülür; hata söylenir', async ({ page, ac }) => {
  await sahteEmir(page, () => sahteListe(null), [
    sahteOzet({ id: 9002, emirNo: 'ORN-UE-119', durum: 'eksik', takim: 8, eksikCepler: ['T4', 'T11'] }), sahteOzet({}),
    sahteOzet({ id: 9003, emirNo: 'ORN-UE-120', durum: 'yolda' }), sahteOzet({ id: 9004, emirNo: 'ORN-UE-121', durum: 'tezgahta' }),
    sahteOzet({ id: 9005, emirNo: 'ORN-UE-122', durum: 'liste-yok', takim: 0, baslangic: null }),
  ]);
  const gorunen = (metin: string) => page.getByRole('main').getByText(metin, { exact: true }).filter({ visible: true });
  await ac('/takimhane/emirler');
  await expect(gorunen('T4, T11')).toBeVisible();
  await expect(gorunen('Planda yok').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const klasor = process.env['TMIV2_EKRAN_GORUNTU_KLASORU'];
  if (klasor) await page.screenshot({ path: `${klasor}/28-emir-listesi-${String(page.viewportSize()?.width ?? 0)}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Takımı eksik 1' }).click();
  await expect(gorunen('ORN-UE-118')).toHaveCount(0);
  await expect(gorunen('ORN-UE-119')).toBeVisible();
  await page.getByRole('button', { name: /^Hazırlanacak \d+$/ }).click();
  // Dar ekranda satırın tamamı basılır.
  const rozet = (await gorunen('Hazırlanacak').first().boundingBox())!;
  await page.mouse.click(rozet.x + rozet.width / 2, rozet.y + rozet.height / 2);
  await expect(page).toHaveURL(new RegExp(`emir=${String(SAHTE)}$`));
  await expect(page.getByRole('region', { name: 'ORN-UE-118 takım listesi' })).toBeVisible();
  await page.getByRole('button', { name: 'Bütün emirler' }).click();
  await expect(gorunen('ORN-UE-118')).toBeVisible();
  await expect(gorunen('ORN-UE-119')).toHaveCount(0);

  await page.unroute('**/api/takimhane/emirler');
  await page.route('**/api/takimhane/emirler', (r) => r.fulfill({ status: 403, json: { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' } }));
  await page.reload();
  await expect(page.getByText('Bu işlem için yetkiniz yok.')).toBeVisible();
});

// Gerçek akış: Envanter satırında Hazırla emrin listesine götürür; işaret ve gönderim sunucuya yazılır, gönderim emre bağlı çıkış açar.
test('Envanter\'den Hazırla, Hazırlandı ve tezgâha gönderim gerçek emirde', async ({ page, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) !== 1280, 'Örnek veride tek emir; akış bir genişlikte koşar');
  test.setTimeout(90_000);
  const KOD = 'SF-ORN-00007';
  const EMIR = 2;
  const c0 = await page.request.get(`${ADRES}/api/cnc-kurulum/takimlar/stok-kartlari?metin=${KOD}`);
  const kart = (await c0.json() as { kartlar: { malzemeId: number; kod: string }[] }).kartlar.find((k) => k.kod === KOD);
  if (kart === undefined) throw new Error(`örnek veride ${KOD} yok`);
  const b = await page.request.post(`${ADRES}/api/cnc-kurulum/takimlar/stok-karti`, { data: { kimlik: 'em6', malzemeId: kart.malzemeId } });
  expect(b.status(), await b.text()).toBe(200);
  const takim = async () => (await (await page.request.get(`${ADRES}/api/takimhane/takimlar`)).json() as { takimlar: { kartKimlik: number; kod: string; ad: string; gozler: { adet: number }[] }[] })
    .takimlar.find((t) => t.kod === KOD)!;
  const t = await takim();
  if (t.gozler.reduce((a, g) => a + g.adet, 0) < 2) {
    const g = await page.request.get(`${ADRES}/api/takimhane/raf-gozleri?kart=${String(t.kartKimlik)}`);
    const goz = (await g.json() as { gozler: { konumKimligi: number; dolu: boolean }[] }).gozler.find((x) => !x.dolu);
    if (goz === undefined) throw new Error('boş raf gözü yok');
    // Yerleşim testi aynı karta aynı anda açılış yazabilir; ikincisi 409 alır, stok yine yazılmıştır.
    const a = await page.request.post(`${ADRES}/api/takimhane/giris`, {
      headers: { 'istek-kimligi': randomUUID() }, data: { kartKimlik: t.kartKimlik, konumKimligi: goz.konumKimligi, adet: 20, istekKimligi: randomUUID() },
    });
    expect([200, 409], await a.text()).toContain(a.status());
  }
  // Aynı veriyle yeniden koşuda önceki gönderim hâlâ yoldadır: raftan toplanacak bir takım kalana kadar adet artırılır.
  const listeYaz = async (adet: number): Promise<EmirTakimListesi> => {
    const y = await page.request.post(`${ADRES}/api/takimhane/emirler/${String(EMIR)}/takimlar`, { headers: { 'istek-kimligi': randomUUID() }, data: { satirlar: [{ cep: 'T1', kartKimlik: t.kartKimlik, adet }] } });
    expect(y.status(), await y.text()).toBe(200);
    return await y.json() as EmirTakimListesi;
  };
  let yazilan = await listeYaz(1);
  for (let adet = 2; yazilan.satirlar[0]?.gozler.length === 0 && adet <= 5; adet += 1) yazilan = await listeYaz(adet);
  const emirNo = yazilan.emirNo;

  await ac('/takimhane');
  // Kütüphane adı kart adından farklı olabilir: satır kodla bulunur.
  const satirlar = page.getByRole('main').getByRole('row').filter({ hasText: KOD });
  await satirlar.first().getByRole('button', { name: 'Hazırla' }).click();
  await expect(page).toHaveURL(new RegExp(`/takimhane/emirler\\?emir=${String(EMIR)}$`));
  const bolum = page.getByRole('region', { name: `${emirNo} takım listesi` });
  await bolum.getByRole('button', { name: 'Hazırlandı' }).click();
  await expect(bolum.getByRole('list', { name: 'Hazırlık' }).getByText(/Hazırlayan/)).toBeVisible();
  await bolum.getByRole('button', { name: /tezgâhına gönder$/ }).click();
  await expect(bolum.getByText('Tezgâha gönderildi')).toBeVisible();
  const l = await (await page.request.get(`${ADRES}/api/takimhane/emirler/${String(EMIR)}/takimlar`)).json() as EmirTakimListesi;
  expect(l.hazirlik?.teslimEdildi).not.toBeNull();
  // Gönderilen emrin kartı artık Hazırla göstermez.
  const h = await (await page.request.get(`${ADRES}/api/takimhane/hazirlanacaklar`)).json() as { emirler: { id: number }[] };
  expect(h.emirler.some((e) => e.id === EMIR)).toBe(false);
});

// Takımhane çıkış-iade yetkisi olmayan hesap hazırlayamaz, gönderemez, hazırlanacakları okuyamaz.
test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('operatör Hazırla uçlarına giremez', async ({ page }) => {
    const h = await page.request.post(`${ADRES}/api/takimhane/emirler/2/hazirla`, { headers: { 'istek-kimligi': randomUUID() }, data: {} });
    expect(h.status()).toBe(403);
    const g = await page.request.post(`${ADRES}/api/takimhane/emirler/2/tezgaha-gonder`, { headers: { 'istek-kimligi': randomUUID() }, data: { surum: 1, istekKimligi: randomUUID() } });
    expect(g.status()).toBe(403);
    expect((await page.request.get(`${ADRES}/api/takimhane/hazirlanacaklar`)).status()).toBe(403);
  });
});
