import type { SatinAlmaEpostaTuru } from "#paylasilan/sozlesme/belge-eposta-sabitleri.ts";

// 4425 E6: merkezin (metin çizimli) teklif toplama ekranı belge e-postası penceresini (React) bu köprüyle açar. Köprü yalnız
// satın almayı yazana ve belge e-postası açıkken kurulur; kurulmamışken düğme çizilmez.
export interface BelgeEpostasiAcilisi { tur: SatinAlmaEpostaTuru; talepId: string; firmaId: number; firma: string }
let acici: ((a: BelgeEpostasiAcilisi) => void) | null = null;
export const belgeEpostasiKur = (f: ((a: BelgeEpostasiAcilisi) => void) | null): void => { acici = f; };
export const belgeEpostasiVar = (): boolean => acici !== null;
export const belgeEpostasiAc = (a: BelgeEpostasiAcilisi): void => { acici?.(a); };

// 4441: merkezin ekranları (talep sayfası dahil) Teklif Talep Formu ve Sipariş Emri penceresini de bu köprüyle açar. Merkez bağlıyken
// hep kuruludur; Sipariş Emri fiyat görmeyende açılmaz, teklif formu şablon gelmeyende (yalnız yazana gelir) açılmaz.
export type BelgePenceresiAcilisi = BelgeEpostasiAcilisi;
let pencereAcici: ((a: BelgePenceresiAcilisi) => void) | null = null;
export const belgePenceresiKur = (f: ((a: BelgePenceresiAcilisi) => void) | null): void => { pencereAcici = f; };
export const belgePenceresiVar = (): boolean => pencereAcici !== null;
export const belgePenceresiAc = (a: BelgePenceresiAcilisi): void => { pencereAcici?.(a); };
