import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { Db } from './cekirdek/db.ts';
import { kayitNoktasi } from './cekirdek/db.ts';
import { cakisma } from './cekirdek/hata.ts';
import { testVeritabaniKur } from './cekirdek/test-vt.ts';
import type { TestVeritabani } from './cekirdek/test-vt.ts';
import type { Kullanici } from './cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from './moduller/kisiler/disari.ts';
import { adimCiktisi, adimStatusu, sayimCozumKapsaminda } from './moduller/recete-rota/disari.ts';
import { adimCozumuKapsami } from './moduller/stok/disari.ts';
import { cozumKapsaminda, emirDugumleri, emirOzeti } from './moduller/stok/servis/adim-okumasi.ts';
import { emirBaslat, emirSayim, uretimEmriAc } from './moduller/uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from './moduller/uretim-emirleri/disari.ts';

// 4954: sayımın stoğa yansıması rotayı, adım bağını, kartı ve emir özetini çağrı süresince bir kez okur. Yazılan stok belleksizle birebir
// aynıdır; bellek çağrıyla biter. Veriler uydurmadır.
const OPLAR = [10, 20, 30, 40, 50];
const ROTA_OKUMASI = 'FROM rota_adimi';
const SAYIMLAR = [[10, 'saglam', 10], [20, 'saglam', 8], [30, 'saglam', 6], [40, 'saglam', 5], [40, 'hurda', 1], [50, 'saglam', 3], [50, 'saglam', -1], [50, 'saglam', -9], [20, 'saglam', 2]] as const;

class GeriAl extends Error {}

