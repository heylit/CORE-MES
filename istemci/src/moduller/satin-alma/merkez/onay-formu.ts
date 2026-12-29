/**
 * 4454 D3: Satınalma Onay Formu, Sipariş Emri ile aynı form düzeninde (üst bant, künye, başlıklı kutular, imza kutuları, alt bilgi).
 * İçerik 3590'daki formundur: yalnız bu karara giren kalemler, tedarikçi başına gruplu ve ara toplamlı (nakliye grubun içinde);
 * değerlendirilen teklifler ve ödeme tek tabloda; gerekçe ağırlık adıyla; açıklamalar tek dipnotta. Bant onay formu ayarından
 * (doküman no ve revizyon onay formunun, gizlilik ve alt bilgi uyarısı Sipariş Emri'nin); boş değer boş hücredir, uydurulmaz.
 */
import type { OnayFormuBandi } from "#paylasilan/sozlesme/satin-alma.ts";
import type { PurchaseRequest } from "./tipler.ts";
import { OPEN, PRIO } from "./constants.ts";
import { nameOf } from "./store.ts";
import { teklifTermini, approvalState, awardOrders, awardTotals, evaluate, kurKilitli, payText, requiredApprover, siparisKalemFiyati, supName } from "./calc.ts";
import { odemeHucreleri } from "./docs.ts";
import { PRESETS } from "./views.ts";
import { altBilgi, bilgi, kunye, kutu, satirlar, tutarMetni, ustBant } from "./belge-parcalari.ts";
import { esc, fmtTs, money, nf0, numIn } from "./util.ts";
import "./onay-formu.css";

