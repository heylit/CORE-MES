import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Talimat Stüdyosu (3846, 3860): resim, teknik resim (PDF çizimi) ve video düzenleyicisi gerçek tarayıcıda (tuval, pdf.js, MediaRecorder, video öğesi) sınanır.
// Örnek veride yayında talimat yoktur: stüdyonun okuduğu talimat, sahne ve model uçları bu testte uydurma (ORN-) cevaplarla
// karşılanır, taslak kaydı yakalanır ve sunucuya yazılmaz. Dosya yüklemesi (medya) gerçek uçlara gider.

const kisi = { id: 1, ad: 'ORN Yazar' };
const adim = (sira: number, baslik: string) => ({ sira, baslik, metin: null, kontrol: { tur: 'onay' }, zorunlu: true, medya: [], asama: 'uretim', hedefSureDk: null });
const TALIMAT = {
  surumler: [{ surum: 1, metin: '', yazan: kisi, yazma: '2026-11-29T08:00:00.000Z', adimli: true, adimlar: [adim(1, 'ORN pimi tak'), adim(2, 'ORN kapağı vidala')], koken: null }],
  taslak: null,
};

interface Kayit { adimlar: { medya: { ozet: string; ad: string }[] }[] }

async function uydurmaUclar(page: Page): Promise<Kayit[]> {
  const kayitlar: Kayit[] = [];
  const json = (r: Route, govde: unknown) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(govde) });
  await page.route(/\/api\/rota\/urunler\/\d+\/talimatlar\/\d+(\?.*)?$/, (r) => (r.request().method() === 'GET' ? json(r, TALIMAT) : r.fallback()));
  await page.route(/\/api\/rota\/urunler\/\d+\/talimatlar\/\d+\/sahneler(\?.*)?$/, (r) => json(r, { sahneler: [] }));
  await page.route(/\/api\/geometri\/modeller\?/, (r) => json(r, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 100 }));
  await page.route(/\/api\/rota\/urunler\/\d+\/talimat-taslak-kaydet$/, (r) => {
    const g = r.request().postDataJSON() as Kayit & Record<string, unknown>;
    kayitlar.push(g);
    return json(r, { ...TALIMAT, taslak: { surum: 1, tabanSurum: 1, yazan: kisi, yazma: '2026-11-29T09:00:00.000Z', adimlar: g.adimlar.map((a, i) => ({ ...a, sira: i + 1 })), koken: null } });
  });
  return kayitlar;
}

async function studyoyuAc(page: Page, ac: (yol: string) => Promise<void>) {
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  // Örnek veride ilk ürünün rotasında OP 10 vardır; hangi görünümde olursa olsun adım düğmesinin adı OP numarasıyla başlar.
  const kutu = sema.getByRole('button', { name: /^OP 10 / }).first();
  await expect(kutu).toBeVisible({ timeout: 15_000 });
  // Adıma tıklamak adımın panelini açar; talimat Belgeler sekmesindedir.
  await kutu.click();
  await sema.getByRole('tab', { name: /^Belgeler/ }).click();
  // 4210 A: stüdyo 3D Atölyesi > Talimat'ta açılır; Reçete ve Rota'da yalnız bağlantı vardır (adımın OP'si adresle gider).
  await sema.getByRole('link', { name: "3D Atölyesi'nde aç" }).click();
  await expect(page).toHaveURL(/\/geometri\/talimat\?urun=\d+&op=10/);
  const pencere = page.getByRole('dialog');
  await expect(pencere.getByRole('tablist', { name: 'Stüdyo bölümleri' })).toBeVisible({ timeout: 15_000 });
  return pencere;
}

