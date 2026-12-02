import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc, testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { islemMi } from '#paylasilan/islemler.ts';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { yoneticiOlustur } from './disari.ts';

const ISLEM = 'sayfa.kaynak-izi';
const PAROLA = 'dogru-parola-1';
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const KALDIRMA_GOCU = '_kisiler_kaynak_izi_kaldir.sql';
const TABLOLAR = ['rol_islemi', 'kisi_islemi', 'kisi_islem_kisiti'] as const;
// Kart 4078 DEVIR.md'deki geri dönüş sorgusu; test yazılı yolun gerçekten geri yazdığını ölçer.
const GERI_DONUS = TABLOLAR.map((t) =>
  `INSERT INTO ${t} SELECT (jsonb_populate_record(NULL::${t}, satir)).* FROM kisiler_islem_goc_yedek WHERE goc = '4078' AND tablo = '${t}' ON CONFLICT DO NOTHING;`).join('\n');

describe('4078: Kaynak 360 kaldırma göçü (gerçek PostgreSQL, göçten önceki şema)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı kurulmadı.'); return ortam.vt; };
  const say = async (tablo: string, islem: string): Promise<number> =>
    (await vt().tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${tablo} WHERE islem = $1`, [islem]))?.n ?? -1;

  before(async () => {
    ortam = await testSemasiAc('kizkaldir');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-kizkaldir-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(KALDIRMA_GOCU)) ?? '';
    assert.ok(goc, 'kaynak-izi kaldırma göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  after(async () => { await ortam?.kaldir(); if (klasor) await rm(klasor, { recursive: true, force: true }); });

  test('KK-1: göç sayfa.kaynak-izi satırlarını yedeğe yazıp siler, başka işleme dokunmaz; yazılı geri dönüş satırları geri getirir', async () => {
    await vt().tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: 'Deneme KK1', kullaniciAdi: 'kk1-yonetici', parola: PAROLA });
      const rol = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'depo'");
      await db.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [rol?.id, ISLEM]);
      await db.sorgu('INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, $2, $1), ($1, $3, $1)', [kisi, ISLEM, 'sayfa.ayarlar']);
      await db.sorgu('INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, $2, $1), ($1, $3, $1)', [kisi, ISLEM, 'sayfa.ayarlar']);
    });
    const oncekiOee = await say('rol_islemi', 'sayfa.oee');

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    await gocleriUygula(ortam!.ayar, klasor, { sema: ortam!.sema });

    for (const t of TABLOLAR) assert.equal(await say(t, ISLEM), 0, `${t} temizlenmeli`);
    assert.equal(await say('rol_islemi', 'sayfa.oee'), oncekiOee, 'başka rol işlemi kalır');
    assert.equal(await say('kisi_islemi', 'sayfa.ayarlar'), 1, 'başka ek işlem kalır');
    assert.equal(await say('kisi_islem_kisiti', 'sayfa.ayarlar'), 1, 'başka kişi kısıtı kalır');
    const yedek = await vt().sorgu<{ tablo: string }>("SELECT tablo FROM kisiler_islem_goc_yedek WHERE goc = '4078'");
    // Sıra JS'te: veritabanının harf sıralaması ortama göre '_' ile 'i'yi farklı dizer.
    assert.deepEqual(yedek.map((y) => y.tablo).sort(), ['kisi_islem_kisiti', 'kisi_islemi', 'rol_islemi']);

    await vt().tx(async (db) => { await db.sorgu(GERI_DONUS); });
    for (const t of TABLOLAR) assert.equal(await say(t, ISLEM), 1, `${t} geri gelmeli`);
  });
});

describe('4078: Kaynak 360 menüde ve sunucuda yok (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance | undefined;

  before(async () => {
    ortam = await testVeritabaniKur('kizyok');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('KK-2: sayfa menüde ve işlem listesinde yok (ek işlem olarak verilemez); uçlar yöneticiye de 404', async () => {
    const sayfalar: ReadonlyArray<{ yol: string; islem: string }> = SAYFALAR;
    assert.equal(sayfalar.some((s) => s.yol === '/kaynak-izi' || s.islem === ISLEM), false);
    assert.equal(islemMi(ISLEM), false);
    const kullaniciAdi = 'kk2-yonetici';
    await ortam!.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme KK2', kullaniciAdi, parola: PAROLA }));
    const giris = await app!.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200, giris.body);
    const cookie = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    for (const url of ['/api/kaynak-izi/kaynaklar', '/api/kaynak-izi/istasyonlar/1', '/api/kaynak-izi/kisiler/1']) {
      assert.equal((await app!.inject({ method: 'GET', url, headers: { cookie } })).statusCode, 404, url);
    }
  });
});
