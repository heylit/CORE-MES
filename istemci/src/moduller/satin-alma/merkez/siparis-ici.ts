/* 4438: verilmiş siparişin içi (kullanıcı 13:20 "b": adımsız, sade tek sayfa). Kurallar, uçlar ve yetki aynıdır; yalnız yerleşim
   değişir. Parçalar (alanlar, kalemler, takip, geçmiş) views.ts'te üretilir ve buraya hazır gelir; bu dosya yalnız dizer.
   Önce okunur özet; düzenleme alanları "Siparişi düzenle" ile açılır, "Vazgeç" kapatır. */
import type { PurchaseRequest } from "./tipler.ts";
import { siparisListesi, type SiparisSatiri } from "./calc.ts";
import { belgeEpostasiVar, belgePenceresiVar } from "./belge-epostasi-kopru.ts";
import { esc, fiyatKilitli, fmtDate, money, todayStr } from "./util.ts";

export interface SiparisIciParcalari {
  /** Bekleyen değişiklik önerisi (varsa en üstte). */
  oneri: string;
  /** Düzenlenebilir alanlar: dış sipariş no, sipariş tarihi, beklenen teslim, sipariş metni. */
  alanlar: string;
  teslimYontemi: string;
  /** Teslim yeri, tedarikçiye not, iç not ve satır termini (yalnız okunur). */
  notlar: string;
  kalemler: string;
  /** Ana düğme (Sipariş bilgisini güncelle); boşsa düzenleme yok. */
  guncelle: string;
  /** "Diğer işlemler" listesi. */
  diger: string;
  /** Değişiklik geçmişi (katsız içerik; boşsa geçmiş yok). */
  gecmis: string;
  takip: string;
  /** Siparişin Logo rozeti (sipariş anahtarıyla). */
  logo: (anahtar: string) => string;
}

const TESLIM_YONTEMI: Record<string, string> = { firma_getirir: "Tedarikçi getirir", biz_alacagiz: "Biz alacağız" };
const durumRozeti = (s: SiparisSatiri): string => (s.teslim ? '<span class="flag good">Geldi</span>' : s.teslimVar ? '<span class="flag info">Kısmi geldi</span>' : '<span class="flag mute">Bekleniyor</span>');
const terminNotu = (s: SiparisSatiri): string => (s.gecikme !== null ? `<span class="flag bad">${s.gecikme} gün gecikti</span>` : !s.teslim && s.buHafta ? '<span class="flag warn">Bu hafta</span>' : "");

/** Siparişin okunur özeti: her bilgi kendi kutusunda, ad üstte değer altta. */
function ozetHTML(r: PurchaseRequest, s: SiparisSatiri, p: SiparisIciParcalari, tamam: boolean): string {
  const kutu = (ad: string, deger: string, alt = "") => `<div><dt class="k">${ad}</dt><dd class="v">${deger || "–"}</dd>${alt ? `<dd class="d">${alt}</dd>` : ""}</div>`;
  return `<dl class="sa-si-ozet" aria-label="Siparişin özeti">
    ${kutu("Sipariş no", `<span class="num">${esc(s.orderNo || "–")}</span>`, s.poNo ? `Dış no ${esc(s.poNo)}` : tamam ? "Dış no girilmedi" : "")}
    ${kutu("Tedarikçi", `<b>${esc(s.tedarikci)}</b>`)}
    ${kutu("Durum", durumRozeti(s), terminNotu(s))}
    ${kutu("Beklenen teslim", fmtDate(s.termin), tamam && s.siparisTarihi ? `sipariş ${fmtDate(s.siparisTarihi)}` : "")}
    ${fiyatKilitli() ? "" : kutu("Tutar", `<span class="num">${money(s.tutar, "TRY", 0)}</span>`, "KDV hariç")}
    ${kutu("Logo", p.logo(s.anahtar).trim() || "–")}
    ${tamam ? kutu("Teslim", TESLIM_YONTEMI[r.teslimYontemi ?? ""] ?? "Belirtilmedi") : ""}
  </dl>`;
}

// 4441: Sipariş Emri (PDF) ve e-postası siparişin kendi satırında; pencereler 4441'in köprüsüyle açılır. Sipariş Emri fiyatlıdır,
// fiyat görmeyende çizilmez; e-posta yalnız yazana kuruludur.
function belgeDugmeleri(s: SiparisSatiri): string {
  const firma = Number(s.supplierId);
  if (!Number.isInteger(firma) || firma <= 0 || fiyatKilitli()) return "";
  const pdf = belgePenceresiVar() ? `<button type="button" class="btn" data-act="si-belge" data-anahtar="${esc(s.anahtar)}">Sipariş emri (PDF)</button>` : "";
  const posta = belgeEpostasiVar() ? `<button type="button" class="btn" data-act="si-eposta" data-anahtar="${esc(s.anahtar)}">E-posta ile gönder</button>` : "";
  return pdf || posta ? `<div class="row sa-si-belge" aria-label="${esc(s.tedarikci)} sipariş belgesi">${pdf}${posta}</div>` : "";
}

function duzenleHTML(p: SiparisIciParcalari): string {
  if (!p.guncelle) return "";
  return `<details class="sa-si-duzenle"><summary class="btn primary">Siparişi düzenle</summary>
      <div class="stack sa-si-duzenle-ic">${p.alanlar}${p.teslimYontemi}<div class="row">${p.guncelle}<button type="button" class="btn ghost" data-act="si-vazgec">Vazgeç</button></div></div>
    </details>`;
}

export function siparisIciHTML(r: PurchaseRequest, p: SiparisIciParcalari): string {
  const sl = siparisListesi(todayStr()).filter((s) => s.talepId === r.id);
  const tek = sl.length === 1;
  return `<div class="stack sa-si-kok">${p.oneri}<section class="panel sa-si"><div class="panel-b stack">
      ${sl.map((s) => `${ozetHTML(r, s, p, tek)}${belgeDugmeleri(s)}`).join("")}
      ${p.notlar}
      <div class="row sa-sp-eylem sa-si-c-eylem">${duzenleHTML(p)}${p.diger}</div>
    </div></section>
    <section class="panel"><div class="panel-h"><h2>Kalemler</h2></div><div class="panel-b">${p.kalemler || '<p class="small muted">Kalem yok.</p>'}</div></section>
    <section class="panel" data-sa-takip-paneli><div class="panel-h"><h2>Sipariş takibi</h2><span class="sub">mal kabul, fatura ve ödeme planı</span></div><div class="panel-b">${p.takip}</div></section>
    ${p.gecmis ? `<details class="adv" data-sa-sd-gecmis-kati><summary>Değişiklik geçmişi</summary>${p.gecmis}</details>` : ""}</div>`;
}