export const ONAY_FORMU_BASLIGI = "SATINALMA ONAY FORMU";
const tarih = (g: string | null | undefined) => (g ? `${g.slice(8, 10)}.${g.slice(5, 7)}.${g.slice(0, 4)}` : "");
function zaman(ms: number): [string, string] {
  const p = Object.fromEntries(new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return [`${p.day ?? ""}.${p.month ?? ""}.${p.year ?? ""}`, `${p.hour ?? ""}:${p.minute ?? ""}`];
}
/** Bantta doküman no ya da revizyon boşsa ekranda (basılmadan) gösterilecek not; doluysa boş. */
export const onayFormuBantEksik = (b: OnayFormuBandi | null | undefined): boolean => !b || !b.dokNo || !b.revNo;

export interface OnayFormuKaynagi {
  bant: OnayFormuBandi | null;
  logo: string | null;
  /** Önizlemede yeni talebe ayrılacak kalem sayısı (karar verilmiş talepte ayrılan talepler sunucudan gelir). */
  kalanKalemSayisi?: number;
}

export function onayFormuHTML(r: PurchaseRequest, k: OnayFormuKaynagi): string {
  const a = r.award;
  const bant = k.bant ?? { dokNo: "", revTarihi: "", revNo: "", gizlilik: "", uyari: "" };
  const tt = a ? awardTotals(r) : null;
  const ev = (r.quotes || []).length ? evaluate(r) : null;
  const orders = awardOrders(r);
  const ap = tt ? requiredApprover(tt.totalTRY) : null;
  const coklu = orders.length > 1;
  let sira = 0;
  const gruplar = orders.map((o) => {
    const c = tt?.ev.all.find((x) => x.q.id === o.qid)?.c;
    let ara = 0;
    const kalemler = o.items.map((it) => {
      const kf = siparisKalemFiyati(r, o, it), p = kf.fiyat ?? 0, qty = kf.miktar ?? 0, tl = p * qty * (c ? c.unitTRY : 1);
      ara += tl;
      sira += 1;
      return `<tr><td class="c">${String(sira)}</td><td><b>${esc(it.name)}</b>${it.spec ? `<div class="ekf-ek">${esc(it.spec)}</div>` : ""}</td>`
        + `<td class="r">${numIn(qty)}</td><td class="c">${esc((it.unit ?? "").toLocaleUpperCase("tr-TR"))}</td>`
        + `<td class="r">${money(p, o.q.currency)}</td><td class="r">${money(tl)}</td></tr>`;
    }).join("");
    const masraf = c && c.ship + c.other > 0 ? (c.ship + c.other) * c.rate : 0;
    ara += masraf;
    return `<tr class="ekf-grup"><td colspan="6">${esc(supName(o.q))}</td></tr>${kalemler}`
      + (masraf ? `<tr><td></td><td colspan="4">Nakliye ve diğer masraflar</td><td class="r">${money(masraf)}</td></tr>` : "")
      + (coklu ? `<tr class="ekf-ara"><td></td><td colspan="4">Ara toplam: ${esc(supName(o.q))}</td><td class="r">${money(ara)}</td></tr>` : "");
  }).join("");
  const faizsiz = !!tt && orders.some((o) => tt.ev.all.find((x) => x.q.id === o.qid)?.c.faizYok);
  const secilen = new Set(orders.map((o) => o.qid));
  const kalanlar = r.ayrilma?.ayrilanlar ?? [];
  const kalanKalem = k.kalanKalemSayisi ?? 0;
  const kalanNotu = kalanKalem > 0 ? `Kalan ${kalanKalem} kalem bu karara girmiyor; onaya gönderilince yeni talebe ayrılır, ayrı onaya gelir.`
    : kalanlar.map((x) => `Kalan ${x.kalemSayisi} kalem ${esc(x.no)} talebinde, ayrı onaya gelir.`).join(" ");
  const agirlik = ev ? Object.values(PRESETS).find((p) => (Object.keys(p.w) as (keyof typeof p.w)[]).every((kk) => {
    const tw = Object.values(ev.w).reduce((t, v) => t + (+v || 0), 0) || 1; return Math.round((+ev.w[kk] || 0) / tw * 100) === p.w[kk];
  }))?.l ?? "Özel" : null;
  const gerekce = a?.reason || (a?.mode === "single" && ev?.ranking[0]?.q.id === a.quoteId ? "Değerlendirmede en yüksek puanı alan teklif seçildi." : a?.mode === "split" ? "Kalem bazlı dağılım seçildi." : "Gerekçe yazılmamış.");
  const dovizli = (r.quotes || []).some((q) => q.currency !== "TRY");
  const tek = orders.length === 1 ? orders[0]!.q : null;
  const teklifler = ev ? ev.ranking.map((x) => {
    const o = orders.find((y) => y.qid === x.q.id), od = odemeHucreleri(r, o, tt), sec = secilen.has(x.q.id);
    return `<tr${sec ? ' class="ekf-sec"' : ""}><td>${sec ? "&#10003; " : ""}${esc(supName(x.q))}${sec ? " <small>(seçildi)</small>" : ""}${x.c.covered < (r.items || []).length ? " <small>(eksik kalemli)</small>" : ""}</td>`
      + `<td class="r">${money(x.c.pvTRY, "TRY", 0)}</td><td class="c">${teklifTermini(x.q) ?? "–"} gün</td><td>${esc(payText(x.q))}${x.q.deliveryTerm ? `<div class="ekf-ek">${esc(x.q.deliveryTerm)}</div>` : ""}</td>`
      + `<td class="c">${nf0.format(x.score)}</td><td class="r">${sec ? `<b>${od.tutar}</b>` : ""}</td><td class="ekf-ek">${od.odeme}</td></tr>`;
  }).join("") + ev.all.filter((x) => !ev.elig.includes(x)).map((x) => `<tr><td>${esc(supName(x.q))} <small>(değerlendirme dışı)</small></td><td class="r">${money(x.c.totalTRY, "TRY", 0)}</td><td colspan="5"></td></tr>`).join("") : "";
  const dipnot = `* Tedarikçinin bütün kalemleri tek başına aldığındaki net maliyet; bu kararın tutarı "Bu karar" sütunundadır. Tutarlar KDV hariç.${faizsiz ? " Faiz Finans'ta girilmediği için vade etkisi hesaba katılmadı." : ""}${dovizli ? ` Döviz teklifler ${kurKilitli(r) ? "onaya gönderimde sabitlenen kurla" : OPEN.includes(r.status) ? "güncel kurla" : a?.fx ? "sipariş günü sabitlenen kurla" : "teklif günündeki kurla"} TL'ye çevrilmiştir.` : ""} Ödeme günleri tahminidir (vadeli kısım ${a?.vadeBaslangici === "siparis" ? "siparişten" : "beklenen teslimden"} sayılır).`;
  const gecmis = (a?.approvals || []).map((x) => `${fmtTs(x.at)}: ${x.decision === "approved" ? "Onaylandı" : "Reddedildi"}, ${esc(x.name || nameOf(x.by))}${x.note ? ` (${esc(x.note)})` : ""}`);
  const aps = approvalState(r);
  const on = aps.state === "approved" ? aps.last : null;
  const [onT, onS] = on ? zaman(on.at) : ["", ""];
  return `<div class="doc doc-istek doc-ekf doc-onay-formu">
    ${ustBant(ONAY_FORMU_BASLIGI, bant, k.logo)}
    ${kunye([["Talep no", r.no], ["Teklif talep no", r.rfqNo ?? ""], ["Karar tarihi", tarih(a?.decidedAt)]])}
    ${kalanNotu ? `<p class="ekf-kalan" data-doc-kalan>${kalanNotu}</p>` : ""}
    <div class="ekf-iki">${kutu("Talep", bilgi([["Konu", r.title], ["Talep eden", r.requester || ""], ["Birim", r.department || ""], ["İhtiyaç tarihi", tarih(r.needDate)], ["Öncelik", PRIO[r.priority || "normal"]]]))}
      ${kutu("Karar", bilgi([["Karar", coklu ? `Kalem bazlı, ${String(orders.length)} tedarikçi` : "Tek tedarikçi"], ["Seçilen firma", orders.map((o) => supName(o.q)).join(", ")],
        ["Ödeme", tek ? payText(tek) : "tedarikçiye göre, aşağıda"], ["Gereken onay", ap ? (ap.rolAdi ?? ap.role) : "Limit tanımlı değil"]]))}</div>
    ${kutu("Sipariş edilecek kalemler", `<table class="ekf-kalem ekf-of-kalem">
      <colgroup><col class="ekf-of-no"><col class="ekf-of-tanim"><col class="ekf-of-mik"><col class="ekf-of-bir"><col class="ekf-of-fiyat"><col class="ekf-of-tutar"></colgroup>
      <thead><tr><th class="c">No</th><th>Malzeme / hizmet</th><th class="r">Miktar</th><th class="c">Birim</th><th class="r">Birim fiyat</th><th class="r">Tutar (TL)</th></tr></thead>
      <tbody>${gruplar}</tbody>
      <tfoot><tr class="ekf-gt"><td colspan="5" class="r">Toplam (KDV hariç)</td><td class="ekf-deger">${tt ? tutarMetni(tt.totalTRY) : ""}</td></tr>
        <tr><td colspan="5" class="r">Net bugünkü maliyet${faizsiz ? "" : " (vade etkisi dahil)"}</td><td class="ekf-deger">${tt ? tutarMetni(tt.pvTRY) : ""}</td></tr></tfoot></table>`, "ekf-tam")}
    ${ev ? kutu("Değerlendirilen teklifler ve ödeme", `<table class="ekf-kalem ekf-of-kars">
      <colgroup><col class="ekf-of-firma"><col class="ekf-of-net"><col class="ekf-of-termin"><col class="ekf-of-odeme"><col class="ekf-of-puan"><col class="ekf-of-karar"><col class="ekf-of-plan"></colgroup>
      <thead><tr><th>Firma</th><th class="r">Net, tüm kalemler*</th><th class="c">Termin</th><th>Ödeme</th><th class="c">Puan</th><th class="r">Bu karar (TL)</th><th>Ödeme planı</th></tr></thead>
      <tbody>${teklifler}</tbody></table>`, "ekf-tam") : ""}
    <div class="ekf-iki">${kutu("Gerekçe", `<div class="ekf-not">${esc(gerekce).replaceAll("\n", "<br>")}</div>${agirlik ? `<div class="ekf-ek ekf-silik">Değerlendirme ağırlığı: ${esc(agirlik)} (maliyet ${ev!.w.cost}, termin ${ev!.w.lead}, tedarikçi ${ev!.w.supplier}, garanti ${ev!.w.warranty})</div>` : ""}`)}
      ${kutu("Not", `<div class="ekf-not ekf-ek ekf-silik">${dipnot}</div>${gecmis.length ? `<div class="ekf-ek ekf-of-gecmis">${gecmis.join("<br>")}</div>` : ""}`)}</div>
    <div class="ekf-uc">${kutu("Talep eden", `<div class="ekf-kim">${satirlar(r.requester || "", [])}</div><div class="ekf-imza">İmza</div>`)}
      ${kutu("Hazırlayan", `<div class="ekf-kim">${satirlar(a?.by || "", [])}<div class="ekf-silik">Satın Alma</div></div><div class="ekf-imza">İmza</div>`)}
      ${kutu("Onaylayan", `<div class="ekf-kim">${on ? `${satirlar(on.name || nameOf(on.by), [])}<div class="ekf-zaman"><span>Tarih</span> ${esc(onT)}</div><div class="ekf-zaman"><span>Saat</span> ${esc(onS)}</div>` : `<div class="ekf-silik">${esc(ap ? `Bekleniyor: ${ap.rolAdi ?? ap.role}` : "Bekleniyor")}</div>`}</div><div class="ekf-imza">İmza</div>`)}</div>
    ${altBilgi(bant)}
  </div>`;
}
