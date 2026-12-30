import { COMMITTED, stLabel } from "./constants.ts";
import type { PurchaseRequest } from "./tipler.ts";
import { TALEP_KAPANIS_ADLARI } from "#paylasilan/siparis-kapanisi.ts";

const uyeDurumu = (x: NonNullable<PurchaseRequest["guncellemeGrubu"]>[number]): string => (x.kapanis ? TALEP_KAPANIS_ADLARI[x.kapanis] : stLabel(x.status)).toLocaleLowerCase("tr-TR");

// 2876 (2871-1 b): güncelleme grubunun öteki talepleri, Taleplerim'deki satırla aynı dille ("ilk talep", durum küçük harfle).
export function grupMetni(r: PurchaseRequest): string {
  const grup = r.guncellemeGrubu ?? [];
  const otekiler = grup.filter((x) => x.id !== r.id);
  if (!otekiler.length) return "";
  const kok = grup.find((x) => x.kok)?.id === r.id;
  return `${kok ? "Güncellemeleri" : "Güncelleme grubu"}: ${otekiler.map((x) => `${x.no}${x.kok ? " (ilk talep)" : ""} ${uyeDurumu(x)}`).join(", ")}`;
}

// 2876 (Maliyet N1): gruptaki öteki talep siparişte ya da teslim alınmışsa bu talebin iptali geri alınırsa ikinci alım olabilir (sunucu kuralı ikinciAlimRiski ile aynı).
export function ikinciAlimRiski(r: PurchaseRequest): NonNullable<PurchaseRequest["guncellemeGrubu"]> {
  return (r.guncellemeGrubu ?? []).filter((x) => x.id !== r.id && x.kapanis !== "gelmeden" && COMMITTED.includes(x.status));
}

export function ikinciAlimUyarisi(r: PurchaseRequest): string {
  const uyeler = ikinciAlimRiski(r);
  return uyeler.length ? `Güncelleme grubunda ${uyeler.map((x) => `${x.no} (${uyeDurumu(x)})`).join(", ")}; iptal geri alınırsa aynı ihtiyaç için ikinci alım olabilir.` : "";
}
