import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test, YAZI_130 } from './ortak.ts';

// 3908: Değişiklikler tek liste ve yan panel. Gerçek bileşenler gerçek sunucuda açılır; örnek veride değişiklik kaydı olmadığından
// yalnız bu ekranın okuma uçları (GET) sabit ORN- cevapla beslenir, yazma ucu çağrılmaz. TMIV2_EKRAN_GORUNTU verilirse çekim oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();

const malzeme = (malzemeId: number, kod: string) => ({ malzemeId, kod, ad: null });
const satir = (o: Record<string, unknown>) => ({
  ecnNo: null, sinif: 'D2', aciliyet: 'normal', durdu: false, ogeler: [], gecerlilik: null, bekleyenKarar: 0, gecikti: false, acilis: '2026-11-20', ...o,
});
const LISTE = {
  satirlar: [
    satir({
      tur: 'emir', id: 41, no: 'ECO-0041', ecnNo: null, baslik: 'Ø12 h7 tolerans daraltma', durum: 'karar', durumAdi: 'Etki kararları', asama: 5,
      malzemeler: [malzeme(1, 'ORN-1042')], ogeler: [{ tur: 'cizim', eski: 'C', yeni: 'D' }, { tur: 'rota', eski: 'B', yeni: 'C' }],
      siradaki: { adim: 'Etki kararlarını onayla (2)', islem: 'degisiklik-yonetimi.karar-ver', benim: true }, yasIsGunu: 2, hedefIsGunu: 3,
      gecerlilik: { tur: 'seri', sonUrun: malzeme(9, 'ORN-9000'), ilkSeri: 120 }, bekleyenKarar: 4,
    }),
    satir({
      tur: 'talep', id: 58, no: 'ECR-0058', baslik: 'Cıvata deliği Ø9 → Ø9,5', durum: 'ccb_bekliyor', durumAdi: 'Kurul kararı', asama: 2, aciliyet: 'yuksek',
      malzemeler: [malzeme(2, 'ORN-2210')], siradaki: { adim: 'Kurul imzası: Kalite ve Süreç', islem: 'degisiklik-yonetimi.ccb-kalite', benim: true },
      yasIsGunu: 6, hedefIsGunu: 3, gecikti: true,
    }),
    satir({
      tur: 'emir', id: 39, no: 'ECO-0039', ecnNo: 'ECN-0039', baslik: 'Kontrol planına sertlik ölçümü', sinif: 'P2', durum: 'uygulamada', durumAdi: 'Uygulama ve ilk parça', asama: 5,
      malzemeler: [malzeme(4, 'ORN-4410')], ogeler: [{ tur: 'kontrol-plani', eski: null, yeni: null }],
      siradaki: { adim: 'ECN Kalite: uyguladım de', islem: 'degisiklik-yonetimi.ecn-teyit-kalite', benim: false }, yasIsGunu: 1, hedefIsGunu: 5,
      gecerlilik: { tur: 'tarih', tarih: '2026-12-01' },
    }),
    satir({
      tur: 'emir', id: 44, no: 'ECO-0044', baslik: 'Gövde rotasına taşlama', sinif: 'P1', durum: 'revizyon_hazirlaniyor', durumAdi: 'Revizyon hazırlığı', asama: 3,
      malzemeler: [malzeme(3, 'ORN-3305')], ogeler: [{ tur: 'rota', eski: 'B', yeni: 'C' }],
      siradaki: { adim: 'Yeni revizyonları hazırla', islem: 'degisiklik-yonetimi.revizyon-hazirla', benim: false }, yasIsGunu: 8, hedefIsGunu: 5, gecikti: true,
    }),
    satir({
      tur: 'talep', id: 61, no: 'ECR-0061', baslik: 'Kaplama tedarikçisi değişikliği', sinif: null, durum: 'gonderildi', durumAdi: 'Gönderildi', asama: 1, aciliyet: 'acil',
      malzemeler: [malzeme(1, 'ORN-1042')], siradaki: { adim: 'Talebi sınıflandır', islem: 'degisiklik-yonetimi.siniflandir', benim: true },
      yasIsGunu: 0, hedefIsGunu: 1,
    }),
  ],
  toplam: 5, sayfa: 1, sayfaBoyu: 50, sayilar: { hepsi: 5, benim: 3, geciken: 2 },
};
const kisi = (ad: string) => ({ kisiId: 1, kisiAdi: ad, zaman: '2026-11-20T09:00:00Z' });
const karar = (id: number, hedef: string, verilenKod: string | null) => ({
  id, hedef, hedefId: id, hedefEtiketi: null, onerilenKod: 'beklet', mod: 'onayli', gerekce: '', izinliKodlar: ['beklet'], verilenKod, veren: null, sapmaReferansi: null, not: null,
});
const EMIR = {
  id: 41, no: 'ECO-0041', baslik: 'Ø12 h7 tolerans daraltma', sinif: 'D2', durum: 'karar', talep: { id: 40, no: 'ECR-0040' }, musteriReferansi: 'ORN-MO-77',
  kalemler: [], gecerlilik: { tur: 'seri', sonUrun: malzeme(9, 'ORN-9000'), ilkSeri: 120 },
  kararlar: [karar(1, 'emir', null), karar(2, 'emir', 'beklet'), karar(3, 'emir', null), karar(4, 'stok', null), karar(5, 'stok', null), karar(6, 'siparis_satiri', 'beklet')],
  yayinBekleyen: [],
  fai: [{ id: 1, kalemId: 1, tur: 'kismi', durum: 'bekliyor', kanitVar: null, onaylayan: null }],
  kapanisKosullari: [], ecn: null, ecnOnerisi: [], gerekceyleKapanir: false, hurdaMaliyeti: null, reworkMaliyeti: null,
  koordinator: kisi('ORNEK Proses'), kapanis: null, gecmis: [], surum: 3,
};

