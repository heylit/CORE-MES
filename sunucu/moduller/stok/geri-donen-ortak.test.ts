import assert from 'node:assert/strict';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5488 dosyalarının ortağı: 60 birimlik ham madde lotu, elle çıkış, uygunsuzluk ve "Geri al". Veriler uydurmadır (ORN-). describe içinde bir kez çağrılır.
export const BIRAK = 'Olduğu gibi kullan (müşteri onaylı)';
export interface Kayit { kimlik: string; no: string; govde: Record<string, unknown>; surum: number }
type Cevap = { durum: number; govde: { mesaj?: string; uyari?: string; uyariKalir?: true; hareketIdler?: number[]; surum?: number } };
export function geriDonenOrtami(ad: string) {
  const t = fasonOrtami(ad);
  const { o, istek } = t;
  let sira = 0;
  const kur = async (miktar = '60'): Promise<{ x: FasonIsi; lot: number }> => {
    const x = await t.isKur({ fasonOp: 20, stok: '0' });
    return { x, lot: await t.lotKoy(x, miktar) };
  };
  const lotNo = async (lot: number): Promise<string> => (await o().sahip.tek<{ no: string }>('SELECT lot_no AS no FROM stok_parti WHERE id = $1', [lot]))!.no;
  const tamam = (c: { durum: number; govde: object }): Cevap['govde'] => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const ac = async (lot: number | null, ek: Record<string, unknown> = {}): Promise<Kayit> => {
    sira += 1;
    const kimlik = `ncr-gd-${String(sira)}`, no = `ORN-GD-${String(sira)}`, govde = { no, durum: 'Açık', lot: lot === null ? '' : await lotNo(lot), emir: '', ...ek };
    return { kimlik, no, govde, surum: tamam(await istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null })).surum! };
  };
  const sorulan = async (k: Kayit): Promise<{ partiId: number; redMiktar: string }[]> =>
    (await istek<{ partiler: { partiId: number; redMiktar: string }[] }>('yonetici', 'GET', `/kalite-merkezi/ncr/${k.kimlik}/karantina-partileri`)).govde.partiler;
  // Kapanışta sorulan miktarların hepsi bırakılır; bırakmayan kararda sorulmaz. Dönen: sorulanlar.
  const kapat = async (k: Kayit, mrb = BIRAK): Promise<number[]> => {
    const l = mrb === BIRAK ? await sorulan(k) : [];
    tamam(await istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${k.kimlik}/onayla`, {
      govde: { ...k.govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN not' }, surum: k.surum, serbestMiktarlar: l.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })),
    }));
    return l.map((p) => Number(p.redMiktar));
  };
  const cikisDene = (x: FasonIsi, lot: number, miktar: number, ek: object = {}): Promise<Cevap> =>
    istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.k.ham, konumId: x.k.konum, partiId: lot, miktar: String(miktar), cikisNedeni: 'diger', aciklama: 'ORN çıkış', ...ek }) as Promise<Cevap>;
  const cikis = async (x: FasonIsi, lot: number, miktar: number, ek: object = {}): Promise<number> => tamam(await cikisDene(x, lot, miktar, ek)).hareketIdler![0]!;
  const geriAlDene = (id: number): Promise<Cevap> => istek('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, {}) as Promise<Cevap>;
  const geriAl = async (id: number): Promise<string | undefined> => tamam(await geriAlDene(id)).uyari;
  const topluGeriAl = async (idler: number[]): Promise<string | undefined> => tamam(await istek('yonetici', 'POST', '/stok/hareketler/geri-al', { hareketIdler: idler })).uyari;
  // Lotun bakiyesi, kaliteye göre: { serbest: 5, red: 2 }.
  const stok = async (lot: number): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 AND miktar <> 0 GROUP BY 1 ORDER BY 1', [lot])).map((r) => [r.q, r.m]));
  return { ...t, kur, lotNo, ac, sorulan, kapat, cikisDene, cikis, geriAlDene, geriAl, topluGeriAl, stokHali: stok };
}
