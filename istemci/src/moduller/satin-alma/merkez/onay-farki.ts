// Onaylayan farkı kafadan hesaplamasın: karşılaştırma tablosunda her teklifin, kararda seçilen teklife göre farkı hazır yazılır. Ok sayının
// yönünü, renk alıcı için iyi mi kötü mü olduğunu söyler; söz ikisini de taşır (renk tek başına anlam taşımaz). Puan kuralı calc.ts'tedir.
import type { PurchaseRequest } from "./tipler.ts";
import { teklifTermini, LATE_ZERO_DAYS, SPREAD_ZERO_DAYS, WARRANTY_CAP, awardOrders, type EvalRow, type Evaluation } from "./calc.ts";
import { CRIT, type CritKey } from "./constants.ts";
import { addDays, dayDiff, esc, fmtDate, isNum, money, nf0, nf1, parseNum, todayStr } from "./util.ts";
import { PRESETS } from "./views.ts";
import { simge } from "./onay-karsilastirma.ts";

/** Alıcı için iyi olan yön: fiyat ve süre azken, vade ve puan çokken iyidir. */
export type IyiYon = "az" | "cok";
export interface FarkOlcusu { yon: IyiYon; /** Ekranda yazılan ondalık: fark görünen sayılardan çıkar, onaylayan elle çıkarınca aynısını bulur. */ hane: number; cok: string; az: string; yaz: (mutlak: number) => string }

const yuvarla = (n: number, hane: number): number => Number(n.toFixed(hane));
export function farkRozeti(deger: number | null, taban: number | null, o: FarkOlcusu): string {
  if (!isNum(deger) || !isNum(taban)) return "";
  const d = yuvarla(yuvarla(deger, o.hane) - yuvarla(taban, o.hane), o.hane);
  if (d === 0) return '<span class="xs muted sa-oi-fark-ayni">aynı</span>';
  const iyi = (d < 0) === (o.yon === "az");
  return `<span class="flag ${iyi ? "good" : "bad"} sa-oi-fark">${simge(d > 0 ? "up" : "down")} ${o.yaz(Math.abs(d))} ${d > 0 ? o.cok : o.az}</span>`;
}
const gun = (n: number): string => `${nf0.format(n)} gün`;
export const VADE_FARKI: FarkOlcusu = { yon: "cok", hane: 0, cok: "uzun", az: "kısa", yaz: gun };
export const AVANS_FARKI: FarkOlcusu = { yon: "az", hane: 1, cok: "fazla avans", az: "az avans", yaz: (n) => `%${nf1.format(n)}` };
export const SURE_FARKI: FarkOlcusu = { yon: "az", hane: 0, cok: "geç", az: "erken", yaz: gun };
export const GARANTI_FARKI: FarkOlcusu = { yon: "cok", hane: 0, cok: "uzun", az: "kısa", yaz: (n) => `${nf0.format(n)} ay` };
export const PUAN_FARKI: FarkOlcusu = { yon: "cok", hane: 1, cok: "yüksek", az: "düşük", yaz: (n) => `${nf1.format(n)} puan` };
export const ORAN_FARKI: FarkOlcusu = { yon: "cok", hane: 0, cok: "yüksek", az: "düşük", yaz: (n) => `${nf0.format(n)} puan` };
/** Tutar farkı TL ve tabana göre yüzde olarak. */
export const tutarFarki = (taban: number | null, kurus = false): FarkOlcusu => ({
  yon: "az", hane: kurus ? 2 : 0, cok: "pahalı", az: "ucuz",
  yaz: (n) => `${money(n, "TRY", kurus ? 2 : 0)}${isNum(taban) && taban > 0 ? `<span class="sa-oi-yuzde"> (%${nf1.format((n / taban) * 100)})</span>` : ""}`,
});

/* ---------------- termin ---------------- */
/** Teklifin teslim günü: siparişe termin yazıldıysa o, yoksa sipariş gününden (verilmediyse bugünden) teslim süresi kadar sonrası. */
export function teslimGunu(r: PurchaseRequest, x: EvalRow): { gun: string; kesin: boolean } | null {
  const yazili = awardOrders(r).find((o) => o.qid === x.q.id)?.expectedDate;
  if (yazili) return { gun: yazili, kesin: true };
  const sure = teklifTermini(x.q);
  return sure === null ? null : { gun: addDays(r.award?.orderDate || todayStr(), sure), kesin: false };
}
/** İstenen termine göre gecikme günü (eksi: erken); biri bilinmiyorsa null. */
export function gecikme(r: PurchaseRequest, x: EvalRow): number | null {
  const t = teslimGunu(r, x);
  return t && r.needDate ? dayDiff(r.needDate, t.gun) : null;
}
export function istenenFarki(r: PurchaseRequest, x: EvalRow): string {
  const g = gecikme(r, x);
  if (g === null) return "";
  return g > 0 ? `<span class="flag bad">istenenden ${gun(g)} geç</span>` : `<span class="flag good">${g === 0 ? "istenen günde" : `istenenden ${gun(-g)} erken`}</span>`;
}
export const teslimHucresi = (r: PurchaseRequest, x: EvalRow): string => {
  const t = teslimGunu(r, x);
  return t ? `<span class="sa-oy-nowrap">${fmtDate(t.gun)}</span>` : "–";
};

