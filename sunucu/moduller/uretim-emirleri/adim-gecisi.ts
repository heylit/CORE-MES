import type { Db } from '#cekirdek/db.ts';
import { AdimGecisi, type GecisKolu, type GecisOnculu, hataliyaCikan, type KolPayi } from './adim-gecisi-kurallar.ts';
import { adimKolAkislari, topluGirenOkumasi } from './is-emri-servis.ts';
import { adetOnculleri, kolunGetirdigi } from './kurallar.ts';
import * as s from './sorgular.ts';
import type { IsEmriSatiri } from './sorgular.ts';

// Lotun bugünkü kartı: numarası değişince önce ve sonra sayılan parçalar aynı lottandır, ayrı kart sayılsalar biri ötekinin parçasını almazdı.
export type KartNumaralariCozucusu = (db: Db, kartlar: readonly number[]) => Promise<Map<number, number>>;
let numaraCozucusu: KartNumaralariCozucusu | null = null;
export function kartNumaralariCozucusuKaydet(c: KartNumaralariCozucusu | null): void { numaraCozucusu = c; }

const carpan = (i: IsEmriSatiri): number => i.adetCarpani ?? 1;
// Kol katıldıktan sonra yazılan ilk satırın sırası; kolun kendi sayımları katılmasından öncedir.
function katilmaSirasi(satirlar: readonly s.GecisSatiri[], adimlar: ReadonlyMap<number, number>, an: number): number {
  const son = satirlar.findLastIndex((x) => !x.karar && adimlar.has(x.isEmriId)), i = satirlar.findIndex((x, j) => j > son && x.an > an);
  return i < 0 ? satirlar.length : i;
}
function paylariTopla(l: readonly KolPayi[]): KolPayi[] {
  const m = new Map<string, KolPayi>();
  for (const p of l) {
    const k = `${String(p.emir)}/${String(p.hedef)}`, once = m.get(k);
    m.set(k, once === undefined ? p : { ...p, cikan: once.cikan + p.cikan, giren: once.giren + p.giren });
  }
  return [...m.values()];
}

