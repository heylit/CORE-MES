import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Db } from '#cekirdek/db.ts';
import { vtSureDoldu } from '#cekirdek/db.ts';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { donemKilitle } from './servis.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const YARIS_GOCU = '_finans_donem_kilidi_yarisi.sql';
const KISIT = 'finans_donem_kilitli';
const BUGUN = '2026-12-15';

// Ay kilidi ile kayıt yazma aynı anda gelir. Kimin beklediği zamanla değil pg_blocking_pids ile ölçülür. Kayıtlar uydurmadır.
describe('finans ay kilidi ile yazılmakta olan kayıt (5303, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let kisi = 0, firma = 0;
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };

  const fatura = (db: Db, tarih: string) => db.tek<{ id: number }>(
    `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, olusturan_id)
     VALUES ('gelir', 'fatura', 'urun_satisi', $1, $2, '2027-12-31', 'TRY', 1, 1000, 20, $3) RETURNING id`, [firma, tarih, kisi]);
  const cek = (db: Db, tarih: string) => db.tek<{ id: number }>(
    `INSERT INTO finans_cek (yon, tur, firma_id, duzenleme_tarihi, vade, para_birimi, kur, tutar, durum, olusturan_id)
     VALUES ('alinan', 'cek', $1, $2, '2027-12-31', 'TRY', 1, 100, 'portfoy', $3) RETURNING id`, [firma, tarih, kisi]);
  const kiymet = (db: Db, tarih: string) => db.tek<{ id: number }>(
    "INSERT INTO finans_sabit_kiymet (ad, bedel, kur, alis_tarihi, omur_ay, olusturan_id) VALUES ('ORN', 1200, 1, $1, 12, $2) RETURNING id", [tarih, kisi]);
  const butce = (db: Db, tarih: string) => db.tek<{ id: number }>(
    "INSERT INTO finans_butce (kategori, baslangic_ayi, aylik_tutar, olusturan_id) VALUES ('kira', $1, 100, $2) RETURNING 1 AS id", [`${tarih.slice(0, 7)}-01`, kisi]);
  const YAZANLAR = { fatura, cek, kiymet, butce } as const;

  const kisit = async (is: Promise<unknown>): Promise<string | null> => {
    try { await is; return null; } catch (h) { return (h as { constraint?: string }).constraint ?? String((h as Error).message); }
  };
  const kilitleTx = (db: Db, donem: string) => donemKilitle(db, { id: kisi } as Kullanici, { donem, neden: 'ORN deneme' }, BUGUN, () => {});
  const kilitle = (donem: string) => vt().tx((db) => kilitleTx(db, donem));
  const satirSayisi = async (donem: string) => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM finans_donem_kilidi WHERE donem = $1', [donem]))!.n;
  const pid = async (db: Db) => (await db.tek<{ p: number }>('SELECT pg_backend_pid() AS p'))!.p;
  const bekle = async (kosul: () => Promise<boolean>, ne: string) => {
    for (let i = 0; i < 250; i += 1) { if (await kosul()) return; await new Promise((r) => { setTimeout(r, 20); }); }
    assert.fail(ne);
  };
  const beklettigi = async (p: number) => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [p]))!.n;

  before(async () => {
    ortam = await testSemasiAc('finans_kilit_yarisi');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-kilit-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(YARIS_GOCU));
    assert.ok(goc, 'yarış göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    kisi = (await vt().tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Deneme') RETURNING id"))!.id;
    firma = (await vt().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Firma', 'ikisi', $1) RETURNING id", [kisi]))!.id;
    // Göçten önce konmuş kilit.
    await vt().sorgu("INSERT INTO finans_donem_kilidi (donem, islem, kisi_id) VALUES ('2025-03', 'kilitle', $1)", [kisi]);
    await gocleriUygula(ortam.ayar, GOC_KLASORU, { sema: ortam.sema });
  });
  after(async () => { await ortam?.kaldir(); if (klasor !== '') await rm(klasor, { recursive: true, force: true }); });

  test('göçten önce konmuş kilit göçten sonra da tutar; açık ay açık kalır', async () => {
    for (const [ad, yaz] of Object.entries(YAZANLAR)) assert.equal(await kisit(yaz(vt(), '2025-03-10')), KISIT, ad);
    for (const [ad, yaz] of Object.entries(YAZANLAR)) assert.equal(await kisit(yaz(vt(), '2025-04-10')), null, ad);
  });

  test('kayıt yazılırken gelen kilitleme onun bitmesini bekler; kayıt ayın içinde sayılır, sonraki kayıt reddedilir', async () => {
    for (const [i, [ad, yaz]] of Object.entries(YAZANLAR).entries()) {
      const ay = `2025-${String(i + 5).padStart(2, '0')}`;
      let kilit: Promise<unknown> = Promise.resolve();
      await vt().tx(async (db) => {
        await yaz(db, `${ay}-10`);
        kilit = kilitle(ay);
        const p = await pid(db);
        await bekle(async () => await beklettigi(p) === 1, `${ad}: kilitleme yazılmakta olan kaydı beklemedi`);
        assert.equal(await satirSayisi(ay), 0, ad);
      });
      assert.deepEqual(await kilit, { donem: ay, kilitli: true }, ad);
      assert.equal(await kisit(yaz(vt(), `${ay}-11`)), KISIT, ad);
    }
  });

  test('kilitleme sürerken gelen kayıt bekler ve reddedilir; öteki aya yazılan da bekler ama geçer', async () => {
    for (const [i, [ad, yaz]] of Object.entries(YAZANLAR).entries()) {
      const ay = `2025-${String(i + 9).padStart(2, '0')}`;
      const [kilitli, acik] = await vt().tx(async (db) => {
        await kilitleTx(db, ay);
        const isler = [kisit(yaz(vt(), `${ay}-10`)), kisit(yaz(vt(), '2026-11-10'))] as const;
        const p = await pid(db);
        await bekle(async () => await beklettigi(p) === 2, `${ad}: kayıt kilitlemeyi beklemedi`);
        return isler;
      }).then((x) => Promise.all(x));
      assert.deepEqual([kilitli, acik], [KISIT, null], ad);
    }
  });

  test('kayıtlar birbirini beklemez: biri açıkken öteki aynı aya yazar', async () => {
    await vt().tx(async (db) => {
      await fatura(db, '2026-01-10');
      await vt().tx(async (diger) => { await diger.sorgu("SET LOCAL lock_timeout = '2s'"); await fatura(diger, '2026-01-11'); await kiymet(diger, '2026-01-11'); });
    });
  });

  test('kilitleme beklerken iki kayıt birbirinin satırını da beklerse kimse geri çevrilmez, yarım kayıt kalmaz', async () => {
    const satir = (await fatura(vt(), '2026-02-01'))!.id;
    const adet = async () => (await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM finans_belge WHERE belge_tarihi IN ('2026-02-10', '2026-02-11')"))!.n;
    let kilit: Promise<unknown> = Promise.resolve(), ikinci: Promise<unknown> = Promise.resolve();
    // Birinci satırı tutar; ikinci sırayı alıp o satırı bekler; kilitleme ikinciyi bekler; birinci de sıraya girmek ister.
    await vt().tx(async (birinci) => {
      const p1 = await pid(birinci);
      await birinci.sorgu('SELECT 1 FROM finans_belge WHERE id = $1 FOR UPDATE', [satir]);
      let p2 = 0;
      ikinci = vt().tx(async (db) => { p2 = await pid(db); await fatura(db, '2026-02-10'); await db.sorgu('SELECT 1 FROM finans_belge WHERE id = $1 FOR UPDATE', [satir]); });
      await bekle(async () => await beklettigi(p1) === 1, 'ikinci kayıt satırı beklemedi');
      kilit = kilitle('2026-02');
      await bekle(async () => await beklettigi(p2) === 1, 'kilitleme ikinci kaydı beklemedi');
      await fatura(birinci, '2026-02-11');
    });
    await ikinci;
    assert.deepEqual(await kilit, { donem: '2026-02', kilitli: true });
    assert.equal(await adet(), 2);
    assert.equal(await satirSayisi('2026-02'), 1);
    assert.equal(await kisit(fatura(vt(), '2026-02-12')), KISIT);
  });

  test('kilitleme süre sınırına takılırsa ay açık kalır, ikinci deneme kilitler', async () => {
    await vt().tx(async (db) => {
      await fatura(db, '2026-03-10');
      await assert.rejects(vt().tx(async (k) => { await k.sorgu("SET LOCAL statement_timeout = '300ms'"); await kilitleTx(k, '2026-03'); }), vtSureDoldu);
    });
    assert.equal(await satirSayisi('2026-03'), 0);
    assert.equal(await kisit(fatura(vt(), '2026-03-11')), null);
    assert.deepEqual(await kilitle('2026-03'), { donem: '2026-03', kilitli: true });
  });
});