/* ---------------- puan ---------------- */
/** Karar adımındaki "çok yakın" eşiğiyle aynı. */
const YAKIN_PUAN = 3;
export const puanEsit = (a: EvalRow, b: EvalRow): boolean => yuvarla(a.score, PUAN_FARKI.hane) === yuvarla(b.score, PUAN_FARKI.hane);
/** Tek tedarikçili kararda önerinin (en yüksek puanın) kararla ilişkisi, tek kısa cümle; bölünmüş kararda yok. */
export function oneriDurumu(r: PurchaseRequest, ev: Evaluation): { tur: "secildi" | "esit" | "secilmedi"; metin: string } | null {
  const ilk = ev.ranking[0];
  if (r.award?.mode !== "single" || !ilk) return null;
  const secilen = ev.ranking.find((x) => x.q.id === r.award?.quoteId);
  const p = (x: EvalRow): string => nf1.format(x.score);
  if (secilen === ilk) {
    const ikinci = ev.ranking[1];
    return ikinci && puanEsit(ilk, ikinci) && ikinci.c.covered === ilk.c.covered ? { tur: "esit", metin: `Puanlar eşit (${p(ilk)}); seçim satın almanın tercihi` } : { tur: "secildi", metin: "Önerilen teklif seçildi" };
  }
  if (!secilen || secilen.score > ilk.score) return { tur: "secilmedi", metin: "Önerilen teklif seçilmedi" };
  if (puanEsit(ilk, secilen)) return { tur: "esit", metin: `Puanlar eşit (${p(ilk)}); seçim satın almanın tercihi` };
  const fark = ilk.score - secilen.score;
  return { tur: "secilmedi", metin: `Önerilen teklif seçilmedi: puanı ${p(ilk)}, seçilenin ${p(secilen)}${fark < YAKIN_PUAN ? " (puanlar yakın)" : ""}` };
}

const agirlikToplami = (ev: Evaluation): number => CRIT.reduce((t, c) => t + (+ev.w[c.k] || 0), 0) || 1;
export const agirlikPayi = (ev: Evaluation, k: CritKey): number => ((+ev.w[k] || 0) / agirlikToplami(ev)) * 100;
export function agirlikAdi(ev: Evaluation): string {
  const h = Object.values(PRESETS).find((p) => CRIT.every((c) => Math.round(agirlikPayi(ev, c.k)) === p.w[c.k]));
  return h?.l ?? "Özel";
}
function olcutKurali(r: PurchaseRequest, ev: Evaluation, k: CritKey): string {
  if (k === "cost") return "en ucuz 100 alır";
  if (k === "lead") return r.needDate ? `yetişen 100, her geç gün −${nf1.format(100 / LATE_ZERO_DAYS)}` : `en kısa 100, her fazla gün −${nf1.format(100 / SPREAD_ZERO_DAYS)}`;
  if (k === "supplier") return "verilen puan, zamanında teslim, kalite";
  return ev.elig.some((x) => parseNum(x.q.warrantyMonths)) ? `en uzun 100, ${WARRANTY_CAP} ay üstü sayılmaz` : "garanti yazan yok, herkese 100";
}
/** Puanın açılımı: ölçüt satırlarındaki katkılar toplam puanı verir. Ağırlığı sıfır ölçüt yazılmaz. */
export function puanSatirlari(r: PurchaseRequest, ev: Evaluation): { ad: string; hucre: (x: EvalRow) => string }[] {
  return CRIT.filter((c) => agirlikPayi(ev, c.k) > 0).map((c) => ({
    ad: `${esc(c.l)} <span class="sa-oy-nowrap">%${nf0.format(agirlikPayi(ev, c.k))}</span><div class="xs muted">${olcutKurali(r, ev, c.k)}</div>`,
    hucre: (x) => {
      const s = x.s[c.k];
      // Teklifte verisi olmayan ölçüt varsa ağırlık dağılır; hücre o teklifte gerçekten kullanılan payı yazar ki çarpım tutsun.
      const bilinen = CRIT.reduce((t, k) => t + (x.s[k.k] === null ? 0 : agirlikPayi(ev, k.k)), 0) || 1;
      return s === null ? '<span class="muted">veri yok</span>' : `${nf1.format(x.parts[c.k])}<div class="xs muted"><span class="sa-oy-nowrap">${nf1.format(s)} × %${nf1.format((agirlikPayi(ev, c.k) / bilinen) * 100)}</span></div>`;
    },
  }));
}
/** Dar ekranda satır adının altına sığmayan kurallar tablonun altında tek cümlede. */
export const puanKuraliNotu = (r: PurchaseRequest, ev: Evaluation): string => CRIT.filter((c) => agirlikPayi(ev, c.k) > 0).map((c) => `${esc(c.l)}: ${olcutKurali(r, ev, c.k)}`).join("; ");
/** Verisi olmayan ölçütün ağırlığı ötekilere dağılır; yalnız böyle bir teklif varsa yazılır. */
export const veriEksik = (ev: Evaluation): boolean => ev.elig.some((x) => CRIT.some((c) => agirlikPayi(ev, c.k) > 0 && x.s[c.k] === null));
