import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Db } from '#cekirdek/db.ts';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc, testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { DURUS_ANAHTARLARI } from '#paylasilan/sozlesme/durus-nedenleri-sabitleri.ts';
import { durusNedeniGuncelle, durusNedenleriniListele } from './servis.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const anahtarlar = async (db: Pick<Db, 'sorgu'>): Promise<Record<string, string>> =>
  Object.fromEntries((await db.sorgu<{ anahtar: string; yer: string }>("SELECT anahtar, kod || ' ' || ad AS yer FROM durus_nedeni WHERE anahtar IS NOT NULL")).map((s) => [s.anahtar, s.yer]));

describe('5356: duruş nedeninin değişmeyen anahtarı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  before(async () => { ortam = await testVeritabaniKur('durus_anahtar'); });
  after(async () => { await ortam?.kaldir(); });

  test('kurulum listesinde her anahtar kendi nedenindedir', async () => {
    const l = await anahtarlar(ortam!.vt);
    assert.deepEqual(l, {
      bakim: 'D-08 Bakım', mola: 'D-09 Yemek Molası', ariza: 'D-02 Makine Arızası', takim: 'D-04 Takım Uç Değiştirme-Takım Sökme',
      kalite: 'D-05 Sonraki Operasyon İçin Makine Bekleme(Kalite Onay)', malzeme: 'D-01 Malzeme Bekleme (Depodan)',
    });
    assert.deepEqual(Object.keys(l).sort(), [...DURUS_ANAHTARLARI].sort());
  });

  test('numara, ad ve aktiflik değişince anahtar aynı satırda kalır; aynı anahtar ikinci satıra, tanınmayan anahtar hiçbir satıra yazılmaz', async () => {
    const vt = ortam!.vt, bul = async () => (await durusNedenleriniListele(vt, { yalnizAktif: false })).find((n) => n.anahtar === 'bakim')!;
    const n = await bul();
    await vt.tx((db) => durusNedeniGuncelle(db, n.id, { kod: 'ORN-1', ad: 'ORN Başka ad', kategori: 'planli', aktif: false, surum: n.surum }));
    const y = await bul();
    assert.deepEqual([y.id, y.kod, y.aktif], [n.id, 'ORN-1', false]);
    const dene = (anahtar: string) => vt.sorgu("UPDATE durus_nedeni SET anahtar = $1 WHERE kod = 'D-07'", [anahtar]);
    await assert.rejects(dene('bakim'), /durus_nedeni_anahtar_benzersiz/);
    await assert.rejects(dene('orn'), /durus_nedeni_anahtar_degeri/);
  });

  test('yöneticinin değiştirdiği listede göç: aktif olan öne geçer, yeni adlı satır bulunur, konusu ya da kategorisi değişen numara anahtar almaz', async () => {
    const eski = await testSemasiAc('durusanahtargoc');
    const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-durusanahtar-'));
    try {
      const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort(), goc = hepsi.find((ad) => ad.endsWith('_durus_nedenleri_anahtar.sql'));
      assert.ok(goc, 'anahtar göçü bulunamadı');
      for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
      await gocleriUygula(eski.ayar, klasor, { sema: eski.sema });
      await eski.vt.sorgu(`UPDATE durus_nedeni n SET ad = y.ad, kategori = y.kategori, aktif = y.aktif, cagri_ekibi = NULL, cagri_gecikme_dk = NULL
        FROM (VALUES ('D-08', 'Planlı bakım', 'planli', false), ('D-13', 'Bakım', 'planli', true), ('D-09', 'ORN Yemek arası', 'planli', true),
          ('D-02', 'ORN Eğitim', 'plansiz', true), ('D-04', 'ORN Takım', 'planli', true)) AS y (kod, ad, kategori, aktif) WHERE n.kod = y.kod`);
      // Değişiklik defteri tetiği (5047) göçten önce kurulmuş olabilir: doldurma deftere düşmez, tetik göçten sonra çalışır.
      await eski.sahip.sorgu('CREATE TABLE orn_defter (id int); CREATE FUNCTION orn_defter_yaz() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO orn_defter VALUES (NEW.id); RETURN NULL; END $$');
      await eski.sahip.sorgu('CREATE TRIGGER orn_degisiklik AFTER UPDATE ON durus_nedeni FOR EACH ROW EXECUTE FUNCTION orn_defter_yaz()');
      await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
      assert.deepEqual(await gocleriUygula(eski.ayar, klasor, { sema: eski.sema }), [goc]);
      assert.deepEqual(await anahtarlar(eski.vt), {
        bakim: 'D-13 Bakım', mola: 'D-09 ORN Yemek arası', kalite: 'D-05 Sonraki Operasyon İçin Makine Bekleme(Kalite Onay)', malzeme: 'D-01 Malzeme Bekleme (Depodan)',
      });
      const defter = async () => (await eski.sahip.sorgu('SELECT id FROM orn_defter')).length;
      assert.equal(await defter(), 0);
      await eski.sahip.sorgu("UPDATE durus_nedeni SET sira = sira WHERE kod = 'D-01'");
      assert.equal(await defter(), 1);
    } finally {
      await rm(klasor, { recursive: true, force: true });
      await eski.kaldir();
    }
  });
});
