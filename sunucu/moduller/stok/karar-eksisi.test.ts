import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IstasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { TeslimCevabi, TeslimGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi, type HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet } from './servis.ts';
import { teslimAl } from './servis/uretim.ts';

// 4862: teslim alınmadan sayılan işte hatalı ayrılıp kabul, şartlı kabul ya da hurda edilen parçanın eksisi parçanın kolundadır; teslim alınınca o
// da kapanır. Rota: OP 10 torna, OP 20 freze, OP 30 (son adım). Satın alma lotu emirsizdir. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

describe('stok: hatalı ayrılan parçanın eksisi teslimle kapanır (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  let urun = 0;
  let hm = 0;
  type Yer = { id: number; konum: number; makine: number };
  let depo: Yer;
  let kalite: Yer;
  let freze: Yer;
  const statu = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  async function giris(ad: string, rol: string | null): Promise<void> {
    if (rol !== null) {
      const [r, yon] = [await ekle('SELECT id FROM rol WHERE kod = $1', [rol]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
      kisiler.set(ad, await o().vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, kisiler.get('yonetici')!, k, r);
        await rolAl(db, kisiler.get('yonetici')!, k, yon);
        return k;
      }));
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const kisi = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
  const kart = async (tur: 'hammadde' | 'mamul'): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-KE-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-ke-${sira}`, tur, sira, JSON.stringify({ id: `orn-ke-${sira}`, com: { ad: `ORN ${tur}`, birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
  };
  // İstasyon, stok konumu (ANA deposunda) ve makinesi.
  async function istasyon(tipi: IstasyonTipi): Promise<{ id: number; konum: number; makine: number }> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KEM${sira}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`KES${sira}`, `ORN istasyon ${sira}`, im, tipi]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KEK${sira}`, 'Tezgah', id]) };
  }
  interface Emir { id: number; ist: Yer; parti: number }
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  const surumu = (id: number) => ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [id]);
  const olur = async <T>(c: Promise<Cevap<T>>): Promise<T> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); return x.govde; };
  const makineEkle = async (istasyonId: number): Promise<number> => ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KEK${sira += 1}`, 'Tezgah', istasyonId]);
  const yeniFreze = async (): Promise<void> => { hm = await kart('hammadde'); freze = await istasyon('talasli'); };
  // Emir açılır; hammaddesi `hamYeri`ne satın alma lotuyla girer. Freze parçayı kendi yerinden alır: teslim alınmadan sayılan parça eksiye düşer.
  async function emirAc(adet: number, g: { ist?: Yer; parti?: number; hamYeri?: Yer; op30?: Yer; adimlar?: 2 | 4 } = {}): Promise<Emir> {
    const ist = g.ist ?? await istasyon('talasli');
    const adim = (s: number, makine: number, bilesenler: IsEmriGirdisi['bilesenler'] = []): IsEmriGirdisi => ({
      sira: s, opNo: s * 10, ad: `Adım ${String(s * 10)}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, bilesenler, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const planlamaci = await kisi('planlama_proje');
    const { uretimEmriId: id } = await tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [urun]),
      isEmirleri: [adim(1, ist.makine, [{ malzemeNo: hm, miktar: '1' }]), adim(2, freze.makine), adim(3, (g.op30 ?? freze).makine), adim(4, freze.makine)].slice(0, g.adimlar ?? 3),
    }));
    let parti = g.parti;
    if (parti === undefined) {
      await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '40', konumId: (g.hamYeri ?? ist).konum }] }));
      parti = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]);
    }
    await girisSec(id, ist.konum, (g.op30 ?? freze).konum);
    return { id, ist, parti };
  }
  const girisSec = (id: number, op10Yeri: number, sonraki: number) => o().sahip.sorgu(
    `INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, CASE op_no WHEN 10 THEN $2::int WHEN 20 THEN $3::int ELSE $4::int END, NULL FROM uretim_emirleri_is_emri
      WHERE uretim_emri_id = $1 AND op_no IN (10, 20, 30, 40) ON CONFLICT DO NOTHING`, [id, op10Yeri, freze.konum, sonraki]);
  const basla = async (id: number): Promise<void> => { const op = await kisi('operator'); await tx((db) => emirBaslat(db, op, id)); };
  const bitir = async (id: number): Promise<void> => { const op = await kisi('operator'); await tx((db) => emirBitir(db, op, id, undefined)); };
  const say = async (id: number, adet: number, tur: 'saglam' | 'hurda' = 'saglam'): Promise<void> => {
    const op = await kisi('operator');
    const neden = tur === 'hurda' ? { hurdaNedeniId: await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'") } : {};
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, id, sayimGovdesi.parse({ tur, adet, ...neden }), { ilkParca: 'gerekmez' })));
  };
  const op10 = async (e: Emir, adet: number): Promise<void> => { await basla(e.id); await say(e.id, adet); await bitir(e.id); };
  // OP 30 birleşmiş emirde sayılır.
  const op30 = async (id: number, adet: number, hurda = 0): Promise<void> => {
    await bitir(id);
    await basla(id);
    await say(id, adet);
    if (hurda > 0) await say(id, hurda, 'hurda');
  };
  interface Kayit { kayit: number; kol: number }
  const ayir = async (id: number, adet: number): Promise<Kayit> => {
    const c = await olur(istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet }));
    // Karar, parçanın işlendiği yerden ayrı istasyonda verilir.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = (SELECT kalite_is_emri_id FROM uretim_emirleri_hatali_kaydi WHERE id = $1)', [c.kayitId, kalite.id]);
    return { kayit: c.kayitId, kol: c.hedefEmir.id };
  };
  const karar = async (k: Kayit, ne: HataliKarari): Promise<void> => {
    const yonetici = await kisi('yonetici');
    await tx((db) => hataliKarariVer(db, yonetici, k.kayit, { karar: ne, not: 'ORN not', ncrKimlik: null }));
  };
  // Kararı "rework" olan kolun rework adımı yapılır; kol OP 20'yi yeniden geçmeye hazırdır.
  const reworkYap = async (k: Kayit, adet: number): Promise<void> => {
    await karar(k, 'rework');
    const rw = await ekle("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'rework' ORDER BY sira LIMIT 1", [k.kol]);
    const makine = await makineEkle(freze.id);
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(k.kol)}/is-emirleri/${String(rw)}/rework-adimi`, {
      ad: 'ORN rework', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '1', birimSureDk: '1', terminGun: null, aciklama: null, surum: await surumu(k.kol) }));
    await basla(k.kol);
    await say(k.kol, adet);
    await bitir(k.kol);
    await kolMakinesi(k.kol);
  };
  const kolMakinesi = async (kol: number): Promise<void> => {
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 20', [kol, await makineEkle(freze.id), freze.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [kol, freze.id]);
    await girisSec(kol, freze.konum, freze.konum);
  };
  const kolAyir = async (id: number, adet: number, birlesmeOpNo = 30): Promise<number> => {
    const c = await olur(istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(id)}/bol`, { adimSira: 2, adet, surum: await surumu(id), birlesmeOpNo }));
    await kolMakinesi(c.altEmirId);
    return c.altEmirId;
  };
  type Teslim = { id: number; surum: number };
  const gonder = async (e: Emir, miktar: number, g: Partial<TeslimGonderGovdesi> = {}): Promise<Teslim> => (await olur(istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: freze.id }, uretimEmriId: e.id,
    kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...g,
  }))).teslim;
  // OP 20'nin lotsuz ürünü ana emrin adıyla yola çıkar.
  const urunuGonder = (id: number, miktar: number, hedef: Yer, kaliteDurumu: 'serbest' | 'sartli' = 'serbest', kaynak = freze) =>
    gonder({ id, ist: kaynak, parti: 0 }, miktar, { statuId: statu.get(20)!, partiId: null, hedef: { istasyonId: hedef.id }, kaliteDurumu });
  // Malzemenin toplamı, ayrılanlar ve Logo'ya giden fişlerin neti. Her çağrıda defter farkı sıfır, lotlu satır eksi değildir.
  const denge = async () => {
    const s = await o().vt.tek<{ toplam: string; ayrilan: string | null; fark: number; eksi: number; fis: string | null }>(
      `SELECT (SELECT sum(miktar) FROM stok_bakiye WHERE malzeme_id = $1)::text AS toplam,
              (SELECT string_agg(uretim_emri_id || ':' || COALESCE(statu_id, 0) || ':' || miktar, ',' ORDER BY uretim_emri_id, statu_id) FROM stok_rezerve WHERE malzeme_id = $1 AND miktar > 0) AS ayrilan,
              (SELECT count(*)::int FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = $1) AS fark,
              (SELECT count(*)::int FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NOT NULL AND miktar < 0) AS eksi,
              (SELECT string_agg(x.tur || ':' || x.net, ',' ORDER BY x.tur, x.net) FROM (SELECT f.tur, sum(CASE WHEN h.tur = 'geri_alma' THEN -h.miktar ELSE h.miktar END) AS net
                 FROM stok_malzeme_fisi_hareketi b JOIN stok_malzeme_fisi f ON f.id = b.fis_id JOIN stok_hareketi h ON h.id = b.hareket_id WHERE h.malzeme_id = $1 GROUP BY f.id, f.tur) x) AS fis`, [hm]);
    assert.deepEqual([s!.fark, s!.eksi], [0, 0], 'bakiye hareketlerin toplamına eşit, lotlu satır eksi değil');
    return { toplam: s!.toplam, ayrilan: s!.ayrilan, fis: s!.fis };
  };
  // Teslim alma toplamı, ayrılanları ve Logo fişinin netini değiştirmez.
  const alindi = async (t: Teslim, miktar: number | string): Promise<void> => {
    const once = await denge();
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: String(miktar) }));
    assert.deepEqual(await denge(), once);
  };
  // girdi: OP 10 hâlinin frezedeki [lotlu, lotsuz] miktarı. urun: OP 20 hâlinin duranı. cikis: OP 20 hâlinden geri alınmamış sarf ve hurda.
  const durum = async () => {
    const g = await o().vt.tek<{ l: string; s: string }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL), 0)::text AS l, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::text AS s
         FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND kalite_durumu = 'serbest'`, [hm, freze.konum, statu.get(10)]);
    const urunler = await o().vt.sorgu<{ q: string; l: boolean; m: string }>(
      'SELECT kalite_durumu AS q, parti_id IS NOT NULL AS l, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 GROUP BY 1, 2 ORDER BY 1, 2', [hm, statu.get(20)]);
    const cikislar = await o().vt.sorgu<{ n: string; e: number; op: number | null; q: string; l: boolean; m: string }>(
      `SELECT h.cikis_nedeni AS n, h.uretim_emri_id AS e, i.op_no AS op, COALESCE(h.kaynak_kalite_durumu, 'serbest') AS q, h.parti_id IS NOT NULL AS l, sum(h.miktar)::text AS m
         FROM stok_hareketi h LEFT JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
        WHERE h.malzeme_id = $1 AND h.tur = 'cikis' AND h.kaynak_statu_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
        GROUP BY 1, 2, 3, 4, 5 ORDER BY 3, 1, 4, 5, 2`, [hm]);
    const lot = (l: boolean) => (l ? 'lotlu' : 'lotsuz');
    return {
      girdi: [Number(g!.l), Number(g!.s)], urun: urunler.map((x) => [x.q, lot(x.l), Number(x.m)]),
      cikis: cikislar.map((x) => [x.n, x.op, x.e, x.q, lot(x.l), Number(x.m)]),
    };
  };
  const hareketleri = (emirler: readonly number[]) => o().vt.sorgu('SELECT * FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY id', [[...emirler]]);
  // OP 10'dan `adet` parça yolda; alınmadan OP 20'de `saglam` sayılır, `hatali` ayrılır, kararı verilir.
  const alinmadan = async (saglam: number, hatali: number, ne: HataliKarari | null, g: { op30?: Yer } = {}) => {
    await yeniFreze();
    const e = await emirAc(saglam + hatali, g);
    await op10(e, saglam + hatali);
    const t = await gonder(e, saglam + hatali);
    await basla(e.id);
    if (saglam > 0) await say(e.id, saglam);
    const k = await ayir(e.id, hatali);
    if (ne !== null) await karar(k, ne);
    return { e, t, k };
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_karar_eksisi');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici', null);
    for (const rol of ['depo', 'operator', 'planlama_proje']) await giris(rol, rol);
    // Depoya giden teslimi gönderen alamaz; alan ikinci bir yöneticidir.
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alan', kullaniciAdi: 'alan', parola: PAROLA }));
    await giris('alan', null);
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.KARAREKSI', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KE-TIP', 'ORN tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-KE-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = await kart('mamul');
    await ortam.sahip.sorgu(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())`, [urun, kisiler.get('yonetici')]);
    for (const op of [10, 20, 30]) {
      statu.set(op, await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `orn-ke-${op}`]));
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === urun ? statu.get(g.opNo) ?? null : null));
    adimCiktisiCozucusuKaydet(async () => null);
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.uyari-parca-teslim', 'true', $1), ('uretim-emirleri.terminal-malzeme-yok', '"gec"', $1)`, [kisiler.get('yonetici')]);
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-HN', 'ORN neden', 994)");
    depo = await istasyon('depo');
    kalite = await istasyon('talasli');
  });
  after(async () => {
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async () => null);
    await app?.close();
    await ortam?.kaldir();
  });

  const SARF = (id: number, kalite: string, lot: string, m: number) => ['uretime_sarf', 30, id, kalite, lot, m];
  for (const [ne, urun20] of [['kabul', [['serbest', 'lotlu', 3]]], ['sartli_kabul', [['sartli', 'lotlu', 1], ['serbest', 'lotlu', 2]]]] as const) {
    test(`${ne}: teslim alınınca hatalı ayrılan parçanın eksisi de kapanır, ürün lotuna kavuşur`, async () => {
      const { t } = await alinmadan(2, 1, ne);
      assert.deepEqual((await durum()).girdi, [0, -3]);
      await alindi(t, 3);
      assert.deepEqual(await durum(), { girdi: [0, 0], urun: urun20, cikis: [] });
    });
    test(`${ne}: parçalar sonraki adımda kullanılmış ve biri hurda olmuşsa sarf ve hurda kendi kalitesiyle lotlanır`, async () => {
      const { e, t } = await alinmadan(3, 1, ne);
      await op30(e.id, 3, 1);
      const once = (await durum()).cikis;
      assert.deepEqual([once.length > 0, once.every((c) => c[4] === 'lotsuz')], [true, true]);
      await alindi(t, 4);
      assert.deepEqual(await durum(), { girdi: [0, 0], urun: [], cikis: once.map((c) => c.with(4, 'lotlu')) });
    });
  }
  test('hurda: teslim alınınca hurda çıkışı lotuyla yeniden yazılır; neden ve iş emri aynı kalır', async () => {
    const { t, k } = await alinmadan(2, 1, 'hurda');
    const once = await durum();
    assert.deepEqual([once.girdi, once.cikis], [[0, -3], [['fire', once.cikis[0]![1], k.kol, 'serbest', 'lotsuz', 1]]]);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 2]], cikis: [once.cikis[0]!.with(4, 'lotlu')] });
  });
  test('red stok yazmaz, karar teslimden sonraysa eksi doğmaz, iptal edilen kaydın kolunda hareket yoktur', async () => {
    const red = await alinmadan(2, 1, 'red');
    await alindi(red.t, 3);
    assert.deepEqual([await durum(), (await hareketleri([red.k.kol])).length], [{ girdi: [1, 0], urun: [['serbest', 'lotlu', 2]], cikis: [] }, 0]);
    const sonra = await alinmadan(2, 1, null);
    await alindi(sonra.t, 3);
    assert.deepEqual((await durum()).girdi, [1, 0]);
    await karar(sonra.k, 'kabul');
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] });
    await denge();
    const { e, t, k } = await alinmadan(2, 1, null);
    await olur(istek('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali-kayitlari/${String(k.kayit)}/iptal`));
    const yeni = await ayir(e.id, 1);
    await karar(yeni, 'kabul');
    await alindi(t, 3);
    assert.deepEqual([await durum(), (await hareketleri([k.kol])).length], [{ girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] }, 0]);
  });
  test('adımdaki bütün parça hatalıysa kol açılmaz; kabul edilenin eksisi emrindir ve kapanır', async () => {
    const { e, t, k } = await alinmadan(0, 2, 'kabul');
    assert.equal(k.kol, e.id);
    await alindi(t, 2);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 2]], cikis: [] });
  });
  test('teslimler parça parça alınınca her biri kendi kadarını kapatır; iki kolun parçası bir sarftan iki kez sayılmaz', async () => {
    await yeniFreze();
    const e = await emirAc(5);
    await op10(e, 5);
    const teslimler = [await gonder(e, 1), await gonder(e, 1), await gonder(e, 3)];
    await basla(e.id);
    await say(e.id, 3);
    for (const ne of ['kabul', 'sartli_kabul'] as const) await karar(await ayir(e.id, 1), ne);
    await op30(e.id, 5);
    for (const [t, miktar, toplam] of [[teslimler[0]!, 1, 1], [teslimler[1]!, 1, 2], [teslimler[2]!, 3, 5]] as const) {
      await alindi(t, miktar);
      const d = await durum();
      const lotlu = d.cikis.filter((c) => c[4] === 'lotlu').reduce((x, c) => x + Number(c[5]), 0);
      assert.deepEqual([d.girdi, d.urun, lotlu], [[0, toplam - 5], [], toplam]);
    }
    assert.deepEqual((await durum()).cikis, [SARF(e.id, 'sartli', 'lotlu', 1), SARF(e.id, 'serbest', 'lotlu', 4)]);
    // Sayım bir azalır: parça lotuyla geri gelir, eksi yeniden doğmaz.
    await say(e.id, -1);
    const d = await durum();
    assert.deepEqual([d.girdi, d.urun.map((x) => x.slice(1))], [[0, 0], [['lotlu', 1]]]);
    await denge();
  });
  test('eksik alınan teslimde açık kalan, kalan parça yeniden gönderilip alınınca kapanır; ondalık miktarda fark kalmaz', async () => {
    const { e, t } = await alinmadan(2, 1, 'kabul');
    await alindi(t, '2.5');
    assert.deepEqual(await durum(), { girdi: [0, -0.5], urun: [['serbest', 'lotsuz', 0.5], ['serbest', 'lotlu', 2.5]], cikis: [] });
    await alindi(await gonder(e, 0.5), '0.5');
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] });
  });
  test('karar iki teslimin arasında verilir ya da parça karardan sonra gönderilirse de eksi kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(4);
    await op10(e, 4);
    const t1 = await gonder(e, 2);
    await basla(e.id);
    await say(e.id, 2);
    const k = await ayir(e.id, 2);
    await alindi(t1, 2);
    assert.deepEqual((await durum()).girdi, [0, 0]);
    await karar(k, 'kabul');
    assert.deepEqual((await durum()).girdi, [0, -2]);
    await alindi(await gonder(e, 2), 2);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 4]], cikis: [] });
  });
  test('ilk adım: hammaddesi alınmadan sayılan emirde kabul edilen parçanın hammadde eksisi de kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(3, { hamYeri: depo });
    const t = await gonder(e, 3, { statuId: null, kaynak: { istasyonId: depo.id }, hedef: { istasyonId: e.ist.id } });
    const satirlar = async () => (await o().vt.sorgu<{ s: number | null; l: boolean; m: string }>(
      'SELECT statu_id AS s, parti_id IS NOT NULL AS l, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 GROUP BY 1, 2 ORDER BY 1 NULLS FIRST, 2', [hm, e.ist.konum]))
      .map((x) => [x.s === null ? 'ham' : 'OP 10', x.l ? 'lotlu' : 'lotsuz', Number(x.m)]);
    await basla(e.id);
    await say(e.id, 2);
    await karar(await ayir(e.id, 1), 'kabul');
    assert.deepEqual(await satirlar(), [['ham', 'lotsuz', -3], ['OP 10', 'lotsuz', 3]]);
    await alindi(t, 3);
    assert.deepEqual(await satirlar(), [['OP 10', 'lotlu', 3]]);
  });
  test('son adımda kabul edilen parçanın kolu katılmaz; sarfı kendi adıyla lotlanır', async () => {
    await yeniFreze();
    const e = await emirAc(3, { adimlar: 2 });
    await op10(e, 3);
    const t = await gonder(e, 3);
    await basla(e.id);
    await say(e.id, 2);
    const k = await ayir(e.id, 1);
    await karar(k, 'kabul');
    const sarfi = async () => (await o().vt.sorgu<{ e: number; l: boolean; m: string }>(
      `SELECT h.uretim_emri_id AS e, h.parti_id IS NOT NULL AS l, sum(h.miktar)::text AS m FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.tur = 'cikis' AND h.kaynak_statu_id = $2
          AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1, 2 ORDER BY 1, 2`, [hm, statu.get(10)])).map((x) => [x.e, x.l, Number(x.m)]);
    assert.deepEqual(await sarfi(), [[e.id, false, 2], [k.kol, false, 1]]);
    await alindi(t, 3);
    assert.deepEqual([(await durum()).girdi, await sarfi()], [[0, 0], [[e.id, true, 2], [k.kol, true, 1]]]);
  });
  test('rework: tekrar adımı teslim alınmadan sayılan parçanın ve onun yeniden hatalı çıkıp kabul edilen kısmının eksisi kapanır', async () => {
    const { e, t, k } = await alinmadan(2, 2, null);
    await reworkYap(k, 2);
    await basla(k.kol);
    await say(k.kol, 1);
    const kk = await ayir(k.kol, 1);
    await karar(kk, 'sartli_kabul');
    assert.deepEqual((await durum()).girdi, [0, -4]);
    await alindi(t, 4);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['sartli', 'lotlu', 1], ['serbest', 'lotlu', 3]], cikis: [] });
    assert.notEqual(kk.kol, e.id);
  });
  test('vardiya kolunda hatalı ayrılıp kabul edilen parçanın eksisi ana emrin teslimiyle kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(4);
    await op10(e, 4);
    const t = await gonder(e, 4);
    const kol = await kolAyir(e.id, 2);
    await basla(kol);
    await say(kol, 1);
    const kk = await ayir(kol, 1);
    await karar(kk, 'sartli_kabul');
    await bitir(kol);
    await basla(e.id);
    await say(e.id, 2);
    await op30(e.id, 4);
    assert.deepEqual((await durum()).girdi, [0, -4]);
    await alindi(t, 4);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [], cikis: [SARF(e.id, 'sartli', 'lotlu', 1), SARF(e.id, 'serbest', 'lotlu', 3)] });
  });
  test('kola katılan kol: hatalı parçanın kolu vardiya koluna, o da ana emre katılmışsa son emrin sarfı lotlanır', async () => {
    await yeniFreze();
    const e = await emirAc(4, { adimlar: 4 });
    await op10(e, 4);
    const t = await gonder(e, 4);
    const kol = await kolAyir(e.id, 2, 40);
    await basla(kol);
    await say(kol, 1);
    const kk = await ayir(kol, 1);
    await karar(kk, 'kabul');
    await op30(kol, 2);
    await bitir(kol);
    await basla(e.id);
    await say(e.id, 2);
    await op30(e.id, 2);
    await bitir(e.id);
    await basla(e.id);
    await say(e.id, 4);
    const birlesen = await o().vt.sorgu<{ id: number; b: number | null }>('SELECT id, birlestigi_emir_id AS b FROM uretim_emri WHERE id = ANY($1::int[]) ORDER BY id', [[kol, kk.kol]]);
    assert.deepEqual(birlesen.map((x) => x.b), [e.id, kol]);
    assert.deepEqual((await durum()).girdi, [0, -4]);
    await alindi(t, 4);
    const d = await durum();
    assert.deepEqual([d.girdi, d.urun, d.cikis.map((c) => [c[2], c[4], c[5]])], [[0, 0], [], [[e.id, 'lotlu', 4]]]);
  });
  test('ürün ana emrin adıyla sonraki istasyona geçmiş ve duruyorsa orada lotuna kavuşur', async () => {
    const op30Yeri = await istasyon('talasli');
    const { e, t } = await alinmadan(2, 1, 'sartli_kabul', { op30: op30Yeri });
    await alindi(await urunuGonder(e.id, 2, op30Yeri), 2);
    await alindi(await urunuGonder(e.id, 1, op30Yeri, 'sartli'), 1);
    assert.deepEqual((await durum()).girdi, [0, -3]);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['sartli', 'lotlu', 1], ['serbest', 'lotlu', 2]], cikis: [] });
  });
  test('ürün yoldayken alınan teslimde eksi açık kalır; ürün ana emrin adıyla alınınca kolunki de kapanır', async () => {
    const { e, t } = await alinmadan(2, 1, 'kabul');
    const u = await urunuGonder(e.id, 3, depo);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [3, -3], urun: [['serbest', 'lotsuz', 3]], cikis: [] });
    await alindi(u, 3);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] });
  });
  test('ana emrin ürünü yoldayken yalnız kolun şartlı parçası kullanılmışsa eksi toplamı doğru kalır, yoldaki alınınca hepsi kapanır', async () => {
    const { e, t } = await alinmadan(2, 1, 'sartli_kabul');
    const u = await urunuGonder(e.id, 2, depo);
    await op30(e.id, 1);
    assert.deepEqual((await durum()).cikis, [SARF(e.id, 'sartli', 'lotsuz', 1)]);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [2, -2], urun: [['serbest', 'lotsuz', 2]], cikis: [SARF(e.id, 'sartli', 'lotlu', 1)] });
    await alindi(u, 2);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 2]], cikis: [SARF(e.id, 'sartli', 'lotlu', 1)] });
  });
  test('kolda yeniden hatalı çıkıp kabul edilenin ürünü sonradan ilerlerse lot, parçayı bırakan kolda bulunur', async () => {
    await yeniFreze();
    const e = await emirAc(5);
    await op10(e, 5);
    const kol = await kolAyir(e.id, 3);
    const t = await gonder({ ...e, id: kol }, 3);
    await basla(kol);
    await say(kol, 1);
    const kk = await ayir(kol, 1);
    await karar(kk, 'sartli_kabul');
    const u = await urunuGonder(e.id, 1, depo, 'sartli');
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [2, -1], urun: [['sartli', 'lotsuz', 1], ['serbest', 'lotlu', 1]], cikis: [] });
    await alindi(u, 1);
    assert.deepEqual(await durum(), { girdi: [1, 0], urun: [['sartli', 'lotlu', 1], ['serbest', 'lotlu', 1]], cikis: [] });
  });
  test('katılmış kolun adıyla istasyona gelen parça ana emrindir: ana emrin yoldaki ürünü alınınca eksisi ondan kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(4);
    await op10(e, 4);
    const kol = await kolAyir(e.id, 2);
    const [t, ta] = [await gonder({ ...e, id: kol }, 2), await gonder(e, 2)];
    await basla(kol);
    await say(kol, 2);
    await bitir(kol);
    await basla(e.id);
    await say(e.id, 2);
    const u = await urunuGonder(e.id, 4, depo);
    await alindi(t, 2);
    assert.deepEqual(await durum(), { girdi: [2, -4], urun: [['serbest', 'lotsuz', 4]], cikis: [] });
    await alindi(u, 4);
    assert.deepEqual(await durum(), { girdi: [0, -2], urun: [['serbest', 'lotsuz', 2], ['serbest', 'lotlu', 2]], cikis: [] });
    await alindi(ta, 2);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 4]], cikis: [] });
  });
  test('katılmamış kolun eksisi ana emrin duran ürününden ve sarfından kapanmaz', async () => {
    await yeniFreze();
    const e = await emirAc(5);
    await op10(e, 5);
    const kol = await kolAyir(e.id, 2);
    const t = await gonder({ ...e, id: kol }, 2);
    await basla(e.id);
    await say(e.id, 3);
    await basla(kol);
    await say(kol, 2);
    const u = await gonder({ id: kol, ist: freze, parti: 0 }, 2, { statuId: statu.get(20)!, partiId: null, hedef: { istasyonId: depo.id } });
    const once = await hareketleri([e.id]);
    await alindi(t, 2);
    assert.deepEqual([await durum(), await hareketleri([e.id])], [{ girdi: [2, -5], urun: [['serbest', 'lotsuz', 5]], cikis: [] }, once]);
    await alindi(u, 2);
    assert.deepEqual([await durum(), await hareketleri([e.id])], [{ girdi: [0, -3], urun: [['serbest', 'lotsuz', 3], ['serbest', 'lotlu', 2]], cikis: [] }, once]);
  });
  for (const tur of ['karar', 'vardiya'] as const) test(`aynı yerde başka emrin lotsuz ürünü ve sarfı: ${tur} kolunun eksisi onlardan kapanmaz, o emir kendi teslimiyle kapanır`, async () => {
    await yeniFreze();
    const x = await emirAc(4);
    await op10(x, 4);
    const y = await emirAc(3, { ist: x.ist, parti: x.parti });
    await op10(y, 3);
    const [tx1, ty] = [await gonder(x, 4), await gonder(y, 3)];
    if (tur === 'karar') {
      await basla(x.id);
      await say(x.id, 2);
      await karar(await ayir(x.id, 2), 'kabul');
    } else {
      const kol = await kolAyir(x.id, 2);
      await basla(kol);
      await say(kol, 2);
      await bitir(kol);
      await basla(x.id);
      await say(x.id, 2);
    }
    await op30(x.id, 4);
    await bitir(x.id);
    await basla(y.id);
    await say(y.id, 2);
    const ky = await ayir(y.id, 1);
    await karar(ky, 'kabul');
    const onceY = await hareketleri([y.id, ky.kol]);
    assert.deepEqual(await durum(), { girdi: [0, -7], urun: [['serbest', 'lotsuz', 3]], cikis: [SARF(x.id, 'serbest', 'lotsuz', 4)] });
    await alindi(tx1, 4);
    assert.deepEqual([await durum(), await hareketleri([y.id, ky.kol])], [{ girdi: [0, -3], urun: [['serbest', 'lotsuz', 3]], cikis: [SARF(x.id, 'serbest', 'lotlu', 4)] }, onceY]);
    await alindi(ty, 3);
    assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [SARF(x.id, 'serbest', 'lotlu', 4)] });
  });
  test('kolun etiketi basılmış ürünü lotsuz kalır, o kadar eksi açık kalır', async () => {
    const { t, k } = await alinmadan(2, 1, 'kabul');
    await o().sahip.sorgu(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
       VALUES ('ORN-UET-1', $1, $2, $3, NULL, $4, $5, 20, 30, NULL, false, 1, $6)`, [randomUUID(), freze.konum, hm, statu.get(20), k.kol, kisiler.get('yonetici')]);
    await alindi(t, 3);
    assert.deepEqual(await durum(), { girdi: [1, -1], urun: [['serbest', 'lotsuz', 1], ['serbest', 'lotlu', 2]], cikis: [] });
  });
  // Uçlar kilitlenmeyi yineler ve ters sırayı gizler; komutlar doğrudan çağrılır. İki iş, verilen emrin kilidinde sırayla buluşur.
  const al = async (t: Teslim, miktar: number) => { const alan = await kisi('yonetici'); return () => tx((db) => teslimAl(db, alan, t.id, { surum: t.surum, alinan: String(miktar) })); };
  const sirayla = async (emirId: number, ilk: () => Promise<unknown>, sonra: () => Promise<unknown>): Promise<string[]> => {
    let isler: Promise<PromiseSettledResult<unknown>[]>;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [emirId]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const birinci = ilk();
      await kilitteBekleyenler(o().sahip, pid, 1);
      isler = Promise.allSettled([birinci, sonra()]);
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    return (await isler!).map((r) => (r.status === 'rejected' ? String(r.reason) : 'tamam'));
  };
  const ikiSira = async (kur: () => Promise<{ emirId: number; a: () => Promise<unknown>; b: () => Promise<unknown>; bak: () => Promise<void> }>): Promise<void> => {
    for (const ters of [false, true]) {
      const { emirId, a, b, bak } = await kur();
      assert.deepEqual(await sirayla(emirId, ters ? b : a, ters ? a : b), ['tamam', 'tamam'], ters ? 'ters sıra' : 'sıra');
      await bak();
      await denge();
    }
  };
  test('teslim alma ile karar aynı anda: hangisi önce olursa olsun kilitlenme olmaz, eksi kalmaz', async () => {
    await ikiSira(async () => {
      const { e, t, k } = await alinmadan(2, 1, null);
      return { emirId: e.id, a: await al(t, 3), b: () => karar(k, 'kabul'), bak: async () => assert.deepEqual(await durum(), { girdi: [0, 0], urun: [['serbest', 'lotlu', 3]], cikis: [] }) };
    });
  });
  test('teslim alma ile son adımın kolunun kararı aynı anda: karar yalnız kolu kilitler, eksi yine kalmaz', async () => {
    await ikiSira(async () => {
      await yeniFreze();
      const e = await emirAc(3, { adimlar: 2 });
      await op10(e, 3);
      const t = await gonder(e, 3);
      await basla(e.id);
      await say(e.id, 2);
      const k = await ayir(e.id, 1);
      return { emirId: k.kol, a: await al(t, 3), b: () => karar(k, 'kabul'), bak: async () => assert.deepEqual((await durum()).girdi, [0, 0]) };
    });
  });
  test('teslim alma ile OP 30 sayımı aynı anda: kilitlenme olmaz, sarf lotludur', async () => {
    await ikiSira(async () => {
      const { e, t } = await alinmadan(2, 1, 'sartli_kabul');
      await bitir(e.id);
      await basla(e.id);
      return { emirId: e.id, a: await al(t, 3), b: () => say(e.id, 3), bak: async () =>
        assert.deepEqual(await durum(), { girdi: [0, 0], urun: [], cikis: [SARF(e.id, 'sartli', 'lotlu', 1), SARF(e.id, 'serbest', 'lotlu', 2)] }) };
    });
  });
  test('kolun adıyla gelen teslim ile ana emrin OP 30 düzeltmesi aynı anda: aynı sarf iki kez geri alınmaz', async () => {
    await ikiSira(async () => {
      await yeniFreze();
      const e = await emirAc(4);
      await op10(e, 4);
      const kol = await kolAyir(e.id, 2);
      const [t, ta] = [await gonder({ ...e, id: kol }, 2), await gonder(e, 2)];
      await basla(kol);
      await say(kol, 2);
      await bitir(kol);
      await alindi(ta, 2);
      await basla(e.id);
      await say(e.id, 2);
      await op30(e.id, 4);
      return { emirId: e.id, a: await al(t, 2), b: () => say(e.id, -1), bak: async () => {
        const d = await durum();
        assert.deepEqual([d.girdi, d.cikis.reduce((x, c) => x + Number(c[5]), 0)], [[0, 0], 3]);
        assert.ok([...d.urun, ...d.cikis].every((x) => x.includes('lotlu')), JSON.stringify(d));
      } };
    });
  });
  test('kolun emri başka işte kilitliyken ürünün ilerlemesi beklemez: teslim geçer, eksi açık kalır', async (b) => {
    const { e, t, k } = await alinmadan(2, 1, 'kabul');
    const u = await urunuGonder(e.id, 3, depo);
    await alindi(t, 3);
    const yazi = b.mock.method(process.stderr, 'write', () => true);
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [k.kol]);
      await alindi(u, 3);
    });
    yazi.mock.restore();
    assert.deepEqual((await durum()).girdi, [3, -3]);
    await denge();
  });
  test('sorgu sayısı: hatalı kaydı olmayan emirde artmaz, kararsız ve red kayıtla büyümez; açık eksili kol başına üç okumadır', async () => {
    const olc = async (n: number, ne: 'red' | 'kabul'): Promise<number> => {
      await yeniFreze();
      const e = await emirAc(8);
      await op10(e, 8);
      const t = await gonder(e, 8);
      await basla(e.id);
      await say(e.id, 1);
      for (let i = 0; i < n; i += 1) { const k = await ayir(e.id, 1); if (ne === 'kabul' || i % 2 === 1) await karar(k, ne); }
      // Ürün yoldadır: eksi okunur, kapanmaz.
      if (ne === 'kabul') await urunuGonder(e.id, n + 1, depo);
      const alan = await kisi('yonetici');
      let s = 0;
      await tx(async (db) => {
        const sayan = new Proxy(db, { get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        } });
        await teslimAl(sayan, alan, t.id, { surum: t.surum, alinan: '8' });
      });
      return s;
    };
    const [yok, bir, bes] = [await olc(0, 'red'), await olc(1, 'red'), await olc(5, 'red')];
    assert.ok(bir <= yok + 1, `${String(yok)} ${String(bir)}`);
    assert.equal(bes, bir);
    const [birEksi, besEksi] = [await olc(1, 'kabul'), await olc(5, 'kabul')];
    assert.equal(besEksi - birEksi, 4 * 3, `${String(birEksi)} ${String(besEksi)}`);
  });
});
