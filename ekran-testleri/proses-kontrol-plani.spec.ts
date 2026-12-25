import type { Page } from '@playwright/test';
import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';

// 4181 b: Proses > Kontrol planı. Satırlar PFMEA sırasıyla (operasyon, sonra zincir), makine PFMEA yapısından; PFMEA'da olmayan balon
// sonda. Kayıt Kalite Merkezi'nindir (aynı uç). Cevaplar sahte veridir: örnek veride balonlu resim ve PFMEA yoktur; biçimler sunucu
// testleriyle (kontrol-plani.test.ts, pfmea.test.ts) aynıdır.
const balon = (no: number, o: Record<string, unknown> = {}) => ({
  id: no, no, nominal: `ORN-Ø${String(no)}0`, tolerans: null, alt: '9.98', ust: '10.02', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 20 * no, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null, ...o,
});
const RESIM = {
  id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN- gövde resmi', revizyon: 'C', aktif: true, surum: 3,
  eklendi: '2026-11-20T08:00:00.000Z', gruplarSurum: 2, karakteristikSurum: 2, kontrolAsamasi: 'seri', kontrolTablosuSurum: 4,
  balonlar: [
    balon(1, { kritik: true, sinif: 'CC', alet: 'ORN- CMM', yontem: 'cmm', olusturanOperasyonId: 102, tepkiPlani: 'ORN- durdur, son kontrolden beri üretileni ayır' }),
    balon(2, { tolerans: '±0,05', alt: null, ust: null, alet: 'ORN- kumpas', yontem: 'elle', olusturanOperasyonId: 102 }),
    balon(3, { sinif: 'SC', alet: 'ORN- mikrometre', yontem: 'elle', olusturanOperasyonId: 101, siklik: 'Her 20 parça', tepkiPlani: 'ORN- takımı değiştir, son 10 parçayı ölç' }),
  ],
  gruplar: [{ id: 5, ad: 'Çaplar', balonlar: [1, 2, 3], operasyonlar: [{ operasyonId: 101, opNo: 10 }, { operasyonId: 102, opNo: 20 }] }],
  prosesKarakteristikleri: [{ operasyonId: 102, kayitliOpNo: 20, opNo: 20, karakteristik: 'ORN- kesme hızı', spesifikasyon: '180 ±10 m/dk', olcum: 'Tezgâh ekranı', numune: '1', siklik: 'Vardiya başı', tepki: 'ORN- programı yükle', zincirNo: 3 }],
};
const PARCA = {
  resimler: [RESIM], alinmamis: 0,
  operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'CNC torna' }, { operasyonId: 102, opNo: 20, ad: 'CNC freze' }],
  numunePlanlari: [{ opNo: 10, surum: 1, kurallar: [{ kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }] }],
};
const z = { etki: null, siddet: 8, neden: null, onleme: null, tespit: null } as const;
const KM_PFMEA = { bagli: true, pfmea: { surum: 4, yayinliRevizyon: 4, zincirler: [
  { ...z, zincirNo: 1, opNo: 20, balonNo: 1, hataTuru: 'ORN- konum hatası', onleme: 'ORN- aparat pimi', tespit: 'ORN- CMM ölçümü', oncelik: 'yuksek' },
  { ...z, zincirNo: 2, opNo: 10, balonNo: 3, hataTuru: 'ORN- çap büyük', onleme: 'ORN- takım ömrü sayacı', tespit: 'ORN- numune ölçümü', oncelik: 'orta' },
  { ...z, zincirNo: 3, opNo: 20, balonNo: null, hataTuru: 'ORN- yüzey bozuk', onleme: 'ORN- program kilitli', oncelik: 'dusuk' },
  { ...z, zincirNo: 4, opNo: 20, balonNo: null, hataTuru: 'ORN- çapak', neden: 'ORN- soğutma basıncı düşük', tespit: 'ORN- gözle kontrol', oncelik: 'yuksek' },
] } };
const PROSES_PFMEA = {
  pfmea: {
    surum: 4, guncelleme: '2026-11-28T08:00:00.000Z', guncelleyen: 'ORN Proses', satirlar: [], yayinlar: [], kapsam: null, baslangic: null, hedefTarih: null, ekip: [], islevler: [],
    isOgeleri: [
      { sira: 1, operasyonId: 101, opNo: 10, tur: 'makine', ad: 'ORN-TZG-03' }, { sira: 2, operasyonId: 101, opNo: 10, tur: 'insan', ad: 'ORN operatör' },
      { sira: 3, operasyonId: 102, opNo: 20, tur: 'makine', ad: 'ORN-TZG-05' }, { sira: 4, operasyonId: 102, opNo: 20, tur: 'makine', ad: 'ORN-APR-11' },
    ],
  },
  apKurallari: [], apVarsayilan: true, balonlar: [],
};

