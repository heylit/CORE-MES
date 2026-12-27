/**
 * 4418: Eski form düzenindeki formların ortak parçaları (Teklif Talep Formu ve Satınalma Sipariş Emri). Düzen ve alanlar eski formdaki
 * formla aynı; kod ve CSS alınmadı. Kurum adı, logo, doküman no, revizyon ve gizlilik ayardan gelir; boş ayar boş hücre basar, uydurulmaz.
 * Bütün metin esc'den geçer (yazdırma penceresine betik girmez).
 */
import { kalemSartnameAyrintilari } from "#paylasilan/satin-alma-belgeleri.ts";
import { esc } from "./util.ts";

/** Üst bant ve alt bilgi alanları; boş metin boş hücredir. */
export interface BelgeBandi { dokNo: string; revTarihi: string; revNo: string; gizlilik: string; uyari: string }
export const BOS_BANT: BelgeBandi = { dokNo: "", revTarihi: "", revNo: "", gizlilik: "", uyari: "" };

/** Üst bant: gizlilik ve logo | başlık | doküman no, revizyon tarihi ve no, sayfa. Sayfa sayısı tarayıcı basarken belli olur; yazılmaz. */
export function ustBant(baslik: string, a: BelgeBandi, logo: string | null): string {
  const satir = (et: string, deger: string) => `<td class="ekf-et">${esc(et)}</td><td class="ekf-dg">${esc(deger)}</td>`;
  return `<table class="ekf-bant"><colgroup><col class="ekf-c1"><col class="ekf-c2"><col class="ekf-c3"><col class="ekf-c4"><col class="ekf-c5"></colgroup>
    <tr><td class="ekf-giz1">Gizlilik Derecesi</td><td class="ekf-giz2">${a.gizlilik ? `: ${esc(a.gizlilik)}` : ""}</td><td class="ekf-baslik" rowspan="4">${esc(baslik)}</td>${satir("Dok. No", a.dokNo)}</tr>
    <tr><td class="ekf-logo" colspan="2" rowspan="3">${logo ? `<img src="${esc(logo)}" alt="">` : ""}</td>${satir("Revizyon Tarihi", a.revTarihi)}</tr>
    <tr>${satir("Revizyon No", a.revNo)}</tr><tr>${satir("Sayfa", "")}</tr></table>`;
}
/** Künye satırı: etiket ve değer çiftleri tek çizgide. */
export const kunye = (l: readonly (readonly [string, string])[]): string =>
  `<table class="ekf-kunye"><tr>${l.map(([k, v]) => `<th>${esc(k)}</th><td>${esc(v)}</td>`).join("")}</tr></table>`;
/** Başlıklı kutu; içerik çağıranın kaçışlı HTML'idir. */
export const kutu = (baslik: string, icerik: string, sinif = ""): string => `<div class="ekf-kutu${sinif ? ` ${sinif}` : ""}"><h3>${esc(baslik)}</h3>${icerik}</div>`;
/** Etiket-değer tablosu (Ödeme ve fiyat, Teslimat). */
export const bilgi = (l: readonly (readonly [string, string])[]): string =>
  `<table class="ekf-bilgi">${l.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>`;
/** Kalın ilk satır, altında düz satırlar; boş satır basılmaz. */
export const satirlar = (ilk: string, alt: readonly string[]): string =>
  `<div class="ekf-b">${esc(ilk)}</div>${alt.filter((x) => x.trim() !== "").map((x) => `<div>${esc(x)}</div>`).join("")}`;
/** 5314: fason kalemlerin şartname ayrıntısı, kalem tablosunun altında; metin sunucu PDF'iyle ortaktır. Şartname yoksa boş metin. */
export const sartnameAyrintilari = (kalemler: Parameters<typeof kalemSartnameAyrintilari>[0]): string =>
  kalemSartnameAyrintilari(kalemler).map((s) => `<div class="ekf-giris"><div class="ekf-b">${esc(s.baslik)}</div>${s.satirlar.map((x) => `<div>${esc(x)}</div>`).join("")}</div>`).join("");
/** Alt bilgi: gizlilik ve kurumun uyarı metni. */
export const altBilgi = (a: BelgeBandi): string =>
  a.gizlilik || a.uyari ? `<div class="ekf-alt"><div class="ekf-ho">${esc(a.gizlilik)}</div><div class="ekf-uy">${esc(a.uyari)}</div></div>` : "";

const nf2 = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Belgedeki tutar yazımı: iki ondalık, binlik noktalı (1.800,00). */
export const tutarMetni = (n: number): string => nf2.format(n);
/** Kuruşa yuvarlama (eski form hesabı: tutar ve KDV kalem başına yuvarlanır). */
export const yuvarla2 = (n: number): number => Math.round((n + (n >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100;
/** Para birimi belgede ISO kodudur; TRY "TL" yazılır. */
export const paraAdi = (c: string): string => (c === "TRY" ? "TL" : c);
