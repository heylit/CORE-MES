import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { degisiklikListesiSorgusu, kayitListesiSorgusu } from '#paylasilan/sozlesme/denetim.ts';
import { degisiklikListesi, kayitListesi } from './servis.ts';

describe('denetim defterlerinin sıralaması (4814, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };
  before(async () => { ortam = await testVeritabaniKur('denetim_siralama'); });
  after(async () => { await ortam?.kaldir(); });

  test('komutlar ve değişiklikler zamana göre iki yönde dizilir; varsayılan en yeni üstte', async () => {
    const kayit: number[] = [];
    const degisiklik: number[] = [];
    for (const zaman of ['2026-01-02T00:00:00Z', '2026-01-03T00:00:00Z', '2026-01-01T00:00:00Z']) {
      kayit.push(Number((await o().sahip.tek<{ id: string }>("INSERT INTO denetim_kaydi (zaman, yontem, yol) VALUES ($1, 'POST', '/orn-siralama') RETURNING id", [zaman]))!.id));
      degisiklik.push(Number((await o().sahip.tek<{ id: string }>(
        `INSERT INTO denetim_degisiklik (zaman, tablo, anahtar, islem, alanlar) VALUES ($1, 'orn_siralama', '{"id": 1}', 'guncelle', '{"ad": {"eski": 1, "yeni": 2}}') RETURNING id`, [zaman]))!.id));
    }
    const kayitOku = (s: Record<string, unknown>) => o().vt.tx((db) => kayitListesi(db, kayitListesiSorgusu.parse({ yol: '/orn-siralama', ...s })));
    const degisiklikOku = (s: Record<string, unknown>) => o().vt.tx((db) => degisiklikListesi(db, degisiklikListesiSorgusu.parse({ tablo: 'orn_siralama', ...s })));
    for (const [id, oku] of [[kayit, kayitOku], [degisiklik, degisiklikOku]] as const) {
      const sira = async (s: Record<string, unknown>) => (await oku(s)).satirlar.map((x) => x.id);
      assert.deepEqual(await sira({}), [id[1], id[0], id[2]]);
      assert.deepEqual(await sira({ sirala: 'zaman' }), [id[2], id[0], id[1]]);
      assert.deepEqual(await sira({ sirala: 'zaman', yon: 'azalan' }), [id[1], id[0], id[2]]);
      await siralamaSayfalariniDene(['zaman'] as const, id, oku);
    }
    assert.equal(kayitListesiSorgusu.safeParse({ sirala: 'kisi' }).success, false);
  });
});
