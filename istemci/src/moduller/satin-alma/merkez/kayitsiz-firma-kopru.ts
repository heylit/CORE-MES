// 4661 a: kayıtlı olmayan firmaya sipariş verilmez. Merkezin (metin çizimli) karar çubuğu ve React ekranları "Onaya gönder" ya da
// "Siparişi ver" öncesi seçili kayıtsız teklifi bulur, firmaya bağlama penceresini (React) bu köprüyle açar. Köprü merkez bağlıyken kuruludur.
import type { PurchaseRequest } from "./tipler.ts";

/** devam: hepsi bağlanınca pencerenin birincil düğmesi (Onaya gönder, Siparişi ver); yoksa pencere yalnız bağlar. */
export interface KayitsizFirmaAcilisi { talepId: string; teklifIdler: readonly string[]; devam?: { etiket: string; yap: () => void } }
let acici: ((a: KayitsizFirmaAcilisi) => void) | null = null;
export const kayitsizFirmaKur = (f: ((a: KayitsizFirmaAcilisi) => void) | null): void => { acici = f; };
export const kayitsizFirmaAc = (a: KayitsizFirmaAcilisi): void => { acici?.(a); };

/** Kararın seçtiği (ya da verilecek siparişin) kayıtlı olmayan teklifleri; teklif sırasıyla. */
export function kayitsizSecilenler(r: Pick<PurchaseRequest, "quotes">, teklifIdler: readonly string[]): string[] {
  const secili = new Set(teklifIdler);
  return (r.quotes ?? []).filter((q) => secili.has(q.id) && !q.supplierId).map((q) => q.id);
}
/** Kayıtsız seçili teklif varsa pencereyi açar ve true döner (gönderim durur). Köprü kurulu değilse yalnız true döner; sunucu da reddeder. */
export function kayitsizsaDurdur(r: Pick<PurchaseRequest, "id" | "quotes">, teklifIdler: readonly string[], devam?: KayitsizFirmaAcilisi["devam"]): boolean {
  const k = kayitsizSecilenler(r, teklifIdler);
  if (k.length === 0) return false;
  kayitsizFirmaAc({ talepId: r.id, teklifIdler: k, ...(devam ? { devam } : {}) });
  return true;
}
