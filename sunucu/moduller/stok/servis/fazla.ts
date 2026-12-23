import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { FazlaAyrintisiCevabi, FazlaDogruKomutu, FazlaHareketi, FazlaHedefi, FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import type { IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeAdlari } from '../../malzemeler/disari.ts';
import { ayniBildirimler, FAZLA_DEGISTI, FAZLA_YOK, siparisFazlalari, siparisFazlasiniKabulEt, type SiparisFazlasi } from '../../satin-alma/disari.ts';
import { emirMalzemeleri, fasonFazlaKayitlari, fazlaBildirimiOzeti, fasonFazlalariKabulEt, isEmriOzetleri, type FasonFazlaKaydi } from '../../uretim-emirleri/disari.ts';
import { duzeltmeEngelleri, fazlaIsi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

// 4827: siparişten fazla gelenin depo işi, ayrıntısı ve "Fazla doğru" kaydı. Fazlayı satın alma hesaplar; bildirim siparişe bağlı
// dönüşte siparişin satırında, bağsız dönüşte fason işinde görünür.
const siparisteki = (l: ReadonlyMap<number, SiparisFazlasi>): Set<number> => new Set([...l.values()].flatMap((f) => f.bildirimler.map((b) => b.id)));

interface IsFazlasi { isEmriId: number; emirId: number | null; emirNo: string | null; opNo: number | null; malzemeId: number | null; malzemeAd: string | null; firmaAd: string | null; bildirimler: FasonFazlaKaydi[] }
async function siparissizFazlalar(db: Db, bagli: ReadonlySet<number>, isEmriId: number | null = null): Promise<IsFazlasi[]> {
  const l = (await fasonFazlaKayitlari(db, isEmriId === null ? null : [isEmriId])).filter((b) => !bagli.has(b.id));
  if (l.length === 0) return [];
  const isler = await isEmriOzetleri(db, [...new Set(l.map((b) => b.isEmriId))]);
  const malzemeler = await emirMalzemeleri(db, [...new Set([...isler.values()].map((x) => x.uretimEmriId))]);
  const adlar = await malzemeAdlari(db, [...new Set([...malzemeler.values()].flatMap((x) => (x.malzemeNo === null ? [] : [x.malzemeNo])))]);
  const firmaIdleri = [...isler.values()].flatMap((x) => (x.kaynak?.tur === 'fason' && x.kaynak.id !== null ? [x.kaynak.id] : []));
  const firmalar = await firmaAdlari(db, firmaIdleri);
  return [...new Set(l.map((b) => b.isEmriId))].map((id) => {
    const is = isler.get(id);
    const malzemeId = is === undefined ? null : malzemeler.get(is.uretimEmriId)?.malzemeNo ?? null;
    return {
      isEmriId: id, emirId: is?.uretimEmriId ?? null, emirNo: is?.emirNo ?? null, opNo: is?.opNo ?? null, malzemeId, malzemeAd: malzemeId === null ? null : adlar.get(malzemeId) ?? null,
      firmaAd: is?.kaynak?.tur === 'fason' && is.kaynak.id !== null ? firmalar.get(is.kaynak.id) ?? null : null, bildirimler: l.filter((b) => b.isEmriId === id),
    };
  });
}
const isOzeti = (f: IsFazlasi): FazlaOzeti => fazlaBildirimiOzeti(f.bildirimler);
const enYeni = <T extends { zaman: string }>(l: readonly T[]): T => l.reduce((a, b) => (Date.parse(b.zaman) > Date.parse(a.zaman) ? b : a));

export interface FazlaIsi extends IsSatiri { kabulSatirId: number | null; emirId: number | null; opNo: number | null; malzemeId: number | null }
// Depo işi yalnız açık fazladır, en yeni hareket üstte: ilk açılışta eski kayıtlar da çıkar, bugünkü hata altta kalmasın.
export async function fazlaIsleri(db: Db): Promise<FazlaIsi[]> {
  const fazlalar = await siparisFazlalari(db, null);
  const siparissiz = await siparissizFazlalar(db, siparisteki(fazlalar));
  const acik = [...fazlalar.values()].filter((f) => f.ozet.durum === 'acik');
  const sonlar = new Map(acik.map((f) => [f.siparisSatirId, enYeni([...f.teslimler, ...f.bildirimler])]));
  const acikIsler = siparissiz.filter((f) => isOzeti(f).durum === 'acik');
  const kisiler = await kisiAdlari(db, [...new Set([...[...sonlar.values()].map((x) => x.kisiId), ...acikIsler.map((f) => enYeni(f.bildirimler).kisiId)])]);
  return [
    ...acik.map((f): FazlaIsi => {
      const son = sonlar.get(f.siparisSatirId)!;
      return {
        ...fazlaIsi({ anahtar: `fazla:siparis:${String(f.siparisSatirId)}`, no: f.siparisNo, malzeme: f.kalemAdi, firmaAd: f.tedarikciAdi, ozet: f.ozet, kisiAd: kisiler.get(son.kisiId) ?? null, zaman: son.zaman }),
        kabulSatirId: son.malKabulSatirId, emirId: null, opNo: null, malzemeId: null,
      };
    }),
    ...acikIsler.map((f): FazlaIsi => {
      const son = enYeni(f.bildirimler);
      return {
        ...fazlaIsi({ anahtar: `fazla:is:${String(f.isEmriId)}`, no: f.emirNo ?? `İş ${String(f.isEmriId)}`, malzeme: f.malzemeAd, firmaAd: f.firmaAd, ozet: isOzeti(f), kisiAd: kisiler.get(son.kisiId) ?? null, zaman: son.zaman }),
        kabulSatirId: null, emirId: f.emirId, opNo: f.opNo, malzemeId: f.malzemeId,
      };
    }),
  ].sort((a, b) => Date.parse(b.zaman!) - Date.parse(a.zaman!));
}

export const siparisFazlaOzetleri = async (db: Db, siparisSatirIdler: readonly number[]): Promise<Map<number, FazlaOzeti>> =>
  new Map([...await siparisFazlalari(db, [...new Set(siparisSatirIdler)])].map(([id, f]) => [id, f.ozet]));

// Siparişe bağlanmamış fason dönüşünün bildirimi işindedir; anahtar iş emridir.
export async function isFazlaOzetleri(db: Db, isEmriIdler: readonly number[]): Promise<Map<number, FazlaOzeti>> {
  if (isEmriIdler.length === 0) return new Map();
  const l = await siparissizFazlalar(db, siparisteki(await siparisFazlalari(db, null)));
  return new Map(l.flatMap((f) => (isEmriIdler.includes(f.isEmriId) ? [[f.isEmriId, isOzeti(f)] as const] : [])));
}

// Fazlayı oluşturan hareketler; belge düzeltilemiyorsa nedeni düzeltmenin kendi engelinden gelir.
async function hareketler(db: Db, birim: string, teslimler: SiparisFazlasi['teslimler'], bildirimler: readonly FasonFazlaKaydi[]): Promise<FazlaHareketi[]> {
  const satirlar = new Map((await sorgular.kabulSatirlarininBelgeleri(db, [...teslimler.map((t) => t.malKabulSatirId), ...bildirimler.map((b) => b.malKabulSatirId)])).map((x) => [x.satirId, x]));
  const engeller = await malKabulDuzeltmeEngelleri(db, [...new Set([...satirlar.values()].map((x) => x.malKabulId))]);
  const kisiler = await kisiAdlari(db, [...new Set([...teslimler, ...teslimler.flatMap((t) => (t.iade === null ? [] : [t.iade])), ...bildirimler].map((x) => x.kisiId))]);
  const ortak = (satirId: number, kisiId: number) => {
    const b = satirlar.get(satirId);
    return { belgeNo: b?.no ?? null, malKabulId: b?.malKabulId ?? null, kisiAd: kisiler.get(kisiId) ?? null, engel: b === undefined ? null : engeller.get(b.malKabulId) ?? null };
  };
  return [
    ...teslimler.map((t): FazlaHareketi => ({ anahtar: `teslim:${String(t.malKabulSatirId)}`, tur: 'teslim', miktar: t.gelen, birim, zaman: t.zaman, ...ortak(t.malKabulSatirId, t.kisiId) })),
    ...teslimler.flatMap((t): FazlaHareketi[] => (t.iade === null ? []
      : [{ anahtar: `iade:${String(t.malKabulSatirId)}`, tur: 'iade', miktar: t.iade.miktar, birim, zaman: t.iade.zaman, ...ortak(t.malKabulSatirId, t.iade.kisiId), engel: null }])),
    ...bildirimler.map((b): FazlaHareketi => ({ anahtar: `bildirim:${String(b.id)}`, tur: 'bildirim', miktar: String(b.fazlaAdet), birim: 'adet', zaman: b.zaman, ...ortak(b.malKabulSatirId, b.kisiId) })),
  ].sort((a, b) => Date.parse(b.zaman) - Date.parse(a.zaman));
}

const acikIdler = (l: readonly FasonFazlaKaydi[]): number[] => l.flatMap((b) => (b.kabulKisiId === null ? [b.id] : []));
const BOS: FazlaAyrintisiCevabi = { belgeNo: null, kalemAdi: null, firmaAd: null, ozet: null, hareketler: [], bildirimIdler: [] };

export async function fazlaAyrintisi(db: Db, g: FazlaHedefi): Promise<FazlaAyrintisiCevabi> {
  if (g.siparisSatirId !== undefined) {
    const f = (await siparisFazlalari(db, [g.siparisSatirId])).get(g.siparisSatirId);
    return f === undefined ? BOS : {
      belgeNo: f.siparisNo, kalemAdi: f.kalemAdi, firmaAd: f.tedarikciAdi, ozet: f.ozet, hareketler: await hareketler(db, f.ozet.birim, f.teslimler, f.bildirimler), bildirimIdler: acikIdler(f.bildirimler),
    };
  }
  const f = await isinFazlasi(db, g.isEmriId!, g.adim !== undefined);
  return f === undefined ? BOS : {
    belgeNo: f.emirNo, kalemAdi: f.malzemeAd, firmaAd: f.firmaAd, ozet: isOzeti(f), hareketler: await hareketler(db, 'adet', [], f.bildirimler), bildirimIdler: acikIdler(f.bildirimler),
  };
}
async function isinFazlasi(db: Db, isEmriId: number, siparisliler: boolean): Promise<IsFazlasi | undefined> {
  return (await siparissizFazlalar(db, siparisliler ? new Set() : siparisteki(await siparisFazlalari(db, null)), isEmriId))[0];
}

export async function fazlaDogru(db: Db, kisiId: number, g: FazlaDogruKomutu): Promise<FazlaAyrintisiCevabi> {
  const aciklama = g.aciklama === undefined || g.aciklama === '' ? null : g.aciklama;
  if (g.siparisSatirId !== undefined) {
    await siparisFazlasiniKabulEt(db, kisiId, { siparisSatirId: g.siparisSatirId, fazla: g.fazla, bildirimIdler: g.bildirimIdler, aciklama });
  } else {
    const acik = acikIdler((await isinFazlasi(db, g.isEmriId!, g.adim !== undefined))?.bildirimler ?? []);
    if (acik.length === 0) throw cakisma(FAZLA_YOK);
    if (!ayniBildirimler(acik, g.bildirimIdler) || (await fasonFazlalariKabulEt(db, { bildirimIdler: acik, aciklama, kisiId })) !== acik.length) throw cakisma(FAZLA_DEGISTI);
  }
  return fazlaAyrintisi(db, { ...(g.siparisSatirId === undefined ? {} : { siparisSatirId: g.siparisSatirId }), ...(g.isEmriId === undefined ? {} : { isEmriId: g.isEmriId, adim: g.adim }) });
}

// Belge başına düzeltmenin (malKabulDuzelt) söyleyeceği engel; düzeltilebilen belge haritada yoktur.
async function malKabulDuzeltmeEngelleri(db: Db, malKabulIdler: readonly number[]): Promise<Map<number, string>> {
  const m = new Map<number, string>();
  for (const id of malKabulIdler) {
    const b = (await sorgular.malKabulBul(db, id))!;
    const engel = await malKabulDuzeltmeEngeli(db, b, await sorgular.malKabulSatirlari(db, id));
    if (engel !== null) m.set(id, engel);
  }
  return m;
}
export async function malKabulDuzeltmeEngeli(db: Db, b: sorgular.MalKabulHam, satirlar: readonly sorgular.MalKabulSatirHam[]): Promise<string | null> {
  const gkk = satirlar.filter((s) => s.gkk).map((s) => s.id);
  return duzeltmeEngelleri({
    duzeltildi: b.duzeltenId !== null, tur: b.tur, emirAdimi: satirlar.some((s) => s.emirAdimi),
    gkk: b.duzeltenId !== null || gkk.length === 0 ? [] : await sorgular.girisKontroluSatirlari(db, gkk),
  });
}
