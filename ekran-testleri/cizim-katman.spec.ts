import { expect, tasmaOlc, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4184: Çizim Merkezi'nde kök revizyonun katmanları (yerleşim A). Planlama hesabı (çizimi okur, satın alma değildir); belge, dosya ve
// katman yanıtları yönlendirilir, veriler uydurmadır (ORN-). Katman yalnız yayına girmiş PDF revizyonunda görünür.
test.use({ hesap: 'ornek.planlama' });

function bosPdf(): Buffer {
  const nesneler = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] >>'];
  let govde = '%PDF-1.4\n';
  const konumlar: number[] = [];
  nesneler.forEach((n, i) => { konumlar.push(govde.length); govde += `${String(i + 1)} 0 obj\n${n}\nendobj\n`; });
  const xref = govde.length;
  govde += `xref\n0 4\n0000000000 65535 f \n${konumlar.map((k) => `${String(k).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return Buffer.from(govde, 'latin1');
}

const ZAMAN = '2026-12-03T09:00:00.000Z';
const revizyon = (durum: 'yayinda' | 'taslak') => ({
  id: 100, sira: 1, harf: 'A', durum, ozet: 'a'.repeat(64), dosyaAdi: 'orn-flans.pdf', dosyaTuru: 'pdf', boyut: 1800, not: null, yukleyenAd: 'ORN-Yükleyen',
  yuklendi: ZAMAN, yayinlayanAd: durum === 'yayinda' ? 'ORN-Yükleyen' : null, yayinlandi: durum === 'yayinda' ? ZAMAN : null, onizlemeKareSayisi: 0, antetRev: 'C', revKodu: 'C',
});
const belge = (durum: 'yayinda' | 'taslak') => ({
  id: 10, ad: 'ORN-FLANŞ-120', tur: 'teknik-resim', aciklama: null, resimNo: 'ORN-PRC-0042', aktif: true, olusturanAd: 'ORN-Yükleyen', olusturuldu: ZAMAN, guncellendi: ZAMAN,
  surum: 2, revizyonlar: [revizyon(durum)], baglar: [], kaynak: null, turevler: [],
});
const katman = (id: number, ad: string, bolum: string, tur: string, ogeler: unknown[]) => ({
  id, revizyonId: 100, ad, bolum, tur, ogeler, acan: { id: 1, ad: 'ORN-Kişi' }, acildi: ZAMAN, guncellendi: null, surum: 1, duzenler: false,
});
const KATMANLAR = {
  katmanlar: [
    katman(1, 'Ölçü balonları', 'kalite', 'isaret', [{ sayfa: 1, oge: { tur: 'raptiye', x: 100, y: 100, renk: 'done' } }]),
    katman(2, 'Dış üretim örtüsü', 'satin-alma', 'ortu', [{ sayfa: 1, oge: { tur: 'ortu', x: 600, y: 490, g: 200, y2: 30 } }]),
  ],
  // 4184-3: Kalite Merkezi balonları (stüdyo pikselinde) ve toplantı işaretleri salt okunur katman.
  kaynakli: [
    { anahtar: 'kalite-7', kaynak: 'kalite-merkezi', ad: 'Kontrol planı balonları', alt: '2 balon', ogeler: [],
      balonlar: [{ sayfa: 1, no: 1, x: 900, y: 700, kritik: false }, { sayfa: 1, no: 2, x: 2400, y: 1400, kritik: true }] },
    { anahtar: 'toplanti-3', kaynak: 'toplanti', ad: 'ORN-Haftalık üretim', alt: '1 işaret', balonlar: [],
      ogeler: [{ sayfa: 1, oge: { tur: 'daire', x: 300, y: 250, g: 120, y2: 80, renk: 'stop' } }] },
  ],
  izinler: { acar: [], disaVerir: false },
};

// Kalite balonu işaret tuvalinde çizilir mi, ekranda kaç CSS pikseli genişliktedir: balon 1 stüdyo (900, 700) -> PDF noktası
// (900/ölçek, 700/ölçek), ölçek min(8, 4200/842). Balonun merkezinden geçen satırda dolu piksel dizisi ölçülür (orada başka işaret yok).
async function balonEni(page: Page): Promise<number> {
  return page.locator('canvas.tc-cz-pdf-katman').nth(1).evaluate((t: HTMLCanvasElement) => {
    const olcek = Math.min(8, 4200 / 842), px = t.width / 842, css = t.width / t.getBoundingClientRect().width;
    const x = Math.round((900 / olcek) * px), y = Math.round((700 / olcek) * px), yari = Math.round(40 * css);
    const d = t.getContext('2d')?.getImageData(x - yari, y, 2 * yari + 1, 1).data ?? new Uint8ClampedArray();
    const dolu = (k: number): boolean => (d[k * 4 + 3] ?? 0) > 0;
    if (!dolu(yari)) return 0;
    let sol = yari, sag = yari;
    while (sol > 0 && dolu(sol - 1)) sol -= 1;
    while (sag < 2 * yari && dolu(sag + 1)) sag += 1;
    return (sag - sol + 1) / css;
  });
}

async function yonlendir(page: Page, durum: 'yayinda' | 'taslak') {
  const katmanIstekleri: string[] = [];
  await page.route('**/api/cizimler/10**', (r) => {
    const yol = new URL(r.request().url()).pathname.replace('/api', '');
    if (yol === '/cizimler/10') return r.fulfill({ json: belge(durum) });
    if (yol === '/cizimler/10/revizyonlar/100/dosya') return r.fulfill({ body: bosPdf(), contentType: 'application/pdf' });
    if (yol === '/cizimler/10/revizyonlar/100/katmanlar') { katmanIstekleri.push(yol); return r.fulfill({ json: KATMANLAR }); }
    return r.fulfill({ status: 404, json: { kod: 'BULUNAMADI', mesaj: 'ORN yok' } });
  });
  return katmanIstekleri;
}

test('katmanlar açılır kapanır; yalnız kök ve yalnız bu; taşma yok', async ({ page }) => {
  await yonlendir(page, 'yayinda');
  await page.goto('/cizimler/belge/10');
  const panel = page.getByRole('region', { name: 'Katmanlar' });
  await expect(panel.getByText('Kök · Revizyon C')).toBeVisible();
  const balon = panel.getByRole('button', { name: /^Kalite · Ölçü balonları (gizle|göster)$/ });
  const ortu = panel.getByRole('button', { name: /^Satın alma · Dış üretim örtüsü (gizle|göster)$/ });
  await expect(balon).toHaveAttribute('aria-pressed', 'true');
  await expect(ortu).toHaveAttribute('aria-pressed', 'true');
  await balon.click();
  await expect(balon).toHaveAttribute('aria-pressed', 'false');
  await expect(ortu).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('button', { name: 'Seçtiklerim' })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: 'Yalnız kök' }).click();
  await expect(ortu).toHaveAttribute('aria-pressed', 'false');
  await panel.getByRole('button', { name: 'Yalnız Kalite · Ölçü balonları' }).click();
  await expect(balon).toHaveAttribute('aria-pressed', 'true');
  await expect(ortu).toHaveAttribute('aria-pressed', 'false');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
});

