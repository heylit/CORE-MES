import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { setTimeout as bekle } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { veritabaniAc } from './db.ts';
import type { Veritabani } from './db.ts';
import { testSemasiAc } from './test-vt.ts';
import type { TestVeritabani } from './test-vt.ts';
import { EN_COK_TUR, MODUL_BASINA_EN_COK_TUR, isHavuzuBoyutu, isTanimi, modulIsleriniKesfet, zamanlayiciKur } from './zamanlayici.ts';
import type { IsTanimi } from './zamanlayici.ts';

const sessiz = { error: () => undefined, warn: () => undefined };

async function olana(kosul: () => boolean, sinirMs = 5000): Promise<void> {
  const son = Date.now() + sinirMs;
  while (!kosul()) {
    if (Date.now() > son) throw new Error('Koşul süresinde gerçekleşmedi');
    await bekle(20);
  }
}

function sozVer(): { soz: Promise<void>; coz: () => void } {
  let coz = (): void => undefined;
  const soz = new Promise<void>((c) => { coz = c; });
  return { soz, coz };
}

describe('iş havuzu ve tur sınırı (gerçek PostgreSQL)', { timeout: 120_000 }, () => {
  let sema = '';
  let ayar: TestVeritabani['ayar'] | undefined;
  let kaldir: (() => Promise<void>) | undefined;
  before(async () => { ({ kaldir, sema, ayar } = await testSemasiAc('is_havuzu')); });
  after(async () => { await kaldir?.(); });

  // Yüklü makinede onlarca bağlantının birlikte kurulması ayardaki süreyi aşabilir; bu testlerin ölçtüğü o değildir.
  const genisSureli = (): TestVeritabani['ayar']['pg'] => {
    if (!ayar) throw new Error('Test veritabanı açılamadı.');
    return { ...ayar.pg, baglantiSureMs: 20_000 };
  };

  // Sayaç tur içindeki en yüksek eşzamanlılığı tutar; işler bırakılana kadar yerlerinde bekler.
  const asiliIsler = (adlar: readonly string[]): { isler: IsTanimi[]; suren: Set<string>; giren: string[]; birak: () => void } => {
    const tut = sozVer();
    const suren = new Set<string>();
    const giren: string[] = [];
    const isler = adlar.map((ad) => isTanimi({
      ad, aralikMs: 60_000, ilkGecikmeMs: 0,
      txDisi: async (v) => { suren.add(ad); giren.push(ad); await tut.soz; await v.tek('SELECT 1'); suren.delete(ad); },
    }));
    return { isler, suren, giren, birak: tut.coz };
  };

  test('tur sınırı: hepsi aynı anda tetiklenen işlerden en çok EN_COK_TUR tanesi koşar; havuz o kadarına yeter, kalanlar hatasız koşar', async () => {
    if (!ayar) throw new Error('Test veritabanı açılamadı.');
    const { isler, suren, giren, birak } = asiliIsler(Array.from({ length: EN_COK_TUR + 6 }, (_, i) => `sinir-${String(i)}`));
    const havuz = veritabaniAc({ pg: genisSureli() }, { sema, havuzBoyutu: isHavuzuBoyutu(isler) });
    const z = zamanlayiciKur({ vt: havuz, gunluk: sessiz, isler });
    try {
      z.baslat();
      await olana(() => suren.size === EN_COK_TUR, 15_000);
      await bekle(100);
      assert.equal(giren.length, EN_COK_TUR);
      // Yer bekleyen tur başlamış görünmez.
      assert.equal(z.durumlar().filter((d) => d.sonBaslama === null).length, 6);
      birak();
      await olana(() => z.durumlar().every((d) => d.sonSonuc !== null), 15_000);
      assert.deepEqual([...new Set(z.durumlar().map((d) => d.sonSonuc))], ['tamam']);
      // Sırada bekleyen iş sıraya bir kez girer.
      assert.equal(giren.length, isler.length);
    } finally {
      birak();
      await z.durdur(5000);
      await havuz.kapat();
    }
  });

  // Ölçülen sırada beklemedir, bağlantı kurma değil: Windows'ta aynı anda açılan onlarca bağlantı kısa süreye sığmaz. Bağlantılar
  // teker teker açılıp birlikte bırakılır; havuz boşta kalanı on saniye tutar.
  const havuzuDoldur = async (havuz: Veritabani, adet: number): Promise<void> => {
    if (!havuz.oturumda) throw new Error('oturumda yok');
    const tut = sozVer();
    const tutanlar: Array<Promise<void>> = [];
    try {
      for (let i = 0; i < adet; i += 1) {
        const acildi = sozVer();
        const tutan = havuz.oturumda(async (db) => { await db.tek('SELECT 1'); acildi.coz(); await tut.soz; });
        tutanlar.push(tutan);
        await Promise.race([acildi.soz, tutan]);
      }
    } finally {
      tut.coz();
      await Promise.all(tutanlar);
    }
  };

  test('iş havuzu: bütün turlar kilit oturumu tutarken birinin sorgusu sıra süresinden uzun sürse de ötekiler hata almaz', async () => {
    if (!ayar) throw new Error('Test veritabanı açılamadı.');
    const baglantiSureMs = 2000;
    let giren = 0;
    let uzunBasladi = false;
    const isler = Array.from({ length: EN_COK_TUR }, (_, i) => isTanimi({
      ad: `uzun-${String(i)}`, aralikMs: 60_000, ilkGecikmeMs: 0,
      txDisi: async (v) => {
        giren += 1;
        await olana(() => giren === EN_COK_TUR, 15_000);
        // Uzun sorgu bağlantısını önce alır; ötekiler ondan sonra ister.
        if (i !== 0) await olana(() => uzunBasladi);
        const sorgu = v.sorgu(i === 0 ? 'SELECT pg_sleep(4)' : 'SELECT 1');
        if (i === 0) uzunBasladi = true;
        await sorgu;
      },
    }));
    const havuz = veritabaniAc({ pg: { ...ayar.pg, baglantiSureMs } }, { sema, havuzBoyutu: isHavuzuBoyutu(isler) });
    const z = zamanlayiciKur({ vt: havuz, gunluk: sessiz, isler });
    try {
      await havuzuDoldur(havuz, isHavuzuBoyutu(isler));
      z.baslat();
      await olana(() => z.durumlar().every((d) => d.sonSonuc !== null), 25_000);
      assert.deepEqual(z.durumlar().filter((d) => d.sonSonuc !== 'tamam').map((d) => `${d.ad}: ${d.sonHata ?? ''}`), []);
    } finally {
      await z.durdur(5000);
      await havuz.kapat();
    }
  });

  test('modül sınırı: üç modül sınırına kadar asılıyken yalnız kendi işlerini bekletir, sonradan gelen başka modülün işi hemen koşar; hata veren tur yerini bırakır', async () => {
    if (!ayar) throw new Error('Test veritabanı açılamadı.');
    const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-modul-siniri-'));
    const ilk = sozVer();
    const birakma = sozVer();
    const kayit = { ilk: ilk.soz, tut: birakma.soz, giren: [] as string[] };
    const ortak = globalThis as unknown as Record<string, unknown>;
    ortak.modulSiniriKaydi = kayit;
    const cekirdek = pathToFileURL(join(import.meta.dirname, 'zamanlayici.ts')).href;
    const yaz = async (modul: string, adet: number, gecikmeMs: number, govde: string): Promise<void> => {
      await mkdir(join(klasor, modul));
      await writeFile(join(klasor, modul, 'isler.ts'), `import { isTanimi } from ${JSON.stringify(cekirdek)};
        const k = globalThis.modulSiniriKaydi;
        export const isler = Array.from({ length: ${String(adet)} }, (_, i) => isTanimi({ ad: '${modul}-' + i, aralikMs: 60000, ilkGecikmeMs: ${String(gecikmeMs)},
          txDisi: async () => { k.giren.push('${modul}-' + i); ${govde} } }));`);
    };
    const susanlar = ['susan-a', 'susan-b', 'susan-c'];
    const girenler = (modul: string): string[] => kayit.giren.filter((ad) => ad.startsWith(modul));
    let z: ReturnType<typeof zamanlayiciKur> | null = null;
    let havuz: Veritabani | null = null;
    try {
      for (const modul of susanlar) await yaz(modul, MODUL_BASINA_EN_COK_TUR + 2, 0, "await (i === 0 ? k.ilk : k.tut); throw new Error('sustu');");
      await yaz('oteki', 1, 300, '');
      const isler = await modulIsleriniKesfet(klasor);
      // Asılı turlar ortamdaki test havuzundan çok bağlantı tutar; sunucudaki gibi iş havuzu açılır.
      havuz = veritabaniAc({ pg: genisSureli() }, { sema, havuzBoyutu: isHavuzuBoyutu(isler) });
      const zamanlayici = zamanlayiciKur({ vt: havuz, gunluk: sessiz, isler });
      z = zamanlayici;
      z.baslat();
      await olana(() => kayit.giren.includes('oteki-0'), 15_000);
      // Sınır, yer alan turla ölçülür: tur yerini bağlantısından önce alır, işe girişi ise bağlantının kurulmasını bekler.
      const yerAlanlar = (modul: string): number =>
        zamanlayici.durumlar().filter((d) => d.ad.startsWith(modul) && d.sonBaslama !== null).length;
      for (const modul of susanlar) assert.equal(yerAlanlar(modul), MODUL_BASINA_EN_COK_TUR, modul);
      await olana(() => susanlar.every((modul) => girenler(modul).length === MODUL_BASINA_EN_COK_TUR), 15_000);
      // Modül başına tek yer boşalır: giren, sırada önce bekleyendir.
      ilk.coz();
      await olana(() => susanlar.every((modul) => girenler(modul).length === MODUL_BASINA_EN_COK_TUR + 1), 15_000);
      for (const modul of susanlar) assert.equal(girenler(modul).at(-1), `${modul}-${String(MODUL_BASINA_EN_COK_TUR)}`);
      birakma.coz();
      await olana(() => susanlar.every((modul) => girenler(modul).length === MODUL_BASINA_EN_COK_TUR + 2), 15_000);
    } finally {
      ilk.coz();
      birakma.coz();
      await z?.durdur(5000);
      await havuz?.kapat();
      delete ortak.modulSiniriKaydi;
      await rm(klasor, { recursive: true, force: true });
    }
  });

  test('kapanış: yer bekleyen tur durdurmadan sonra koşmaz ve durdurmayı bekletmez', async () => {
    if (!ayar) throw new Error('Test veritabanı açılamadı.');
    const { isler, suren, giren, birak } = asiliIsler(Array.from({ length: EN_COK_TUR + 3 }, (_, i) => `kapanis-${String(i)}`));
    const havuz = veritabaniAc({ pg: genisSureli() }, { sema, havuzBoyutu: isHavuzuBoyutu(isler) });
    const z = zamanlayiciKur({ vt: havuz, gunluk: sessiz, isler });
    try {
      z.baslat();
      await olana(() => suren.size === EN_COK_TUR, 15_000);
      const durma = z.durdur(15_000);
      birak();
      const basi = Date.now();
      await durma;
      assert.ok(Date.now() - basi < 10_000, 'durdurma süre sınırına kadar beklemez');
      assert.equal(suren.size, 0);
      assert.equal(giren.length, EN_COK_TUR);
    } finally {
      birak();
      await z.durdur(1000);
      await havuz.kapat();
    }
  });
});
