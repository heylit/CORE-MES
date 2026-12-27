// 5270: onaylı kararda ve siparişte kararın teklifi, iptalde bütün teklifler talep kaydıyla değişmez. Kural sunucunundur
// (onayli-teklif-kurallar.ts, iletiler de onunkidir); burada açık kalmış giriş nedenini söyler ve kaydetmeyi kapatır.
import { approvalState } from "./calc.ts";
import type { PurchaseRequest } from "./tipler.ts";

export const TEKLIF_KILIDI = {
  onayli: "Onaylanmış kararın kalemi, tedarikçisi, fiyatı, miktarı ve ödeme koşulu değişmez; değiştirmek için Düzenle ile değerlendirmeye alın, sonra yeniden onaya gönderin.",
  sipariste: 'Siparişi verilmiş talebin kalemi, tedarikçisi, fiyatı, miktarı ve ödeme koşulu talep kaydıyla değişmez; "Siparişi düzenle" ya da "Düzenlemeye aç" ile değiştirin.',
  iptal: "İptal edilmiş talebin kalemi, teklifi ve kararı değişmez; önce iptali geri alın.",
} as const;

export const kararTeklifleri = (r: Pick<PurchaseRequest, "award">): string[] =>
  !r.award ? [] : r.award.mode === "split" ? [...new Set(Object.values(r.award.splits ?? {}))] : r.award.quoteId ? [r.award.quoteId] : [];

/** Teklif kilitliyse nedeni, değilse null. Henüz kaydedilmemiş teklif (null) yalnız iptalde kilitlidir. */
export function teklifKilidi(r: PurchaseRequest, teklifId: string | null): string | null {
  if (r.status === "cancelled") return TEKLIF_KILIDI.iptal;
  if (teklifId === null || !kararTeklifleri(r).includes(teklifId)) return null;
  if (r.status === "ordered" || r.status === "received") return TEKLIF_KILIDI.sipariste;
  return r.status === "approval" && approvalState(r).state === "approved" ? TEKLIF_KILIDI.onayli : null;
}