async function sahte(page: Page): Promise<void> {
  await page.route('**/api/proses/parca?*', (r) => r.fulfill({ json: { malzeme: { no: 900001, kod: 'ORN-PRC-1042', ad: 'ORN gövde flanşı' } } }));
  await page.route('**/api/proses/pfmea?*', (r) => r.fulfill({ json: PROSES_PFMEA }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: KM_PFMEA }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: PARCA }));
}

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('PFMEA sırası, makine sütunu, yayın ve düzenleme; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
    await sahte(page);
    await ac('/proses/kontrol-plani?malzemeNo=900001');
    const tablo = page.getByRole('table', { name: 'Kontrol planı' });
    await expect(tablo).toBeVisible();
    await expect(page.getByText(/PFMEA Rev 4 ile bağlı · 1 eksik/)).toBeVisible();
    await expect(tablo.getByText('ORN-TZG-05, ORN-APR-11').first()).toBeVisible();
    // Sıra: Op 10 balon 3, Op 20 balon 1 (Z1), proses satırı (Z3), eksik zincir (Z4), en son PFMEA'da olmayan balon 2.
    const metin = (await tablo.textContent()) ?? '';
    const sira = ['3 · ORN-Ø30', '1 · ORN-Ø10', 'ORN- kesme hızı', 'ORN- soğutma basıncı düşük', '2 · ORN-Ø20'].map((s) => metin.indexOf(s));
    expect(sira.every((v) => v >= 0), 'satırlar var').toBe(true);
    expect([...sira].sort((a, b) => a - b), 'PFMEA sırası').toEqual(sira);
    await expect(page.getByRole('button', { name: 'Yayınla' })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(await kesilenBasliklar(page)).toEqual([]);
    await page.screenshot({ path: bilgi.outputPath('proses-kontrol-plani.png'), fullPage: true });
    await page.getByRole('button', { name: 'Planı düzenle' }).click();
    await expect(page.getByLabel('Aşama')).toHaveValue('seri');
    // 4181-2: düzenleme ızgarası da plandaki ürün satırı sırasında (3, 1, 2).
    const izgara = page;
    await expect(izgara.getByRole('button', { name: /^Balon \d+ Tepki planı:/ })).toHaveCount(3);
    const tepkiler = await izgara.getByRole('button', { name: /^Balon \d+ Tepki planı:/ }).evaluateAll((l) => l.map((e) => /^Balon \d+/.exec(e.getAttribute('aria-label') ?? '')?.[0]));
    expect(tepkiler, 'ızgara PFMEA sırası').toEqual(['Balon 3', 'Balon 1', 'Balon 2']);
    expect((await tasmaOlc(page)).belge, 'yatay taşma (düzenleme)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('proses-kontrol-plani-duzenle.png'), fullPage: true });
    await page.getByRole('button', { name: 'Vazgeç' }).click();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => y.includes('kontrol-tablosu') || y.includes('kontrol-plani/yayinla')), 'vazgeçince yazılmaz').toEqual([]);
  });

  test('Proses menüsünde PFMEA\'nın ardından gelir ve sayfayı açar', async ({ page, ac }) => {
    await sahte(page);
    await ac('/proses/pfmea');
    const madde = page.getByRole('link', { name: 'Kontrol planı', exact: true }).first();
    await madde.click();
    await expect(page).toHaveURL(/\/proses\/kontrol-plani/);
    await expect(page.getByRole('button', { name: 'Parça' })).toBeVisible();
  });
});

// Yetkisiz: Proses'i görür ama Kalite Merkezi okuması yok; sayfa nedeni yazar, plana istek atmaz.
test.describe('planlama (Kalite Merkezi okuması yok)', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('plan istenmez, yetki iletisi görünür; yatay taşma yok', async ({ page, ac }) => {
    const kmIstekleri: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/kalite-merkezi/')) kmIstekleri.push(r.url()); });
    await sahte(page);
    await ac('/proses/kontrol-plani?malzemeNo=900001');
    await expect(page.getByText('Kontrol planını görmek için Kalite Merkezi okuma yetkisi gerekir.')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Kontrol planı' })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(kmIstekleri, 'Kalite Merkezi istenmez').toEqual([]);
  });
});
