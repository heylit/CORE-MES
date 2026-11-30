import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 3998: Konfigürasyon ekranında parçanın belge revizyonları ve kilidi. Gerçek bileşenler gerçek sunucuda açılır; örnek veride kilitli
// parça olmadığından bu ekranın okuma uçları (GET) sabit ORN- cevapla beslenir, yazma ucu çağrılmaz. TMIV2_EKRAN_GORUNTU verilirse çekim oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
const PARCA = 9042;

const malzeme = { malzemeId: PARCA, kod: 'ORN-1042', ad: 'Örnek mil' };
const KONFIG = {
  sonUrun: malzeme, baseline: [], acikDegisiklikler: [], seriler: null, revizyonStogu: null, gecerlilikler: [], aileIpligi: null,
  revizyonGecmisi: [
    { sira: 2, parcaRevizyonu: 'C', emirId: 36, degisiklikNo: 'ECO-0036', kaynak: 'ecn', yururluk: '2026-11-21T08:00:00.000Z', ecn: null },
    { sira: 1, parcaRevizyonu: 'B', emirId: null, degisiklikNo: null, kaynak: 'ilk_kilit', yururluk: '2026-10-12T08:00:00.000Z', ecn: null },
  ],
  emirler: [],
};
const satir = (o: Record<string, unknown>) => ({ tur: 'cizim', kaynakModul: 'Belge Merkezi', bagli: true, kilitli: null, yururlukte: null, bekleyenler: [], durum: 'uyumlu', ...o });
const bagsiz = (tur: string, ad: string, kaynakModul: string) => satir({ anahtar: tur, tur, ad, kaynakModul, bagli: false, durum: 'bagli_degil' });
const REVIZYONLAR = {
  malzeme,
  kilit: { sira: 2, kaynak: 'ecn', emirId: 36, degisiklikNo: 'ECO-0036', zaman: '2026-11-21T08:00:00.000Z' },
  ilkKilitYapilabilir: false,
  satirlar: [
    satir({ anahtar: 'cizim', ad: 'Teknik resim', kilitli: 'Rev C', yururlukte: 'Rev C', bekleyenler: ['Rev D taslak'] }),
    satir({ anahtar: 'rota', tur: 'rota', ad: 'Rota ve reçete', kaynakModul: 'Rota', kilitli: 'Rev B', yururlukte: 'Rev B', bekleyenler: ['Rev C taslak'] }),
    satir({ anahtar: 'nc-programi:7', tur: 'nc-programi', ad: 'NC OP10 ORN_P1042_10.H', kaynakModul: 'Proses', kilitli: 's4', yururlukte: 's5', durum: 'sapma' }),
    satir({ anahtar: 'nc-programi:8', tur: 'nc-programi', ad: 'NC OP20 ORN_P1042_20.H', kaynakModul: 'Proses', kilitli: 's2', yururlukte: 's2', bekleyenler: ['s3 taslak'] }),
    satir({ anahtar: 'model-3b:31', tur: 'model-3b', ad: '3B model ORN-1042.step', kilitli: 'Rev C', yururlukte: 'Rev C', bekleyenler: ['Taslak D'] }),
    satir({ anahtar: 'pfmea', tur: 'pfmea', ad: 'PFMEA', kaynakModul: 'Proses', kilitli: 'Rev 2', yururlukte: 'Rev 2' }),
    bagsiz('islem-sartnamesi', 'İşlem şartnamesi', 'Rota'),
    satir({ anahtar: 'kontrol-plani', tur: 'kontrol-plani', ad: 'Kontrol planı', kaynakModul: 'Kalite Merkezi', kilitli: 'Rev 3', yururlukte: 'Rev 3', bekleyenler: ['yayınlanmamış değişiklik'] }),
    bagsiz('markalama-tanimi', 'Markalama tanımı', 'Markalama'),
  ],
  gecmis: [
    { sira: 2, kaynak: 'ecn', emirId: 36, degisiklikNo: 'ECO-0036', zaman: '2026-11-21T08:00:00.000Z',
      ogeler: [{ anahtar: 'cizim', etiket: 'Rev C' }, { anahtar: 'rota', etiket: 'Rev B' }, { anahtar: 'nc-programi:7', etiket: 's4' }, { anahtar: 'nc-programi:8', etiket: 's2' },
        { anahtar: 'model-3b:31', etiket: 'Rev C' }, { anahtar: 'pfmea', etiket: 'Rev 2' }, { anahtar: 'kontrol-plani', etiket: 'Rev 3' }] },
    { sira: 1, kaynak: 'ilk_kilit', emirId: null, degisiklikNo: null, zaman: '2026-10-12T08:00:00.000Z',
      ogeler: [{ anahtar: 'cizim', etiket: 'Rev B' }, { anahtar: 'rota', etiket: 'Rev A' }, { anahtar: 'nc-programi:7', etiket: 's3' }, { anahtar: 'nc-programi:8', etiket: 's2' },
        { anahtar: 'model-3b:31', etiket: 'Rev B' }, { anahtar: 'pfmea', etiket: 'Rev 1' }, { anahtar: 'kontrol-plani', etiket: 'Rev 2' }] },
  ],
};

async function besle(page: Page): Promise<void> {
  await page.route('**/api/degisiklik-yonetimi/**', async (r) => {
    if (r.request().method() !== 'GET') return r.continue();
    const p = new URL(r.request().url()).pathname.replace('/api', '');
    if (p === '/degisiklik-yonetimi/son-urunler') return r.fulfill({ json: { sonUrunler: [{ ...malzeme, seriIzlenir: null }] } });
    if (p === `/degisiklik-yonetimi/konfigurasyon/${PARCA}`) return r.fulfill({ json: KONFIG });
    if (p === `/degisiklik-yonetimi/parca-revizyonlari/${PARCA}`) return r.fulfill({ json: REVIZYONLAR });
    return r.continue();
  });
}

async function cek(page: Page, ad: string, bilgi: { project: { name: string } }): Promise<void> {
  if (!GORUNTU) return;
  mkdirSync(GORUNTU, { recursive: true });
  await page.screenshot({ path: `${GORUNTU}/${ad}-${bilgi.project.name.replace('g', '')}.png`, fullPage: true });
}

const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('belgeler kilitli, yürürlükte ve bekleyen revizyonla tek tabloda; sapma sayılır; geçmiş matrisi açılır; sayfa taşmaz', async ({ page, ac }, bilgi) => {
  await besle(page);
  await ac(`/degisiklik-yonetimi/konfigurasyon/${PARCA}`);
  await expect(page.getByText('K2 kilitli')).toBeVisible();
  await expect(page.getByText('1 sapma')).toBeVisible();
  await expect(page.getByText('NC OP10 ORN_P1042_10.H').first()).toBeVisible();
  await expect(page.getByText('Bağlı değil').first()).toBeVisible();
  await expect(page.getByText('yayınlanmamış değişiklik')).toBeVisible();
  expect(await tasma(page), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  await cek(page, 'parca-revizyonlari', bilgi);
  await page.getByRole('tab', { name: /Geçmiş/ }).click();
  const matris = page.getByRole('region', { name: 'Konfigürasyon geçmişi' });
  await expect(matris.getByText('İlk kilit')).toBeVisible();
  await expect(matris.locator('td[data-degisti="sapma"]')).toHaveText('s5');
  expect(await tasma(page), 'geçmiş açıkken sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  await matris.scrollIntoViewIfNeeded();
  await cek(page, 'parca-revizyonlari-gecmis', bilgi);
});
