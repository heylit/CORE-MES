import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { aralikAdetleriGetir, gunlukAralikAdetleriGetir, makineSayimAnlariGetir, standartSureleriGetir } from './sorgular/sureler/sorgular.ts';

// OEE ve pano bu okumaları her yenilemede yapar (4847). Süzgeç makine payının dışında kalırsa pay bütün sayımlar için hesaplanır ve süre
// kayıt sayısıyla uzar. Plan denetimi seq scan kapalıyken yapılır: boş tabloda planlayıcı taramayı seçer.
describe('makine sayımı zaman diziniyle okunur (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  before(async () => { ortam = await testVeritabaniKur('makinesayimidizin'); });
  after(async () => { await ortam?.kaldir(); });

  const BAS = '2026-12-01T00:00:00Z', BIT = '2026-12-02T00:00:00Z';
  const okumalar: [string, (db: Db) => Promise<unknown>][] = [
    ['makineSayimAnlari', (db) => makineSayimAnlariGetir(db, [1], BAS, BIT)],
    ['aralikAdetleri', (db) => aralikAdetleriGetir(db, 'makine', [1], BAS, BIT)],
    ['gunlukAralikAdetleri', (db) => gunlukAralikAdetleriGetir(db, 'makine', [1], [BAS, BIT])],
    ['standartSureler', (db) => standartSureleriGetir(db, 'makine', [1], BAS, BIT)],
  ];
  for (const [ad, oku] of okumalar) {
    test(`${ad}: sayım yalnız pencere için okunur`, async () => {
      if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
      const plan = await ortam.sahip.tx(async (db) => {
        await db.sorgu('SET LOCAL enable_seqscan = off');
        let satirlar: string[] = [];
        const aciklayan: Db = Object.assign(Object.create(db) as Db, {
          sorgu: async (sql: string, p?: unknown[]) => {
            satirlar = (await db.sorgu<{ 'QUERY PLAN': string }>(`EXPLAIN ${sql}`, p)).map((s) => s['QUERY PLAN']);
            return [];
          },
        });
        await oku(aciklayan);
        return satirlar.join('\n');
      });
      assert.match(plan, /uretim_sayimi_zaman_idx[^\n]*\n\s*Index Cond: \(\(zaman >= [^\n]*\) AND \(zaman < /);
    });
  }
});
