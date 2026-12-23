import type { UretimGirisiEmri, UretimGirisiKontrolGirdisi, UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { HUCRE_TURLERI, type HucreTuru } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';

// 4770 D2: hücrelere yazılan, henüz kaydedilmemiş doğru toplamlar. Operasyonun adını da taşır: satır başka süzgeçte ya da sayfadayken de
// kontrol penceresinde yazılır. eski, ekranda görülen sayıdır; ilk, yazmaya başlarken görülen (arada değiştiyse kişi farkı görsün).
export interface TaslakToplam { ilk: number | null; eski: number | null; yeni: number }
export interface TaslakAdimi { emirId: number; emirNo: string; parca: string | null; isEmriId: number; opNo: number; ad: string; fason: boolean; smartes: boolean; giden?: TaslakToplam; saglam?: TaslakToplam; hurda?: TaslakToplam }
export type Taslak = Readonly<Record<number, TaslakAdimi>>;

const bosMu = (a: TaslakAdimi): boolean => HUCRE_TURLERI.every((t) => a[t] === undefined);

export const farki = (t: TaslakToplam): number => t.yeni - (t.eski ?? 0);

// yeni null ya da görülen sayının aynısıysa hücre eski hâline döner. Hiç sayılmamış hücreye 0 yazmak değişiklik değildir.
export function taslagaYaz(t: Taslak, emir: Pick<UretimGirisiEmri, 'emirId' | 'emirNo' | 'parca'>, op: UretimGirisiOperasyonu, tur: HucreTuru, yeni: number | null): Taslak {
  const { [op.isEmriId]: once, ...kalan } = t;
  const { [tur]: hucre, ...a }: TaslakAdimi = once ?? { emirId: emir.emirId, emirNo: emir.emirNo, parca: emir.parca, isEmriId: op.isEmriId, opNo: op.opNo, ad: op.ad, fason: op.fason, smartes: op.smartes };
  const adim: TaslakAdimi = yeni === null || yeni === (op[tur] ?? 0) ? a : { ...a, [tur]: { ilk: hucre === undefined ? op[tur] : hucre.ilk, eski: op[tur], yeni } };
  return bosMu(adim) ? kalan : { ...kalan, [op.isEmriId]: adim };
}

// Sunucudan gelen yeni sayılar taslağın altındaki sayıyı değiştirir, yazılan toplam durur; sayı artık yazılanla aynıysa değişiklik kalmaz.
export function taslagiTazele(t: Taslak, emirler: readonly UretimGirisiEmri[]): Taslak {
  let sonuc = t;
  for (const e of emirler) {
    for (const op of e.operasyonlar) {
      const a = sonuc[op.isEmriId];
      if (a === undefined) continue;
      for (const tur of HUCRE_TURLERI) {
        const h = a[tur];
        if (h !== undefined && h.eski !== op[tur]) sonuc = taslagaYaz(sonuc, e, op, tur, h.yeni);
      }
    }
  }
  return sonuc;
}
export function taslaktanCikar(t: Taslak, isEmriId: number, tur: HucreTuru): Taslak {
  const { [isEmriId]: a, ...kalan } = t;
  if (a === undefined) return t;
  const { [tur]: _, ...adim } = a;
  const oteki: TaslakAdimi = adim;
  return bosMu(oteki) ? kalan : { ...kalan, [isEmriId]: oteki };
}

export interface Degisiklik { adim: TaslakAdimi; tur: HucreTuru; toplam: TaslakToplam }
// Emir ve operasyon sırasıyla.
export const degisiklikler = (t: Taslak): Degisiklik[] => Object.values(t).sort((a, b) => a.emirId - b.emirId || a.opNo - b.opNo)
  .flatMap((adim) => HUCRE_TURLERI.flatMap((tur) => { const toplam = adim[tur]; return toplam === undefined ? [] : [{ adim, tur, toplam }]; }));

export const taslakGovdesi = (t: Taslak): UretimGirisiKontrolGirdisi['operasyonlar'] => Object.values(t).sort((a, b) => a.isEmriId - b.isEmriId).map((a) => ({
  isEmriId: a.isEmriId, ...Object.fromEntries(HUCRE_TURLERI.flatMap((t) => { const h = a[t]; return h === undefined ? [] : [[t, { eski: h.eski, yeni: h.yeni }]]; })),
}));