// 5401, 5386: işin parçalarının geçtiği adımlar ve beklediği kararlar, ona katılmış ve katılacak kollarınkiyle tek hesapta. Hiçbir adımda karar
// bekleyen ya da kararla reddedilen yoksa null. verilmisler: bekleyenlerinin hepsi onaylanmış iş, kararsiz: hiç kararı olmamış iş de okunur. sayimda: hesap emrin son satırında biter, o
// anda sayan öteki partiyi görmez. azaltmaBekler, AdimGecisi'nde.
export async function adimGecisi(db: Db, emirId: number, { verilmisler = false, sayimda = false, azaltmaBekler = false, kararsiz = false } = {}): Promise<AdimGecisi | null> {
  const okunan = await s.gecisSayimlari(db, emirId, { verilmisler, sayimda, kararsiz });
  if (okunan.length === 0) return null;
  const kartlar = [...new Set(okunan.flatMap((x) => (x.kart === null ? [] : [x.kart])))], numaralar = numaraCozucusu === null || kartlar.length === 0 ? new Map<number, number>() : await numaraCozucusu(db, kartlar);
  const satirlar = okunan.map((x) => (x.kart === null ? x : { ...x, kart: numaralar.get(x.kart) ?? x.kart }));
  const emirler = satirlar[0]!.emirler ?? [{ id: emirId, dondugu: null, katildi: null }], kok = emirler[0]!.id, sirasi = new Map(emirler.map((e, i) => [e.id, i]));
  const hepsi = await s.isEmirleriGetir(db, emirler.map((e) => e.id)), kokun = hepsi.filter((i) => i.uretimEmriId === kok);
  // Emrin, kökün adımına karşılık gelen adımı.
  const adimi = (emir: number, i: IsEmriSatiri): IsEmriSatiri | undefined =>
    (emir === kok ? i : hepsi.find((x) => x.uretimEmriId === emir && x.opNo === i.opNo && x.tur === 'rota' && i.tur === 'rota'));
  const kollar = emirler.slice(1).map((e): GecisKolu => {
    const adimlar = new Map(kokun.flatMap((i) => { const a = adimi(e.id, i); return a === undefined ? [] : [[a.id, i.id] as const]; }));
    return { emir: e.id, adimlar, katildigi: e.dondugu === null || e.katildi === null ? null : { emir: e.dondugu, sira: katilmaSirasi(satirlar, adimlar, e.katildi) } };
  });
  const okuma = topluGirenOkumasi(db, hepsi), parcaKollari = new Map<number, readonly s.ParcaKoluSatiri[]>(), akislar = new Map<number, Awaited<ReturnType<typeof adimKolAkislari>>>();
  for (const { id } of emirler) {
    const l = await okuma.parcaKollari(id);
    parcaKollari.set(id, l);
    for (const i of hepsi) if (i.uretimEmriId === id) akislar.set(i.id, await adimKolAkislari(id, i, okuma, l));
  }
  const emri = new Map(hepsi.map((i) => [i.id, i.uretimEmriId])), cikmis = hataliyaCikan(satirlar, (id) => emri.get(id) ?? 0);
  // Öncülden sonra adıma gelmeden emirlerden ayrılan ve onlara katılan, mamulün adediyle. Hesaptaki kolun getirdiği yazılmaz: onu kendi sayımları söyler.
  const aradakiler = (adim: IsEmriSatiri, oncul: IsEmriSatiri): KolPayi[] => emirler.flatMap(({ id: emir }) => {
    const a = adimi(emir, adim), o = adimi(emir, oncul);
    if (a === undefined) return [];
    const { getirilen, ayrilan } = akislar.get(a.id)!, hesapta = (x: { kol: number | null }): boolean => x.kol !== null && sirasi.has(x.kol);
    const disari = (l: typeof ayrilan, dusulen = 0): number => Math.max(0, l.reduce((t, x) => (hesapta(x) ? t : t + x.adet), 0) - dusulen) / carpan(adim);
    return [
      { emir, hedef: null, cikan: disari(ayrilan, cikmis.get(a.id)), giren: disari(getirilen) + (o === undefined ? 0 : kolunGetirdigi(parcaKollari.get(emir)!, a, o) / carpan(oncul)) },
      ...ayrilan.filter(hesapta).map((x) => ({ emir, hedef: x.kol, cikan: x.adet / carpan(adim), giren: 0 })),
    ];
  });
  const asillar = new Map(kollar.flatMap((k) => [...k.adimlar])), sayilanlar = new Set(satirlar.map((x) => asillar.get(x.isEmriId) ?? x.isEmriId));
  // Sayımı olmayan adım (fason, kontrol, atlanmış) hesapta yoktur: parça öncekinde durur, orada ayrılan ve katılan sonraki sayılan adımındır.
  const onculleri = (hedef: IsEmriSatiri, adim: IsEmriSatiri, sonrakiler: readonly KolPayi[], atlanan: readonly number[] = []): GecisOnculu[] => adetOnculleri(kokun, adim).flatMap((o) => {
    const paylar = paylariTopla([...sonrakiler, ...aradakiler(adim, o)]);
    if (!sayilanlar.has(o.id)) return onculleri(hedef, o, paylar, [...atlanan, o.id]);
    const adediyle = paylar.map((p) => ({ ...p, cikan: p.cikan * carpan(o), giren: p.giren * carpan(o) })), kokten = (p: KolPayi): boolean => p.emir === kok && p.hedef === null;
    const { cikan, giren } = adediyle.find(kokten)!, kollarda = adediyle.filter((p) => !kokten(p) && p.cikan + p.giren > 0).sort((x, y) => sirasi.get(x.emir)! - sirasi.get(y.emir)!);
    return [{ id: o.id, oran: carpan(o) / carpan(hedef), cikan, giren, kollar: kollarda, atlanan }];
  });
  const adimlar = kokun.filter((i) => sayilanlar.has(i.id)).sort((a, b) => a.sira - b.sira);
  return new AdimGecisi(adimlar.map((i) => ({ id: i.id, onculler: [...new Map(onculleri(i, i, []).map((o) => [o.id, o])).values()] })), satirlar, azaltmaBekler, { kok, kollar, numaralar });
}

// 5386: işlerden hesabı başka işin altında yürüyenler; değeri hesabın köküdür.
export const hesapKokleri = async (db: Db, emirIdleri: readonly number[]): Promise<Map<number, number>> => new Map((await s.hesapKokleriGetir(db, emirIdleri)).map((x) => [x.id, x.kok]));
// Bu işlerden, kendisinin ya da aynı hesaptaki kollarının parçası karar bekleyenler.
export const karariBeklenenler = async (db: Db, emirIdleri: readonly number[]): Promise<Set<number>> => new Set(await s.karariBeklenenler(db, emirIdleri));