describe('sayımın çözüm kapsamı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let k: Kullanici;
  let [projeId, tipId, istasyonId, nedenId, sira] = [0, 0, 0, 0, 0];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;

  async function kart(tur: 'hammadde' | 'yarimamul' | 'mamul'): Promise<number> {
    sira += 1;
    return ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'SCK-', $3, 'aktif', $4, $5, $5) RETURNING no AS id`,
      [`sck-${String(sira)}`, tur, sira, JSON.stringify({ id: `sck-${String(sira)}`, com: { ad: `ORN kart ${String(sira)}`, birim: 'adet' } }), k.id]);
  }
  async function revizyonAc(no: number, harf: string, hammadde: number): Promise<number> {
    const id = await ekle("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', $2, $3) RETURNING id", [no, harf, k.id]);
    for (const [i, op] of OPLAR.entries()) {
      await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [no, op, id]);
      const adim = await ekle(
        'INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [id, no, op, i + 1, tipId, `Adım ${String(op)}`]);
      if (i === 0) await o().sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) VALUES ($1, $2, 1)', [adim, hammadde]);
    }
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [id, k.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [id, k.id]);
    return id;
  }
  // Beş adımlı açık emir, bütün adımları başlamış; ham madde istasyonda.
  async function emirKur(): Promise<{ emir: number; isEmri: Map<number, number>; no: number; revizyon: number; hammadde: number }> {
    const [no, hammadde] = [await kart('mamul'), await kart('hammadde')];
    const revizyon = await revizyonAc(no, 'A', hammadde);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now() WHERE id = $1", [revizyon, k.id]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) SELECT $1, id, '100', now() FROM stok_konum WHERE istasyon_id = $2", [hammadde, istasyonId]);
    const isEmirleri: IsEmriGirdisi[] = [];
    const makineler: number[] = [];
    for (const [i, op] of OPLAR.entries()) {
      sira += 1;
      const makine = await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SCK-${String(sira)}`, 'ORN tezgah', istasyonId]);
      makineler.push(makine);
      isEmirleri.push({
        sira: i + 1, opNo: op, ad: `Adım ${String(op)}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? [{ malzemeNo: hammadde, miktar: '1' }] : [],
      });
    }
    const acik = await o().vt.tx((db) => uretimEmriAc(db, k, { malzemeNo: no, adet: 12, teslim: null, kaynakRotaRevizyonId: revizyon, projeId, isEmirleri }));
    const isEmri = new Map(OPLAR.map((op, i) => [op, acik.isEmriIdleri[i]!]));
    return { emir: acik.uretimEmriId, isEmri, no, revizyon, hammadde };
  }

  // İşlem nesnesi bellek anahtarıdır; sarmalanmaz, sorguları yerinde sayılır.
  function say(db: Db, bozan?: (sql: string) => boolean): { sqller: string[] } {
    const kayit = { sqller: [] as string[] };
    const hedef = db as { sorgu: Db['sorgu']; tek: Db['tek'] };
    const [sorgu, tek] = [hedef.sorgu, hedef.tek];
    const gor = (sql: string): void => { kayit.sqller.push(sql); if (bozan?.(sql) === true) throw cakisma('ORN okuma hatası'); };
    hedef.sorgu = async (sql, deger) => { gor(sql); return sorgu.call(db, sql, deger) as never; };
    hedef.tek = async (sql, deger) => { gor(sql); return tek.call(db, sql, deger) as never; };
    return kayit;
  }
  const kac = (l: { sqller: string[] }, parca: string): number => l.sqller.filter((s) => s.includes(parca)).length;

  before(async () => {
    ortam = await testVeritabaniKur('sayim_cozum_kapsami');
    const { sahip, vt } = ortam;
    k = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }))))!;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SCK-', 0)");
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.SCK', 'ORN proje', $1) RETURNING id", [k.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('SCK', 'ORN tip', 'TAL') RETURNING id");
    nedenId = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('SCK-HN', 'ORN neden', 992) RETURNING id");
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('SCKM', 'ORN merkez') RETURNING id");
    istasyonId = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('SCK1', 'ORN SCK1', $1, true) RETURNING id", [merkez]);
    await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [k.id, istasyonId]);
    await sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-SCK', 'istasyon', 'ORN istasyon', $1 FROM stok_depo WHERE kod = 'ANA'
      ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [istasyonId]);
  });
  beforeEach(() => { adimCozumuKapsami(sayimCozumKapsaminda); });
  after(async () => { adimCozumuKapsami(sayimCozumKapsaminda); await ortam?.kaldir(); });

  test('sayım dizisinin yazdığı stok belleksizle birebir aynıdır; bellekli yansıma rotayı bir kez okur, sorgu adım sayısıyla katlanmaz', async () => {
    const e = await emirKur();
    const yazilan = async (db: Db): Promise<unknown[]> => [
      await db.sorgu('SELECT tur, malzeme_id, miktar::text, kaynak_konum_id, hedef_konum_id, aciklama FROM stok_hareketi ORDER BY id'),
      await db.sorgu('SELECT malzeme_id, konum_id, kalite_durumu, miktar::text, s.kaynak_adim FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id ORDER BY 1, 2, 3, 5, 4'),
      await db.sorgu('SELECT r.malzeme_id, r.miktar::text, s.kaynak_adim FROM stok_rezerve r LEFT JOIN recete_rota_statu s ON s.id = r.statu_id ORDER BY 1, 3, 2'),
      await db.sorgu('SELECT malzeme_no, kaynak_adim, rota_revizyonu_id FROM recete_rota_statu ORDER BY 2, 3'),
      await db.sorgu('SELECT malzeme_id, uretim_emri_id FROM stok_parti ORDER BY id'),
    ];
    const baslayan = new Set<number>();
    const retler: string[] = [];
    const olcum: { op: number; belleksiz: number; bellekli: number; rota: number }[] = [];
    for (const [op, tur, adet] of SAYIMLAR) {
      const kos = async (db: Db): Promise<{ iz: unknown[]; cevap: string | null; l: { sqller: string[] } }> => {
        if (!baslayan.has(op)) await emirBaslat(db, k, e.emir, [(await db.tek<{ m: number }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE id = $1', [e.isEmri.get(op)]))!.m], undefined, e.isEmri.get(op));
        const l = say(db);
        // Reddedilen sayımın iletisi de karşılaştırılır (OP 50'nin sayılandan çok azaltılması).
        const r = await kayitNoktasi(db, () => emirSayim(
          db, k, e.emir, tur === 'saglam' ? { tur, adet } : { tur, adet, hurdaNedeniId: nedenId }, { isEmriId: e.isEmri.get(op), ilkParca: 'gerekmez' }));
        const cevap = r.tamam ? r.deger.uyari : `ret: ${r.hata.message}`;
        return { iz: await yazilan(db), cevap, l };
      };
      let once: Awaited<ReturnType<typeof kos>> | undefined;
      adimCozumuKapsami((_db, is) => is());
      await assert.rejects(o().vt.tx(async (db) => { once = await kos(db); throw new GeriAl(); }), GeriAl);
      adimCozumuKapsami(sayimCozumKapsaminda);
      const sonra = await o().vt.tx(kos);
      baslayan.add(op);
      assert.deepEqual({ iz: sonra.iz, cevap: sonra.cevap }, { iz: once!.iz, cevap: once!.cevap }, `OP ${String(op)} ${tur} ${String(adet)}`);
      if (sonra.cevap?.startsWith('ret: ') === true) retler.push(`${String(op)} ${String(adet)}`);
      else olcum.push({ op, belleksiz: once!.l.sqller.length, bellekli: sonra.l.sqller.length, rota: kac(sonra.l, ROTA_OKUMASI) });
    }
    assert.deepEqual(retler, ['50 -9']);
    assert.ok(olcum.every((x) => x.bellekli < x.belleksiz), JSON.stringify(olcum));
    const [ikinci, dorduncu] = [olcum[1]!, olcum[3]!];
    assert.ok(dorduncu.bellekli - ikinci.bellekli < 10, `adım sayısıyla büyüdü: ${JSON.stringify(olcum)}`);
    assert.ok(olcum.every((x) => x.rota <= 2), JSON.stringify(olcum));
  });

  test('kapsam bitince aynı işlemdeki soru günceli okur; hata veren çağrıdan sonra da, iç içe çağrıda en dıştaki bitince', async () => {
    const e = await emirKur();
    const yeni = await revizyonAc(e.no, 'B', e.hammadde);
    const soru = { malzemeNo: e.no, opNo: 20, uretimEmriId: e.emir };
    await assert.rejects(o().vt.tx(async (db) => {
      const revizyonu = async (id: unknown): Promise<unknown> => (await db.tek<{ r: number }>('SELECT rota_revizyonu_id AS r FROM recete_rota_statu WHERE id = $1', [id]))?.r;
      const degistir = (id: number) => db.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = $2 WHERE id = $1', [e.emir, id]);
      const l = say(db);
      await sayimCozumKapsaminda(db, async () => {
        const ilk = await sayimCozumKapsaminda(db, () => adimStatusu(db, soru));
        const okunan = kac(l, ROTA_OKUMASI);
        assert.ok(okunan > 0);
        assert.equal(await adimStatusu(db, soru), ilk);
        await adimCiktisi(db, soru);
        assert.equal(kac(l, ROTA_OKUMASI), okunan, 'iç çağrı bitince dıştakinin belleği durur');
        assert.equal(await revizyonu(ilk), e.revizyon);
      });
      await degistir(yeni);
      assert.equal(await revizyonu(await adimStatusu(db, soru)), yeni, 'kapsam dışında güncel');
      const r = await kayitNoktasi(db, () => sayimCozumKapsaminda(db, async () => {
        assert.equal(await revizyonu(await adimStatusu(db, soru)), yeni, 'ikinci kapsam günceli okur');
        throw cakisma('ORN ret');
      }));
      assert.equal(r.tamam, false);
      await degistir(e.revizyon);
      await sayimCozumKapsaminda(db, async () => { assert.equal(await revizyonu(await adimStatusu(db, soru)), e.revizyon, 'hatayla biten kapsamdan iz kalmaz'); });
      throw new GeriAl();
    }), GeriAl);
  });

  test('statü satırı kapsam içinde bir kez açılır, sonraki soru onu görür', async () => {
    const e = await emirKur();
    const n = async (db: Db): Promise<number> => (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM recete_rota_statu WHERE rota_revizyonu_id = $1', [e.revizyon]))!.n;
    await o().vt.tx((db) => sayimCozumKapsaminda(db, async () => {
      const l = say(db);
      assert.equal(await n(db), 0);
      const ilk = await adimStatusu(db, { malzemeNo: e.no, opNo: 20, uretimEmriId: e.emir });
      const acilan = await n(db);
      assert.ok(typeof ilk === 'number' && acilan > 0);
      assert.equal(await adimStatusu(db, { malzemeNo: e.no, opNo: 20, uretimEmriId: e.emir }), ilk);
      await adimStatusu(db, { malzemeNo: e.no, opNo: 30, uretimEmriId: e.emir });
      assert.equal(await n(db), acilan);
      assert.equal(kac(l, 'INTO recete_rota_statu'), 1);
    }));
  });

  test('aynı ürünün ayrı revizyonlu iki emri tek kapsamda kendi revizyonunun statüsünü ve çıktı kartını alır', async () => {
    const e = await emirKur();
    const yeni = await revizyonAc(e.no, 'B', e.hammadde);
    const oteki = await ekle(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, kaynak_rota_revizyonu_id, durum, proje_id)
       SELECT parca_no, parca_ad, adet, acan_id, malzeme_no, $2, 'planli', proje_id FROM uretim_emri WHERE id = $1 RETURNING id`, [e.emir, yeni]);
    const cikan = await kart('yarimamul');
    await o().sahip.sorgu('INSERT INTO recete_rota_adim_bagi (rota_revizyonu_id, malzeme_id, op_no, cikti_malzeme_id, guncelleyen_kisi_id) VALUES ($1, $2, 30, $3, $4)', [yeni, e.no, cikan, k.id]);
    const ciktilar: (number | null)[] = [];
    const revizyonlar = await o().vt.tx((db) => sayimCozumKapsaminda(db, async () => {
      const l: (number | undefined)[] = [];
      for (const uretimEmriId of [e.emir, oteki, e.emir]) {
        const id = await adimStatusu(db, { malzemeNo: e.no, opNo: 20, uretimEmriId });
        l.push((await db.tek<{ r: number }>('SELECT rota_revizyonu_id AS r FROM recete_rota_statu WHERE id = $1', [id]))?.r);
        ciktilar.push(await adimCiktisi(db, { malzemeNo: e.no, opNo: 30, uretimEmriId }));
      }
      return l;
    }));
    assert.deepEqual(revizyonlar, [e.revizyon, yeni, e.revizyon]);
    assert.deepEqual(ciktilar, [null, cikan, null]);
  });

  test('hata veren okuma saklanmaz: çağıran hatayı yutarsa aynı soru yeniden okunur', async () => {
    const e = await emirKur();
    const soru = { malzemeNo: e.no, opNo: 20, uretimEmriId: e.emir };
    for (const parca of [ROTA_OKUMASI, 'FROM recete_rota_kayit', 'FROM uretim_emri e', 'istasyonlar_operasyon_tipi']) {
      await o().vt.tx((db) => sayimCozumKapsaminda(db, async () => {
        let bozuldu = false;
        say(db, (sql) => { if (bozuldu || !sql.includes(parca)) return false; bozuldu = true; return true; });
        const r = await kayitNoktasi(db, () => adimStatusu(db, soru));
        assert.equal(r.tamam, false, parca);
        assert.equal(typeof await adimStatusu(db, soru), 'number', parca);
      }));
    }
  });

  test('ilk rota sorusu iptal olmuş kayıt noktasında sorulduysa geri dönüldükten sonra aynı soru cevap alır', async () => {
    const e = await emirKur();
    const soru = { malzemeNo: e.no, opNo: 20, uretimEmriId: e.emir };
    await o().vt.tx((db) => sayimCozumKapsaminda(db, async () => {
      const r = await kayitNoktasi(db, async () => {
        await db.sorgu('SELECT 1 / 0').catch(() => undefined);
        await assert.rejects(adimStatusu(db, soru), /aborted/);
        throw cakisma('ORN ret');
      });
      assert.equal(r.tamam, false);
      assert.equal(typeof await adimStatusu(db, soru), 'number');
    }));
  });

  test('aynı anda iki işlem birbirinin belleğini görmez; okuma işleminin kendi belleği kapsam bitince silinmez', async () => {
    const e = await emirKur();
    const soru = { malzemeNo: e.no, opNo: 20, uretimEmriId: e.emir };
    await o().vt.tx((db) => adimStatusu(db, soru));
    const oku = async (db: Db, l: { sqller: string[] }): Promise<number> => { await adimStatusu(db, soru); return kac(l, ROTA_OKUMASI); };
    await o().vt.tx((ilk) => sayimCozumKapsaminda(ilk, async () => {
      const okunan = await oku(ilk, say(ilk));
      assert.ok(okunan > 0);
      assert.equal(await o().vt.tx((ikinci) => sayimCozumKapsaminda(ikinci, () => oku(ikinci, say(ikinci)))), okunan, 'öteki işlem kendi okur');
    }));
    await o().vt.okumaTx(async (db) => {
      const l = say(db);
      const ilk = await adimStatusu(db, soru);
      const okunan = kac(l, ROTA_OKUMASI);
      assert.equal(await sayimCozumKapsaminda(db, () => adimStatusu(db, soru)), ilk);
      assert.equal(await adimStatusu(db, soru), ilk);
      assert.equal(kac(l, ROTA_OKUMASI), okunan);
    });
  });

  test('stoğun çağrı belleği: iki emir karışmaz, iç çağrı dıştakini silmez, en dıştaki bitince güncel kayıt okunur', async () => {
    const [a, b] = [await emirKur(), await emirKur()];
    await assert.rejects(o().vt.tx(async (db) => {
      const adet = (n: number): Promise<unknown> => db.sorgu('UPDATE uretim_emri SET adet = $2 WHERE id = $1', [a.emir, n]);
      await cozumKapsaminda(db, async () => {
        const l = say(db);
        assert.deepEqual([(await emirOzeti(db, a.emir))?.malzemeNo, (await emirOzeti(db, b.emir))?.malzemeNo], [a.no, b.no]);
        const [da, dbb] = [await emirDugumleri(db, a.emir), await emirDugumleri(db, b.emir)];
        assert.notEqual(da, dbb);
        const okunan = l.sqller.length;
        await cozumKapsaminda(db, () => emirOzeti(db, a.emir));
        assert.equal((await emirOzeti(db, a.emir))?.adet, 12);
        assert.equal(await emirDugumleri(db, a.emir), da);
        assert.equal(l.sqller.length, okunan, 'ikinci soru okumaz; iç çağrı belleği silmez');
      });
      await adet(11);
      assert.equal((await emirOzeti(db, a.emir))?.adet, 11, 'kapsam dışında güncel');
      const r = await kayitNoktasi(db, () => cozumKapsaminda(db, async () => { await emirOzeti(db, a.emir); throw cakisma('ORN ret'); }));
      assert.equal(r.tamam, false);
      await adet(10);
      await cozumKapsaminda(db, async () => { assert.equal((await emirOzeti(db, a.emir))?.adet, 10, 'hatayla biten kapsamdan iz kalmaz'); });
      throw new GeriAl();
    }), GeriAl);
  });
});