// Teknik resim sekmesi (3860 dilim 2): ürünün yayındaki tek teknik resmi (uydurma iki sayfalı PDF) Belge Merkezi uçlarından okunur.
// PDF metin olarak bu dosyadadır (çizgi ve dikdörtgen); gerçek çizim depoya girmez.
const TEKNIK_PDF = (() => {
  const sayfa = (icerik: string) => `<</Length ${String(icerik.length)}>>stream\n${icerik}\nendstream`;
  const nesneler = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 400]/Contents 4 0 R>>',
    sayfa('2 w 50 50 500 300 re S 100 100 m 500 300 l S 0 0 1 rg 250 150 100 100 re f'),
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 400]/Contents 6 0 R>>',
    sayfa('1 0 0 rg 100 100 400 200 re f'),
  ];
  let govde = '%PDF-1.4\n';
  const yerler: number[] = [];
  nesneler.forEach((n, i) => { yerler.push(govde.length); govde += `${String(i + 1)} 0 obj${n}endobj\n`; });
  const xref = govde.length;
  govde += `xref\n0 ${String(nesneler.length + 1)}\n0000000000 65535 f \n${yerler.map((y) => `${String(y).padStart(10, '0')} 00000 n \n`).join('')}`;
  govde += `trailer<</Size ${String(nesneler.length + 1)}/Root 1 0 R>>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return Buffer.from(govde, 'latin1');
})();
const TEKNIK_BELGELER = {
  belgeler: [{
    id: 71, tur: 'teknik-resim', ad: 'ORN govde', resimNo: null,
    // Eskimiş revizyon listede öndedir: yalnız yayındaki seçilmelidir, sıra değil.
    revizyonlar: [
      { id: 701, durum: 'eskimis', dosyaTuru: 'pdf', revKodu: 'A', antetRev: null, harf: 'A', dosyaAdi: 'ORN-govde-A.pdf' },
      { id: 702, durum: 'yayinda', dosyaTuru: 'pdf', revKodu: 'B', antetRev: null, harf: 'B', dosyaAdi: 'ORN-govde-B.pdf' },
    ],
  }],
  oneriler: [], kucukResim: null,
};

async function teknikResimUclari(page: Page): Promise<string[]> {
  const okunan: string[] = [];
  await page.route(/\/api\/cizimler\/malzemeler\/\d+\/belgeler(\?.*)?$/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TEKNIK_BELGELER) }));
  await page.route(/\/api\/cizimler\/\d+\/revizyonlar\/\d+\/dosya(\?.*)?$/, (r) => {
    okunan.push(new URL(r.request().url()).pathname);
    return r.fulfill({ status: 200, contentType: 'application/pdf', body: TEKNIK_PDF });
  });
  return okunan;
}

// Uydurma resim ve video tarayıcıda üretilir: depoya dosya girmez.
async function resimUret(page: Page): Promise<Buffer> {
  const taban64 = await page.evaluate(() => {
    const t = document.createElement('canvas');
    t.width = 800; t.height = 500;
    const c = t.getContext('2d');
    if (!c) throw new Error('tuval yok');
    c.fillStyle = 'rgb(240, 240, 240)'; c.fillRect(0, 0, 800, 500);
    c.fillStyle = 'rgb(40, 90, 160)'; c.fillRect(200, 150, 400, 200);
    return t.toDataURL('image/png').split(',')[1] ?? '';
  });
  return Buffer.from(taban64, 'base64');
}

async function videoUret(page: Page, sn: number): Promise<Buffer> {
  const taban64 = await page.evaluate(async (sure) => {
    const t = document.createElement('canvas');
    t.width = 320; t.height = 180;
    const c = t.getContext('2d');
    if (!c) throw new Error('tuval yok');
    const kayit = new MediaRecorder(t.captureStream(30), { mimeType: 'video/mp4' });
    const parcalar: Blob[] = [];
    kayit.ondataavailable = (o) => { if (o.data.size > 0) parcalar.push(o.data); };
    const bitti = new Promise<void>((coz) => { kayit.onstop = () => { coz(); }; });
    const bas = performance.now();
    const ciz = () => {
      const g = (performance.now() - bas) / 1000;
      c.fillStyle = 'rgb(20, 20, 20)'; c.fillRect(0, 0, 320, 180);
      c.fillStyle = 'rgb(220, 120, 30)'; c.fillRect(20 + g * 60, 60, 60, 60);
      if (kayit.state === 'recording') requestAnimationFrame(ciz);
    };
    kayit.start();
    ciz();
    await new Promise((coz) => setTimeout(coz, sure * 1000));
    kayit.stop();
    await bitti;
    const b = new Uint8Array(await new Blob(parcalar).arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  }, sn);
  return Buffer.from(taban64, 'base64');
}

test.describe('Talimat Stüdyosu gerçek tarayıcıda (3860)', () => {
  test('Resim: yüklenen resme ok ve numara konur, kopya adıma eklenir ve taslakla kaydedilir; yatay taşma yok', async ({ page, ag, ac }) => {
    const kayitlar = await uydurmaUclar(page);
    const pencere = await studyoyuAc(page, ac);
    await pencere.getByRole('tab', { name: /^Resim/ }).click();
    await pencere.locator('label', { hasText: 'Dosya yükle' }).locator('input[type="file"]')
      .setInputFiles({ name: 'ORN-foto.png', mimeType: 'image/png', buffer: await resimUret(page) });
    const tuval = pencere.getByLabel(/^Düzenlenen resim: ORN-foto\.png/);
    await expect(tuval).toBeVisible();
    const k = await tuval.boundingBox();
    if (k === null) throw new Error('tuval kutusu yok');
    await pencere.getByRole('button', { name: 'Ok', exact: true }).click();
    await page.mouse.move(k.x + k.width * 0.2, k.y + k.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(k.x + k.width * 0.5, k.y + k.height * 0.5, { steps: 5 });
    await page.mouse.up();
    await pencere.getByRole('button', { name: 'Numara', exact: true }).click();
    await tuval.focus();
    await page.keyboard.press('Enter');
    await expect(tuval).toHaveAttribute('aria-label', /2 işaret/);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: /Kopyayı adıma ekle/ }).click();
    await expect(pencere.getByText(/Resim 1\. adıma eklendi \(1 \/ 5\)/)).toBeVisible({ timeout: 20_000 });
    await expect(pencere.getByLabel(/^Düzenlenen resim/)).toHaveCount(0);
    await pencere.getByRole('button', { name: 'Taslağı kaydet' }).click();
    await expect.poll(() => kayitlar.length).toBe(1);
    expect(kayitlar[0]?.adimlar[0]?.medya).toEqual([{ ozet: expect.stringMatching(/^[0-9a-f]{64}$/), ad: 'ORN-foto-duzenli.png' }]);
    expect(ag.hatalar).toEqual([]);
  });

  test('Teknik resim: yayındaki PDF açılır, ikinci sayfadan bölge seçilir, Resim sekmesinde işaretlenip kopya adıma eklenir; yatay taşma yok', async ({ page, ag, ac }) => {
    const kayitlar = await uydurmaUclar(page);
    const okunan = await teknikResimUclari(page);
    const pencere = await studyoyuAc(page, ac);
    // Telefonda sekmenin adı kısalır ("Teknik").
    await pencere.getByRole('tab', { name: /^Teknik/ }).click();
    // Yayında tek teknik resim vardır: sekme onu kendiliğinden açar; eskimiş revizyon (A) okunmaz.
    const sayfa = pencere.getByLabel(/^Teknik resim: ORN govde, rev B, sayfa 1\./);
    await expect(sayfa).toBeVisible({ timeout: 20_000 });
    expect(okunan).toEqual(['/api/cizimler/71/revizyonlar/702/dosya']);
    await pencere.getByLabel('Sayfa', { exact: true }).selectOption('2');
    const ikinci = pencere.getByLabel(/^Teknik resim: ORN govde, rev B, sayfa 2\. Bölge seçilmedi\./);
    await expect(ikinci).toBeVisible({ timeout: 15_000 });
    await expect(pencere.getByRole('button', { name: 'Bölgeyi Resim sekmesinde aç' })).toBeDisabled();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await ikinci.scrollIntoViewIfNeeded();
    const k = await ikinci.boundingBox();
    if (k === null) throw new Error('teknik resim kutusu yok');
    await page.mouse.move(k.x + k.width * 0.2, k.y + k.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(k.x + k.width * 0.7, k.y + k.height * 0.8, { steps: 6 });
    await page.mouse.up();
    await expect(pencere.getByText('Bölge seçildi. Resim sekmesinde açıp işaretleyin.')).toBeVisible();
    await expect(pencere.getByLabel(/^Teknik resim: .* Bölge seçildi\./)).toBeVisible();
    await pencere.getByRole('button', { name: 'Bölgeyi Resim sekmesinde aç' }).click();
    // Bölge Resim sekmesinde ayrı bir PNG olarak açılır; ad belge, revizyon ve sayfadan gelir.
    await expect(pencere.getByRole('tab', { name: /^Resim/ })).toHaveAttribute('aria-selected', 'true');
    const tuval = pencere.getByLabel(/^Düzenlenen resim: ORN-govde-revB-s2-bolge\.png/);
    await expect(tuval).toBeVisible({ timeout: 15_000 });
    // Açılan resim seçilen bölgedir: ortası 2. sayfanın kırmızısıdır (1. sayfada orası mavidir) ve en-boy oranı sayfanınki (1,5) değildir.
    const acilan = await tuval.evaluate((t: HTMLCanvasElement) => {
      const c = t.getContext('2d');
      const p = c?.getImageData(Math.floor(t.width / 2), Math.floor(t.height / 2), 1, 1).data;
      return { oran: t.width / t.height, r: p?.[0] ?? 0, g: p?.[1] ?? 0, b: p?.[2] ?? 0 };
    });
    expect(acilan.r, 'bölgenin ortası kırmızı (2. sayfa)').toBeGreaterThan(200);
    expect(acilan.b, 'bölgenin ortası mavi değil').toBeLessThan(80);
    expect(acilan.oran, 'bölge kesildi, sayfanın tamamı değil').toBeLessThan(1.4);
    await pencere.getByRole('button', { name: 'Numara', exact: true }).click();
    await tuval.focus();
    await page.keyboard.press('Enter');
    await expect(tuval).toHaveAttribute('aria-label', /1 işaret/);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: /Kopyayı adıma ekle/ }).click();
    await expect(pencere.getByText(/Resim 1\. adıma eklendi \(1 \/ 5\)/)).toBeVisible({ timeout: 20_000 });
    await pencere.getByRole('button', { name: 'Taslağı kaydet' }).click();
    await expect.poll(() => kayitlar.length).toBe(1);
    expect(kayitlar[0]?.adimlar[0]?.medya).toEqual([{ ozet: expect.stringMatching(/^[0-9a-f]{64}$/), ad: 'ORN-govde-revB-s2-bolge-duzenli.png' }]);
    // Teknik resim değişmez: Belge Merkezi'ne yazma gitmez, yalnız okunur.
    expect(ag.yazmalar.filter((y) => y.includes('/cizimler/'))).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test('Video: yüklenen video kesilir, zamanlı yazı konur, kopya gerçek zamanlı kaydedilip adıma eklenir; ses seçeneği tarayıcıya göre', async ({ page, ag, ac }, bilgi) => {
    const kayitlar = await uydurmaUclar(page);
    const pencere = await studyoyuAc(page, ac);
    await pencere.getByRole('tab', { name: /^Video/ }).click();
    // Telefonda video yalnız izlenir: kesme ve işaretleme denetimleri gizlidir.
    if (bilgi.project.name === 'g360') {
      await expect(pencere.getByText('Telefonda video izlenir. Kesme ve işaretleme tablette ya da bilgisayarda.')).toBeVisible();
      await expect(pencere.getByText('Video yükle')).toBeHidden();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(ag.hatalar).toEqual([]);
      return;
    }
    await pencere.locator('label', { hasText: 'Video yükle' }).locator('input[type="file"]')
      .setInputFiles({ name: 'ORN-montaj.mp4', mimeType: 'video/mp4', buffer: await videoUret(page, 4) });
    const zaman = pencere.getByRole('slider');
    await expect(zaman).toBeVisible({ timeout: 15_000 });
    // Bölüm 1-3 sn: kopya iki saniye kayıt sürer.
    await zaman.fill('1');
    await pencere.getByRole('button', { name: /Başlangıç burası/ }).click();
    await zaman.fill('3');
    await pencere.getByRole('button', { name: /Bitiş burası/ }).click();
    await expect(pencere.getByText(/bölüm 0:01 - 0:03 \(0:02\)/)).toBeVisible();
    await zaman.fill('1.5');
    await pencere.getByRole('button', { name: 'Yazı', exact: true }).click();
    await pencere.getByPlaceholder('Tam oturt').fill('ORN tam oturt');
    await pencere.getByLabel(/^İşaret alanı/).focus();
    await page.keyboard.press('Enter');
    await expect(pencere.getByRole('button', { name: /^Yazı · ORN tam oturt · 0:01/ })).toBeVisible();
    // Ses seçeneği yalnız H.264+AAC kaydeden tarayıcıda açılır; varsayılan işaretsizdir (3846 kart b).
    const aac = await page.evaluate(() => ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2'].some((t) => MediaRecorder.isTypeSupported(t)));
    const ses = pencere.getByRole('checkbox', { name: /Ses kopyaya girsin/ });
    await expect(ses).not.toBeChecked();
    if (aac) { await expect(ses).toBeEnabled(); await ses.check(); } else await expect(ses).toBeDisabled();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: /Kopyayı adıma ekle/ }).click();
    await expect(pencere.getByText(/Video 1\. adıma eklendi/)).toBeVisible({ timeout: 30_000 });
    await expect(zaman).toHaveCount(0);
    await pencere.getByRole('button', { name: 'Taslağı kaydet' }).click();
    await expect.poll(() => kayitlar.length).toBe(1);
    expect(kayitlar[0]?.adimlar[0]?.medya).toEqual([{ ozet: expect.stringMatching(/^[0-9a-f]{64}$/), ad: 'ORN-montaj-kesik.mp4' }]);
    expect(ag.hatalar).toEqual([]);
  });
});
