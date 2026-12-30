// 5504'ün ortak kurulumu: alış lotundan 40 gelir; A işine 20 verilir ve bir kısmı OP 10'da sayılır, B işine 10 verilir, 10'u depoda kalır.
// Lot akışı açıkken teslim, işin kendi üretim lotunu doğurur; kapalıyken malzeme alış lotunda kalır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { alisSirasiOrtami } from './alis-sirasi-ortak.test.ts';
import { type EtkilenenSecim, type EtkilenenSoru, ilkSatirlar } from './etkilenen-cevap-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

export interface SoyLotu { parti: number; no: string; kart: number }
export interface SoyIsi { a: Emir; b: Emir; lt: SoyLotu; ul: SoyLotu; ulB: SoyLotu; hm: number; ham: string; urun: string; aNo: string }
export const BIRAK = 'Olduğu gibi kullan (müşteri onaylı)';
export interface KayitCevabi { durum: number; metin: string; soru: EtkilenenSoru | null; surum: number | null }
export interface KapanisCevabi { durum: number; metin: string; soru: readonly { partiId: number; lotNo: string; redMiktar: string }[] | null }
interface Ham { hata?: { mesaj?: string; ayrinti?: Ayrinti }; mesaj?: string; ayrinti?: Ayrinti; bilgi?: string; uyari?: string; surum?: number }
interface Ayrinti { etkilenenParcalar?: EtkilenenSoru; karantinaPartileri?: { partiId: number; lotNo: string; redMiktar: string }[] }

