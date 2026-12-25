import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));

describe('rota - şablon adımı değerleri göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => { ortam = await testSemasiAc('rotasablongoc'); klasor = await mkdtemp(join(tmpdir(), 'tmiv2-rotasablon-')); });
  after(async () => { if (klasor) await rm(klasor, { recursive: true, force: true }); await ortam?.kaldir(); });

  test('5089: var olan şablonların adımları aynen kalır, yeni alanlar boştur', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    const { ayar, sema, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith('_rota_sablon_adimi_degerleri.sql'));
    assert.ok(goc, 'göç bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });
    await sahip.sorgu(`WITH s AS (INSERT INTO rota_sablonu (ad) VALUES ('ORN eski') RETURNING id)
      INSERT INTO rota_sablon_adimi (sablon_id, sira, operasyon_tipi_id, ad) SELECT s.id, n, 1, 'Adım ' || n FROM s, generate_series(1, 3) n`);
    const oku = () => sahip.sorgu('SELECT sablon_id, sira, operasyon_tipi_id, ad FROM rota_sablon_adimi ORDER BY sablon_id, sira');
    const once = await oku();
    assert.ok(once.length >= 3);
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
    assert.deepEqual(await oku(), once);
    assert.equal((await sahip.tek<{ n: number }>(
      `SELECT count(*)::int AS n FROM rota_sablon_adimi WHERE fason OR num_nonnulls(istasyon_id, makine_id, fason_firma_id, termin_gun, hazirlik_dk, ayar_dk, islem_suresi_dk,
         degisim_suresi_dk, bekleme_dk, bagimlilik, devir_adedi, fire_payi_yuzde, cevrimde_parca) > 0`))?.n, 0);
  });
});
