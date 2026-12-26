import type { Db } from '#cekirdek/db.ts';
import type { AlimKalemi } from '#paylasilan/sozlesme/finans.ts';
import { departmanListesi } from '../ik/disari.ts';
import { baglananTutar, faturaDagilimi, satirKalemi, type Baglanan, type ButceHedefi, type FaturaDagilimi, type PaySatiri } from './butce-kurallar.ts';
import { birimDepartmanlari, gerceklesenPay } from './hesap-kurallar.ts';
import { eslemeSayilirMi } from './kurallar.ts';
import { anahtardanSiparis, ayarlariKur, belgeSiparisKumeleri, birlesikSiparis, dagitilmisSiparisler, siparisAnahtari, yollariDagit, type DagitilmisSiparis } from './servis.ts';
import * as s from './sorgular.ts';

// 4947: finansın verdiği, siparişe bağlı ve iptal olmayan gider belgeleri.
export interface SiparisliBelge { belgeId: number; talepId: string; teklifId: string; kdvHaricTutar: string; paraBirimi: string; kur: string; tarih: string }
export type BelgeButcePayi = Omit<FaturaDagilimi, 'satirPaylari'>;
export interface BaglananSatiri extends ButceHedefi, Pick<Baglanan, 'durum' | 'faturasiEksik'> {
  siparisNo: string; firmaId: number | null; termin: string | null;
  // Daha teslim beklenmiyor: miktarı geldi ya da kalanı kapatıldı.
  teslimBitti: boolean;
  // TL kuruş; kuru bilinmeyen siparişte null.
  tl: number | null;
  // Siparişten başka para biriminde faturası var: faturanın TL tutarı siparişin kuruyla çevrilip düşüldü.
  yaklasik: boolean;
}
export interface AlimButceDagilimi { paylar: Map<number, BelgeButcePayi>; baglananlar: BaglananSatiri[]; eslenmemisBirim: number }

const kurus = (x: number | string): number => Math.round(Number(x) * 100);
interface SatirFaturasi { kurus: number; son: string; yaklasik: boolean }
const siparisKuru = (v: Pick<s.VerilmisSiparis, 'paraBirimi' | 'kur'> | undefined): number | null => (v === undefined || v.kur === null && v.paraBirimi !== 'TRY' ? null : v.paraBirimi === 'TRY' ? 1 : Number(v.kur));

