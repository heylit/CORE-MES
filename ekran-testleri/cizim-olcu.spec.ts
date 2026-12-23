import { PerspectiveCamera, Vector3 } from 'three';
import type { Page } from '@playwright/test';
import { montajStep, ozellikliParcaStep } from '../sunucu/moduller/geometri/test-ortak.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4855: Çizim Merkezi'nde STEP modelin üstünde ölçü alma. Belge ve dosya yanıtı yönlendirilir (ORN-); model sentetik parçadır (60x30x20,
// ölçüleri test-ortak.ts'te) ve gerçek okuyucuyla açılır. Tık yeri, görüntüleyicinin açılış kamerasından hesaplanır.
test.use({ hesap: 'ornek.planlama' });

const ZAMAN = '2026-12-23T09:00:00.000Z';
const belge = (dosyaTuru: 'step' | 'stl') => ({
  id: 10, ad: 'ORN-GÖVDE-60', tur: '3b-model', aciklama: null, resimNo: 'ORN-PRC-0060', aktif: true, olusturanAd: 'ORN-Yükleyen', olusturuldu: ZAMAN, guncellendi: ZAMAN,
  surum: 2, baglar: [], kaynak: null, turevler: [],
  revizyonlar: [{
    id: 100, sira: 1, harf: 'A', durum: 'yayinda', ozet: 'a'.repeat(64), dosyaAdi: `orn-govde.${dosyaTuru}`, dosyaTuru, boyut: 1800, not: null, yukleyenAd: 'ORN-Yükleyen',
    yuklendi: ZAMAN, yayinlayanAd: 'ORN-Yükleyen', yayinlandi: ZAMAN, onizlemeKareSayisi: 0, antetRev: 'A', revKodu: 'A',
  }],
});
const STL = 'solid orn\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid orn\n';
let step = '';
test.beforeAll(async () => { step = await ozellikliParcaStep(); });

async function ac(page: Page, tur: 'step' | 'stl' = 'step', icerik = tur === 'step' ? step : STL) {
  await page.route('**/api/cizimler/10**', (r) => {
    const yol = new URL(r.request().url()).pathname.replace('/api', '');
    if (yol === '/cizimler/10') return r.fulfill({ json: belge(tur) });
    if (yol === '/cizimler/10/revizyonlar/100/dosya') return r.fulfill({ body: icerik, contentType: 'application/octet-stream' });
    return r.fulfill({ status: 404, json: { kod: 'BULUNAMADI', mesaj: 'ORN yok' } });
  });
  await page.goto('/cizimler/belge/10');
  await expect(page.getByText('Kutu ölçüsü:')).toBeVisible({ timeout: 30_000 });
}

// CAD noktasının sahnedeki yeri (Model3B cercevele ile aynı kamera).
async function ekranYeri(page: Page, p: readonly [number, number, number], [bx, by, bz]: readonly [number, number, number] = [60, 30, 20]) {
  const sahne = page.getByRole('img', { name: 'Üç boyutlu model' });
  await sahne.scrollIntoViewIfNeeded();
  const k = (await sahne.boundingBox())!;
  const kamera = new PerspectiveCamera(35, k.width / k.height, 0.1, 10000);
  const merkez = new Vector3(bx / 2, bz / 2, -by / 2), r = new Vector3(bx, bz, by).length() / 2;
  const dikey = (35 * Math.PI) / 360, yatay = Math.atan(Math.tan(dikey) * kamera.aspect);
  kamera.position.copy(merkez).add(new Vector3(1.4, 1, 1.8).normalize().multiplyScalar((r / Math.sin(Math.min(dikey, yatay))) * 1.15));
  kamera.lookAt(merkez);
  kamera.updateMatrixWorld();
  const v = new Vector3(p[0], p[2], -p[1]).project(kamera);
  return { x: k.x + ((v.x + 1) / 2) * k.width, y: k.y + ((1 - v.y) / 2) * k.height };
}
async function tikla(page: Page, p: readonly [number, number, number], kutu?: readonly [number, number, number]) {
  const e = await ekranYeri(page, p, kutu);
  await page.mouse.click(e.x, e.y);
}

test('tek yer kendi ölçüsünü, ikinci yer aradaki ölçüyü verir; üçüncü yer yeniden başlar', async ({ page }) => {
  await ac(page);
  const kutu = page.locator('.tc-cz-olcu');
  await expect(kutu).toHaveCount(0);
  await page.getByRole('button', { name: 'Ölç' }).click();
  await expect(kutu).toContainText('Yüzey, kenar ya da köşe seçin.');

  // Ø11 kademenin ağzı, sonra Ø6 kör deliğin ağzı: merkezler (52, 8) ve (40, 24), aralarında 20 mm.
  await tikla(page, [57.5, 8, 20]);
  await expect(kutu).toContainText('Yuvarlak kenar');
  await expect(kutu).toContainText('Ø11,00 mm');
  await expect(page.locator('.tc-cz-olcu-etiket')).toHaveText('Ø11,00 mm');
  await tikla(page, [43, 24, 20]);
  await expect(kutu).toContainText('Merkezden merkeze');
  await expect(kutu.locator('.tc-cz-olcu-ana')).toContainText('20,00 mm');
  await expect(page.locator('.tc-cz-olcu-etiket')).toHaveText('20,00 mm');
  expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
  // Etiket ikinci seçimin halkasını örtmez: Ø6 ağzın en uzak noktası etiketin altındadır.
  const etiket = (await page.locator('.tc-cz-olcu-etiket').boundingBox())!;
  expect(etiket.y + etiket.height).toBeLessThan((await ekranYeri(page, [40, 27, 20])).y);

  // Üçüncü yer: ön yan yüz (y = 0); yeni ölçü başlar.
  await tikla(page, [25, 0, 12]);
  await expect(kutu).toContainText('Düz yüzey');
  await expect(kutu).not.toContainText('Merkezden merkeze');
  // Dört yan yüz birbirine diktir: uzaklık değil açı.
  await tikla(page, [60, 4, 4]);
  await expect(kutu.locator('.tc-cz-olcu-ana')).toContainText('90°');
  await page.getByRole('button', { name: 'Temizle' }).click();
  await expect(kutu).toContainText('Yüzey, kenar ya da köşe seçin.');

  // Köşe yakalanır: (60, 0, 20) ile (60, 0, 0) arası.
  await tikla(page, [60, 0, 20]);
  await expect(kutu).toContainText('Köşe');
  await tikla(page, [60, 0, 0]);
  await expect(kutu.locator('.tc-cz-olcu-ana')).toContainText('20,00 mm');
});

test('modeli çevirmek seçim yapmaz; kip kapanınca kutu gider', async ({ page }) => {
  await ac(page);
  const olc = page.getByRole('button', { name: 'Ölç' });
  await olc.click();
  await expect(olc).toHaveAttribute('aria-pressed', 'true');
  const k = (await page.getByRole('img', { name: 'Üç boyutlu model' }).boundingBox())!;
  await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
  await page.mouse.down();
  await page.mouse.move(k.x + k.width / 2 + 60, k.y + k.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.tc-cz-olcu')).toContainText('Yüzey, kenar ya da köşe seçin.');
  // Boşluğa tık (sahnenin sol üst köşesi) seçim yapmaz; köşe yapışkan sekmelerin altında kalabildiğinden tık sahne üzerinden verilir.
  await page.getByRole('img', { name: 'Üç boyutlu model' }).click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.tc-cz-olcu')).toContainText('Yüzey, kenar ya da köşe seçin.');
  await olc.click();
  await expect(page.locator('.tc-cz-olcu')).toHaveCount(0);
});

test('montajda iki ayrı parçanın köşeleri arası ölçülür', async ({ page }) => {
  await ac(page, 'step', montajStep());
  await page.getByRole('button', { name: 'Ölç' }).click();
  // Tabanın köşesi (100, 0, 10) ile üstündeki tutucunun köşesi (60, 0, 30).
  await tikla(page, [100, 0, 10], [100, 60, 60]);
  await expect(page.locator('.tc-cz-olcu')).toContainText('Köşe');
  await tikla(page, [60, 0, 30], [100, 60, 60]);
  await expect(page.locator('.tc-cz-olcu-ana')).toContainText('44,721 mm');
});

test('STL modelde ölçü düğmesi kapalıdır ve nedeni yazılıdır', async ({ page }) => {
  await ac(page, 'stl');
  await expect(page.getByRole('button', { name: 'Ölç' })).toBeDisabled();
  await expect(page.getByText('Ölçü yalnız STEP ve IGES modelde alınır.')).toBeVisible();
});

test('büyük yazıda dar ekranda kutu modeli örtmez', async ({ page }, bilgi) => {
  test.skip(bilgi.project.name !== 'g360', 'dar ekran kuralı');
  await yazi130(page);
  await ac(page);
  await page.getByRole('button', { name: 'Ölç' }).click();
  await tikla(page, [57.5, 8, 20]);
  await tikla(page, [43, 24, 20]);
  const sahne = (await page.getByRole('img', { name: 'Üç boyutlu model' }).boundingBox())!, kutu = (await page.locator('.tc-cz-olcu').boundingBox())!;
  expect(kutu.y).toBeGreaterThanOrEqual(sahne.y + sahne.height);
  expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
});
