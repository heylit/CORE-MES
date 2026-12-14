import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4471 T5: "Gönderilemez işi gerekçeyle gönderme" anahtarını kaldıran göç. Değerler uydurmadır.
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '_arkon_eksikle_anahtari.sql';

interface Ortam { ortam: TestVeritabani; klasor: string; goc: string; kisi: number }

async function hazirla(): Promise<Ortam> {
  const ortam = await testSemasiAc('arkeksgoc');
  const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-arkeksgoc-'));
  const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
  const goc = hepsi.find((ad) => ad.endsWith(GOC)) ?? '';
  assert.ok(goc, 'eksikle göçü bulunamadı');
  for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
  await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'deneme-yonetici', parola: 'dogru-parola-1' }));
  return { ortam, klasor, goc, kisi };
}
async function gocuUygula(o: Ortam): Promise<void> {
  await copyFile(join(GOC_KLASORU, o.goc), join(o.klasor, o.goc));
  await gocleriUygula(o.ortam.ayar, o.klasor, { sema: o.ortam.sema });
}
const belgeYaz = (o: Ortam, depo: string, kimlik: string, govde: unknown) => o.ortam.sahip.sorgu(
  'INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) VALUES ($1, $2, $3, 7, $4)', [depo, kimlik, JSON.stringify(govde), o.kisi]);
const belge = async (o: Ortam, depo: string, kimlik: string) => o.ortam.sahip.tek<{ govde: Record<string, unknown>; surum: number }>(
  'SELECT govde, surum::float8 AS surum FROM arkon_belge WHERE depo = $1 AND kimlik = $2', [depo, kimlik]);
const ayarlar = (o: Ortam) => o.ortam.sahip.sorgu<{ anahtar: string; deger: unknown }>("SELECT anahtar, deger FROM ayar WHERE anahtar LIKE 'uretim-emirleri.%' ORDER BY anahtar");

describe('arkon eksikle anahtarı göçü (4471 T5, gerçek PostgreSQL)', () => {
  let o: Ortam | undefined;
  const al = (): Ortam => { if (!o) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return o; };
  beforeEach(async () => { o = await hazirla(); });
  afterEach(async () => {
    if (o) { await rm(o.klasor, { recursive: true, force: true }); await o.ortam.kaldir(); }
    o = undefined;
  });

  for (const eksikle of [true, false] as const) {
    test(`eksikle ${String(eksikle)}: anahtar kalkar, politikanın öteki alanları, öteki belgeler ve başlatma/elle ayarları aynen kalır`, async () => {
      const x = al();
      const v = { approval: true, eksikle, fpRule: 'hep', kart: { a: 1 } };
      await belgeYaz(x, 'kv', 'policy', { v, not: 'ORN-politika' });
      await belgeYaz(x, 'kv', 'mode', { v: { eksikle: true } });
      await belgeYaz(x, 'pkgs', 'ORN-1', { id: 'ORN-1', eksikle: true, history: [{ v: 1, eksikle: { m: ['Teknik resim'], g: 'ORN' } }] });
      await x.ortam.sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES
           ('uretim-emirleri.terminal-kartsiz-baslatma', '"sor"'::jsonb, $1), ('uretim-emirleri.elle-engel-makine-dolu', '"gec"'::jsonb, $1)
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [x.kisi]);
      const ayarOnce = await ayarlar(x);
      const modOnce = await belge(x, 'kv', 'mode');
      const paketOnce = await belge(x, 'pkgs', 'ORN-1');
      await gocuUygula(x);
      const sonra = await belge(x, 'kv', 'policy');
      const { eksikle: _kalkan, ...kalan } = v;
      assert.deepEqual(sonra?.govde, { v: kalan, not: 'ORN-politika' });
      assert.ok((sonra?.surum ?? 0) > 7, 'sürüm artar (açık ekran yeniden okur)');
      assert.deepEqual(await belge(x, 'kv', 'mode'), modOnce);
      assert.deepEqual(await belge(x, 'pkgs', 'ORN-1'), paketOnce, 'paket ve geçmişteki eksikle izi değişmez');
      assert.deepEqual(await ayarlar(x), ayarOnce);
    });
  }

  test('anahtar yoksa ya da politika belgesi yoksa hiçbir şey değişmez', async () => {
    const x = al();
    await belgeYaz(x, 'kv', 'policy', { v: { approval: false } });
    const once = await belge(x, 'kv', 'policy');
    await gocuUygula(x);
    assert.deepEqual(await belge(x, 'kv', 'policy'), once);
  });

  test('politika belgesi hiç yoksa göç hata vermez', async () => {
    const x = al();
    await gocuUygula(x);
    assert.equal(await belge(x, 'kv', 'policy'), null);
  });
});