export async function alimButceDagilimi(db: Db, belgeler: readonly SiparisliBelge[], bugun: string): Promise<AlimButceDagilimi> {
  const verilmis = await s.verilmisSiparisler(db), verilmisHaritasi = new Map(verilmis.map((v) => [siparisAnahtari(v), v]));
  const kumeler = await belgeSiparisKumeleri(db, belgeler);
  const anahtarlar = new Set([...verilmisHaritasi.keys(), ...[...kumeler.values()].flatMap((k) => k.anahtarlar)]);
  const siparisler = new Map((await dagitilmisSiparisler(db, { siparisler: [...anahtarlar].map(anahtardanSiparis) })).map((p) => [siparisAnahtari(p), p]));
  const masraflar = new Map([...siparisler.values()].flatMap(satirMasraflari));
  const { birimler, departman, hedef } = await hedefleriKur(db);
  const eslemeler = new Map<number, s.EslemeSatiri[]>();
  for (const e of await s.faturaEslemeleri(db, belgeler.map((b) => b.belgeId))) if (e.kaldirilma === null) eslemeler.set(e.belgeId, [...eslemeler.get(e.belgeId) ?? [], e]);

  // Belgenin para biriminden siparişinkine çarpan; iki kurdan biri bilinmiyorsa boştur.
  const carpan = (b: SiparisliBelge, siparis: string): number | null => {
    const v = verilmisHaritasi.get(siparis);
    if ((v ?? siparisler.get(siparis))?.paraBirimi === b.paraBirimi) return 1;
    const kur = siparisKuru(v);
    return kur === null || kur <= 0 ? null : Number(b.kur) / kur;
  };
  const sayilanEslemeler = new Map(belgeler.map((b) => {
    const kume = kumeler.get(siparisAnahtari(b))!;
    return [b.belgeId, (eslemeler.get(b.belgeId) ?? []).filter((e) => eslemeSayilirMi(siparisAnahtari(e), siparisAnahtari(b), kume.uyeler))] as const;
  }));
  // Satırda bütün faturaların eşlenmiş toplamı, siparişin para biriminde kuruş; kuru bilinmeyen fatura toplamı bilinmez yapar.
  const satirEslemesi = new Map<number, number | null>();
  for (const b of belgeler) for (const e of sayilanEslemeler.get(b.belgeId)!) {
    const c = carpan(b, siparisAnahtari(e)), once = satirEslemesi.get(e.siparisSatiriId);
    satirEslemesi.set(e.siparisSatiriId, c === null || once === null ? null : (once ?? 0) + kurus(e.tutar) * c);
  }

  const paylar = new Map<number, BelgeButcePayi>();
  const satirFaturalari = new Map<number, SatirFaturasi>();
  for (const b of belgeler) {
    const kume = kumeler.get(siparisAnahtari(b))!;
    const p = birlesikSiparis(kume.anahtarlar, siparisler);
    const satirlar = (p?.satirlar ?? []).map((r): PaySatiri => {
      const c = carpan(b, siparisAnahtari(r)), mal = Number(r.mal), eslenen = satirEslemesi.get(r.satirId);
      return { satirId: r.satirId, mal, kalan: c === null || eslenen === null ? null : Math.max(0, Math.round((kurus(mal + masraflar.get(r.satirId)!) - (eslenen ?? 0)) / c)), ...hedef(r) };
    });
    const { satirPaylari, ...pay } = faturaDagilimi(kurus(b.kdvHaricTutar), satirlar, sayilanEslemeler.get(b.belgeId)!.map((e) => ({ satirId: e.siparisSatiriId, kurus: kurus(e.tutar) })));
    paylar.set(b.belgeId, pay);
    // Alış iadesi faturalananı düşürmez: iade edilen mal yeniden borç değildir.
    const satirCarpani = new Map((p?.satirlar ?? []).map((r) => [r.satirId, carpan(b, siparisAnahtari(r))]));
    for (const x of satirPaylari) {
      const o = satirFaturalari.get(x.satirId) ?? { kurus: 0, son: '', yaklasik: false };
      satirFaturalari.set(x.satirId, { kurus: o.kurus + Math.round(x.kurus * (satirCarpani.get(x.satirId) ?? 0)), son: o.son > b.tarih ? o.son : b.tarih, yaklasik: o.yaklasik || p?.paraBirimi !== b.paraBirimi });
    }
  }
  return { paylar, eslenmemisBirim: birimler.filter((b) => !departman.has(b.ad)).length, baglananlar: verilmis.flatMap((v) => siparisinBaglanani(v, siparisler.get(siparisAnahtari(v)), hedef, masraflar, satirFaturalari, bugun)) };
}
// Siparişin masrafı satırlarına mal değeriyle bölünür.
function satirMasraflari(p: DagitilmisSiparis): (readonly [number, number])[] {
  const tumMal = p.satirlar.reduce((t, r) => t + Number(r.mal), 0);
  return p.satirlar.map((r) => [r.satirId, tumMal > 0 ? (p.masraf * Number(r.mal)) / tumMal : 0]);
}

type HedefBul = (r: DagitilmisSiparis['satirlar'][number]) => Omit<ButceHedefi, 'kalem'> & { kalem: AlimKalemi | null };
async function hedefleriKur(db: Db) {
  const { birimler } = await ayarlariKur(db);
  const departman = birimDepartmanlari(birimler.map((b) => ({ ad: b.ad, departmanNo: b.departmanNo ?? null })), await departmanListesi(db));
  return { birimler, departman, hedef: hedefBul(departman, await s.kategoriKalemleriOku(db)) };
}
function hedefBul(departman: ReadonlyMap<string, number>, kategoriler: readonly { ad: string; kalem: AlimKalemi | null }[]): HedefBul {
  const kalem = new Map(kategoriler.map((k) => [k.ad, k.kalem]));
  return (r) => ({
    birimNo: r.talepBirimi === null ? null : departman.get(r.talepBirimi) ?? null,
    kalem: satirKalemi(r.yol, r.talepKategorisi === null ? null : kalem.get(r.talepKategorisi) ?? null),
  });
}

// Satırın masraflı tutarı; kalanı kapatılmış siparişte yalnız teslim alınanın. Siparişin para biriminde kuruş.
const satirDegeri = (r: DagitilmisSiparis['satirlar'][number], masraf: number, kapali: boolean, teslimVar: boolean): number =>
  kurus(kapali ? gerceklesenPay(Number(r.mal), masraf, Number(r.miktar) > 0 ? Number(r.teslim) / Number(r.miktar) : 0, teslimVar) : Number(r.mal) + masraf);

