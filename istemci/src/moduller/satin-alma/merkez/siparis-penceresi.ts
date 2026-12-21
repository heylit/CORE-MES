// 4467: "Siparişi ver" talebin sayfasına gitmez; satın alma sipariş formu bulunulan sayfanın üstünde pencere olarak açılır.
// Hangi talebin penceresinin açık olduğu merkezin durumudur: her ekran (Siparişler, Teklifler, teklif toplama) aynı pencereyi açar.
import { render } from "./views.ts";
import { approvalState } from "./calc.ts";
import type { PurchaseRequest } from "./tipler.ts";
import { S } from "./store.ts";
import { kayitsizsaDurdur } from "./kayitsiz-firma-kopru.ts";

export const SIPARIS_PENCERESI: { talepId: string | null; duzenle: { talepId: string; teklifId: string } | null } = { talepId: null, duzenle: null };

export function siparisVerAc(talepId: string): void {
  // 4661 a madde 7: kart öncesi onaylanmış kararda kayıtsız firma sipariş verilirken bağlanır; onay düşmez, bağlanınca pencere açılır.
  const r = S.requests[talepId];
  if (r && siparisVerilecekMi(r) && kayitsizsaDurdur(r, kararTeklifleri(r), { etiket: "Siparişi ver", yap: () => { siparisVerAc(talepId); } })) return;
  SIPARIS_PENCERESI.talepId = talepId; render();
}
const kararTeklifleri = (r: PurchaseRequest): string[] =>
  !r.award ? [] : r.award.mode === "split" ? [...new Set(Object.values(r.award.splits ?? {}))] : r.award.quoteId ? [r.award.quoteId] : [];
export function siparisVerKapat(): void { SIPARIS_PENCERESI.talepId = null; render(); }
/** 4467 (kullanıcı 07:06): siparişin içindeki "Siparişi düzenle" de aynı düzende, sayfanın üstünde penceredir. */
export function siparisDuzenleAc(talepId: string, teklifId: string): void { SIPARIS_PENCERESI.duzenle = { talepId, teklifId }; render(); }
export function siparisDuzenleKapat(): void { SIPARIS_PENCERESI.duzenle = null; render(); }
/** Onaylanmış, siparişi verilmemiş ve onayda bekleyen sipariş önerisi olmayan karar: pencere yalnız bunda açılır. */
export const siparisVerilecekMi = (r: PurchaseRequest): boolean =>
  r.status === "approval" && approvalState(r).state === "approved" && !(r.siparisOnerisi && r.siparisOnerisi.tur !== "siparis-degistir");
