import type { OnayButcesiCevabi } from "#paylasilan/sozlesme/satin-alma.ts";
import type { PurchaseRequest } from "./tipler.ts";
import { esc, money } from "./util.ts";

// 4947 (Soru 2 a): bekleyen alımın onaylı yıl bütçesindeki yeri. Hesap sunucudadır; ekran yalnız yazar ve aşımı onaylayamayana Onayla'yı
// kapatır. Karar anında sunucu yeniden hesaplar.
export type ButceSatiri = OnayButcesiCevabi["talepler"][number]["satirlar"][number];
/** Okunamadıysa ya da kişi fiyat görmüyorsa null: Onayla açık kalır, sunucu karar verir. */
export const ONAY_BUTCESI: { veri: OnayButcesiCevabi | null } = { veri: null };

export const ASIM_METNI = "Bütçe aşımı: Genel Müdür onaylar.";
export const asiyorMu = (s: Pick<ButceSatiri, "durum">): boolean => s.durum === "asiyor" || s.durum === "hesaplanamadi";
export const butceSatirlari = (veri: OnayButcesiCevabi | null, talepId: string): readonly ButceSatiri[] => veri?.talepler.find((t) => t.talepId === talepId)?.satirlar ?? [];
/** Bekleyen karar ya da sipariş önerisi bütçeyi aşıyor mu. */
export const butceAsimi = (r: Pick<PurchaseRequest, "id" | "siparisOnerisi">): boolean =>
  r.siparisOnerisi ? !!r.siparisOnerisi.butceAsimi : butceSatirlari(ONAY_BUTCESI.veri, r.id).some(asiyorMu);
/** Aşımı bu kişi onaylayamıyorsa nedeni; onaylayabiliyorsa ya da aşım yoksa null. */
export const butceEngeli = (r: Pick<PurchaseRequest, "id" | "siparisOnerisi">): string | null =>
  ONAY_BUTCESI.veri !== null && !ONAY_BUTCESI.veri.asimiOnaylar && butceAsimi(r) ? ASIM_METNI : null;

const tl = (x: string): string => money(Number(x), "TRY", 2);
export const satirAdi = (s: ButceSatiri): string => `${s.birim}, ${s.kalem} (${String(s.yil)})`;
/** Para yazımı ekranınkine uyar: onay ayrıntısı "₺", onay penceresi "TL". */
export function satirMetni(s: ButceSatiri, para: (x: string) => string = tl): string {
  const alim = s.buAlim === null ? "bu alım hesaplanamadı (kur yok)" : `bu alım ${para(s.buAlim)}`;
  const butce = s.butce === null || s.kalan === null ? "Bütçe girilmemiş" : `Bütçe ${para(s.butce)}, kalan ${para(s.kalan)}`;
  return `${butce}, ${alim}`;
}
export function satirNotlari(s: ButceSatiri): string[] {
  return [
    ...(s.birimYazili ? [] : ["Talebin birimi seçilmemiş; seçilirse o birimin bütçesine bakılır."]),
    ...(s.kursuz > 0 ? [`${String(s.kursuz)} alımın kuru bilinmiyor, kalana girmedi.`] : []),
  ];
}
export const SATIR_ROZETI: Record<ButceSatiri["durum"], { ad: string; sinif: string }> = {
  sigiyor: { ad: "Bütçeye sığıyor", sinif: "good" }, asiyor: { ad: "Bütçe aşımı", sinif: "bad" },
  butcesiz: { ad: "Bütçe yok", sinif: "warn" }, hesaplanamadi: { ad: "Hesaplanamadı", sinif: "bad" },
};
/** Onay ayrıntısının "Bütçe" hücresi. */
export const butceHucresi = (satirlar: readonly ButceSatiri[]): string => satirlar.map((s) => `<div data-butce-satiri><b>${esc(satirAdi(s))}</b> <span class="flag ${SATIR_ROZETI[s.durum].sinif}">${SATIR_ROZETI[s.durum].ad}</span><div class="xs muted">${esc(satirMetni(s))}</div>${satirNotlari(s).map((n) => `<div class="xs muted">${esc(n)}</div>`).join("")}</div>`).join("");
