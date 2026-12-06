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
import { hazirVeriyiDoldur } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const TASIMA_GOCU = '_arkon_hazir_veri_tasima.sql';

interface Ortam { ortam: TestVeritabani; klasor: string; goc: string; kisiId: number }

// Taşıma göçünden önceki şema kurulur (hazır veri tablosu dahil); taşıma henüz uygulanmaz.
async function hazirla(): Promise<Ortam> {
  const ortam = await testSemasiAc('hzrveri');
  const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-hzrveri-'));
  const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
  const goc = hepsi.find((ad) => ad.endsWith(TASIMA_GOCU)) ?? '';
  assert.ok(goc, 'taşıma göçü bulunamadı');
  for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
  await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  const kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'deneme-yonetici', parola: 'dogru-parola-1' }));
  return { ortam, klasor, goc, kisiId };
}

// Göç öncesi biçimde (hazır veri gövdede) ORN paketleri ve hazır verisi olmayan öteki belgeler.
const PAKETLER: Record<string, unknown> = {
  'ORN-P1': { id: 'ORN-P1', no: 'ORN-1', derived: { 'model+imza': { kind: 'STEP', fa: 2, D: { svg: '<svg/>', w: 4, h: 3 }, V: { meshes: [{ p: { $blob: 'b'.repeat(64), t: 'f32', n: 20000 } }] } }, 'pdf:ozet#1': { items: [{ s: 'ORN-Ø10', x: 1 }] } } },
  'ORN-P2': { id: 'ORN-P2', no: 'ORN-2', derived: {} },
  'ORN-P3': { id: 'ORN-P3', no: 'ORN-3' },
  'ORN-P4': { id: 'ORN-P4', no: 'ORN-4', derived: null },
};

describe('Arkon hazır verisinin ayrı tabloya taşıma göçü (4232-4, gerçek PostgreSQL)', () => {
  let o: Ortam | undefined;
  const al = (): Ortam => { if (!o) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return o; };
  beforeEach(async () => { o = await hazirla(); });
  afterEach(async () => {
    if (o) { await rm(o.klasor, { recursive: true, force: true }); await o.ortam.kaldir(); }
    o = undefined;
  });

  const kur = async (x: Ortam) => {
    let surum = 100;
    for (const [kimlik, govde] of Object.entries(PAKETLER)) await x.ortam.vt.tx((db) => sorgular.belgeYaz(db, 'pkgs', kimlik, govde, ++surum, x.kisiId));
    await x.ortam.vt.tx((db) => sorgular.belgeYaz(db, 'results', 'ORN-R1', { id: 'ORN-R1', derived: { a: 1 } }, 7, x.kisiId));
  };
  const okunan = async (x: Ortam) => x.ortam.vt.tx(async (db) => {
    const satirlar = await sorgular.belgeler(db, 'pkgs');
    const hazir = await sorgular.hazirVerileri(db, satirlar.map((s) => s.kimlik));
    return Object.fromEntries(satirlar.map((s) => [s.kimlik, { surum: s.surum, govde: hazirVeriyiDoldur(s.govde, hazir) }]));
  });

  test('taşıma: hazır veri satırlara gider, gövdede işaret kalır; okunan belge ve sürüm değişmez; yedek alınır; öteki depo dokunulmaz', async () => {
    const x = al();
    await kur(x);
    const once = await okunan(x);
    await copyFile(join(GOC_KLASORU, x.goc), join(x.klasor, x.goc));
    await gocleriUygula(x.ortam.ayar, x.klasor, { sema: x.ortam.sema });
    assert.deepEqual(await okunan(x), once);
    const ham = await x.ortam.vt.tx((db) => sorgular.belge(db, 'pkgs', 'ORN-P1'));
    assert.deepEqual((ham?.govde as { derived: unknown }).derived, { $hazir: 'ORN-P1', s: 101 });
    assert.deepEqual((await x.ortam.vt.tx((db) => sorgular.belge(db, 'pkgs', 'ORN-P2')))?.govde, { id: 'ORN-P2', no: 'ORN-2', derived: { $hazir: 'ORN-P2', s: 102 } });
    assert.deepEqual((await x.ortam.vt.tx((db) => sorgular.belge(db, 'pkgs', 'ORN-P3')))?.govde, PAKETLER['ORN-P3']);
    assert.deepEqual((await x.ortam.vt.tx((db) => sorgular.belge(db, 'pkgs', 'ORN-P4')))?.govde, PAKETLER['ORN-P4']);
    assert.deepEqual((await x.ortam.vt.tx((db) => sorgular.belge(db, 'results', 'ORN-R1')))?.govde, { id: 'ORN-R1', derived: { a: 1 } });
    const yedek = await x.ortam.vt.sorgu<{ kimlik: string }>('SELECT kimlik FROM arkon_hazir_veri_yedek_4232 ORDER BY kimlik');
    assert.deepEqual(yedek.map((y) => y.kimlik), ['ORN-P1', 'ORN-P2']);
    assert.deepEqual(await x.ortam.vt.tx((db) => sorgular.dosyayiAnanBelgeler(db, 'b'.repeat(64))), [{ depo: 'pkgs', kimlik: 'ORN-P1' }]);
  });

  test('geri dönüş SQL\'i gövdeyi taşıma öncesine eşit geri getirir; taşımadan sonra yazılan hazır veri de geri gelir', async () => {
    const x = al();
    await kur(x);
    const govdeler = async () => Object.fromEntries((await x.ortam.vt.sorgu<{ kimlik: string; govde: unknown }>("SELECT kimlik, govde FROM arkon_belge WHERE depo = 'pkgs'")).map((s) => [s.kimlik, s.govde]));
    const once = await govdeler();
    await copyFile(join(GOC_KLASORU, x.goc), join(x.klasor, x.goc));
    await gocleriUygula(x.ortam.ayar, x.klasor, { sema: x.ortam.sema });
    assert.notDeepEqual(await govdeler(), once);
    // Taşımadan sonra sunucu yazımı (kurallar.ts hazirVeriyiBol): yeni paket satırlarda, gövdede işaret.
    const yeni = { 'yeni+imza': { kind: 'STEP', fa: 1 } };
    await x.ortam.vt.tx(async (db) => {
      await sorgular.belgeYaz(db, 'pkgs', 'ORN-P5', { id: 'ORN-P5', derived: { $hazir: 'ORN-P5', s: 200 } }, 200, x.kisiId);
      await sorgular.hazirVeriYaz(db, 'ORN-P5', { tur: 'yaz', derived: yeni });
    });
    await x.ortam.vt.sorgu(sorgular.HAZIR_VERI_GERI_DONUS_SQL);
    assert.deepEqual(await govdeler(), { ...once, 'ORN-P5': { id: 'ORN-P5', derived: yeni } });
  });
});
