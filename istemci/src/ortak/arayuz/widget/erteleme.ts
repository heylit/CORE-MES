import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { Aciliyet } from '#paylasilan/sozlesme/pano.ts';
import type { IsSatiri } from '../../rota/ana-sayfa.ts';
import { abone, oku, tazeOku, yaz } from '../../veri/tercih-deposu.ts';
import { useBaskaPencere } from './baska-pencere.ts';

// "Sonra": iş kişinin bu cihazdaki kartından bir saat çekilir; kayıt değildir, işin kendisi ve öteki ekranlar değişmez.
export const ERTELEME_MS = 60 * 60_000;
// Penceredeki saat seyrek ilerler, bu kadar geride kalabilir.
const SAAT_PAYI_MS = 5 * 60_000;
// Küçük olan daha acildir.
export const DERECE: Readonly<Record<Aciliyet, number>> = { gecikmis: 0, bekliyor: 1, bugun: 2, hafta: 3 };

interface Erteleme { bitis: number; derece: number; adet: number }
export type Ertelemeler = Readonly<Record<string, Erteleme>>;

export const satirAnahtari = ({ kalem, kaynak }: IsSatiri): string => `${kaynak.anahtar}/${kalem.anahtar}`;
const olcusu = ({ kalem }: IsSatiri) => ({ derece: DERECE[kalem.aciliyet], adet: kalem.adet ?? 0 });

const sayiMi = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export function ertelemeleriCoz(ham: string | null): Ertelemeler {
  let d: unknown = null;
  try { d = ham === null ? null : JSON.parse(ham); } catch { /* bozuk kayıt: erteleme yok */ }
  if (typeof d !== 'object' || d === null) return {};
  return Object.fromEntries(Object.entries(d as Record<string, Partial<Erteleme> | null>).flatMap(([a, e]) =>
    (sayiMi(e?.bitis) && sayiMi(e.derece) && sayiMi(e.adet) ? [[a, { bitis: e.bitis, derece: e.derece, adet: e.adet }]] : [])));
}

// Ertelendikten sonra acilleşen ya da çoğalan iş süreyi beklemez. Bilgisayarın saati geri alınmışsa uzayan erteleme sayılmaz.
export function ertelemeyiUygula(satirlar: readonly IsSatiri[], ertelemeler: Ertelemeler, simdi: number): { gorunen: IsSatiri[]; ertelenen: number; donus: number | null } {
  const gorunen: IsSatiri[] = [];
  const donusler: number[] = [];
  for (const s of satirlar) {
    const e = ertelemeler[satirAnahtari(s)];
    const { derece, adet } = olcusu(s);
    if (e === undefined || e.bitis <= simdi || e.bitis - simdi > ERTELEME_MS + SAAT_PAYI_MS || derece < e.derece || adet > e.adet) gorunen.push(s);
    else donusler.push(e.bitis);
  }
  return { gorunen, ertelenen: donusler.length, donus: donusler.length === 0 ? null : Math.min(...donusler) };
}

export function useErtelemeler(kisiId: number) {
  const anahtar = `tmi-widget-ertele-${String(kisiId)}`;
  const ham = useSyncExternalStore(abone, () => oku(anahtar));
  const ertelemeler = useMemo(() => ertelemeleriCoz(ham), [ham]);
  useBaskaPencere(anahtar);
  const ertele = useCallback((satir: IsSatiri) => {
    const simdi = Date.now();
    const suren = Object.entries(ertelemeleriCoz(tazeOku(anahtar))).filter(([, e]) => e.bitis > simdi);
    yaz(anahtar, JSON.stringify({ ...Object.fromEntries(suren), [satirAnahtari(satir)]: { bitis: simdi + ERTELEME_MS, ...olcusu(satir) } }));
  }, [anahtar]);
  const hepsiniGetir = useCallback(() => { yaz(anahtar, null); }, [anahtar]);
  // Listeden düşen iş geri gelirse yenidir, eski ertelemesi sürmez. Yalnız okunabilen kaynaklarınkine bakılır.
  const dusenleriSil = useCallback((okunmus: readonly string[], duran: ReadonlySet<string>) => {
    const hepsi = Object.entries(ertelemeleriCoz(tazeOku(anahtar)));
    const kalan = hepsi.filter(([a]) => duran.has(a) || !okunmus.some((k) => a.startsWith(`${k}/`)));
    if (kalan.length < hepsi.length) yaz(anahtar, kalan.length === 0 ? null : JSON.stringify(Object.fromEntries(kalan)));
  }, [anahtar]);
  return { ertelemeler, ertele, hepsiniGetir, dusenleriSil };
}
