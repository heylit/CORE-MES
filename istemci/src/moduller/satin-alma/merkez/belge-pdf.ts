/**
 * 4441 madde 2: penceredeki "Yazdır / PDF" e-postaya eklenen PDF'in kendisidir. Belgeyi sunucu üretir (`sunucu/moduller/satin-alma/
 * belge-pdf.ts`, referans form düzeni); fiyat kuralı, cari kodu ve teklifi isteyenin adresi oradadır. İstemci yalnız tür, talep ve
 * firmayı verir. Sunucunun üretemediği hâlde (sipariş henüz verilmemiş, yazma yetkisi yok) pencere ekrandaki kâğıdı tarayıcıyla basar.
 */
import type { SATIN_ALMA_BELGE_TURLERI } from "#paylasilan/sozlesme/satin-alma-belgesi.ts";
import { ikiliOku } from "../../../ortak/veri/dosya-aktarimi.ts";

export type SatinAlmaBelgeTuru = (typeof SATIN_ALMA_BELGE_TURLERI)[number];

/** Pencerede gösterilen kâğıt ve varsa sunucudan alınacak PDF'i. */
export interface HazirBelge {
  html: string;
  pdf: BelgePdfKaynagi | null;
}
export interface BelgePdfKaynagi {
  tur: SatinAlmaBelgeTuru;
  talepId: string;
  firmaId: number;
  /** Belgenin numarası (teklif formunda RFQ no, yoksa talep no; Sipariş Emri'nde sipariş no). */
  no: string;
}

const BELGE_ADI: Record<SatinAlmaBelgeTuru, string> = { "teklif-talebi": "Teklif Talep Formu", "siparis-emri": "Satınalma Sipariş Emri" };

export const belgePdfYolu = (k: BelgePdfKaynagi): string =>
  `/satin-alma-talepleri/${encodeURIComponent(k.talepId)}/belgeler/${k.tur}/pdf?firmaId=${String(k.firmaId)}`;
/** Sunucunun verdiği adla aynı kural (`paylasilan/pdf/belge-pdf.ts` pdfDosyaAdi); o dosya pdf-lib'i ithal ettiği için buraya alınmadı. */
export const belgePdfDosyaAdi = (k: BelgePdfKaynagi): string =>
  `${`${BELGE_ADI[k.tur]} ${k.no}`.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 150)}.pdf`;

export async function belgePdfAl(k: BelgePdfKaynagi): Promise<{ veri: Uint8Array; dosyaAdi: string }> {
  return { veri: await ikiliOku(belgePdfYolu(k)), dosyaAdi: belgePdfDosyaAdi(k) };
}
