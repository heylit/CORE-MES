import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc, testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { islemMi } from '#paylasilan/islemler.ts';
import { yoneticiOlustur } from './disari.ts';

const ISLEM = 'kalite-merkezi.geri-yukle';
const PAROLA = 'dogru-parola-1';
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const KALDIRMA_GOCU = '_kisiler_kalite_geri_yukle_kaldir.sql';
const TABLOLAR = ['rol_islemi', 'kisi_islemi', 'kisi_islem_kisiti'] as const;
// Göç dosyasının başında yazılı geri dönüş; test yolun gerçekten geri yazdığını ölçer.
const GERI_DONUS = TABLOLAR.map((t) =>
  `INSERT INTO ${t} SELECT (jsonb_populate_record(NULL::${t}, satir)).* FROM kisiler_islem_goc_yedek WHERE goc = '5364' AND tablo = '${t}' ON CONFLICT DO NOTHING;`).join('\n');

describe('5364: kalite yedeğini geri yükleme işlemini kaldırma göçü (gerçek PostgreSQL, göçten önceki şema)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı kurulmadı.'); return ortam.vt; };
  const say = async (tablo: string, islem: string): Promise<number> =>
    (await vt().tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${tablo} WHERE islem = $1`, [islem]))?.n ?? -1;

  before(async () => {
    ortam = await testSemasiAc('kmgeri');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-kmgeri-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(KALDIRMA_GOCU)) ?? '';
    assert.ok(goc, 'kaldırma göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  after(async () => { await ortam?.kaldir(); if (klasor) await rm(klasor, { recursive: true, force: true }); });

  test('göç rol (özel rol dahil), kişi ve kısıt satırlarını yedeğe yazıp siler, başka işleme dokunmaz; yazılı geri dönüş satırları geri getirir', async () => {
    await vt().tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: 'Deneme KG1', kullaniciAdi: 'kg1-yonetici', parola: PAROLA });
      const depo = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'depo'");
      const ozel = await db.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('deneme_ozel', 'Deneme özel rol') RETURNING id");
      await db.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $3), ($2, $3) ON CONFLICT DO NOTHING', [depo?.id, ozel?.id, ISLEM]);
      await db.sorgu('INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, $2, $1), ($1, $3, $1)', [kisi, ISLEM, 'sayfa.ayarlar']);
      await db.sorgu('INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, $2, $1), ($1, $3, $1)', [kisi, ISLEM, 'sayfa.ayarlar']);
    });
    const onceki = new Map<string, number>();
    for (const t of TABLOLAR) onceki.set(t, await say(t, ISLEM));
    assert.ok((onceki.get('rol_islemi') ?? 0) >= 2);
    const oncekiOee = await say('rol_islemi', 'sayfa.oee');

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    await gocleriUygula(ortam!.ayar, klasor, { sema: ortam!.sema });

    for (const t of TABLOLAR) assert.equal(await say(t, ISLEM), 0, `${t} temizlenmeli`);
    assert.equal(await say('rol_islemi', 'sayfa.oee'), oncekiOee, 'başka rol işlemi kalır');
    assert.equal(await say('kisi_islemi', 'sayfa.ayarlar'), 1, 'başka ek işlem kalır');
    assert.equal(await say('kisi_islem_kisiti', 'sayfa.ayarlar'), 1, 'başka kişi kısıtı kalır');
    for (const t of TABLOLAR) {
      const yedek = await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM kisiler_islem_goc_yedek WHERE goc = '5364' AND tablo = $1", [t]);
      assert.equal(yedek?.n, onceki.get(t), `${t} yedekte olmalı`);
    }

    await vt().tx(async (db) => { await db.sorgu(GERI_DONUS); });
    for (const t of TABLOLAR) assert.equal(await say(t, ISLEM), onceki.get(t), `${t} geri gelmeli`);
  });

  test('işlem listede yok: ek işlem olarak yeniden verilemez', () => {
    assert.equal(islemMi(ISLEM), false);
  });
});

describe('5364: satır yokken göç (boş kurulum, gerçek PostgreSQL)', () => {
  test('göç satır olmadan da geçer, yedeğe satır yazmaz', async () => {
    const ortam = await testVeritabaniKur('kmgeribos');
    try {
      const kalan = await ortam.vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM kisi_islemi WHERE islem = $1", [ISLEM]);
      const yedek = await ortam.vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM kisiler_islem_goc_yedek WHERE goc = '5364' AND tablo <> 'rol_islemi'");
      assert.deepEqual([kalan?.n, yedek?.n], [0, 0]);
    } finally { await ortam.kaldir(); }
  });
});
