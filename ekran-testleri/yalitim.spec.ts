import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { APIRequestContext } from '@playwright/test';
import pg from 'pg';
import { ADRES, expect, test } from './ortak.ts';
import { EK_HESAPLAR, HESAPLAR } from './hesaplar.ts';
import { YALITIM, isciYeri, silinebilirMi, tesisAc } from './yalitim.ts';
import { oturumDosyasi } from './yollar.ts';

// Ekran testlerinin yalıtımı (5278) kendini dener: aynı işçide art arda koşan testler birbirinin kaydını görmez.
test.use({ hesap: 'ornek.yonetici' });

const AD = 'ORN-5278 yalıtım firması';
async function kayitlar(istek: APIRequestContext): Promise<number[]> {
  const c = await istek.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`);
  expect(c.status()).toBe(200);
  return (await c.json() as { firmalar: { id: number; ad: string }[] }).firmalar.filter((f) => f.ad === AD).map((f) => f.id);
}
async function kayitAc(istek: APIRequestContext): Promise<number> {
  const c = await istek.post(`${ADRES}/api/musteri-tedarikci/firmalar/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: { ad: AD, tur: 'tedarikci' } });
  expect(c.status(), await c.text()).toBe(200);
  return (await c.json() as { firma: { id: number } }).firma.id;
}

test.describe('5278 her test temiz veriyle başlar', () => {
  // Sırayla ve aynı işçide: önceki kaydı ancak kopya yenilenmezse görürler.
  test.describe.configure({ mode: 'default' });
  test.skip(!YALITIM, 'yalnız TMIV2_EKRAN_YALITIM=1 iken');
  let onceki = 0;
  test.beforeAll(async ({ playwright }) => {
    const istek = await playwright.request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.yonetici') });
    onceki = await kayitAc(istek);
    await istek.dispose();
  });

  for (const [sira, once] of [['ilk', "beforeAll'da"], ['ikinci', 'ilk testte'], ['üçüncü', 'ikinci testte']] as const) {
    test(`${sira} test ${once} açılan kaydı görmez; numarası yeniden verilmez`, async ({ page }) => {
      expect(await kayitlar(page.request)).toEqual([]);
      const id = await kayitAc(page.request);
      expect(id).toBeGreaterThan(onceki);
      expect(await kayitlar(page.request)).toEqual([id]);
      onceki = id;
    });
  }

  test('kopyadan sonra her hesabın oturumu geçerlidir', async ({ playwright }) => {
    for (const hesap of [...HESAPLAR, ...EK_HESAPLAR]) {
      const istek = await playwright.request.newContext({ baseURL: ADRES, storageState: oturumDosyasi(hesap) });
      const c = await (await istek.get('/api/oturum')).json() as { kullanici: { id: number } | null };
      const { kisiId } = JSON.parse(readFileSync(oturumDosyasi(hesap), 'utf8')) as { kisiId: number };
      expect(c.kullanici?.id, hesap).toBe(kisiId);
      await istek.dispose();
    }
  });

  test('kapıda sunucu varken ikinci tesis açılmaz ve onun kopyası atılmaz', async ({ page }) => {
    const id = await kayitAc(page.request);
    await expect(tesisAc()).rejects.toThrow(/kapısı dolu/);
    expect(await kayitlar(page.request)).toEqual([id]);
  });
});

test.describe('5278 kopya ne zaman yenilenir', () => {
  // Testler birbirinin numarasına bakar: düşen, baştan denenir.
  test.describe.configure({ mode: 'serial' });
  test.skip(!YALITIM, 'yalnız TMIV2_EKRAN_YALITIM=1 iken');
  const veritabani = () => isciYeri(Number(process.env['TEST_PARALLEL_INDEX'])).veritabani;
  const baglan = async (): Promise<pg.Client> => {
    const c = new pg.Client({
      host: process.env['TMIV2_PG_HOST'], port: Number(process.env['TMIV2_PG_PORT']), database: veritabani(),
      user: process.env['TMIV2_PG_GOC_USER'], password: process.env['TMIV2_PG_GOC_PASSWORD'],
    });
    c.on('error', () => undefined);
    await c.connect();
    return c;
  };
  // Her kopya yeni bir veritabanıdır, numarası değişir.
  const kopyaNo = async (c: pg.Client): Promise<string> => (await c.query<{ no: string }>('SELECT oid::text AS no FROM pg_database WHERE datname = current_database()')).rows[0]!.no;
  const numaralar: string[] = [];

  for (const sira of ['ilk', 'ikinci', 'üçüncü']) {
    test(`${sira} okuyan test`, async ({ page }) => {
      await kayitlar(page.request);
      const c = await baglan();
      numaralar.push(await kopyaNo(c));
      await c.end();
    });
  }

  test('okuyan testten sonra kopya yenilenmez', async () => {
    const c = await baglan();
    numaralar.push(await kopyaNo(c));
    // Sunucunun kendi zamanlanmış işi araya yazınca kopya haklı olarak yenilenir; her okuyan testten sonra yenileniyorsa düzen bozuktur.
    expect(numaralar.slice(1).some((no, n) => no === numaralar[n]), numaralar.join(', ')).toBe(true);
    // Bağlantı bilerek açık bırakılır: test bitti, isteği sürüyor; henüz satır yazmadı.
    await c.query('BEGIN');
    await c.query('SELECT 1');
  });

  test('açık kalan işlemden sonra kopya yenilenir', async () => {
    const c = await baglan();
    expect(await kopyaNo(c)).not.toBe(numaralar.at(-1));
    await c.end();
  });
});

test('5278 işçilerin veritabanı ve kapıları ayrıdır, ortak düzenin kapılarına girmez', () => {
  const yerler = [0, 1, 2, 3].map(isciYeri);
  expect(new Set(yerler.map((y) => y.veritabani)).size).toBe(4);
  expect(new Set([...yerler.flatMap((y) => [y.port, y.arayuzPortu]), 4100, 4101]).size).toBe(10);
});

test('5278 yalnız test ortamında ve yalnız kendi adındaki veritabanı silinir', () => {
  expect(silinebilirMi('test', 'tmiv2_ekran_0')).toBe(true);
  for (const ortam of ['canli', undefined]) expect(silinebilirMi(ortam, 'tmiv2_ekran_0')).toBe(false);
  for (const ad of ['tmiv2', 'tmi', 'tmiv2_test', 'tmiv2_ekran_', 'tmiv2_ekran_0; x']) expect(silinebilirMi('test', ad), ad).toBe(false);
});
