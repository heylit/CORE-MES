import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { type CanliPay, canliPaylar } from '../plan/disari.ts';
import { lotunDurani } from '../stok/disari.ts';
import { type AdiminLotlari, kontrolLotlari, kontrolLotuAnahtari, type KontrolLotuHali, type KontrolLotuKaydi, kontrolLotuKapisi, kontrolLotuNumarasiMi, lottaSayilmamis, lotunEksikParcasi } from '../uretim-emirleri/disari.ts';
import { isEmriPaketKimligi, type LotOlayi, paketParcasi, parcaPaketKimligi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// Lotun sayımı ve kararı kendi paketinin defterindedir; üretim emirleri buradan okur (kablolama).
export async function kontrolLotuKayitlari(db: Db, lotlar: readonly { isEmriId: number; no: number }[]): Promise<Map<string, KontrolLotuKaydi>> {
  const kayitlar = await sorgular.lotPaketiKayitlari(db, lotlar.map((l) => parcaPaketKimligi(l.isEmriId, l.no)));
  return new Map(lotlar.flatMap((l) => {
    const k = kayitlar.get(parcaPaketKimligi(l.isEmriId, l.no));
    return k === undefined ? [] : [[kontrolLotuAnahtari(l.isEmriId, l.no), k] as const];
  }));
}

export const paketinLotu = (kimlik: unknown): { isEmriId: number; no: number } | null => {
  const p = paketParcasi(kimlik);
  return p !== null && kontrolLotuNumarasiMi(p.no) ? { isEmriId: p.isEmriId, no: p.no } : null;
};

// Lotlara bölünmüş operasyonun bütün paketi ve kapanmış lotun paketi terminalde yoktur; bağlantısı kesik terminalin onlara yazdığı reddedilir.
export async function lotPaketiKapisi(db: Db, paketId: unknown): Promise<void> {
  const p = paketParcasi(paketId);
  if (p !== null && (p.no === null || kontrolLotuNumarasiMi(p.no))) await kontrolLotuKapisi(db, p.isEmriId, p.no);
}

// Lotun ayrı hazırlığı yoktur: kendi paketi kaydedilmemişse operasyonun gönderilmiş paketidir, hedefi lotun adedidir.
export async function lotBelgesi(db: Db, kimlik: string): Promise<{ surum: number; govde: unknown } | null> {
  const kayitli = await sorgular.belge(db, 'pkgs', kimlik), lot = paketinLotu(kimlik);
  if (kayitli !== null || lot === null) return kayitli;
  const butun = await sorgular.belge(db, 'pkgs', isEmriPaketKimligi(lot.isEmriId));
  const adet = (await kontrolLotlari(db, [lot.isEmriId])).get(lot.isEmriId)?.lotlar.find((l) => l.no === lot.no)?.adet;
  if (butun === null || adet === undefined || (butun.govde as { status?: unknown }).status !== 'published') return null;
  return { surum: butun.surum, govde: { ...butun.govde as object, id: kimlik, target: adet } };
}

// Adımın bitişi ve duruşu için öteki lotların son hâli. Emir sayfasından kabul edilip sayılmış lotun terminalde bitirmesi beklenmez.
export async function otekiLotlar(db: Db, isEmriId: number, no: number): Promise<LotOlayi[]> {
  const lotlar = ((await kontrolLotlari(db, [isEmriId])).get(isEmriId) as AdiminLotlari | undefined)?.lotlar.filter((l) => l.no !== no) ?? [];
  const olaylar = new Map((await sorgular.payKayitlari(db, lotlar.map((l) => parcaPaketKimligi(isEmriId, l.no)))).map((k) => [paketParcasi(k.paketId)?.no, k]));
  return lotlar.map((l) => {
    const olay = olaylar.get(l.no), kalan = l.adet - l.ayrilan;
    return { durum: olay?.durum ?? null, kisiId: olay?.kisiId ?? null, bitti: olay?.durum === 'done' || kalan <= 0 || (l.kararli && l.saglam + l.hurda >= kalan) };
  });
}
export const lotOlayi = async (db: Db, isEmriId: number, no: number): Promise<string | null> =>
  (await sorgular.payKayitlari(db, [parcaPaketKimligi(isEmriId, no)]))[0]?.durum ?? null;

// İstasyonda duran parçanın hangi lottan olduğu stokta yazmaz. Lotun parçası gelmeden karar verilirse ret, öteki lotun kabul edilmiş ama
// sayılmamış parçasını kızartırdı; kabul de henüz gelmemiş parçayı serbest sayardı. sorulan: lot numarası ve verilmiş kararlarının numaraları.
// Karar görmemiş lotların duranı ortaktır ve bir kez okunur; reddedilen lot kendi kırmızısını da sayar.
export async function lotlarinGelmeyeni(
  db: Db, lotlar: readonly KontrolLotuHali[], sorulan: ReadonlyMap<number, readonly string[]>, g: { uretimEmriId: number; isEmriId: number; istasyonId: number },
): Promise<Map<number, number>> {
  const hesaplar = lotlar.filter((l) => sorulan.has(l.no) && lottaSayilmamis(l) > 0).map((l) => ({
    no: l.no, redler: sorulan.get(l.no)!, buLotSayilmamis: lottaSayilmamis(l),
    otekiKabulSayilmamis: lotlar.filter((o) => o.no !== l.no && o.kabul).reduce((t, o) => t + lottaSayilmamis(o), 0),
  }));
  const gereken = (h: (typeof hesaplar)[number]): number => h.otekiKabulSayilmamis + h.buLotSayilmamis;
  const kararsizlar = hesaplar.filter((h) => h.redler.length === 0);
  const ortak = kararsizlar.length === 0 ? null : await lotunDurani(db, { ...g, gereken: Math.max(...kararsizlar.map(gereken)), lotun: 0, redler: [] });
  const sonuc = new Map<number, number>();
  for (const h of hesaplar) {
    const duran = h.redler.length === 0 ? ortak : await lotunDurani(db, { ...g, gereken: gereken(h), lotun: h.buLotSayilmamis, redler: h.redler });
    sonuc.set(h.no, Math.min(h.buLotSayilmamis, lotunEksikParcasi({ duran, ...h })));
  }
  return sonuc;
}

// Operasyonun bitişi geri alınınca terminalde açılacak lotlar: adedi eksik bitenler, hepsi tamamsa en son bitirilen.
export async function yenidenAcilacakLotlar(db: Db, isEmriId: number, bitenler: readonly string[]): Promise<string[]> {
  if (bitenler.length === 0) return [];
  const eksikler = new Set(((await kontrolLotlari(db, [isEmriId])).get(isEmriId)?.lotlar ?? []).filter((l) => lottaSayilmamis(l) > 0).map((l) => l.no));
  const eksik = bitenler.filter((k) => eksikler.has(paketinLotu(k)!.no));
  if (eksik.length > 0) return eksik;
  return [await sorgular.sonBitirilenPaket(db, bitenler) ?? bitenler.at(-1)!];
}

export async function lotYoksaReddet(db: Db, isEmriId: number, ileti: string): Promise<void> {
  if (!(await kontrolLotlari(db, [isEmriId])).has(isEmriId)) throw cakisma(ileti);
}

// Terminalde ayrı kartı olan parçalar: planda bölünmüş işin payları ya da operasyonun kontrol lotları. Lotun makinesi ve kişisi yoktur.
export type TerminalParcasi = CanliPay & { lot: { sira: number; toplam: number } | null };
export async function adiminParcalari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, TerminalParcasi[]>> {
  const paylar = await canliPaylar(db, isEmriIdleri), lotlar = await kontrolLotlari(db, isEmriIdleri);
  return new Map<number, TerminalParcasi[]>([
    ...[...paylar].map(([id, l]) => [id, l.map((p) => ({ ...p, lot: null }))] as const),
    ...[...lotlar].map(([id, a]) => [id, a.lotlar.map((l) => ({ no: l.no, adet: l.adet, makineId: null, kisiId: null, lot: { sira: l.sira, toplam: l.toplam } }))] as const),
  ]);
}
