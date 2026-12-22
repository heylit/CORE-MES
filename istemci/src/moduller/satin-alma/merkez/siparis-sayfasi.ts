/* 4453 (kullanıcı 13.12 17:37 ve 18:09): Siparişler listesinden açılan siparişin kendi sayfası, talep sayfası (talep/TalepSayfasi.tsx)
   düzeninde: başlık ve durum, iki sütun bilgi, aşama şeridi ve sekmeler başlıktadır (ekran/SiparisSayfasi.tsx); bu dosya seçili sekmenin
   gövdesini çizer. Kurallar, uçlar ve yetki aynıdır; parçalar views.ts'te üretilir. Mal kabul ve irsaliye Stok'ta, fatura Finans'ta,
   kalite (GKK) Kalite'de girilir; burada yalnız okunur ve bağlantı verilir. */
import { esc } from "./util.ts";

export type SiparisSekmesi = "kalemler" | "fason" | "malkabul" | "kalite" | "fatura" | "hareketler";
export const SIPARIS_SEKMELERI: readonly SiparisSekmesi[] = ["kalemler", "fason", "malkabul", "kalite", "fatura", "hareketler"];
export const siparisSekmesi = (k: string): SiparisSekmesi => (SIPARIS_SEKMELERI as readonly string[]).includes(k) ? k as SiparisSekmesi : "kalemler";

export interface SiparisBolumu {
  anahtar: SiparisSekmesi;
  baslik: string;
  /** Sekmenin sayacı; sayılacak şey yoksa ya da veri henüz gelmediyse null. */
  sayi: number | null;
  icerik: string;
}

/** anahtar: `${talepId}:${teklifId}`. ust: değişiklik önerisi ve (açıksa) düzenleme paneli. */
export function siparisSayfasiHTML(anahtar: string, ust: string, bolumler: SiparisBolumu[], secili: SiparisSekmesi): string {
  const b = bolumler.find((x) => x.anahtar === secili) ?? bolumler[0]!;
  return `<div class="stack sa-sp-sayfa sa-adim-govde" data-sec="order" data-sp-sayfa="${esc(anahtar)}">${ust}
    <section class="panel sa-sp-bolum" data-sp-bolum="${b.anahtar}" aria-label="${esc(b.baslik)}"><div class="panel-b stack">${b.icerik}</div></section></div>`;
}

export interface Hareket { zaman: string; baslik: string; ayrinti: string }
/** Siparişin olayları tarih sırasıyla (en yeni üstte): sipariş verildi, değişiklikler, mal kabuller, faturalar. */
export function hareketlerHTML(liste: Hareket[]): string {
  if (!liste.length) return '<p class="small muted">Henüz hareket yok.</p>';
  const sirali = [...liste].sort((x, y) => y.zaman.localeCompare(x.zaman));
  return `<ol class="sa-sp-hareketler" data-sp-hareketler>${sirali.map((h) => `<li><span class="num small muted sa-sp-h-tarih">${esc(h.zaman.slice(0, 10).split("-").reverse().join("."))}</span> <span class="sa-sp-h-metin"><b>${esc(h.baslik)}</b>${h.ayrinti ? ` <span class="small muted">${esc(h.ayrinti)}</span>` : ""}</span></li>`).join("")}</ol>`;
}
