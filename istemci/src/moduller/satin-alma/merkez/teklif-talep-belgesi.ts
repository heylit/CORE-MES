/**
 * 4418 D5b: teklif toplama sayfasında ve Teklifler listesinde açılan Teklif Talep Formu. Şablon ve antet merkezin açılış verisindedir
 * (yalnız satın almada yazana gelir); şablon yoksa belge yoktur. Son teklif tarihi o tedarikçiye giden isteğin son günüdür.
 */
import type { PurchaseRequest } from "./tipler.ts";
import { S, settings } from "./store.ts";
import { istekFormuHTML, teklifTalebiAyari } from "./istek-formu.ts";
import { todayStr } from "./util.ts";
import { bosBantAyarlari, type HazirBelge } from "./belge-pdf.ts";

/** Formu basılabilen tedarikçiler: teklif istenen firmalar, istek sırasıyla, tekrarsız. */
export const formFirmalari = (r: PurchaseRequest): string[] => [...new Set((r.rfqs ?? []).map((x) => x.supplierId))];

/** 4441: kâğıt ve "Yazdır / PDF" için sunucu PDF'i (e-postaya eklenenle aynı). Şablon yalnız yazana geldiği için PDF de yalnız ona. */
export function teklifTalepBelgesi(r: PurchaseRequest, firmaId: string, logo: string | null): HazirBelge | null {
  const f = S.istekFormu;
  if (!f) return null;
  const istek = (r.rfqs ?? []).find((x) => x.supplierId === firmaId);
  // 4441 a madde 4: "Teklifi isteyen" formu hazırlayan kişidir (sunucu PDF'i de belgeyi alan kişiyi basar).
  const isteyen = S.me ? { ad: S.me.name, eposta: S.me.email } : null;
  // 4508: kâğıt sunucu PDF'iyle aynı kalemleri taşır: seçimli istekte yalnız o firmadan istenenler.
  const istenen = istek?.items ? new Set(istek.items) : null;
  const kalemli = istenen ? { ...r, items: (r.items ?? []).filter((it) => istenen.has(it.id)) } : r;
  const html = istekFormuHTML(kalemli, S.suppliers[firmaId], istek?.dueDate ?? "", f.icerik, f.kurum, settings().company, todayStr(), logo, undefined, isteyen);
  const id = Number(firmaId);
  return { html, pdf: istek && Number.isInteger(id) && id > 0 ? { tur: "teklif-talebi", talepId: r.id, firmaId: id, no: r.rfqNo || r.no } : null, formTalepId: r.id, bosAyarlar: bosBantAyarlari(teklifTalebiAyari(f.icerik), logo) };
}