// describe içinde bir kez çağrılır.
export function soyOrtami(onek: string) {
  const t = alisSirasiOrtami(onek);
  const vt = () => t.o().vt;
  const lot = async (parti: number): Promise<SoyLotu> => (await vt().tek<SoyLotu>('SELECT id::int AS parti, lot_no AS no, coalesce(refakat_partisi_id, 0)::int AS kart FROM stok_parti WHERE id = $1', [parti]))!;
  const kod = async (malzemeId: number): Promise<string> => (await vt().tek<{ k: string }>("SELECT onek || lpad(sira_no::text, 5, '0') AS k FROM malzeme_katalog_karti WHERE no = $1", [malzemeId]))!.k;
  const emirNo = async (id: number): Promise<string> => (await vt().tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [id]))!.n;
  // Depodaki lottan işe teslim; döner: malzemenin işteki lotu.
  const yolla = async (e: Emir, parti: number, miktar: number): Promise<TeslimCevabi['teslim']> => (await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: t.yer.hm, miktar: String(miktar), statuId: null, partiId: parti, kaynak: { konumId: t.yer.depo.konum }, hedef: { istasyonId: e.ist.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
  }))).teslim;
  const teslimAl = async (x: Pick<TeslimCevabi['teslim'], 'id' | 'surum'>, miktar: number): Promise<void> => {
    await t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(x.id)}/teslim-al`, { surum: x.surum, alinan: String(miktar) }));
  };
  const isinLotu = async (e: Emir, yoksa: number): Promise<SoyLotu> => lot((await vt().tek<{ id: number }>(
    'SELECT p.id::int FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE r.uretim_emri_id = $1 AND r.lot_no IS NOT NULL AND p.malzeme_id = $2 ORDER BY p.id DESC LIMIT 1', [e.id, t.yer.hm]))?.id ?? yoksa);
  const ver = async (e: Emir, parti: number, miktar: number): Promise<SoyLotu> => { await teslimAl(await yolla(e, parti, miktar), miktar); return isinLotu(e, parti); };
  const kur = async (lotlu: boolean, g: { sayilan?: number; a?: number; b?: number; adet?: number; adimlar?: 4; alinca?: (isler: readonly Emir[], parti: number) => Promise<void> } = {}): Promise<SoyIsi> => {
    const a = await t.hamsizAc(lotlu, undefined, g.adimlar), b = await t.hamsizAc(lotlu, a, g.adimlar), hm = t.yer.hm;
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: String(g.adet ?? 40), konumId: t.yer.depo.konum }] }));
    const lt = await lot(await t.ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]));
    await g.alinca?.([a, b], lt.parti);
    const ul = (g.a ?? 20) > 0 ? await ver(a, lt.parti, g.a ?? 20) : lt, sayilan = g.sayilan ?? 8;
    a.parti = ul.parti;
    if (sayilan > 0) { await t.adimaBasla(a, 10); await t.adimaSay(a, 10, sayilan); }
    const ulB = (g.b ?? 10) > 0 ? await ver(b, lt.parti, g.b ?? 10) : lt;
    b.parti = ulB.parti;
    return { a, b, lt, ul, ulB, hm, ham: await kod(hm), urun: await kod(await t.ekle('SELECT malzeme_no::int AS id FROM uretim_emri WHERE id = $1', [a.id])), aNo: await emirNo(a.id) };
  };
  // Malzemenin durduğu lotlar; sıra [serbest, bekleyen, red], ham ve OP 10 bitmiş ayrı. Lot verilmezse bütün lotların toplamı.
  const stok = async (x: SoyIsi, l?: SoyLotu): Promise<{ ham: number[]; islenen: number[] }> => {
    const s = await vt().sorgu<{ ham: boolean; q: string; m: number }>(
      'SELECT statu_id IS NULL AS ham, kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND ($2::int IS NULL OR parti_id = $2) GROUP BY 1, 2', [x.hm, l?.parti ?? null]);
    const uclu = (ham: boolean): number[] => ['serbest', 'karar_bekliyor', 'red'].map((q) => { const m = s.find((y) => y.ham === ham && y.q === q)?.m ?? 0; return Math.abs(m) < 1e-9 ? 0 : m; });
    return { ham: uclu(true), islenen: uclu(false) };
  };
  // Hepsi: [serbest, bekleyen, red], ham ve işlenmiş birlikte.
  const toplam = async (x: SoyIsi, l?: SoyLotu): Promise<number[]> => { const s = await stok(x, l); return s.ham.map((m, i) => m + s.islenen[i]!); };
  type Alanlar = Record<string, unknown>;
  // Soru gelirse ikinci kez, seçimle yazılır; seçim verilmezse işlenmemişten başlayarak ilk satırlar.
  const kaydet = async (kimlik: string, alanlar: Alanlar, g: { surum?: number | null; sec?: (s: EtkilenenSoru) => EtkilenenSecim } = {}): Promise<KayitCevabi> => {
    const yaz = (ek: object) => t.istek<Ham>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde: { no: kimlik, durum: 'Açık', lot: '', emir: '', parcaNo: '', ...alanlar }, surum: g.surum ?? null, ...ek });
    let c = await yaz({});
    const soru = (c.govde.hata?.ayrinti ?? c.govde.ayrinti)?.etkilenenParcalar ?? null;
    if (soru !== null) c = await yaz({ etkilenenParcalar: (g.sec ?? ilkSatirlar)(soru) });
    return { durum: c.durum, metin: c.govde.bilgi ?? c.govde.uyari ?? c.govde.hata?.mesaj ?? c.govde.mesaj ?? '', soru, surum: c.govde.surum ?? null };
  };
  const ac = async (kimlik: string, alanlar: Alanlar, g: Parameters<typeof kaydet>[2] = {}): Promise<KayitCevabi & { surum: number }> => {
    const c = await kaydet(kimlik, alanlar, g);
    assert.equal(c.durum, 200, c.metin);
    return { ...c, surum: c.surum! };
  };
  // Sorulan her lottan kırmızının hepsi bırakılır; bırakılan verilmişse o.
  const kapat = async (kimlik: string, alanlar: Alanlar, surum: number, mrb: string, birakilan?: string): Promise<KapanisCevabi> => {
    const yaz = (ek: object) => t.istek<Ham>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, {
      govde: { no: kimlik, lot: '', emir: '', parcaNo: '', ...alanlar, durum: 'Kapalı', mrb, mrbGerekce: 'ORN gerekçe', kokNeden: 'ORN', duzeltici: 'ORN', sorumlu: 'ORN' }, surum, ...ek });
    let c = await yaz({});
    const soru = (c.govde.hata?.ayrinti ?? c.govde.ayrinti)?.karantinaPartileri ?? null;
    if (soru !== null) c = await yaz({ serbestMiktarlar: soru.map((x) => ({ partiId: x.partiId, miktar: birakilan ?? x.redMiktar })) });
    return { durum: c.durum, metin: c.govde.uyari ?? c.govde.hata?.mesaj ?? c.govde.mesaj ?? '', soru };
  };
  const kapandi = async (...x: Parameters<typeof kapat>): Promise<KapanisCevabi> => { const c = await kapat(...x); assert.equal(c.durum, 200, c.metin); return c; };
  // Lot akışında üretim lotundan elle lot ayrılır.
  const lotuBol = async (l: SoyLotu, miktar: number): Promise<SoyLotu> => {
    const { yeni } = await t.olur(t.istek<{ yeni: { id: number } }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(l.kart)}/bol`, { miktar: String(miktar) }));
    return lot(await t.ekle('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [yeni.id, t.yer.hm]));
  };
  // İşin üretim lotları, numarasının sonuyla: { '': …, '-A': …, '-H': …, '-W1': … }.
  const lotlari = async (x: SoyIsi): Promise<Map<string, SoyLotu>> => new Map((await vt().sorgu<SoyLotu>(
    'SELECT p.id::int AS parti, p.lot_no AS no, p.refakat_partisi_id::int AS kart FROM stok_parti p WHERE p.malzeme_id = $1 AND p.lot_no LIKE $2 ORDER BY p.id', [x.hm, `${x.ul.no}%`])).map((l) => [l.no.slice(x.ul.no.length), l]));
  const defterde = async (kimlik: string): Promise<number[]> => (await vt().sorgu<{ p: number }>(
    'SELECT DISTINCT h.parti_id::int AS p FROM kalite_merkezi_karantina k JOIN stok_hareketi h ON h.id = k.stok_hareketi_id WHERE k.ncr_kimlik = $1 ORDER BY 1', [kimlik])).map((x) => x.p);
  const isli = (adet: number, bas = '') => (s: EtkilenenSoru): EtkilenenSecim => {
    const x = s.satirlar.find((y) => y.hal === 'serbest' && y.parca.endsWith(' bitmiş') && y.aciklama.startsWith(bas));
    assert.ok(x, JSON.stringify(s));
    return [{ anahtar: x.anahtar, miktar: String(adet) }];
  };
  return { ...t, ac, defterde, emirNo, isinLotu, isli, kapandi, kapat, kaydet, kur, lot, lotlari, lotuBol, stok, teslimAl, toplam, ver, yolla };
}
