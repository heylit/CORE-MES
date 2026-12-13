import type { BelgeTuru } from "#paylasilan/sozlesme/belge-eposta-sabitleri.ts";

// 4425 E6: merkezin (metin çizimli) teklif toplama ekranı belge e-postası penceresini (React) bu köprüyle açar. Köprü yalnız
// satın almayı yazana ve belge e-postası açıkken kurulur; kurulmamışken düğme çizilmez.
export interface BelgeEpostasiAcilisi { tur: BelgeTuru; talepId: string; firmaId: number; firma: string }
let acici: ((a: BelgeEpostasiAcilisi) => void) | null = null;
export const belgeEpostasiKur = (f: ((a: BelgeEpostasiAcilisi) => void) | null): void => { acici = f; };
export const belgeEpostasiVar = (): boolean => acici !== null;
export const belgeEpostasiAc = (a: BelgeEpostasiAcilisi): void => { acici?.(a); };