function siparisinBaglanani(v: s.VerilmisSiparis, p: DagitilmisSiparis | undefined, hedef: HedefBul, masraflar: ReadonlyMap<number, number>, faturalar: ReadonlyMap<number, SatirFaturasi>, bugun: string): BaglananSatiri[] {
  if (p === undefined) return [];
  const teslimVar = p.satirlar.some((r) => Number(r.teslim) > 0), kur = siparisKuru(v);
  return p.satirlar.flatMap((r): BaglananSatiri[] => {
    const miktar = Number(r.miktar), teslim = Number(r.teslim), masraf = masraflar.get(r.satirId)!;
    const f = faturalar.get(r.satirId), teslimBitti = v.kapali || teslim >= miktar;
    const { kurus: kalan, ...durum } = baglananTutar({
      deger: satirDegeri(r, masraf, v.kapali, teslimVar),
      faturalanan: f?.kurus ?? 0, teslimBitti, sonTeslim: v.sonTeslimler[r.satirId] ?? null, sonFatura: f?.son ?? null, bugun,
    });
    if (kalan === 0) return [];
    return [{ ...hedef(r), ...durum, siparisNo: v.no, firmaId: v.firmaId, termin: v.terminler[r.satirId] ?? null, teslimBitti, tl: kur === null ? null : Math.round(kalan * kur), yaklasik: f?.yaklasik ?? false }];
  });
}

// Talebin bütçeden aldığı tutar, satır satır: siparişi verilmişse siparişin, onaylanmışsa kararın değeri. İkisi aynı yol, masraf ve kalem
// hesabından geçer; sipariş açılınca kalan değişmez.
export interface TaahhutSatiri { talepId: string; birimNo: number | null; birimYazili: boolean; kalem: AlimKalemi | null; termin: string | null; teslimBitti: boolean; paraBirimi: string; deger: number; tl: number | null }
const taahhutSatirlari = (p: DagitilmisSiparis, hedef: HedefBul, kur: number | null, satir: (r: DagitilmisSiparis['satirlar'][number]) => { termin: string | null; kapali: boolean }): TaahhutSatiri[] => {
  const masraflar = new Map(satirMasraflari(p)), teslimVar = p.satirlar.some((r) => Number(r.teslim) > 0);
  return p.satirlar.map((r) => {
    const { termin, kapali } = satir(r), deger = satirDegeri(r, masraflar.get(r.satirId)!, kapali, teslimVar);
    return { talepId: p.talepId, ...hedef(r), birimYazili: r.talepBirimi !== null, termin, teslimBitti: kapali || Number(r.teslim) >= Number(r.miktar), paraBirimi: p.paraBirimi, deger, tl: kur === null ? null : Math.round(deger * kur) };
  });
};
export async function siparisTaahhudu(db: Db, talepId: string): Promise<TaahhutSatiri[]> {
  const verilmis = await s.verilmisSiparisler(db, talepId);
  if (verilmis.length === 0) return [];
  const siparisler = new Map((await dagitilmisSiparisler(db, { siparisler: verilmis })).map((p) => [siparisAnahtari(p), p])), { hedef } = await hedefleriKur(db);
  return verilmis.flatMap((v) => {
    const p = siparisler.get(siparisAnahtari(v));
    return p === undefined ? [] : taahhutSatirlari(p, hedef, siparisKuru(v), (r) => ({ termin: v.terminler[r.satirId] ?? null, kapali: v.kapali }));
  });
}
export async function onayliTaahhutler(db: Db, varsay: string | 'hepsi' | null, bugun: string): Promise<TaahhutSatiri[]> {
  const satirlar = await s.onayliTalepSatirlari(db, varsay, bugun);
  if (satirlar.length === 0) return [];
  const bilgi = new Map(satirlar.map((r) => [r.satirId, r])), { hedef } = await hedefleriKur(db);
  return (await yollariDagit(db, satirlar)).flatMap((p) => {
    const ilk = bilgi.get(p.satirlar[0]!.satirId)!;
    return taahhutSatirlari(p, hedef, siparisKuru({ paraBirimi: p.paraBirimi, kur: ilk.kur }), (r) => ({ termin: bilgi.get(r.satirId)!.termin, kapali: false }));
  });
}
