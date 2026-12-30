import type { PurchaseRequest } from "./tipler.ts";
import { awardOrders, siparisAcikMi, siparisEtiketi, supName, type OrderInfo } from "./calc.ts";
import { esc, nfx } from "./util.ts";

/* 5692: "Kalanı kapat" penceresi. Kapatma geri alınamaz; kişi neyin kapanacağını, hangi işin malsız kalacağını basmadan önce görür. */
export interface KapananKalem {
  itemId: string; kod: string; ad: string; miktar: number; gelen: number; kapanacak: number; birim: string;
  emir: { no: string; hal: "acik" | "bitti" | "iptal" } | null;
}
export function kapananKalemler(r: PurchaseRequest, qid: string): KapananKalem[] {
  return (r.award?.lines ?? []).filter((l) => l.quoteId === qid).flatMap((l): KapananKalem[] => {
    const miktar = l.qty ?? 0, gelen = Math.max(0, l.received ?? 0), kapanacak = Number((miktar - gelen).toFixed(4));
    if (kapanacak <= 0) return [];
    const it = r.items.find((x) => x.id === l.itemId), emir = r.kalemEmirleri?.find((x) => x.kalemId === l.itemId);
    return [{ itemId: l.itemId, kod: l.ikame?.kod ?? l.malzeme?.kod ?? it?.malzeme?.kod ?? "", ad: it?.name ?? "Kalem", miktar, gelen, kapanacak, birim: l.unit ?? it?.unit ?? "",
      emir: emir ? { no: emir.emirNo, hal: emir.hal } : null }];
  });
}
const kapatilmaz = (r: PurchaseRequest, o: OrderInfo): string | null => {
  const no = siparisEtiketi(o) || "Sipariş";
  if (o.logo?.iptalDurumu) return `${no} iptal edilmiş; kapatılacak kalan yok.`;
  if (o.kapanis || o.logo?.kapatmaDurumu) return `${no} zaten kapatılmış.`;
  if (!siparisAcikMi(o) || kapananKalemler(r, o.qid).length === 0) return `${no} siparişinin bütün malı gelmiş; kapatılacak kalan yok.`;
  if (o.logo?.logodanAlindi) return `${no} Logo'dan alındı; kalanı Logo'da kapatılır.`;
  return o.logo?.kayitNo ? null : `${no} Logo'ya gönderilmemiş; yalnız Logo'daki siparişin kalanı kapatılır.`;
};
export const kapatilabilirSiparisler = (r: PurchaseRequest): OrderInfo[] => awardOrders(r).filter((o) => kapatilmaz(r, o) === null);
/** İstenen sipariş kapatılamıyorsa öteki siparişe geçilmez, nedeni söylenir: yanlış sipariş kapatılmasın. */
export function kapatilacakSiparis(r: PurchaseRequest, qid: string | undefined): { qid: string } | { neden: string } {
  const istenen = qid === undefined ? undefined : awardOrders(r).find((o) => o.qid === qid);
  if (istenen) { const neden = kapatilmaz(r, istenen); return neden === null ? { qid: istenen.qid } : { neden }; }
  const ilk = kapatilabilirSiparisler(r)[0];
  return ilk ? { qid: ilk.qid } : { neden: "Kapatılacak, Logo'ya gönderilmiş açık sipariş yok." };
}
/** Açık emre bağlı kalemler emir başına toplanır; farklı birimler ayrı yazılır. */
export function yenidenAlinacaklar(kalemler: readonly KapananKalem[]): string[] {
  const emirler = new Map<string, Map<string, number>>();
  for (const k of kalemler) {
    if (k.emir?.hal !== "acik") continue;
    const m = emirler.get(k.emir.no) ?? new Map<string, number>();
    m.set(k.birim, (m.get(k.birim) ?? 0) + k.kapanacak);
    emirler.set(k.emir.no, m);
  }
  return [...emirler].map(([no, m]) => `${no} için ${[...m].map(([birim, n]) => `${nfx.format(n)} ${birim}`.trim()).join(" ve ")} gelmeyecek; yeniden alınması gerekir.`);
}
export const kapatmaBasligi = (o: OrderInfo): string => `${siparisEtiketi(o) || "Siparişin"} kalanını kapat`;
export function kapatmaOzetiHTML(r: PurchaseRequest, o: OrderInfo): string {
  const kalemler = kapananKalemler(r, o.qid), uyarilar = yenidenAlinacaklar(kalemler);
  const tamGelen = (r.award?.lines ?? []).filter((l) => l.quoteId === o.qid).length - kalemler.length;
  const m = (n: number, birim: string) => `${nfx.format(n)} ${esc(birim)}`.trim();
  return `<p><b>${esc(supName(o.q))}</b></p>
    <div class="tw"><table class="rt" data-sa-kapanacaklar><thead><tr><th>Stok kodu</th><th>Kalem</th><th class="r">Sipariş</th><th class="r">Gelen</th><th class="r">Kapanacak</th><th>Üretim emri</th></tr></thead><tbody>${kalemler.map((k) => `<tr>
      <td class="num">${esc(k.kod) || "–"}</td><td class="lead">${esc(k.ad)}</td><td class="num r">${m(k.miktar, k.birim)}</td><td class="num r">${m(k.gelen, k.birim)}</td><td class="num r"><b>${m(k.kapanacak, k.birim)}</b></td>
      <td>${k.emir === null ? "–" : `<span class="num">${esc(k.emir.no)}</span>${k.emir.hal === "iptal" ? ' <span class="flag mute">emri iptal edildi</span>' : ""}`}</td></tr>`).join("")}</tbody></table></div>
    ${tamGelen > 0 ? `<p class="small muted">Tamamı gelen ${tamGelen} kalem değişmez.</p>` : ""}
    ${uyarilar.length ? `<ul class="sa-kapat-uyari" role="note">${uyarilar.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`;
}
