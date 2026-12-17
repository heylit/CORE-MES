import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

// Terminal sayaçları (4564) ve Etiketler penceresi (4569) emrin bir istasyondan teslimlerini her yenilemede okur; dizin yokken tablo taranıyordu.
// Plan denetimi seq scan kapalıyken yapılır: boş tabloda planlayıcı taramayı seçer, burada yalnız dizinin bu sorgulara uyduğu ölçülür.
describe('stok_teslim emir ve kaynak dizini (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  before(async () => { ortam = await testVeritabaniKur('teslimemirdizin'); });
  after(async () => { await ortam?.kaldir(); });

  const vt = () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.sahip;
  };

  test('dizin tanımı: emir, kaynak konum, id; yalnız yolda ve teslim', async () => {
    const s = await vt().tek<{ tanim: string }>(
      `SELECT indexdef AS tanim FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'stok_teslim_emir_kaynak_idx'`);
    assert.ok(s, 'stok_teslim_emir_kaynak_idx yok');
    assert.match(s.tanim, /ON \S*stok_teslim USING btree \(uretim_emri_id, kaynak_konum_id, id\) WHERE \(durum = ANY \(ARRAY\['yolda'::text, 'teslim'::text\]\)\)$/);
  });

  test('sayaç toplamı ve Etiketler listesi bu dizinle okunur', async () => {
    const kosul = `t.kaynak_konum_id = 7 AND t.uretim_emri_id = 3 AND t.durum IN ('yolda', 'teslim')`;
    const [toplam, liste] = await vt().tx(async (db) => {
      await db.sorgu('SET LOCAL enable_seqscan = off');
      const plan = async (sql: string) => (await db.sorgu<{ 'QUERY PLAN': string }>(`EXPLAIN ${sql}`)).map((s) => s['QUERY PLAN']).join('\n');
      return [
        await plan(`SELECT t.malzeme_id, sum(t.miktar) FROM stok_teslim t WHERE ${kosul} GROUP BY t.malzeme_id`),
        await plan(`SELECT t.* FROM stok_teslim t WHERE ${kosul} ORDER BY t.id DESC LIMIT 200`),
      ];
    });
    assert.match(toplam, /stok_teslim_emir_kaynak_idx/);
    assert.match(liste, /Index Scan Backward using stok_teslim_emir_kaynak_idx/);
    assert.doesNotMatch(liste, /Sort/, "yeni önce sırası dizinden gelir, ayrıca sıralanmaz");
  });
});
