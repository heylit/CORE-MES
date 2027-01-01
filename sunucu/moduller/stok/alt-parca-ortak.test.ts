// 5551'in ortak kurulumu: alt işin (besledigi_emir_id) bitmiş parçası üst işin ilk operasyonunun malzemesidir. Üst iş üç operasyonludur, kendi istasyonundadır.
// Lot akışı açıkken parça verişte ya da sayımda üst işin lotuna geçer; kapalıyken alt işin partisinde kalır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before } from 'node:test';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';
import { soyOrtami } from './uygunsuzluk-soy-ortak.test.ts';

export interface AltIs { is: Emir; urun: number; parti: number; konum: number }
export interface UstIs { is: Emir; mamul: number; yer: Yer }
export interface Cift { alt: AltIs; ust: UstIs; partileri?: AltIs[] }
// Alt parçanın adedi. alt, ust: işlenmemiş, sağlam, o işin partisinde; islenen: üst işte sayılmış; urun: üst işin mamulü;
// lotsuz: lotsuz satırların mutlak toplamı; ayrilan: üst işe ayrılmış işlenmemiş parça.
export interface Hal { alt: number; ust: number; islenen: number; urun: number; lotsuz: number; kirmizi: number; ayrilan: number }
const BOS: Hal = { alt: 0, ust: 0, islenen: 0, urun: 0, lotsuz: 0, kirmizi: 0, ayrilan: 0 };

