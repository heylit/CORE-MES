/**
 * 4441 madde 2: penceredeki "Yazdır / PDF" e-postaya eklenen PDF'in kendisidir. Belgeyi sunucu üretir (`sunucu/moduller/satin-alma/
 * belge-pdf.ts`, referans form düzeni); fiyat kuralı, cari kodu ve teklifi isteyenin adresi oradadır. İstemci yalnız tür, talep ve
 * firmayı verir. Sunucunun üretemediği hâlde (sipariş henüz verilmemiş, yazma yetkisi yok) pencere ekrandaki kâğıdı tarayıcıyla basar.
 */
import { satinAlmaBelgeDosyaAdi } from "#paylasilan/satin-alma-belgeleri.ts";
import type { SATIN_ALMA_BELGE_TURLERI, TeklifFormuTaslagi } from "#paylasilan/sozlesme/satin-alma-belgesi.ts";
import { api } from "../../../ortak/veri/api.ts";
import { ikiliOku } from "../../../ortak/veri/dosya-aktarimi.ts";
import { yeniIstekKimligi } from "../../../ortak/veri/istek-kimligi.ts";

export type SatinAlmaBelgeTuru = (typeof SATIN_ALMA_BELGE_TURLERI)[number];

/** Pencerede gösterilen kâğıt ve varsa sunucudan alınacak PDF'i. */
export interface HazirBelge {
  html: string;
  pdf: BelgePdfKaynagi | null;
  /** 4441 madde 6-7: Teklif Talep Formu'nda "Düzenle" panelinin talebi (kalem bilgisi kaydedilir); yoksa pencerede Düzenle yok. */
  formTalepId?: string;
  /** 4441 madde 5: üst bantta boş kalan ayarlar (ad olarak; "Logo" dahil). Pencere basılmayan bir notla söyler, değer uydurulmaz. */
  bosAyarlar?: string[];
  /** 4551: formun yan paneli kilitli (talep onayda, siparişte ya da iptal); verilmezse talep merkezdeki durumdan. */
  kilitli?: boolean;
}

const BANT_ALANLARI = [["dokNo", "Dok. No"], ["revTarihi", "Revizyon Tarihi"], ["revNo", "Revizyon No"], ["gizlilik", "Gizlilik Derecesi"]] as const;
/** 4441 madde 5: formun ayarında boş bant hücreleri ve yüklenmemiş logo. */
export function bosBantAyarlari(a: Record<(typeof BANT_ALANLARI)[number][0], string>, logo: string | null): string[] {
  return [...BANT_ALANLARI.filter(([k]) => a[k].trim() === "").map(([, ad]) => ad), ...(logo ? [] : ["Logo"])];
}
export interface BelgePdfKaynagi {
  tur: SatinAlmaBelgeTuru;
  talepId: string;
  /** null: firmasız genel Teklif Talep Formu (4532); yalnız teklif formunda. */
  firmaId: number | null;
  /** Belgenin numarası (teklif formunda RFQ no, yoksa talep no; Sipariş Emri'nde sipariş no). */
  no: string;
  /** Sipariş Emri'nde arkasına Formlar'daki şartname eklensin mi (sipariş başına seçim); verilmezse sunucu ekler (yüklüyse). */
  sartname?: boolean;
  /** 4551: Teklif Talep Formu'nun yandaki panelde yazılan metinleri; kâğıt ve PDF bunlarla basılır. */
  taslak?: TeklifFormuTaslagi;
}

const sorgu = (k: BelgePdfKaynagi, ek: string[] = []): string => {
  const taslak = k.taslak && Object.keys(k.taslak).length > 0 ? [`taslak=${encodeURIComponent(JSON.stringify(k.taslak))}`] : [];
  const p = [...(k.firmaId === null ? [] : [`firmaId=${String(k.firmaId)}`]), ...ek, ...taslak];
  return p.length ? `?${p.join("&")}` : "";
};
export const belgePdfYolu = (k: BelgePdfKaynagi): string =>
  `/satin-alma-talepleri/${encodeURIComponent(k.talepId)}/belgeler/${k.tur}/pdf${sorgu(k, k.sartname === false ? ["sartname=hayir"] : [])}`;
/** 4441 D8: pencerenin kâğıdı (PDF'in modeli); pencere bunu PDF'in çiziciyle SVG olarak çizer. */
export const belgeKagidiYolu = (k: BelgePdfKaynagi): string =>
  `/satin-alma-talepleri/${encodeURIComponent(k.talepId)}/belgeler/${k.tur}/kagit${sorgu(k)}`;
/** Sunucunun verdiği adla aynı kural (4441 madde 9). */
export const belgePdfDosyaAdi = (k: BelgePdfKaynagi): string => satinAlmaBelgeDosyaAdi(k.tur, k.no, k.firmaId === null);

/** 4517 a: indirilen PDF talebin Ortak Dosyalar "Satın alma" klasörüne de yazılır. Okuma ucu yazamadığı için ayrı komuttur; indirmeyi
 *  bekletmez ve hatası indirmeyi bozmaz (sunucu yazamadığını "Açılamayan klasörler"e düşer). */
export const belgeOrtakDosyaYolu = (k: BelgePdfKaynagi): string =>
  `/satin-alma-talepleri/${encodeURIComponent(k.talepId)}/belgeler/${k.tur}/ortak-dosyaya-kaydet`;
export function belgeyiOrtakDosyayaKaydet(k: BelgePdfKaynagi): void {
  const govde = {
    firmaId: k.firmaId, ...(k.sartname === undefined ? {} : { sartname: k.sartname }),
    ...(k.taslak && Object.keys(k.taslak).length > 0 ? { taslak: k.taslak } : {}),
  };
  void api.post(belgeOrtakDosyaYolu(k), govde, { istekKimligi: yeniIstekKimligi() }).catch(() => undefined);
}

export async function belgePdfAl(k: BelgePdfKaynagi): Promise<{ veri: Uint8Array; dosyaAdi: string }> {
  return { veri: await ikiliOku(belgePdfYolu(k)), dosyaAdi: belgePdfDosyaAdi(k) };
}
