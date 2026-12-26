import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bolunmeAileleri, emirDurumlari, emirlerinKatildigi, emrinBirlesmisKollari, emriStoktanOnceKilitle, ustKayitPartileri } from '../../uretim-emirleri/disari.ts';
import { binde, kolEksisiUstten } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam } from '../sorgular.ts';
import { kaliteLotuEngeli } from '../uretim-lotu-kurallar.ts';

// 4753: emre katılmış kolun parçası ve numaralı lotu (rework'ten dönen -W) katıldığı emrindir. Kayıtlarda emir kolda kalır (parti ve lot
// değişmez), rezerve ise katıldığı emre geçmiştir; gösterim, teslim ve rezerve denetimi aynı emri kullansın diye okurken çevrilir.
export async function katildigiEmir(db: Db, uretimEmriId: number): Promise<number>;
export async function katildigiEmir(db: Db, uretimEmriId: number | null): Promise<number | null>;
export async function katildigiEmir(db: Db, uretimEmriId: number | null): Promise<number | null> {
  return uretimEmriId === null ? null : (await emirlerinKatildigi(db, [uretimEmriId])).get(uretimEmriId)?.emirId ?? uretimEmriId;
}
export async function emirleriyle<T extends { uretimEmriId: number | null }>(db: Db, satirlar: readonly T[]): Promise<T[]> {
  const emirler = satirlar.flatMap((x) => (x.uretimEmriId === null ? [] : [x.uretimEmriId]));
  const katildigi = emirler.length === 0 ? null : await emirlerinKatildigi(db, emirler);
  if (katildigi === null || katildigi.size === 0) return [...satirlar];
  return satirlar.map((x) => { const k = x.uretimEmriId === null ? undefined : katildigi.get(x.uretimEmriId); return k === undefined ? x : { ...x, uretimEmriId: k.emirId }; });
}
// 4980: emirlerin bölünme ailesi. ustleri: kolun parçasının geldiği emirler, en yakınından en üste; hatalı ayrılan kolda ayrıldığı emirden (hatalisi)
// başlar. ayrilma: kolun açıldığı an.
export interface EmirAilesi {
  uyeler: number[]; ustleri: (emir: number) => number[]; ayrildigiIstasyon: (emir: number) => number | null; hatalisi: (emir: number) => number | null; ayrilma: (emir: number) => string | null;
}
export async function emirAilesi(db: Db, emirler: readonly number[]): Promise<EmirAilesi> {
  const uyeler = new Map((await bolunmeAileleri(db, emirler, true)).map((x) => [x.id, x]));
  const kaynagi = (e: number): number | null => { const x = uyeler.get(e); return x === undefined ? null : x.ayrildigiEmirId ?? x.ustId; };
  return {
    uyeler: [...uyeler.keys()],
    ustleri: (emir) => { const l: number[] = []; for (let u = kaynagi(emir); u !== null && u !== emir && !l.includes(u); u = kaynagi(u)) l.push(u); return l; },
    hatalisi: (emir) => uyeler.get(emir)?.ayrildigiEmirId ?? null,
    ayrildigiIstasyon: (emir) => uyeler.get(emir)?.ayrildigiIstasyonId ?? null,
    ayrilma: (emir) => uyeler.get(emir)?.acilma ?? null,
  };
}
// 4980: tek satırdaki emir netleri, kolun geldiği emrin adıyla duran parçadan harcadığı ondan düşülmüş; eksi kalan gelmez. Eksi yoksa aile okunmaz.
export async function paylaraBol(db: Db, netler: readonly { uretimEmriId: number; net: string }[]): Promise<Map<number, bigint>> {
  return (await satirlariPaylaraBol(db, [netler]))[0]!;
}
export async function satirlariPaylaraBol(db: Db, satirlar: readonly (readonly { uretimEmriId: number; net: string }[])[]): Promise<Map<number, bigint>[]> {
  const eksili = satirlar.flatMap((l) => l.filter((n) => binde(n.net) < 0n).map((n) => n.uretimEmriId));
  const ustleri: EmirAilesi['ustleri'] = eksili.length === 0 ? () => [] : (await emirAilesi(db, [...new Set(eksili)])).ustleri;
  return satirlar.map((l) => new Map([...kolEksisiUstten(new Map(l.map((n) => [n.uretimEmriId, binde(n.net)])), ustleri)].filter(([, x]) => x > 0n)));
}
// Numarasız kart birleşmede katıldığı emrin kartına yönlenir; yalnız numaralı lot kendi numarasıyla sürer.
export async function lotlariEmriyle<T extends { uretimEmriId: number; uretimLotNo: string | null }>(db: Db, lotlar: readonly T[]): Promise<T[]> {
  const katildigi = await emirlerinKatildigi(db, lotlar.filter((l) => l.uretimLotNo !== null).map((l) => l.uretimEmriId));
  return lotlar.map((l) => { const k = l.uretimLotNo === null ? undefined : katildigi.get(l.uretimEmriId); return k === undefined ? l : { ...l, uretimEmriId: k.emirId }; });
}
export const lotuEmriyle = async <T extends { uretimEmriId: number; uretimLotNo: string | null }>(db: Db, lot: T): Promise<T> => (await lotlariEmriyle(db, [lot]))[0]!;
// Lotun hareketi süren emre, bölünen lot kendi emrine yazılır; ikisi de lot satırından önce kilitlenir (4742 sırası), önce üst sonra kol. Kol o sırada
// katılıyorsa kilit beklenirken katıldığı emir değişir; bu yüzden yeniden okunur.
export async function lotunEmriniKilitle(db: Db, lot: { uretimEmriId: number; uretimLotNo: string | null } | null): Promise<void> {
  if (lot === null) return;
  const surenEmir = async () => (await lotuEmriyle(db, lot)).uretimEmriId;
  const ilk = await surenEmir();
  for (const id of new Set([ilk, lot.uretimEmriId])) await emriStoktanOnceKilitle(db, id);
  const son = await surenEmir();
  if (son !== ilk) await emriStoktanOnceKilitle(db, son);
}
// Emre katılmış kolların emirde kullanılabilen lotları; emir numarası katıldığı emrindir.
export async function kollarinLotlari(db: Db, uretimEmriId: number): Promise<(RefakatPartisiHam & { kolEmriId: number })[]> {
  const kollar = await emrinBirlesmisKollari(db, uretimEmriId);
  if (kollar.length === 0) return [];
  return (await sorgular.emirlerinRefakatPartileri(db, kollar))
    .filter((l) => l.uretimLotNo !== null && l.durum === 'acik' && l.birlestigiRefakatPartisiId === null && kaliteLotuEngeli(l.uretimLotNo, l.kaliteKarari) === null)
    .map((l) => ({ ...l, uretimEmriId, kolEmriId: l.uretimEmriId }));
}
// 5219: bitmiş (ya da kapanmış) iş parçasını artık istemez. Partilere dağıtılmış işin parçasını partileri ister: `isteyen` dışında açık
// partisi kalmadıysa artanı isteyen yoktur.
export async function istemeyenUstler(db: Db, ustler: readonly number[], isteyen: readonly number[]): Promise<number[]> {
  if (ustler.length === 0) return [];
  const [partileri, durumlar] = [await ustKayitPartileri(db, ustler), await emirDurumlari(db, ustler)];
  return ustler.filter((u) => partileri.get(u)?.every((p) => isteyen.includes(p)) ?? !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(u) ?? ''));
}