// describe içinde bir kez çağrılır.
export function altParcaOrtami(onek: string) {
  const t = soyOrtami(onek);
  // Ürünün operasyon statüleri: ürün no, op no -> statü. Son operasyonun ürünü statüsüzdür.
  const statuler = new Map<number, Map<number, number>>();
  before(() => { adimStatusuCozucusuKaydet(async (_db, g) => statuler.get(g.malzemeNo)?.get(g.opNo) ?? null); });
  const sql = <T extends object>(s: string, p: readonly unknown[]): Promise<T[]> => t.o().vt.sorgu<T>(s, [...p]);
  // Girdisi ilk operasyonda olan yeni ürünün işi; ürün her çağrıda yenidir, denemeler birbirinin stoğunu görmez.
  const ustAc = async (girdi: number, adet: number, g: { birim?: string; opler?: number; yer?: Yer; mamul?: number; tur?: 'mamul' | 'yarimamul'; dalli?: true; fason?: number; yalnizHasar?: true; kontrolAdimi?: 'GKK' | 'KYM' } = {}): Promise<UstIs> => {
    const yer = g.yer ?? await t.istasyon('talasli'), mamul = g.mamul ?? await t.kart(g.tur ?? 'mamul'), opler = [10, 20, 30].slice(0, g.opler ?? 3), planlamaci: Kullanici = await t.kisi('planlama_proje');
    const tip = await t.ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KE-TIP'"), sahip = t.o().sahip;
    const rev = g.mamul !== undefined ? await t.ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [mamul]) : await t.ekle("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [mamul, planlamaci.id]);
    if (g.mamul === undefined) statuler.set(mamul, new Map());
    for (const [i, op] of g.mamul === undefined ? opler.entries() : []) {
      await sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3)', [mamul, op, rev]);
      await sahip.sorgu('INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, $3, $4, $5, $6)', [rev, mamul, op, i + 1, tip, `Adım ${String(op)}`]);
      if (op < opler.at(-1)!) statuler.get(mamul)!.set(op, await t.ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, $2, $3, '#112233', 'YM') RETURNING id", [String(mamul), `OP ${String(op)} bitmiş`, `${String(mamul)}-o${String(op)}`]));
    }
    const isEmirleri: IsEmriGirdisi[] = [];
    for (const [i, op] of opler.entries()) isEmirleri.push({
      sira: i + 1, opNo: op, ad: `Adım ${String(op)}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: await t.makineEkle(yer.id) }, bilesenler: i === 0 ? [{ malzemeNo: girdi, miktar: g.birim ?? '1' }] : [],
      ayarSuresiDk: '1', birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      // fason: son operasyon bu firmadadır; yalnizHasar: dönüşünde giriş kontrolü yoktur.
      ...(g.fason === undefined || i < opler.length - 1 ? {} : { kaynak: { tur: 'fason' as const, id: g.fason }, ayarSuresiDk: null, birimSureDk: null, terminGun: 1, ...(g.yalnizHasar === true ? { donusKontrolu: 'adet_hasar' as const } : { kontrolBeklemeGun: 2 }) }),
      ...(g.dalli === undefined ? {} : i < 2 ? { dal: i === 0 ? 'A' : 'B', onculler: [] } : { onculler: [10, 20].map((opNo) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null })) }),
    });
    // kontrolAdimi: fasonun ardında, kararı Kalite Merkezi'nin verdiği ayrı kontrol adımı.
    if (g.kontrolAdimi !== undefined) isEmirleri.push({
      ...isEmirleri.at(-1)!, sira: opler.length + 1, opNo: opler.at(-1)! + 10, ad: 'Dış kontrol', operasyonTipiId: await t.ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = $1 AND grup = 'KAL'", [g.kontrolAdimi]), kaynak: null, terminGun: 1, kontrolDisi: true,
    });
    const proje = await t.ekle('SELECT max(id)::int AS id FROM projeler_proje');
    const { uretimEmriId: id } = await t.tx((db) => uretimEmriAc(db, planlamaci, { projeId: proje, malzemeNo: mamul, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri }));
    return { is: { id, ist: yer, parti: 0 }, mamul, yer };
  };
  const bagla = (alt: Emir, ust: UstIs): Promise<unknown> => t.o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [alt.id, ust.is.id]);
  const altAc = async (adet = 35, girdi?: number, mamul?: number, baslat = true, tur: 'mamul' | 'yarimamul' = 'mamul'): Promise<Emir> => {
    const hm = girdi ?? await t.kart('hammadde'), { is } = await ustAc(hm, adet, { opler: 2, tur, ...(mamul === undefined ? {} : { mamul }) });
    if (girdi === undefined) await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '40', konumId: is.ist.konum }] }));
    if (baslat) for (const op of [10, 20]) await t.adimaBasla(is, op);
    return is;
  };
  const altSay = async (alt: Emir, adet: number): Promise<void> => { if (adet > 0) await t.adimaSay(alt, 10, adet); await t.adimaSay(alt, 20, adet); };
  const urunuNe = (alt: Emir): Promise<number> => t.ekle('SELECT malzeme_no::int AS id FROM uretim_emri WHERE id = $1', [alt.id]);
  const altPartisi = async (alt: Emir, sahip = alt.id): Promise<AltIs> => {
    const urun = await urunuNe(alt), p = (await sql<{ p: number; k: number }>('SELECT p.id::int AS p, b.konum_id::int AS k FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id WHERE p.uretim_emri_id = $1 AND p.malzeme_id = $2 AND b.miktar > 0', [sahip, urun]))[0]!;
    return { is: alt, urun, parti: p.p, konum: p.k };
  };
  // Aynı parçayı yapan ikinci alt iş; verilen üst işi besler.
  const kardes = async (alt: Emir, ust: UstIs, adet: number): Promise<AltIs> => {
    const is = await altAc(35, undefined, await urunuNe(alt));
    await bagla(is, ust);
    await altSay(is, adet);
    return altPartisi(is);
  };
  // partiler: alt iş bu partilere dağıtılmıştır, her partisi kendi adedini bitirir.
  // ayniYer: üst iş alt işin istasyonundadır.
  // dalli: üst işin OP 10 ve OP 20'si ayrı dallardır, OP 30'da birleşir; alt parça OP 10'dadır.
  // Alt iş `uretilen` adedi bitirir, parça üst işe ayrılır. bagsiz: alt iş hiçbir işi beslemez.
  const kur = async (lotlu: boolean, g: { adet?: number; uretilen?: number; birim?: string; opler?: number; bagsiz?: true; ayniYer?: true; partiler?: number[]; altTur?: 'yarimamul'; dalli?: true } = {}): Promise<Cift> => {
    await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
    const adet = g.adet ?? 6, is = await altAc(g.partiler === undefined ? 35 : adet, undefined, undefined, g.partiler === undefined, g.altTur);
    const ust = await ustAc(await urunuNe(is), adet, { ...g, ...(g.ayniYer === true ? { yer: is.ist } : {}) });
    if (g.bagsiz === undefined) await bagla(is, ust);
    if (g.partiler === undefined) {
      await altSay(is, g.uretilen ?? adet);
      return { alt: await altPartisi(is), ust };
    }
    const { altEmirIdleri } = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(is.id)}/partilere-dagit`, { surum: await t.surumu(is.id), partiler: g.partiler.map((x) => ({ adet: x })) }));
    const partileri: AltIs[] = [];
    for (const [i, id] of altEmirIdleri.entries()) {
      const p = { ...is, id };
      for (const op of [10, 20]) await t.kolMakinesi(id, op, is.ist);
      for (const op of [10, 20]) await t.adimaBasla(p, op);
      await altSay(p, g.partiler[i]!);
      partileri.push({ ...await altPartisi(is, id), is: p });
    }
    return { alt: partileri[0]!, ust, partileri };
  };
  const yolla = async (malzemeId: number, partiId: number, kaynak: number, hedef: number, miktar: number, uretimEmriId: number | null): Promise<void> => {
    const { teslim } = await t.olur(t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId, miktar: String(miktar), statuId: null, partiId, kaynak: { konumId: kaynak }, hedef: { konumId: hedef }, uretimEmriId, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: String(miktar) }));
  };
  // Alt parça depoya, oradan üst işin istasyonuna gider; adsız gönderimde iş yazılmaz.
  const ver = async (c: Cift, miktar = 6, g: { adsiz?: boolean; alt?: AltIs; is?: number } = {}): Promise<void> => {
    const a = g.alt ?? c.alt;
    if (a.konum !== t.yer.depo.konum) await yolla(a.urun, a.parti, a.konum, t.yer.depo.konum, miktar, null);
    await yolla(a.urun, a.parti, t.yer.depo.konum, c.ust.yer.konum, miktar, g.adsiz === true ? null : g.is ?? c.ust.is.id);
  };
  // Hazırlığı yapılmış iş: lot akışına girmiştir, malzemesi henüz verilmemiştir.
  const akisaAl = async (u: UstIs): Promise<unknown> => t.o().sahip.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [u.is.id, (await t.kisi('yonetici')).id]);
  const basla = async (u: UstIs): Promise<void> => { for (const op of [10, 20, 30]) await t.adimaBasla(u.is, op); };
  const say = (u: UstIs, adet: number, op = 10): Promise<string | null> => t.adimaSay(u.is, op, adet);
  const kartlaSay = async (u: UstIs, kart: number, adet: number, op = 10): Promise<void> => {
    const operator = await t.kisi('operator'), isEmriId = await t.isEmriNo(u.is.id, op);
    await t.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, operator, u.is.id, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId: kart }), { ilkParca: 'gerekmez', isEmriId })));
  };
  const elleVer = async (c: Cift, partiId: number, miktar: number): Promise<void> => {
    await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: c.alt.urun, konumId: c.ust.yer.konum, partiId, miktar: String(miktar), cikisNedeni: 'uretime_sarf', uretimEmriId: c.ust.is.id, aciklama: null }));
  };
  // Alt parçanın ve üst ürünün duruşu; alt işler birden çoksa partileri birlikte sayılır.
  const hal = async (c: Cift): Promise<Hal> => (await sql<Hal>(
    `WITH b AS (SELECT b.miktar, b.kalite_durumu AS q, b.statu_id, b.malzeme_id, b.parti_id, COALESCE(e.ust_emir_id, e.id) AS sahip FROM stok_bakiye b
        LEFT JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN uretim_emri e ON e.id = p.uretim_emri_id
       WHERE b.malzeme_id IN ($1, $2))
     SELECT COALESCE(sum(miktar) FILTER (WHERE malzeme_id = $1 AND statu_id IS NULL AND q = 'serbest' AND parti_id IS NOT NULL AND sahip IS DISTINCT FROM $3), 0)::float AS alt,
            COALESCE(sum(miktar) FILTER (WHERE malzeme_id = $1 AND statu_id IS NULL AND q = 'serbest' AND parti_id IS NOT NULL AND sahip = $3), 0)::float AS ust,
            COALESCE(sum(miktar) FILTER (WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND q = 'serbest'), 0)::float AS islenen,
            COALESCE(sum(miktar) FILTER (WHERE malzeme_id = $2 AND q = 'serbest'), 0)::float AS urun,
            COALESCE(sum(abs(miktar)) FILTER (WHERE parti_id IS NULL), 0)::float AS lotsuz,
            COALESCE(sum(miktar) FILTER (WHERE q <> 'serbest'), 0)::float AS kirmizi,
            (SELECT COALESCE(sum(miktar), 0)::float FROM stok_rezerve WHERE uretim_emri_id = $3 AND malzeme_id = $1 AND statu_id IS NULL) AS ayrilan FROM b`,
    [c.alt.urun, c.ust.mamul, c.ust.is.id]))[0]!;
  // Yazılmayan alanlar sıfırdır; defter de tutar.
  const halde = async (c: Cift, beklenen: Partial<Hal>, ad = ''): Promise<void> => {
    const h = await hal(c), dolu = Object.fromEntries(Object.entries(h).filter(([, m]) => m !== 0));
    assert.deepEqual(h, { ...BOS, ...beklenen }, `${ad}: ${JSON.stringify(dolu)}`);
    await t.defter();
  };
  // Üst işin alt parçadan doğmuş lotları.
  const ustLotlari = (c: Cift): Promise<{ no: string; parti: number; kart: number }[]> => sql(
    'SELECT p.lot_no AS no, p.id::int AS parti, r.id::int AS kart FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE r.uretim_emri_id = $1 AND p.malzeme_id = $2 AND r.lot_no IS NOT NULL ORDER BY p.id', [c.ust.is.id, c.alt.urun]);
  return { ...t, akisaAl, altAc, altPartisi, altSay, bagla, basla, elleVer, hal, halde, kardes, kartlaSay, kur, say, sql, ustAc, ustLotlari, ver, yolla };
}