test('kalite balonları ve toplantı işaretleri salt okunur katmandır; açılır kapanır', async ({ page }) => {
  await yonlendir(page, 'yayinda');
  await page.goto('/cizimler/belge/10');
  const panel = page.getByRole('region', { name: 'Katmanlar' });
  await expect(panel.getByText('Kalite Merkezi ekranında düzenlenir')).toBeVisible();
  await expect(panel.getByText('Toplantı ekranında düzenlenir')).toBeVisible();
  const balon = panel.getByRole('button', { name: /^Kalite · Kontrol planı balonları (gizle|göster)$/ });
  const toplanti = panel.getByRole('button', { name: /^Toplantı · ORN-Haftalık üretim (gizle|göster)$/ });
  await expect(balon).toHaveAttribute('aria-pressed', 'true');
  // 4184-3b: balon her genişlikte ekranda okunur ölçüdedir (çapı en az 22 CSS pikseli; telefonda sayfa ~0,3 kat gösterilir).
  await expect.poll(() => balonEni(page), { message: 'kalite balonu PDF üstünde okunur ölçüde çizilir', timeout: 10_000 }).toBeGreaterThanOrEqual(21);
  await panel.getByRole('button', { name: 'Yalnız Toplantı · ORN-Haftalık üretim' }).click();
  await expect(toplanti).toHaveAttribute('aria-pressed', 'true');
  await expect(balon).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => balonEni(page), { message: 'gizlenen kalite katmanının balonu çizilmez' }).toBe(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
});

// 4184-3b: telefonda piksel oranı 2-3'tür; tuval pikseli CSS pikselinden büyükken de balonun ekrandaki ölçüsü alt sınırda kalır.
test.describe('yoğun ekran', () => {
  test.use({ deviceScaleFactor: 2 });
  test('kalite balonu piksel oranı 2 iken de okunur ölçüde çizilir', async ({ page }) => {
    await yonlendir(page, 'yayinda');
    await page.goto('/cizimler/belge/10');
    await expect(page.getByRole('region', { name: 'Katmanlar' }).getByText('Kalite Merkezi ekranında düzenlenir')).toBeVisible();
    await expect.poll(() => balonEni(page), { message: 'kalite balonu okunur ölçüde', timeout: 10_000 }).toBeGreaterThanOrEqual(21);
  });
});

test('taslak revizyonda katman paneli yoktur ve katman istenmez', async ({ page }) => {
  const istekler = await yonlendir(page, 'taslak');
  await page.goto('/cizimler/belge/10');
  await expect(page.getByRole('heading', { name: 'ORN-FLANŞ-120' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Katmanlar' })).toHaveCount(0);
  expect(istekler).toEqual([]);
});