async function besle(page: Page): Promise<void> {
  await page.route('**/api/degisiklik-yonetimi/**', async (r) => {
    if (r.request().method() !== 'GET') return r.continue();
    const p = new URL(r.request().url()).pathname.replace('/api', '');
    if (p === '/degisiklik-yonetimi/degisiklikler') return r.fulfill({ json: LISTE });
    if (p === '/degisiklik-yonetimi/emirler/41') return r.fulfill({ json: EMIR });
    return r.continue();
  });
}

async function cek(page: Page, ad: string, bilgi: { project: { name: string } }): Promise<void> {
  if (!GORUNTU) return;
  mkdirSync(GORUNTU, { recursive: true });
  await page.screenshot({ path: `${GORUNTU}/${ad}-${bilgi.project.name.replace('g', '')}.png`, });
}

test('talep, emir ve ECN tek listede; satır seçilince yan panel etkiyi ve sıradaki adımı gösterir; sayfa taşmaz', async ({ page, ac, ag }, bilgi) => {
  await besle(page);
  await ac('/degisiklik-yonetimi/degisiklikler');
  await expect(page.getByText('ECO-0041').first()).toBeVisible();
  await expect(page.getByText('ECR-0058').first()).toBeVisible();
  await expect(page.getByText('ECN-0039').first()).toBeVisible();
  await cek(page, 'liste', bilgi);
  await page.getByText('ECO-0041').first().click();
  const panel = page.getByRole('region', { name: 'ECO-0041 özeti' });
  await expect(panel.getByText('Sıradaki: Etki kararlarını onayla (2)')).toBeVisible();
  await expect(panel.getByText('ORN-MO-77')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('sec')).toBe('emir-41');
  await panel.scrollIntoViewIfNeeded();
  await cek(page, 'panel', bilgi);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
});

const HAZIRLIK = {
  ...EMIR, id: 44, no: 'ECO-0044', baslik: 'Gövde rotasına taşlama', sinif: 'D2', durum: 'revizyon_hazirlaniyor', kararlar: [], fai: [], gecerlilik: null,
  kalemler: [{
    id: 7, malzeme: malzeme(3, 'ORN-3305'), eskiCizimRevizyonu: null, yeniCizimRevizyonu: null, eskiRotaRevizyonu: null, yeniRotaRevizyonu: null,
    eskiYeniyeUyar: 'evet', yeniEskiyeUyar: 'evet', yeniParcaNoGerekir: false, yeniParcaNo: null, yeniParcaAdi: null, yeniParcaRevizyonu: null,
    ogeler: [{ tur: 'rota', eski: { id: 31, etiket: null }, yeni: { id: 32, etiket: null } }, { tur: 'kontrol-plani', eski: null, yeni: { id: 5, etiket: null } }],
    ozet: 'Taşlama operasyonu eklenir.',
  }],
};
const ADAYLAR = {
  turler: [
    { tur: 'cizim', yururlukte: { id: 21, etiket: 'Rev C', durum: 'yayinda' }, adaylar: [{ id: 20, etiket: 'Rev B', durum: 'eski' }, { id: 21, etiket: 'Rev C', durum: 'yayinda' }] },
    { tur: 'rota', yururlukte: { id: 31, etiket: 'Rev B', durum: 'yururlukte' }, adaylar: [{ id: 31, etiket: 'Rev B', durum: 'yururlukte' }, { id: 32, etiket: 'Rev C', durum: 'taslak' }] },
  ],
};

test('ECO revizyon hazırlığında "Ne değişiyor" teknik resim ve rotanın yeni revizyonunu listeden seçtirir; öbür öğeler kalır', async ({ page, ac, ag }, bilgi) => {
  await page.route('**/api/degisiklik-yonetimi/**', async (r) => {
    if (r.request().method() !== 'GET') return r.continue();
    const p = new URL(r.request().url()).pathname.replace('/api', '');
    if (p === '/degisiklik-yonetimi/emirler/44') return r.fulfill({ json: HAZIRLIK });
    if (p === '/degisiklik-yonetimi/oge-adaylari/3') return r.fulfill({ json: ADAYLAR });
    return r.continue();
  });
  await ac('/degisiklik-yonetimi/degisiklikler/emirler/44?sekme=rev');
  const tablo = page.getByRole('table', { name: 'ORN-3305 ne değişiyor' });
  await expect(tablo.getByLabel('Yeni rota ve reçete revizyonu')).toHaveValue('32');
  await expect(tablo.getByRole('cell', { name: 'Kontrol planı', exact: true })).toBeVisible();
  await expect(tablo.getByLabel('Yeni kontrol planı revizyonu'), 'kayıtlı kontrol planı öğesi aday yokken de seçili kalır').toHaveValue('5');
  await tablo.scrollIntoViewIfNeeded();
  await cek(page, 'ne-degisiyor', bilgi);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
});

