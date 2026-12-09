import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

const GERCEK_KLASOR = fileURLToPath(new URL('../../gocler/', import.meta.url));

// 4248 K: göç kaynak değerlerini değiştirmez; elle ilk değeri bugünkü davranıştır (SmartES kaynaklıda kapalı, terminalde açık), istasyona
// uyan makinede boş. Veriler uydurmadır.
describe('üretim kaynağı elle göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  const acik = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  before(async () => {
    ortam = await testSemasiAc('gocuke');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-gocuke-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('dolu veritabanında kaynaklar aynen kalır; elle smartes istasyon/makinede false, terminalde true, istasyona uyan makinede boş', async () => {
    const hepsi = (await readdir(GERCEK_KLASOR)).filter((ad) => ad.endsWith('.sql')).sort();
    const sira = hepsi.findIndex((ad) => ad.endsWith('_istasyonlar_uretim_kaynagi_elle.sql'));
    assert.equal(sira > 0, true, 'elle göçü bulunamadı');
    for (const ad of hepsi.slice(0, sira)) await copyFile(join(GERCEK_KLASOR, ad), join(klasor, ad));
    const { ayar, sema, sahip } = acik();
    await gocleriUygula(ayar, klasor, { sema });
    const im = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('IM1', 'Deneme') RETURNING id"))!.id;
    const ist = async (kod: string, kaynak: string) => (await sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, sayim_kaynagi, sayim_kaynagi_gecerlilik) VALUES ($1, 'Deneme', $2, $3, now()) RETURNING id", [kod, im, kaynak]))!.id;
    const t = await ist('IST-T', 'terminal');
    const s = await ist('IST-S', 'smartes');
    const mak = async (kod: string, istasyon: number, kaynak: string | null) => (await sahip.tek<{ id: number }>(
      'INSERT INTO makine (kod, ad, istasyon_id, uretim_kaynagi, uretim_kaynagi_gecerlilik) VALUES ($1, $2, $3, $4::text, CASE WHEN $4::text IS NULL THEN NULL ELSE now() END) RETURNING id',
      [kod, 'Deneme', istasyon, kaynak]))!.id;
    const mt = await mak('MK-T', s, 'terminal');
    const ms = await mak('MK-S', t, 'smartes');
    const mu = await mak('MK-U', s, null);

    for (const ad of hepsi.slice(sira, sira + 1)) await copyFile(join(GERCEK_KLASOR, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });
    assert.deepEqual(await sahip.sorgu('SELECT id, sayim_kaynagi AS k, elle_giris AS e FROM istasyon ORDER BY id'), [
      { id: t, k: 'terminal', e: true }, { id: s, k: 'smartes', e: false },
    ]);
    assert.deepEqual(await sahip.sorgu('SELECT id, uretim_kaynagi AS k, elle_giris AS e FROM makine ORDER BY id'), [
      { id: mt, k: 'terminal', e: true }, { id: ms, k: 'smartes', e: false }, { id: mu, k: null, e: null },
    ]);
  });
});
