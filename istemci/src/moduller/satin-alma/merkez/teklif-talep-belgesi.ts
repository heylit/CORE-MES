/**
 * 4418 D5b: teklif toplama sayfasında ve Teklifler listesinde açılan Teklif Talep Formu. Şablon ve antet merkezin açılış verisindedir
 * (yalnız satın almada yazana gelir); şablon yoksa belge yoktur. Son teklif tarihi o tedarikçiye giden isteğin son günüdür.
 */
import type { PurchaseRequest } from "./tipler.ts";
import { S, settings } from "./store.ts";
import { istekFormuHTML } from "./istek-formu.ts";
import { todayStr } from "./util.ts";

/** Formu basılabilen tedarikçiler: teklif istenen firmalar, istek sırasıyla, tekrarsız. */
export const formFirmalari = (r: PurchaseRequest): string[] => [...new Set((r.rfqs ?? []).map((x) => x.supplierId))];

export function teklifTalepBelgesi(r: PurchaseRequest, firmaId: string, logo: string | null): string | null {
  const f = S.istekFormu;
  if (!f) return null;
  const istek = (r.rfqs ?? []).find((x) => x.supplierId === firmaId);
  return istekFormuHTML(r, S.suppliers[firmaId], istek?.dueDate ?? "", f.icerik, f.kurum, settings().company, todayStr(), logo);
}