// 3998-6-2: markalama tanımı satırı. Dar ekranda uzun yürürlük metni ("Konfigürasyonda yok") ad sütununu ezmez; ad en az iki kelime okunur.
test('ECO "Ne değişiyor" markalama tanımı satırı sürüm seçtirir; dar ekranda ad sütunu ezilmez', async ({ page, ac, ag }, bilgi) => {
  await page.route('**/api/degisiklik-yonetimi/**', async (r) => {
    if (r.request().method() !== 'GET') return r.continue();
    const p = new URL(r.request().url()).pathname.replace('/api', '');
    if (p === '/degisiklik-yonetimi/emirler/44') return r.fulfill({ json: { ...HAZIRLIK, sinif: 'P2', kalemler: HAZIRLIK.kalemler.map((k) => ({ ...k, ogeler: [] })) } });
    if (p === '/degisiklik-yonetimi/oge-adaylari/3') {
      return r.fulfill({ json: { ...ADAYLAR, nc: [], modeller: [], markalama: [
        { tanimId: 80, ad: 'Markalama OP40', kilitteMi: true, kilitli: 3, guncel: 3, sonraki: 4 },
        { tanimId: 81, ad: 'Markalama OP50 (Rev B)', kilitteMi: false, kilitli: null, guncel: 2, sonraki: 3 },
      ] } });
    }
    return r.continue();
  });
  await ac('/degisiklik-yonetimi/degisiklikler/emirler/44?sekme=rev');
  const tablo = page.getByRole('table', { name: 'ORN-3305 ne değişiyor' });
  const yeni = tablo.getByRole('row', { name: /Markalama OP50/ });
  await expect(yeni.getByLabel('Markalama OP50 (Rev B) yeni sürümü')).toBeVisible();
  await expect(tablo.getByRole('row', { name: /Markalama OP40/ }).getByRole('option', { name: 's4 (kaydedilince)' })).toBeAttached();
  const ad = await yeni.getByRole('cell', { name: 'Markalama OP50 (Rev B)', exact: true }).boundingBox();
  expect(ad?.width ?? 0, 'ad sütunu en az iki kelime genişliğinde').toBeGreaterThanOrEqual(120);
  await tablo.scrollIntoViewIfNeeded();
  await cek(page, 'ne-degisiyor-markalama', bilgi);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  if (page.viewportSize()!.width === 360) {
    // %130 yazı: Arayüz bulgusu tam bu ölçüdeydi (ad sütunu ~15 px).
    await page.addStyleTag({ content: YAZI_130 });
    const ad130 = await yeni.getByRole('cell', { name: 'Markalama OP50 (Rev B)', exact: true }).boundingBox();
    expect(ad130?.width ?? 0, 'ad sütunu %130 yazıda da en az iki kelime genişliğinde').toBeGreaterThanOrEqual(120);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa %130 yazıda yatay taşmaz').toBeLessThanOrEqual(0);
  }
  expect(ag.yazmalar).toEqual([]);
});

// 4952: gönder düğmesi formun altındadır; eksik alanın iletisi görünen alana gelir.
test('yeni talepte eksik alanın iletisi düğmeye alttan basınca da ekrandadır', async ({ page, ac, ag }) => {
  await besle(page);
  await page.route('**/api/degisiklik-yonetimi/parca-adaylari*', (r) => r.fulfill({ json: { parcalar: Array.from({ length: 12 }, (_, i) => malzeme(i + 1, `ORN-${String(3000 + i)}`)) } }));
  await ac('/degisiklik-yonetimi');
  await page.getByRole('button', { name: 'Yeni değişiklik talebi' }).filter({ visible: true }).first().click();
  const pencere = page.getByRole('dialog', { name: 'Yeni değişiklik talebi' });
  await expect(pencere.getByLabel('ORN-3011')).toBeAttached();
  const gonder = pencere.getByRole('button', { name: 'Talebi gönder' });
  await pencere.getByLabel('Açıklama').scrollIntoViewIfNeeded();
  await gonder.click();
  await expect(pencere.getByText('Başlık yazın.')).toBeInViewport();
  await pencere.getByLabel(/Başlık/).fill('Pah ekle');
  await pencere.getByLabel('Açıklama').scrollIntoViewIfNeeded();
  await gonder.click();
  await expect(pencere.getByText('En az bir parça seçin.')).toBeInViewport();
  expect(ag.yazmalar).toEqual([]);
});
