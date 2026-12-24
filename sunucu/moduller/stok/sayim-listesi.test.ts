import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { sayimListesiCevabi, type SayimListesiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
type Satir = SayimListesiCevabi['satirlar'][number];

// 4927 ST-10: şirketin ham malzeme sayım formu düzenindeki liste. Bakiye, defter tetikleri kapalı doğrudan yazılır: ölçülen okumadır.
describe('stok sayım listesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kisi = 0, ist = 0, sira = 0;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const istek = (kim: string) => app.inject({ method: 'GET', url: '/api/stok/sayim-listesi', headers: { cookie: cerezler.get(kim) ?? '' } });
  async function liste(kim: string): Promise<Satir[]> {
    const c = await istek(kim);
    assert.equal(c.statusCode, 200, c.body);
    return sayimListesiCevabi.parse(c.json()).satirlar;
  }
  async function kisiEkle(ad: string, islemler: string[]): Promise<void> {
    const rol = await ekle('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`dnm_${ad}`]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [rol, islemler]);
    await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisi, y, rol);
      await rolAl(db, kisi, y, (await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id);
    });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: string, ad: string, ek: object = {}): Promise<number> {
    sira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SL-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    return ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'SL-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no AS id`,
      [`sl-dnm-${sira}`, tur, sira, JSON.stringify({ id: `sl-dnm-${sira}`, tur, com: { ad, birim: 'adet' }, ...ek }), kisi]);
  }
  const konum = async (tur: string): Promise<{ id: number; kod: string }> => {
    const k = await o().vt.tek<{ id: number; kod: string }>('SELECT id, kod FROM stok_konum WHERE tur = $1 ORDER BY id LIMIT 1', [tur]);
    assert.ok(k, `${tur} konumu yok`);
    return k;
  };
  const lot = (m: number, no: string): Promise<number> => ekle('INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3) RETURNING id', [m, kisi, no]);
  const deftersiz = (is: (sorgu: (sql: string, p?: unknown[]) => Promise<unknown>) => Promise<void>): Promise<void> => o().sahip.tx(async (db) => {
    const tablolar = ['stok_bakiye', 'stok_mal_kabul_satiri', 'stok_mal_kabul'];
    for (const t of tablolar) await db.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
    await is((sql, p) => db.sorgu(sql, p));
    for (const t of tablolar) await db.sorgu(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
  });
  const bakiye = (m: number, k: number, p: number | null, miktar: number, kalite = 'serbest', statu: number | null = null): Promise<void> => deftersiz(async (sorgu) => {
    await sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, kalite_durumu, statu_id, ilk_giris) VALUES ($1, $2, $3, $4, $5, $6, now())', [m, k, p, miktar, kalite, statu]);
  });
  const belge = (no: string, tur: string, m: number, k: number, p: number, duzeltilen: string | null = null): Promise<void> => deftersiz(async (sorgu) => {
    await sorgu('INSERT INTO stok_mal_kabul (no, tur, kisi_id, duzeltilen_id) VALUES ($1, $2, $3, (SELECT id FROM stok_mal_kabul WHERE no = $4))', [no, tur, kisi, duzeltilen]);
    await sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $5) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, parti_id, parti_secimi, miktar, giris_kaynagi, kisi_id) VALUES ('giris', $2, $3, $4, 'giris', 1, 'mal_kabul', $5) RETURNING id),
         x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
       INSERT INTO stok_mal_kabul_satiri (mal_kabul_id, sira, malzeme_id, sayilan_miktar, konum_id, parti_id, hareket_id)
       SELECT m.id, 1, $2, 1, $3, $4, h.id FROM stok_mal_kabul m, h WHERE m.no = $1`, [no, m, k, p, kisi]);
  });
  const emir = (projeId: number | null, urun: number, bitti = false): Promise<number> => ekle(
    `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, proje_id, malzeme_no, durum, baslama, bitis, saglam_adet)
     VALUES ('SL-P', 'Deneme', 5, $1, $2, $3, $4, CASE WHEN $5 THEN 'bitti' ELSE 'planli' END, CASE WHEN $5 THEN now() END, CASE WHEN $5 THEN now() END, CASE WHEN $5 THEN 5 END) RETURNING id`, [ist, kisi, projeId, urun, bitti]);
  const ayir = (m: number, e: number, statu: number | null = null): Promise<number> => ekle('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar, statu_id) VALUES ($1, $2, 1, $3) RETURNING id', [m, e, statu]);
  const emirNo = async (id: number): Promise<string> => (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;

  before(async () => {
    ortam = await testVeritabaniKur('stok_sayim_listesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await kisiEkle('sayan', ['sayfa.stok', 'stok.sayim']);
    await kisiEkle('projeci', ['sayfa.stok', 'stok.sayim-onayla', 'projeler.oku']);
    await kisiEkle('okuyan', ['sayfa.stok']);
    const im = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('SLM', 'Deneme merkezi') RETURNING id", []);
    ist = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('SLI', 'Deneme', $1, true) RETURNING id", [im]);
    const depo = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_depo WHERE kod = 'ANA'"))!.id;
    for (const [tur, istasyon] of [['istasyon', ist], ['karantina', null], ['hurda', null], ['sevkiyat', null]] as const) {
      await ortam.sahip.sorgu('INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT $1, $2, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = $3)', [depo, `SL-${tur.toUpperCase()}`, tur, istasyon]);
    }
  });
  after(async () => { await ortam?.kaldir(); });

  test('boş depoda liste boştur; sayım işlemi olmayan 403 alır', async () => {
    assert.deepEqual(await liste('sayan'), []);
    assert.equal((await istek('okuyan')).statusCode, 403);
  });

  test('yalnız tesiste duran artı hammadde: karantina gelir; fason, sıfır, eksi ve hammadde olmayan gelmez; yoldaki düşülür', async () => {
    const m = await kart('hammadde', 'Deneme çubuk', { fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 2000 } });
    const sarf = await kart('sarf', 'Deneme eldiven');
    const [kabul, karantina, istasyon, hurda] = [await konum('kabul'), await konum('karantina'), await konum('istasyon'), await konum('hurda')];
    const firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [kisi]);
    const fason = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'fason' AND firma_id = $1", [firma]))?.id
      ?? await ekle("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, 'FSN-SL', 'fason', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [firma]);
    const [a, b, c, d] = [await lot(m, '000123'), await lot(m, 'ORN-B'), await lot(m, 'ORN-C'), await lot(m, 'ORN-D')];
    await bakiye(m, kabul.id, a, 100);
    await bakiye(m, kabul.id, b, 30);
    await bakiye(m, karantina.id, c, 7, 'karar_bekliyor');
    await bakiye(m, istasyon.id, a, 5);
    await bakiye(m, hurda.id, a, 2);
    await bakiye(m, fason, d, 9);
    await bakiye(m, kabul.id, d, -4);
    await bakiye(sarf, kabul.id, null, 50);
    const teslim = (no: string, p: number, miktar: number) => o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, parti_id)
       VALUES ($1, $1, $2, $3, $4, $5, $6, $7)`, [no, m, miktar, kabul.id, istasyon.id, kisi, p]);
    await teslim('TS-ORN-1', a, 30);
    await teslim('TS-ORN-2', b, 30);
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, parti_id, durum, red_nedeni, kapatan_kisi_id, kapanis)
       VALUES ('TS-ORN-3', 'TS-ORN-3', $1, 11, $2, $3, $4, $5, 'red', 'Deneme', $4, now())`, [m, kabul.id, istasyon.id, kisi, a]);
    const s = await liste('sayan');
    assert.deepEqual(s.map((x) => [x.raf, x.lotNo, Number(x.miktar)]).sort(), [
      [kabul.kod, '000123', 70], [karantina.kod, 'ORN-C', 7], [istasyon.kod, '000123', 5], [hurda.kod, '000123', 2],
    ].sort(), 'tamamı yolda olan lot satır açmaz; reddedilen teslim gözdedir, düşülmez');
    for (const x of s) assert.deepEqual([x.olcu, x.birim, x.parcaAdi, x.emirNo, x.proje, x.musteri, x.malKabulNo], ['Ø20×2000 mm', 'adet', null, null, null, null, null], 'ayrılmayan ve belgesiz satırda bilgi uydurulmaz');
  });

  test('ayrılan malzemede emirler her ayrılabilir satırda; kapalı emir ve karantina satırı boş; proje ve müşteri yalnız görebilene', async () => {
    const m = await kart('hammadde', 'Deneme lama');
    const [u1, u2] = [await kart('yarimamul', 'Deneme flanş'), await kart('yarimamul', 'Deneme burç')];
    const [kabul, istasyon, karantina, hurda, sevkiyat] = [await konum('kabul'), await konum('istasyon'), await konum('karantina'), await konum('hurda'), await konum('sevkiyat')];
    const firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Alıcı', 'musteri', $1) RETURNING id", [kisi]);
    const proje = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id, firma_id) VALUES ('ORN.SL1', 'Deneme proje', $1, $2) RETURNING id", [kisi, firma]);
    const [e1, e2, biten] = [await emir(proje, u1), await emir(null, u2), await emir(proje, u2, true)];
    const arsivli = await ekle("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, arsiv) VALUES ('SL-A', 'Deneme arşiv', 5, $1, $2, true) RETURNING id", [ist, kisi]);
    for (const e of [e1, e2, biten, arsivli]) await ayir(m, e);
    const p = await lot(m, 'ORN-LAMA');
    await bakiye(m, kabul.id, p, 10);
    await bakiye(m, istasyon.id, p, 4);
    await bakiye(m, karantina.id, p, 3, 'karar_bekliyor');
    await bakiye(m, hurda.id, p, 2);
    await bakiye(m, sevkiyat.id, p, 1);
    const nolar = `${await emirNo(e1)}, ${await emirNo(e2)}`;
    const goren = (await liste('projeci')).filter((x) => x.lotNo === 'ORN-LAMA');
    const ozet = (x: Satir) => [x.parcaAdi, x.emirNo, x.proje, x.musteri];
    assert.equal(goren.length, 5);
    for (const x of goren) {
      const ayrilabilir = x.raf === kabul.kod || x.raf === istasyon.kod;
      assert.deepEqual(ozet(x), ayrilabilir ? ['Deneme flanş, Deneme burç', nolar, 'ORN.SL1 Deneme proje', 'Deneme Alıcı'] : [null, null, null, null], x.raf);
    }
    const gormeyen = (await liste('sayan')).find((x) => x.lotNo === 'ORN-LAMA' && x.raf === kabul.kod)!;
    assert.deepEqual(ozet(gormeyen), ['Deneme flanş, Deneme burç', nolar, null, null]);
  });

  test('F11b: hâlli satırda yalnız o hâle ayrılan emir yazar; yoldaki miktar kendi hâlinden düşülür', async () => {
    const m = await kart('hammadde', 'Deneme hâlli');
    const [kabul, istasyon] = [await konum('kabul'), await konum('istasyon')];
    const no = (await o().vt.tek<{ no: string }>('SELECT stok_kodu AS no FROM malzeme_katalog_karti WHERE no = $1', [m]))!.no;
    const hal = await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, 'Deneme kesilmiş', 'o10', '#112233', 'HM') RETURNING id", [no]);
    const p = await lot(m, 'ORN-HAL');
    await bakiye(m, kabul.id, p, 10);
    await bakiye(m, kabul.id, p, 20, 'serbest', hal);
    const [duz, halli] = [await emir(null, await kart('yarimamul', 'Deneme düz')), await emir(null, await kart('yarimamul', 'Deneme hâlden'))];
    await ayir(m, duz);
    await ayir(m, halli, hal);
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, parti_id, statu_id)
       VALUES ('TS-ORN-4', 'TS-ORN-4', $1, 4, $2, $3, $4, $5, $6)`, [m, kabul.id, istasyon.id, kisi, p, hal]);
    const s = (await liste('sayan')).filter((x) => x.lotNo === 'ORN-HAL').map((x) => [Number(x.miktar), x.emirNo, x.parcaAdi]);
    assert.deepEqual(s.sort((x, y) => Number(x[0]) - Number(y[0])), [[10, await emirNo(duz), 'Deneme düz'], [16, await emirNo(halli), 'Deneme hâlden']]);
  });

  test('GMR no lotun son ve düzeltilmemiş mal kabulüdür; başlangıç stoğunun belgesi yazılmaz', async () => {
    const m = await kart('hammadde', 'Deneme sac');
    const kabul = await konum('kabul');
    const [p, q] = [await lot(m, 'ORN-SAC'), await lot(m, 'ORN-SAC-BAS')];
    await bakiye(m, kabul.id, p, 8);
    await bakiye(m, kabul.id, q, 8);
    await belge('MK-ORN-SL1', 'diger', m, kabul.id, p);
    await belge('MK-ORN-SL2', 'diger', m, kabul.id, p, 'MK-ORN-SL1');
    assert.equal((await liste('sayan')).find((x) => x.lotNo === 'ORN-SAC')!.malKabulNo, 'MK-ORN-SL2', 'düzeltilen belge yazılmaz');
    await belge('MK-ORN-SL4', 'diger', m, kabul.id, p);
    await belge('MK-ORN-SL3', 'baslangic', m, kabul.id, q);
    const s = await liste('sayan');
    assert.equal(s.find((x) => x.lotNo === 'ORN-SAC')!.malKabulNo, 'MK-ORN-SL4', 'aynı lot yeniden gelirse son belge');
    assert.equal(s.find((x) => x.lotNo === 'ORN-SAC-BAS')!.malKabulNo, null);
  });

  test('H7: 1.000 satırdan uzun liste kesilmez', async () => {
    const m = await kart('hammadde', 'Deneme çok lotlu');
    const kabul = await konum('kabul');
    await deftersiz(async (sorgu) => {
      await sorgu(`WITH p AS (INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) SELECT $1, $2, 'ORN-COK-' || n FROM generate_series(1, 1205) n RETURNING id)
        INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) SELECT $1, $3, id, 1, now() FROM p`, [m, kisi, kabul.id]);
    });
    assert.equal((await liste('sayan')).filter((x) => x.lotNo?.startsWith('ORN-COK-')).length, 1205);
  });
});
