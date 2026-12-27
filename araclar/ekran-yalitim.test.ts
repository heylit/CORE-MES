import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { afterEach, describe, test } from 'node:test';
import pg from 'pg';
import type * as yalitim from '../ekran-testleri/yalitim.ts';

// Ekran testlerinin yalıtımı (5278, ekran-testleri/yalitim.ts): kapalıyken bugünkü düzen aynıdır, açıkken hata yolları iz bırakmaz.
// Yalıtımın kendisi ekran testinde denenir (ekran-testleri/yalitim.spec.ts).
const KOK = join(import.meta.dirname, '..');
type Yalitim = typeof yalitim;
const ilk = { ...process.env };
let sayac = 0;
// Modül ortamı yüklenirken okur: her deneme kendi ortamıyla yeniden yükler.
async function yukle(ortam: Record<string, string | undefined>): Promise<Yalitim> {
  for (const [ad, deger] of Object.entries(ortam)) if (deger === undefined) delete process.env[ad]; else process.env[ad] = deger;
  sayac += 1;
  return await import(`${join(KOK, 'ekran-testleri', 'yalitim.ts')}?deneme=${String(sayac)}`) as Yalitim;
}
afterEach(() => { for (const ad of Object.keys(process.env)) if (!(ad in ilk)) delete process.env[ad]; Object.assign(process.env, ilk); });

const liste = (yapilandirma: string, acik: boolean): string => execFileSync(process.execPath, [join('node_modules', '@playwright', 'test', 'cli.js'), 'test', '-c', yapilandirma, '--list'], {
  cwd: KOK, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, // Test robotu yalnız kendi adındaki veritabanıyla yüklenir; liste için bağlanılmaz.
  env: { ...ilk, TMIV2_PG_DATABASE: yapilandirma === 'ekran-testleri' ? 'tmiv2' : 'tmiv2_robot', TMIV2_EKRAN_YALITIM: acik ? '1' : '' },
}).replace(/^Total: .*$/m, '');

describe('5278 ekran testlerinin yalıtımı', () => {
  test('değişken yokken adres ve ortak sunucu bugünküdür; açıkken ortak sunucu yoktur', async () => {
    const kapali = await yukle({ TMIV2_EKRAN_YALITIM: undefined, TEST_PARALLEL_INDEX: '2' });
    assert.deepEqual([kapali.YALITIM, kapali.ADRES], [false, 'http://127.0.0.1:4101']);
    const acik = await yukle({ TMIV2_EKRAN_YALITIM: '1', TEST_PARALLEL_INDEX: '2' });
    assert.deepEqual([acik.YALITIM, acik.ADRES], [true, 'http://127.0.0.1:5121']);
  });

  for (const yapilandirma of ['ekran-testleri', 'ekran-testleri/benzetim/playwright.config.ts', 'ekran-testleri/benzetim/tiklama/playwright.config.ts', 'ekran-testleri/benzetim/telefon/playwright.config.ts']) {
    test(`test listesi iki düzende aynı: ${yapilandirma}`, () => {
      const kapali = liste(yapilandirma, false);
      assert.match(kapali, /›/);
      assert.equal(liste(yapilandirma, true), kapali);
    });
  }

  test('test ortamı değilse veritabanına bağlanmadan durur', async () => {
    for (const ortam of ['canli', undefined]) {
      const y = await yukle({ TMIV2_EKRAN_YALITIM: '1', TMIV2_ORTAM: ortam, TMIV2_PG_PORT: '1' });
      await assert.rejects(y.tesisAc(), /yalnız test ortamında/);
    }
  });

  test('kapıda yabancı sunucu varken veritabanına dokunmadan durur', async () => {
    const yabanci = createServer((_i, c) => { c.end('{}'); });
    await new Promise<void>((r) => { yabanci.listen(5171, '127.0.0.1', r); });
    try {
      const y = await yukle({ TMIV2_EKRAN_YALITIM: '1', TMIV2_ORTAM: 'test', TEST_PARALLEL_INDEX: '7', TMIV2_PG_PORT: '1' });
      await assert.rejects(y.tesisAc(), /kapısı dolu/);
    } finally { yabanci.close(); }
  });

  // Kurucu rolü yalnız CI'da ve yazarın denemesinde vardır. Göçsüz veritabanında sunucu hemen çıkar; bir milisaniyede de cevap veremez.
  for (const [durum, sureMs, neden] of [['hemen çıkarsa', undefined, /açılmadı \(tmiv2_ekran_8, çıkış \d+\): \S/], ['süresinde cevap vermezse', 1, /0\.001 sn'de açılmadı \(tmiv2_ekran_8\)/]] as const) {
    test(`sunucu ${durum} nedeni yazılır, kopya ve süreç kalmaz`, { skip: ilk['TMIV2_TEST_SABLON_KULLANICI'] ? false : 'kurucu rolü yok' }, async () => {
      const kurucu = new pg.Client({
        host: ilk['TMIV2_PG_HOST'], port: Number(ilk['TMIV2_PG_PORT']), database: 'postgres', user: ilk['TMIV2_TEST_SABLON_KULLANICI'], password: ilk['TMIV2_TEST_SABLON_PAROLA'],
      });
      await kurucu.connect();
      const sablon = `tmiv2_ekran_yalitim_${String(process.pid)}`;
      await kurucu.query(`CREATE DATABASE ${sablon} TEMPLATE template0`);
      try {
        const y = await yukle({ TMIV2_EKRAN_YALITIM: '1', TMIV2_ORTAM: 'test', TEST_PARALLEL_INDEX: '8', TMIV2_PG_DATABASE: sablon });
        await assert.rejects(y.tesisAc(sureMs), (h: Error) => { assert.match(h.message, neden); return true; });
        const { rows } = await kurucu.query("SELECT datname FROM pg_database WHERE datname = 'tmiv2_ekran_8'");
        assert.deepEqual(rows, []);
        await assert.rejects(fetch(y.ADRES));
      } finally {
        await kurucu.query(`DROP DATABASE ${sablon} WITH (FORCE)`);
        await kurucu.end();
      }
    });
  }
});
