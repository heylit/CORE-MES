import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, operatorTerminaliyle, sayimKanaliyla, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { LOT_KOSUSU, lotSayimiKur, lotuSoyle } from './lot-akisi-ortak.test.ts';

// 5010: emre elle verilen malzeme, iş bölününce bölünen işin sayımında da kullanılır. Ölçü her dizide aynı: bütün parçalar sayılır, stok sıfıra
// iner, eksi satır ve ayrılan kalmaz. K numaraları kabul maddeleridir. Veriler uydurmadır.
// Testler birkaç dosyaya bölünmüştür (elle-payi, elle-payi-*); her dosya kendi veritabanıyla koşar. describe içinde bir kez çağrılır.
const PAROLA = 'dogru-parola-1';
export interface Cevap<T = unknown> { durum: number; govde: T }
// Dallı rota (5019): adımlar sırayla; oncul verilmezse bir önceki sıra, boş dizi dal başı. girdi: 1 mamulün hammadde ya da ikinci malzemesi.
export interface DalAdimi { op: number; dal?: string; oncul?: number[]; carpan?: number; ham?: string; ikinci?: string; ayriIstasyon?: boolean }
export interface Dizi { id: number; ham: number; ikinci: number; konum: number; statuler: number[] }
// lotlu: canlıdaki gibi "Üretim lotu akışı" açık; malzeme depodan işe verilir ve lot verişte doğar. Kapalı akışta malzeme istasyonda lotsuz durur.
// Verilmezse koşunun akışıdır (lot-akisi-ortak).
export interface OrtamSecenegi { lotlu?: boolean }
export function ellePayiOrtami(ad: string, secenek: OrtamSecenegi = {}) {
  const lotlu = secenek.lotlu ?? LOT_KOSUSU;
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let hurdaNedeni = 0;
  let istasyonId = 0;
  let terminalde = false;
  const kanalSec = (kanal: 'ret' | 'terminal'): void => { terminalde = kanal === 'terminal'; };
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kullanicilar.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik };
    const yazilan = LOT_KOSUSU && lotlu ? await lotuSoyle(o().sahip, yol, govde) : govde;
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(yazilan === undefined ? {} : { payload: yazilan as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function istasyonAc(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`EPM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'talasli') RETURNING id", [`EPI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist]);
    return ist;
  }
  // Dizideki bütün makineler aynı istasyondadır: teslim bu testin konusu değildir.
  async function makine(istasyon = istasyonId): Promise<number> {
    sayac += 1;
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`EPK${sayac}`, 'Tezgah', istasyon]))!.id;
  }

  const adim = (sira: number, m: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const kartAc = async (tur: string, birim: string): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, $5, 'EP-DNM-', $2, 'aktif', $3, $4, $4, CASE WHEN $5 = 'hizmet' THEN 'alinan' END) RETURNING no`,
      [`ep-dnm-${sayac}`, sayac, JSON.stringify({ id: `ep-dnm-${sayac}`, com: { ad: 'Deneme kart', birim } }), yoneticiId, tur]))!.no;
  };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;

  const depoGozu = async (): Promise<number> => (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'EP-DEPO'"))?.id
    ?? (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'EP-DEPO', 'ORN depo', 'depo_zemini' FROM stok_depo RETURNING id"))!.id;
  const lotluVer = async (emir: number, malzemeId: number, miktar: string): Promise<void> => {
    const olur = async <T>(c: Promise<Cevap<T>>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
    const goz = await depoGozu();
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar, konumId: goz }] }));
    const partiId = (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
    const { teslim } = await olur(istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId, miktar, statuId: null, partiId, kaynak: { konumId: goz }, hedef: { istasyonId }, uretimEmriId: emir, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await olur(istek('operator', 'POST', `/stok/teslimler/${teslim.id}/teslim-al`, { surum: teslim.surum, alinan: miktar }));
  };

  // opEk: adımın op numarasıyla verilen ek alanları (ör. dış kontrol adımı).
  // 3 adımlı iş; hammadde OP10'da, istenirse ikinci malzeme ikinciOp'ta girer. statusuz: Reçete ve Rota'da adım hâli açılmamış.
  async function kur(g: { adet?: number; birAdet?: string; stok?: string; birim?: string; ikinciOp?: number; statusuz?: boolean; dalli?: boolean; fasonFirma?: number; fasonOp?: number; fasonEk?: Partial<IsEmriGirdisi>; sonFason?: number; adimlar?: DalAdimi[]; opEk?: Record<number, Partial<IsEmriGirdisi>> } = {}): Promise<Dizi> {
    istasyonId = await istasyonAc();
    const urun = await kartAc('mamul', 'adet'), ham = await kartAc('hammadde', g.birim ?? 'kg'), ikinci = await kartAc('hammadde', 'kg');
    const rev = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [urun, yoneticiId]))!.id;
    const statuler: number[] = [];
    const oplar = g.adimlar?.map((a) => a.op) ?? [10, 20, 30];
    for (const [i, op] of oplar.entries()) {
      await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [urun, op, rev]);
      await o().sahip.sorgu('INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, $3, $4, $5, $6)', [rev, urun, op, i + 1, tipId, `Adım ${op}`]);
      if (op < oplar.at(-1)! && g.statusuz !== true) statuler.push((await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, $2, $3, '#112233', 'YM') RETURNING id", [String(urun), `OP ${op} çıktısı`, `${urun}-o${op}`]))!.id);
    }
    const makineler: number[] = [];
    for (const [i] of oplar.entries()) makineler.push(await makine(g.adimlar?.[i]?.ayriIstasyon === true ? await istasyonAc() : istasyonId));
    const id = (await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urun, adet: g.adet ?? 9, teslim: null, kaynakRotaRevizyonId: rev, projeId,
      isEmirleri: makineler.map((m, i): IsEmriGirdisi => ({
        ...adim(i + 1, m), opNo: oplar[i]!,
        ...(g.adimlar?.[i]?.oncul === undefined ? {} : { dal: g.adimlar[i].dal ?? null, adetCarpani: g.adimlar[i].carpan ?? null, onculler: g.adimlar[i].oncul.map((opNo) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null })) }),
        ...(g.dalli !== true ? {} : i < 2 ? { dal: i === 0 ? 'A' : 'B', onculler: [] } : { onculler: [10, 20].map((opNo) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null })) }),
        ...(g.fasonFirma === undefined || oplar[i] !== (g.fasonOp ?? 20) ? {} : { kaynak: { tur: 'fason' as const, id: g.fasonFirma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, ...g.fasonEk }),
        ...(g.sonFason === undefined || i !== 2 ? {} : { kaynak: { tur: 'fason' as const, id: g.sonFason }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 }),
        ...g.opEk?.[oplar[i]!],
      })),
    }))).uretimEmriId;
    const bilesen = (op: number, m: number, miktar: string) => o().sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar)
      SELECT id, $2, $3 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $4`, [id, m, miktar, op]);
    if (g.adimlar === undefined) await bilesen(10, ham, g.birAdet ?? '5');
    for (const a of g.adimlar ?? []) { if (a.ham !== undefined) await bilesen(a.op, ham, a.ham); if (a.ikinci !== undefined) await bilesen(a.op, ikinci, a.ikinci); }
    if (g.ikinciOp !== undefined) await bilesen(g.ikinciOp, ikinci, '2');
    const depo = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_depo ORDER BY id LIMIT 1'))!.id;
    const konum = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) VALUES ($1, $2, 'istasyon', $3) RETURNING id", [depo, `EP-IST-${istasyonId}`, istasyonId]))!.id;
    const koy = (m: number, miktar: string) => lotlu ? lotluVer(id, m, miktar) : o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', $3, now())", [m, konum, miktar]);
    if (g.stok !== '0') await koy(ham, g.stok ?? '45');
    if (g.ikinciOp !== undefined || g.adimlar?.some((a) => a.ikinci !== undefined)) await koy(ikinci, '18');
    return { id, ham, ikinci, konum, statuler };
  }
  const ver = async (k: Dizi, miktar: string, emir = k.id, malzemeId = k.ham): Promise<Cevap<{ hareketIdler: number[]; mesaj?: string }>> =>
    istek('yonetici', 'POST', '/stok/cikis', { malzemeId, konumId: k.konum, miktar, cikisNedeni: 'uretime_sarf', uretimEmriId: emir });
  const verildi = async (...a: Parameters<typeof ver>): Promise<number> => {
    const c = await ver(...a);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.hareketIdler[0]!;
  };
  // Bölünen işin adımı makinesiz gelir; plan makine atar.
  const makineVer = async (e: number, hepsi = false): Promise<void> => {
    await o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND NOT kontrol_disi AND fason_firma_id IS NULL ${hepsi ? '' : 'AND makine_id IS NULL'}`, [e, await makine(), istasyonId]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1 AND istasyon_id IS NULL', [e, istasyonId]);
  };
  // İşin bekleyen adımları başka istasyona alınır; parçası önceki istasyonda durur.
  const baskaIstasyona = async (e: number): Promise<void> => {
    const ist = await istasyonAc();
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT min(id), $1, 'istasyon', $2 FROM stok_depo", [`EP-IST-${ist}`, ist]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [e, await makine(ist), ist]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [e, ist]);
  };
  const dagit = async (id: number, adetler: number[]): Promise<number[]> => {
    const c = await istek<{ altEmirIdleri: number[] }>('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: await surum(id), partiler: adetler.map((adet) => ({ adet })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    for (const e of c.govde.altEmirIdleri) await makineVer(e, true);
    return c.govde.altEmirIdleri;
  };
  const kolAyir = async (id: number, adimSira: number, adet: number, birlesmeOpNo = 30): Promise<number> => {
    const c = await istek<{ altEmirId: number }>('planlama', 'POST', `/adimli-emirler/${id}/bol`, { adimSira, adet, birlesmeOpNo, surum: await surum(id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await makineVer(c.govde.altEmirId);
    return c.govde.altEmirId;
  };
  const yolla = <T>(fn: (db: Db) => Promise<T>): Promise<T> => tx((db) => (terminalde ? operatorTerminaliyle(db, () => sayimKanaliyla(db, 'terminal', () => fn(db))) : fn(db)));
  // Eksi stok uyarısı terminalde sayımı durdurmaz; hiçbir dizide çıkmamalıdır.
  const uyarilar: string[] = [];
  const sayimYaz = async (e: number, adet: number, tur: 'saglam' | 'hurda' = 'saglam'): Promise<void> => {
    const kisi = adet < 0 ? kim('yonetici') : kim('operator');
    const c = await yolla((db) => emirSayim(db, kisi, e, { tur, adet, ...(tur === 'hurda' ? { hurdaNedeniId: hurdaNedeni } : {}) }));
    if (c.uyari !== null) uyarilar.push(c.uyari);
  };
  const basla = async (e: number, op?: number): Promise<void> => {
    await makineVer(e);
    const ie = op === undefined ? undefined : (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
    await yolla((db) => emirBaslat(db, kim('operator'), e, undefined, undefined, ie));
    await sayimYaz(e, 1);
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, e, 'onay'));
  };
  const bitir = (e: number): Promise<unknown> => yolla((db) => emirBitir(db, kim('operator'), e));
  const say = async (e: number, adet: number, hurda = 0, op?: number): Promise<void> => {
    await basla(e, op);
    if (adet > 1) await sayimYaz(e, adet - 1);
    if (hurda > 0) await sayimYaz(e, hurda, 'hurda');
    await bitir(e);
  };
  const stok = async (malzemeId: number): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ s: number | null; m: number }>(
    'SELECT statu_id AS s, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1, sign(miktar) ORDER BY 1 NULLS FIRST', [malzemeId])).map((x) => [String(x.s), x.m]));
  async function hizmetSiparisi(firmaId: number): Promise<number> {
    const hizmet = await kartAc('hizmet', 'adet');
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const sh = o().sahip;
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 95000 + sayac, yoneticiId]);
    await sh.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, hizmet]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return (await sh.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, kl]))!.id;
  }
  const toplam = async (malzemeId: number): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1', [malzemeId]))!.m;
  // Bölünene geçen net pay (malzeme başına); hâl: null hammadde, değilse parçanın geçtiği statü.
  const pay = async (hedef: number, malzemeId: number, ham?: boolean): Promise<number> => (await o().sahip.tek<{ m: number }>(
    `SELECT COALESCE(sum(CASE WHEN hedef_emir_id = $1 THEN miktar ELSE -miktar END), 0)::float8 AS m FROM stok_elle_payi
      WHERE $1 IN (kaynak_emir_id, hedef_emir_id) AND malzeme_id = $2 AND ($3::boolean IS NULL OR (statu_id IS NULL) = $3)`, [hedef, malzemeId, ham ?? null]))!.m;
  const denkMi = async (k: Dizi, kalan = 0, malzemeId = k.ham): Promise<void> => {
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [malzemeId]))!.n, 0, `eksi satır: ${JSON.stringify(await stok(malzemeId))}`);
    assert.equal(await toplam(malzemeId), kalan, JSON.stringify(await stok(malzemeId)));
    if (kalan === 0) assert.deepEqual(await o().sahip.sorgu('SELECT uretim_emri_id, statu_id, miktar FROM stok_rezerve WHERE malzeme_id = $1', [malzemeId]), []);
    // Hiçbir iş, elle verilenden kendisine düşenden fazlasını başkasına vermiş görünmez.
    assert.deepEqual(await o().sahip.sorgu(
      `SELECT x.emir, sum(x.m) FROM (
         SELECT h.uretim_emri_id AS emir, h.miktar AS m FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.is_emri_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
         UNION ALL SELECT hedef_emir_id, miktar FROM stok_elle_payi WHERE malzeme_id = $1 UNION ALL SELECT kaynak_emir_id, -miktar FROM stok_elle_payi WHERE malzeme_id = $1) x
        GROUP BY 1 HAVING sum(x.m) < 0`, [malzemeId]), []);
    assert.deepEqual(uyarilar.splice(0), []);
  };
  const eksikDer = (metin: string) => (h: unknown): boolean => { assert.match((h as Error).message, new RegExp(metin.replace('.', '\\.'))); return true; };

  before(async () => {
    ortam = await testVeritabaniKur(ad);
    // Bu dosya giriş kalite kontrolünü sınamaz.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    kullanicilar.set('yonetici', (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!);
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('EP.PROJE', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('EP-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EP-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    hurdaNedeni = (await ortam.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('EP-H', 'Deneme nedeni', 900) RETURNING id"))!.id;
    await malKabulAlaniCiz(ortam.vt, 'EP-KABUL');
    if (lotlu) await ortam.sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true'::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [yoneticiId]);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(giris.headers['set-cookie']).split(';')[0] ?? '');
  });
  lotSayimiKur(() => ortam?.sahip);
  after(async () => {
    await ortam?.kaldir();
  });

  return { kanalSec, o, kim, tx, istek, adim, surum, kur, lotluVer, ver, verildi, makineVer, baskaIstasyona, dagit, kolAyir, yolla, uyarilar, sayimYaz, basla, bitir, say, stok, hizmetSiparisi, toplam, pay, denkMi, eksikDer, kisiEkle, yonetici: () => yoneticiId, istasyon: () => istasyonId };
}
