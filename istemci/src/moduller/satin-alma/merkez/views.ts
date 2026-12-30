import { fazlaMetni } from "#paylasilan/fazla-miktari.ts";
import type { SiparisFasonu, SiparisLogo } from "#paylasilan/sozlesme/satin-alma.ts";
import type { Award, ExcessLine, MalzemeOzelligi, Priority, PurchaseRequest, Quality, Quote, RequestItem, RequestStatus, Weights } from "./tipler.ts";
import { FLOW, OPEN, COMMITTED, PRIO, QUALITY, stLabel } from "./constants.ts";
import { SIMGELER } from "../../../ortak/tasarim/simgeler.ts";
import { kisaNeden, tekCumleMi } from "../../../ortak/arayuz/kisa-neden.ts";
import { S, V, memo, nameOf, settings, teklifToplamaMi, type Page } from "./store.ts";
import { planlamaBekliyorMu, talepOnayiHali } from "./talep-onayi.ts";
import { KAPANIS_ADLARI, statuKapanisi } from "#paylasilan/siparis-kapanisi.ts";
import { teklifTermini,
  awardTotals, budgetUse, evaluate, matOf, matStats, payText, priceHistory, quoteCalc, requiredApprover,
  pazarlikToplami, spendLines, supName, supplierStats, validity, fiyatUyarisi, type EvalRow, type PriceEntry,
  awardOrders, orderDue, siparisAcikMi, type OrderInfo,
  approvalState, durumEtiketi, gecikenSiparisSayisi, siparisEtiketi, siparisListesi, type SiparisSatiri,
} from "./calc.ts";
import {
  $, $$, clamp, dayDiff, deltaHTML, esc, fiyatKilitli, fmtDate, fmtTs, isNum, kilitPaneli, money, MONTHS, nf0, nf2, nfx, norm, numIn,
  pad, parseNum, pct, short, sum, todayStr, tsDate, type FormEl,
} from "./util.ts";
import { viewMaterial, viewReports, viewSettings, viewSupplier } from "./memory.ts";
import { fasonSekmesiHTML } from "./fason-sekmesi.ts";
import { siparisTakibi, takipParcalari } from "./takip.ts";
import { inlineBulkHTML, rfqPanelHTML } from "./ui.ts";
import { kalemBagMetinleri, uygulananSatiri } from "./kalem-bagi.ts";
import { grupMetni } from "./guncelleme-grubu.ts";
import { rehberRozetleri } from "./onayli-ekran.ts";
import { belgeEpostasiVar } from "./belge-epostasi-kopru.ts";
import { getRole, onaySayfasiMi, onaylayabilir, yazabilirKisi, viewApproval, viewApprovals, viewRequesterHome, viewRequestRequester } from "./roles.ts";
import { sonucRozeti } from "./alternatif.ts";
import { oncekiAlimlar } from "./onceki-alimlar.ts";
import { siparisKalemleriHTML } from "./kalem-kalem.ts";
import { hareketlerHTML, siparisSayfasiHTML, siparisSekmesi, type Hareket, type SiparisBolumu } from "./siparis-sayfasi.ts";
import { degisiklikGecmisiHTML, degisiklikOnerisiHTML } from "./siparis-degistir.ts";
/* ================= render çekirdeği ================= */
// Ortak parçalarla çizilen ekranlar (iş kutusu, Talepler, talep ayrıntısı; 2412-2) merkezin durumunu her çizimde yeniden okur.
let cizimSurumu = 0;
const DINLEYICILER = new Set<() => void>();
/** 3437 a: alternatif teklif edilen hücrede sonuç (sınır içinde, şartlı, sınır dışı) ve teklif edilen nitelikler. */
export function alternatifRozeti(q: Pick<Quote, "alternatives" | "altResults">, it: RequestItem): string {
  const a = q.alternatives?.[it.id];
  const s = q.altResults?.[it.id];
  if (!a || !s || s.sonuc === "ayni") return "";
  // 3593: alternatif kartına dayanan teklifte kartın adı (dondurulan sınırdan) ve işlem de yazılır.
  const nit = [s.kart?.ad, a.kalite, a.durum, a.yuzey, a.islem ? `işlem ${a.islem.join(" + ") || "yok"}` : null, ...Object.entries(a.olcu).map(([k, v]) => `${k} ${numIn(v)}`)].filter(Boolean).join(" ");
  return `<span class="sub">Alternatif ${esc(nit)}: ${sonucRozeti(s)}</span>`;
}
/** Kademeli fiyat (2975): basamaklı hücrede rozet; liste üzerine gelince görünür, ekran okuyucuya görünmez metinle okunur. */
export function kademeRozeti(q: Pick<Quote, "prices" | "tiers" | "currency">, it: RequestItem): string {
  const t = (q.tiers?.[it.id] ?? []).filter(b => isNum(b.min) && isNum(b.price)).sort((a, b) => a.min - b.min);
  if (!t.length) return "";
  const liste = [`taban ${money(q.prices[it.id] ?? 0, q.currency)}`, ...t.map(b => `${numIn(b.min)}+ ${money(b.price, q.currency)}`)].join(", ");
  return ` <span class="flag info" title="${esc(liste)}" aria-hidden="true">kademeli</span><span class="sr-only">Kademeli fiyat: ${esc(liste)}</span>`;
}

export function merkezAbone(f: () => void): () => void { DINLEYICILER.add(f); return () => { DINLEYICILER.delete(f); }; }
export const merkezSurumu = (): number => cizimSurumu;
/** Bu sayfanın başlığını, listesini ve adım şeridini ortak parçalar çizer; merkez yalnız gövdeyi (ya da hiçbir şeyi) yazar. */
export const ortakEkranMi = (): boolean => (getRole() === "buyer" && (["dash", "requests", "rfqs", "orders", "request", "materials", "suppliers"] as Page[]).includes(V.page))
  || (getRole() === "approver" && (V.page === "approvals" || (V.page === "request" && !V.siparis && onaySayfasiMi(S.requests[V.id ?? ""]))));
export function render(): void {
  renderNav();
  const m = $("#main");
  const ae = document.activeElement as FormEl | null;
  const keep = ae && m.contains(ae) && ae.id ? { id: ae.id, s: ae.selectionStart, e: ae.selectionEnd } : null;
  if (!S.ready) { m.innerHTML = '<p class="loading">Veriler yükleniyor…</p>'; return; }
  const P: Record<Page, () => string> = { dash: viewDash, requests: viewRequests, rfqs: () => "", orders: () => "", request: () => (teklifToplamaMi() ? "" : viewRequest()), materials: () => "", material: viewMaterial, suppliers: () => "", supplier: viewSupplier, reports: viewReports, settings: viewSettings, approvals: () => "" };
  const role = getRole();
  if (V.page === "dash") P.dash = role === "approver" ? viewApprovals : role === "requester" ? viewRequesterHome : () => "";
  if (role === "buyer" && V.page === "requests") P.requests = () => (V.view === "board" ? boardHTML() : "");
  // 3401-1 a: fiyatı görmeyen okuyucuya raporlar ve ayarlar (harcama, bütçe, onay limiti) kilit paneli olarak çizilir.
  if (fiyatKilitli()) { P.reports = () => kilitPaneli("Raporlar"); P.settings = () => kilitPaneli("Ayarlar"); }
  m.innerHTML = (P[V.page] ?? viewDash)();
  cizimSurumu++;
  for (const f of DINLEYICILER) f();
  if (keep) { const el = document.getElementById(keep.id) as FormEl | null; if (el) { el.focus(); try { if (keep.s != null) el.setSelectionRange(keep.s, keep.e); } catch { /* seçim desteklenmiyor */ } } }
  afterRender();
}
export function labelTables(root: ParentNode = document): void {
  $$<HTMLTableElement>("table.rt", root).forEach(t => {
    const heads = $$<HTMLElement>("thead th", t).map(th => (th.textContent ?? "").trim());
    $$<HTMLElement>("tbody tr", t).forEach(tr => $$<HTMLElement>(":scope > td", tr).forEach((td, i) => { if (heads[i] && !td.classList.contains("lead") && !td.classList.contains("acts")) td.setAttribute("data-l", heads[i]); }));
  });
}
function drawCharts(): void { $$<HTMLElement>("[data-chart]").forEach(el => { el.innerHTML = priceChartSvg(priceHistory(el.dataset.chart!), el.clientWidth || 600); }); }
let rsT: ReturnType<typeof setTimeout> | undefined;
window.addEventListener("resize", () => { clearTimeout(rsT); rsT = setTimeout(drawCharts, 150); });
const AFTER: (() => void)[] = [];
/** Çizimden sonra çalışacak işler (ör. satır içi teklif tablosunun canlı toplamları) */
export function onAfterRender(fn: () => void): void { AFTER.push(fn); }
function afterRender(): void {
  labelTables($("#main"));
  drawCharts();
  AFTER.forEach(fn => fn());
}

// TMI: ikinci menüyü kabuk çizer (şartname: modül kendi menüsünü çizmez); prototipin menüsü çizilmez.
export function renderNav(): void { /* kabukta */ }
export const stChip = (k: RequestStatus): string => `<span class="st ${k}">${esc(stLabel(k))}</span>`;
export const reqChip = (r: PurchaseRequest): string => `<span class="st ${r.status}">${esc(durumEtiketi(r))}</span>`;
export const prioDot = (p?: Priority): string => `<span class="prio ${p || "normal"}" title="${PRIO[p || "normal"]} öncelik"></span>`;
export const stars = (v: unknown): string => { const r = parseNum(v); if (r === null || r < 1 || r > 5) return '<span class="muted">puan yok</span>'; const n = clamp(Math.round(r), 1, 5); return `<span class="stars" aria-label="${n} / 5">${"★".repeat(n)}<span class="off">${"★".repeat(5 - n)}</span></span>`; };
export const supLink = (id: string | null | undefined, name?: string): string => id && S.suppliers[id] ? `<button class="btn ghost sm" data-sa-y="35" data-act="open-sup" data-id="${id}">${esc(name || S.suppliers[id].name)}</button>` : esc(name || "–");
export const matLink = (id: string | null | undefined, name?: string): string => id && S.materials[id] ? `<button class="btn ghost sm" data-sa-y="36" data-act="open-mat" data-id="${id}">${esc(name || S.materials[id].name)}</button>` : esc(name || "–");
export function empty(title: string, text: string, actions = ""): string { return `<div class="empty"><h3>${title}</h3><p>${text}</p>${actions ? `<div class="row">${actions}</div>` : ""}</div>`; }

/* ================= uyarılar ================= */
interface Alert { sev: "h" | "m" | "l"; r: PurchaseRequest; t: string; a: string }
export function alerts(): Alert[] {
  return memo("alerts", () => {
    const set = settings(), out: Alert[] = [], t = todayStr();
    Object.values(S.requests).forEach(r => {
      if (r.status === "cancelled" || r.status === "received") return;
      const ev = (r.quotes || []).length ? evaluate(r) : { elig: [] as EvalRow[] };
      if (["draft", "rfq", "eval"].includes(r.status) && (r.items || []).length && ev.elig.length < set.minQuotes)
        out.push({ sev: ev.elig.length ? "m" : (r.priority === "urgent" ? "h" : "m"), r, t: `${ev.elig.length} geçerli teklif var; en az ${set.minQuotes} önerilir.`, a: (r.rfqs || []).length ? "Hatırlat" : "Teklif iste" });
      if (OPEN.includes(r.status)) (r.quotes || []).forEach(q => {
        const v = validity(q); if (v === null) return;
        if (v < 0) out.push({ sev: "m", r, t: `${supName(q)} teklifinin geçerliliği ${fmtDate(q.validUntil)} tarihinde bitti; fiyat teyidi alın.`, a: "Teyit iste" });
        else if (v <= 3) out.push({ sev: "h", r, t: `${supName(q)} teklifinin geçerliliği ${v === 0 ? "bugün" : v + " gün içinde"} bitiyor.`, a: "Karar ver" });
      });
      if (OPEN.includes(r.status) && r.status !== "approval" && r.needDate) {
        const d = dayDiff(t, r.needDate);
        if (d < 0) out.push({ sev: "h", r, t: `İhtiyaç tarihi ${-d} gün önce geçti, karar verilmedi.`, a: "Karar ver" });
        else if (d <= 7) out.push({ sev: r.priority === "urgent" ? "h" : "m", r, t: `İhtiyaç tarihine ${d} gün kaldı; karar bekleniyor.`, a: "Karar ver" });
      }
      // #375: kartsız kalem (ana sayfadan adıyla yazılan) kart bağlanmadan siparişe dönmez; sunucu reddeder.
      const kartsiz = (r.items || []).filter(it => it.name && !it.materialId);
      if (OPEN.includes(r.status) && kartsiz.length)
        out.push({ sev: r.status === "approval" ? "h" : "m", r, t: `${kartsiz.length} kalem kart bekliyor (${kartsiz.map(it => it.name).join(", ")}); kart bağlanmadan sipariş verilmez.`, a: "Karta bağla" });
      if (r.status === "approval") {
        const tt = awardTotals(r); const ap = tt ? requiredApprover(tt.totalTRY) : null;
        out.push({ sev: "l", r, t: `Onay bekliyor${ap ? ": " + ap.role : ""}${tt ? ", " + money(tt.totalTRY, "TRY", 0) : ""}.`, a: "Onaya git" });
      }
      if (r.status === "ordered" && r.award) awardOrders(r).forEach(o => {
        const due = orderDue(o); if (!due || !siparisAcikMi(o)) return;
        const d = dayDiff(t, due), who = supName(o.q);
        if (d < 0) out.push({ sev: "h", r, t: `${who} teslimatı ${-d} gün gecikti (beklenen ${fmtDate(due)}).`, a: "Tedarikçiyi ara" });
        else if (d <= 3) out.push({ sev: "l", r, t: `${who} teslimatı ${d === 0 ? "bugün" : fmtDate(due)} bekleniyor.`, a: "Teyit et" });
      });
    });
    const o = { h: 0, m: 1, l: 2 };
    return out.sort((a, b) => o[a.sev] - o[b.sev]);
  });
}
function memoryInsights(): { k: "mat" | "sup"; id: string; t: string; s: number }[] {
  const set = settings(), out: { k: "mat" | "sup"; id: string; t: string; s: number }[] = [];
  Object.values(S.materials).forEach(m => {
    const st = matStats(m.id);
    if (st.count >= 2 && isNum(st.change) && fiyatUyarisi(st.change, set.priceAlertPct)) out.push({ k: "mat", id: m.id, t: `${esc(m.name)} fiyatı ilk alışa göre ${deltaHTML(st.change)} arttı`, s: st.change });
  });
  const sst = supplierStats();
  Object.values(S.suppliers).forEach(s => {
    const x = sst[s.id];
    if (x && x.deliveries >= 2 && (x.onTimeRate ?? 100) < 70) out.push({ k: "sup", id: s.id, t: `${esc(s.name)} teslimatlarının yalnızca ${pct(x.onTimeRate)} kadarı zamanında`, s: 100 - (x.onTimeRate ?? 0) });
    if (x && x.asked >= 3 && (x.responseRate ?? 100) < 50) out.push({ k: "sup", id: s.id, t: `${esc(s.name)} teklif isteklerinin ${pct(x.responseRate)} kadarına cevap veriyor`, s: 50 - (x.responseRate ?? 0) });
  });
  Object.values(S.requests).filter(r => OPEN.includes(r.status)).forEach(r => (r.items || []).forEach(it => {
    const mid = matOf(it); if (!mid) return;
    const st = matStats(mid);
    if (st.count >= 2 && st.suppliers.filter(s => s.wins).length === 1 && st.suppliers.length === 1) out.push({ k: "mat", id: mid, t: `${esc(it.name)} hep tek tedarikçiden alınıyor; ${esc(r.no)} için alternatif teklif isteyin`, s: 5 });
  }));
  return out.sort((a, b) => b.s - a.s).slice(0, 6);
}

/* ================= pano ================= */
function viewDash(): string {
  const reqs = Object.values(S.requests);
  if (!reqs.length && !Object.keys(S.suppliers).length) return `
    <div class="phead"><div><h1>Satın alma panosu</h1><p class="lead">Talepleri, teklifleri, kararları ve teslimatları tek yerde toplayın. Her alım; malzeme fiyat geçmişine, tedarikçi karnesine ve raporlara veri olarak eklenir.</p></div></div>
    <div class="panel">${empty("Henüz kayıt yok", "Talepler Taleplerim sayfasından açılır; satın alma burada teklif toplar, karar verir ve sipariş geçer.", '<button class="btn" data-act="new-supplier">Tedarikçi ekle</button>')}</div>`;
  const t = todayStr(), year = t.slice(0, 4), month = t.slice(0, 7);
  const open = reqs.filter(r => OPEN.includes(r.status));
  const urgent = open.filter(r => r.priority === "urgent").length;
  const sl = spendLines();
  const mSpend = sum(sl.filter(l => l.month === month).map(l => l.amount));
  const mOrders = new Set(sl.filter(l => l.month === month).map(l => l.reqId)).size;
  const yPazarlik = pazarlikToplami(reqs.filter(r => r.award && COMMITTED.includes(r.status) && String(r.award.orderDate || r.award.decidedAt || "").startsWith(year)));
  const sst = supplierStats(); const dl = sum(Object.values(sst).map(s => s.deliveries)), ot = sum(Object.values(sst).map(s => s.onTime));
  const al = alerts(), mi = memoryInsights();
  const upcoming = reqs.filter(r => r.status === "ordered").flatMap(r => awardOrders(r).filter(o => siparisAcikMi(o) && orderDue(o)).map(o => ({ r, o, due: orderDue(o) }))).sort((a, b) => a.due < b.due ? -1 : 1).slice(0, 5);
  const months: string[] = []; for (let i = 5; i >= 0; i--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); months.push(d.getFullYear() + "-" + pad(d.getMonth() + 1)); }
  const mv = months.map(m => ({ m, v: sum(sl.filter(l => l.month === m).map(l => l.amount)) }));
  const recent = [...reqs].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 6);
  return `
  <div class="phead"><div><h1>Satın alma panosu</h1><p class="lead">${new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}. Önce ilgilenmeniz gerekenler, ardından hafızanın söyledikleri.</p></div></div>
  <div class="strip">
    <div><div class="v">${open.length}</div><div class="k">Açık talep</div><div class="d">${urgent ? urgent + " acil" : "acil yok"}</div></div>
    <div><div class="v">${short(mSpend)}</div><div class="k">Bu ay sipariş</div><div class="d">${mOrders} sipariş</div></div>
    <div><div class="v">${yPazarlik === null ? "–" : short(yPazarlik)}</div><div class="k">${year} pazarlık indirimi</div><div class="d">ilk ve son teklif farkı</div></div>
    <div><div class="v">${dl ? pct(ot / dl * 100) : "–"}</div><div class="k">Zamanında teslim</div><div class="d">${dl} teslimat ölçüldü</div></div>
  </div>
  <div class="detail wide-side">
    <div class="stack">
      <section class="panel"><div class="panel-h"><h2>Yapılacaklar</h2><span class="sub">${al.length ? al.length + " madde" : ""}</span></div>
        ${al.length ? `<ul class="todo">${al.slice(0, 12).map(a => `<li data-act="open" data-id="${a.r.id}" tabindex="0"><span class="sev ${a.sev}"></span><span class="no">${esc(a.r.no)}</span><span>${prioDot(a.r.priority)}<b>${esc(a.r.title)}</b><br><span class="muted small">${esc(a.t)}</span></span><span class="act btn ghost sm">${esc(a.a)}</span></li>`).join("")}</ul>` : `<div class="empty">Bekleyen iş yok. Süresi dolan teklif, yaklaşan ihtiyaç tarihi, onay veya geciken teslimat olduğunda burada görünür.</div>`}
      </section>
      <section class="panel"><div class="panel-h"><h2>Son hareketler</h2><span class="spacer"></span><button class="btn ghost sm" data-act="go" data-page="requests">Tüm talepler</button></div>${reqList(recent)}</section>
    </div>
    <div class="stack">
      <section class="panel"><div class="panel-h"><h2>Hafızadan</h2></div>
        ${mi.length ? `<ul class="todo">${mi.map(x => `<li data-act="${x.k === "mat" ? "open-mat" : "open-sup"}" data-id="${x.id}" tabindex="0" data-sa-y="37"><span class="sev m"></span><span class="small">${x.t}</span></li>`).join("")}</ul>` : `<div class="panel-b small muted">Alım geçmişi biriktikçe burada fiyat artışları, geç teslim eden tedarikçiler ve tek kaynağa bağımlı malzemeler belirir.</div>`}
      </section>
      <section class="panel"><div class="panel-h"><h2>Yaklaşan teslimatlar</h2></div>
        ${upcoming.length ? `<ul class="todo">${upcoming.map(({ r, o, due }) => { const d = dayDiff(t, due); return `<li data-act="open" data-id="${r.id}" tabindex="0" data-sa-y="38"><span><b>${esc(r.title)}</b><br><span class="small muted">${esc(supName(o.q))}${siparisEtiketi(o) ? ", " + esc(siparisEtiketi(o)) : ""}</span></span><span class="small num ${d < 0 ? "" : "muted"}">${d < 0 ? `<span class="flag bad">${-d} gün gecikti</span>` : fmtDate(due)}</span></li>`; }).join("")}</ul>` : `<div class="panel-b small muted">Sipariş verilmiş ve teslim tarihi bekleyen alım yok.</div>`}
      </section>
      <section class="panel"><div class="panel-h"><h2>Aylık sipariş hacmi</h2><span class="spacer"></span><button class="btn ghost sm" data-act="go" data-page="reports">Raporlar</button></div><div class="panel-b">${vbars(mv.map(x => ({ label: MONTHS[+x.m.slice(5) - 1] ?? "", value: x.v, cur: x.m === month })))}</div></section>
    </div>
  </div>`;
}

/* ================= grafik yardımcıları ================= */
export interface BarDatum { label: string; value: number; cur?: boolean; max?: number; over?: boolean; text?: string; html?: string; k?: string }
export function vbars(data: BarDatum[]): string {
  const max = Math.max(1, ...data.map(d => d.value));
  return `<div class="vbars" role="img" aria-label="Aylık değerler">${data.map(d => `<div class="c" title="${esc(d.label)}: ${money(d.value, "TRY", 0)}"><b>${d.value ? short(d.value).replace(" ₺", "") : ""}</b><i class="${d.cur ? "cur" : ""}" style="height:${(d.value / max * 100).toFixed(1)}%"></i><span>${esc(d.label)}</span></div>`).join("")}</div>`;
}
export function hbars(data: BarDatum[], opts: { empty?: string } = {}): string {
  if (!data.length) return `<p class="small muted">${opts.empty || "Veri yok."}</p>`;
  const max = Math.max(1, ...data.map(d => d.max || d.value));
  return `<div class="hbars">${data.map(d => `<div class="r"><span class="l" title="${esc(d.label)}">${d.html || esc(d.label)}</span><span class="t"><i class="${d.over ? "over" : ""}" style="width:${clamp(d.value / max * 100, 0, 100).toFixed(1)}%"></i></span><span class="v">${d.text || short(d.value)}</span></div>`).join("")}</div>`;
}
export function priceChart(mid: string): string {
  const h = priceHistory(mid);
  if (h.length < 2) return `<p class="small muted">Grafik için en az iki fiyat kaydı gerekiyor.</p>`;
  return `<div class="chart"><div class="plot" data-chart="${mid}"></div><div class="legend" data-sa-y="39"><span><i data-sa-y="40"></i>Satın alınan fiyat</span><span><i data-sa-y="41"></i>Alınan diğer teklifler</span></div></div>`;
}
function priceChartSvg(h: PriceEntry[], W: number): string {
  if (h.length < 2) return "";
  W = Math.max(280, Math.round(W)); const H = 240, L = 70, R = 16, T = 16, B = 30;
  const ts = h.map(e => Date.parse(e.date + "T00:00:00")); const minT = Math.min(...ts), maxT = Math.max(...ts) || minT + 1;
  const vs = h.map(e => e.unitTRY); let minV = Math.min(...vs), maxV = Math.max(...vs);
  const padV = (maxV - minV) * 0.15 || maxV * 0.1 || 1; minV = Math.max(0, minV - padV); maxV += padV;
  const x = (t: number) => L + (maxT === minT ? (W - L - R) / 2 : (t - minT) / (maxT - minT) * (W - L - R));
  const y = (v: number) => T + (1 - (v - minV) / (maxV - minV)) * (H - T - B);
  const won = h.filter(e => e.won);
  const ticks = [minV, (minV + maxV) / 2, maxV];
  const path = won.map((e, i) => (i ? "L" : "M") + x(Date.parse(e.date + "T00:00:00")).toFixed(1) + " " + y(e.unitTRY).toFixed(1)).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Birim fiyat geçmişi">
    ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--sa-line-2)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--sa-muted)">${nf2.format(v)}</text>`).join("")}
    <text x="${L}" y="${H - 8}" font-size="12" fill="var(--sa-muted)">${fmtDate(h[0]!.date)}</text>
    <text x="${W - R}" y="${H - 8}" font-size="12" fill="var(--sa-muted)" text-anchor="end">${fmtDate(h[h.length - 1]!.date)}</text>
    ${path ? `<path d="${path}" fill="none" stroke="var(--sa-c1)" stroke-width="2"/>` : ""}
    ${h.map(e => `<circle cx="${x(Date.parse(e.date + "T00:00:00")).toFixed(1)}" cy="${y(e.unitTRY).toFixed(1)}" r="${e.won ? 5 : 4}" fill="${e.won ? "var(--sa-c1)" : "var(--sa-surface)"}" stroke="${e.won ? "var(--sa-surface)" : "var(--sa-c2)"}" stroke-width="${e.won ? 1.5 : 1.5}"><title>${esc(e.supplier)}, ${fmtDate(e.date)}: ${money(e.unitTRY)}${e.won ? " (alındı)" : ""}</title></circle>`).join("")}
  </svg>`;
}

/* ================= talepler ================= */
/** Talep tutarı tek ölçüyle, KDV hariç toplam (2412-2): karar varsa karar tutarı, yoksa en uygun (net maliyeti en düşük) tam teklifin
 *  toplamı. Vadeyle indirgenmiş net maliyet ayrıntıdaki karşılaştırmada kalır. */
export function reqValue(r: PurchaseRequest): { v: number | null; who: string } {
  const tt = r.award ? awardTotals(r) : null;
  if (tt) return { v: tt.totalTRY, who: tt.x ? supName(tt.x.q) : "kalem bazlı" };
  const ev = (r.quotes || []).length ? evaluate(r) : null;
  const best = ev ? ev.elig.filter(x => x.c.covered === (r.items || []).length).sort((a, b) => a.c.pvTRY - b.c.pvTRY)[0] : null;
  return best ? { v: best.c.totalTRY, who: supName(best.q) } : { v: null, who: "" };
}
/** Panoda kısa liste: tek satırda no, talep, durum, tutar */
function reqList(list: PurchaseRequest[]): string {
  if (!list.length) return `<div class="empty">Henüz talep yok.</div>`;
  return `<ul class="rlist">${list.map(r => { const v = reqValue(r); return `<li data-act="open" data-id="${r.id}" tabindex="0"><span class="no num">${esc(r.no)}</span><span class="tt"><span class="ln">${prioDot(r.priority)}<b title="${esc(r.title)}">${esc(r.title)}</b></span><span class="sub">${esc([r.department, (r.items || []).length + " kalem"].filter(Boolean).join(", "))}</span></span>${reqChip(r)}<span class="amt num">${v.v === null ? "–" : money(v.v, "TRY", 0)}</span></li>`; }).join("")}</ul>`;
}
const SORTS: Record<string, (r: PurchaseRequest) => string | number> = {
  no: r => r.no, title: r => norm(r.title), status: r => (r.status === "cancelled" ? 99 : FLOW.indexOf(r.status)),
  quotes: r => (r.quotes || []).length, value: r => reqValue(r).v ?? -1, need: r => r.needDate || "9999",
  created: r => r.createdAt || 0,
};
export function reqTable(list: PurchaseRequest[], compact = false, sortable = false): string {
  if (!list.length) return `<div class="empty">Bu filtreye uyan talep yok.</div>`;
  const t = todayStr();
  const th = (k: string, label: string, cls = "") => sortable
    ? `<th class="${cls}" aria-sort="${V.sort === k ? (V.dir > 0 ? "ascending" : "descending") : "none"}"><button class="sortbtn" data-act="sort" data-k="${k}">${label}${V.sort === k ? (V.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`
    : `<th class="${cls}">${label}</th>`;
  return `<div class="tw"><table class="rt"><thead><tr>${th("no", "No")}${th("title", "Talep")}${th("status", "Durum")}${compact ? "" : th("quotes", "Teklif", "r")}${th("value", "En iyi / seçilen", "r")}${compact ? "" : th("created", "Talep tarihi")}${compact ? "" : th("need", "İstenen termin")}</tr></thead><tbody>
  ${list.map(r => {
    const tt = r.award ? awardTotals(r) : null;
    const ev = (r.quotes || []).length ? evaluate(r) : null;
    const best = ev ? ev.elig.filter(x => x.c.covered === (r.items || []).length).sort((a, b) => a.c.pvTRY - b.c.pvTRY)[0] : null;
    const d = r.needDate ? dayDiff(t, r.needDate) : null;
    const nd = r.needDate ? `${fmtDate(r.needDate)}${OPEN.includes(r.status) && d !== null ? (d < 0 ? ' <span class="flag bad">geçti</span>' : d <= 7 ? ` <span class="flag warn">${d} gün</span>` : "") : ""}` : "–";
    const val = tt ? `${money(tt.totalTRY, "TRY", 0)}<span class="sub">${tt.x ? esc(supName(tt.x.q)) : "kalem bazlı"}</span>` : best ? `${money(best.c.pvTRY, "TRY", 0)}<span class="sub">${esc(supName(best.q))}</span>` : "–";
    return `<tr class="click" data-act="open" data-id="${r.id}"><td class="num muted">${esc(r.no)}</td><td class="lead">${prioDot(r.priority)}<b>${esc(r.title)}</b><span class="sub">${esc([r.department, (r.items || []).length + " kalem"].filter(Boolean).join(", "))}</span>${uygulananSatiri(r, "sub")}${grupMetni(r) ? `<span class="sub">${esc(grupMetni(r))}</span>` : ""}</td><td>${reqChip(r)}${ilerlemeNoktalari(r)}</td>${compact ? "" : `<td class="r num">${(r.quotes || []).length}${(r.rfqs || []).length ? `<span class="sub">${(r.rfqs || []).length} istendi</span>` : ""}</td>`}<td class="r num">${val}</td>${compact ? "" : `<td class="num">${r.createdAt ? fmtDate(tsDate(r.createdAt)) : "–"}</td><td class="num">${nd}</td>`}</tr>`;
  }).join("")}</tbody></table></div>`;
}
export function filteredRequests(): PurchaseRequest[] {
  let list = Object.values(S.requests);
  // Liste ve süzgeç sayısı aynı tanımı kullanır.
  const durumSuzgeci = STATUS_FILTERS.find(([k]) => k === V.status)?.[2];
  if (durumSuzgeci) list = list.filter(durumSuzgeci);
  else if (V.status !== "all") list = list.filter(r => r.status === V.status);
  if (V.prio) list = list.filter(r => (r.priority || "normal") === V.prio);
  if (V.dept) list = list.filter(r => norm(r.department) === norm(V.dept));
  const q = norm(V.q);
  if (q) list = list.filter(r => norm([r.no, r.title, r.department, r.requester, r.uretimEmriNo ?? "", ...(r.guncellemeGrubu || []).map(x => x.no), ...(r.items || []).map(i => i.name), ...(r.items || []).flatMap(i => (i.parca ? [i.parca.kod ?? "", i.parca.ad ?? ""] : [])), ...(r.quotes || []).map(supName)].join(" ")).includes(q));
  const po: Record<Priority, number> = { urgent: 0, normal: 1, low: 2 };
  const key = SORTS[V.sort];
  if (key) return list.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * V.dir; });
  // 2423 a: önce geciken (iş kutusunun kuralı: ihtiyacı geçmiş açık talep ya da teslimatı gecikmiş sipariş), sonra öncelik,
  // sonra ihtiyaç tarihi (tarihsiz sonda); sütun başlığı bu sırayı değiştirir.
  const gec = (r: PurchaseRequest) => (gecikmisMi(r) ? 0 : 1);
  return list.sort((a, b) => gec(a) - gec(b) || (po[a.priority || "normal"] - po[b.priority || "normal"]) || (a.needDate || "9999").localeCompare(b.needDate || "9999"));
}
// "Onayda" onay bekleyendir; onaylanıp siparişi beklenen talep Açık'ta kalır, Onayda sayılmaz (TMI Ç3, menü sayacıyla aynı tanım).
export function gecikmisMi(r: PurchaseRequest, bugun = todayStr()): boolean {
  if (OPEN.includes(r.status) && r.needDate && dayDiff(bugun, r.needDate) < 0) return true;
  return r.status === "ordered" && gecikenSiparisSayisi(r) > 0;
}
export const STATUS_FILTERS: [string, string, (r: PurchaseRequest) => boolean][] = [
  ["open", "Açık", r => OPEN.includes(r.status)], ["approval", "Onayda", r => r.status === "approval" && approvalState(r).state !== "approved"],
  ["ordered", "Siparişte", r => r.status === "ordered"], ["late", "Geciken", r => gecikenSiparisSayisi(r) > 0], ["received", "Tamamlanan", r => r.status === "received"],
  ["cancelled", "İptal", r => r.status === "cancelled"], ["all", "Tümü", () => true],
];
function viewRequests(): string {
  const all = Object.values(S.requests);
  const depts = [...new Set([...(settings().departments || []).map(d => d.name), ...all.map(r => r.department).filter(Boolean)])] as string[];
  const list = filteredRequests();
  const board = V.view === "board";
  return `
  <div class="phead"><div><h1>Talepler</h1></div><span class="spacer"></span>
    <div class="seg" role="group" aria-label="Görünüm"><button data-act="view" data-v="list" aria-pressed="${!board}">Liste</button><button data-act="view" data-v="board" aria-pressed="${board}">Akış panosu</button></div></div>
  ${board ? "" : `<div class="chips qf" role="group" aria-label="Durum">${STATUS_FILTERS.map(([k, l, f]) => `<button class="chip" data-act="status-chip" data-v="${k}" aria-pressed="${V.status === k}">${l} <b class="num">${all.filter(f).length}</b></button>`).join("")}</div>`}
  <div class="row" data-sa-y="2">
    <div data-sa-y="3"><input id="req-search" type="search" placeholder="No, talep, kalem, tedarikçi ya da emir no" value="${esc(V.q)}" data-in="req-search" aria-label="Taleplerde ara"></div>

    <div data-sa-y="42"><select data-ch="prio-filter" aria-label="Öncelik"><option value="">Her öncelik</option>${Object.entries(PRIO).map(([k, l]) => `<option value="${k}" ${V.prio === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div data-sa-y="43"><select data-ch="dept-filter" aria-label="Birim"><option value="">Tüm birimler</option>${depts.map(d => `<option ${norm(V.dept) === norm(d) ? "selected" : ""}>${esc(d)}</option>`).join("")}</select></div>
  </div>
  ${!all.length ? `<div class="panel">${empty("Henüz talep yok", "Talepler Taleplerim sayfasından açılır; satın alma burada teklif toplar, karar verir ve sipariş geçer.")}</div>`
      : board ? boardHTML() : `<div class="panel">${reqTable(list, false, true)}</div>`}`;
}
export function boardHTML(): string {
  const saveStatus = V.status; V.status = "all"; const list = filteredRequests(); V.status = saveStatus;
  const t = todayStr();
  return `<div class="board">${FLOW.map(k => {
    const items = list.filter(r => r.status === k);
    return `<div class="bcol"><h4><span>${stLabel(k)}</span><span class="num">${items.length}</span></h4>${items.slice(0, 40).map(r => {
      const d = r.needDate ? dayDiff(t, r.needDate) : null;
      const tt = r.award ? awardTotals(r) : null;
      return `<div class="card" data-act="open" data-id="${r.id}" tabindex="0"><span class="xs muted num">${esc(r.no)}${r.department ? ", " + esc(r.department) : ""}</span><span class="t">${prioDot(r.priority)}${esc(r.title)}</span>${ilerlemeNoktalari(r)}${uygulananSatiri(r, "xs muted")}<span class="xs muted">${(r.items || []).length} kalem, ${(r.quotes || []).length} teklif${tt ? ", " + short(tt.totalTRY) : ""}</span>${OPEN.includes(k) && d !== null && d <= 7 ? `<span>${d < 0 ? `<span class="flag bad">ihtiyaç ${-d} gün geçti</span>` : `<span class="flag warn">ihtiyaca ${d} gün</span>`}</span>` : ""}</div>`;
    }).join("") || '<span class="xs faint" data-sa-y="44">Boş</span>'}${items.length > 40 ? `<button class="btn ghost sm" data-act="pano-sutun" data-v="${k}">+${nf0.format(items.length - 40)} talep daha</button>` : ""}</div>`;
  }).join("")}</div>`;
}

/* ================= talep detayı ================= */
/** Talebin yedi adımı; ilerleme çizgisi, bölümler ve listedeki noktalar aynı sırayı kullanır (kart #939). Teklif istemek
 *  teklif girişinden ayrı adımdır (3467): kalemler bitince tedarikçiler seçilir, e-posta taslağı ve form buradan çıkar. */
const ADIMLAR = [["items", "Talep"], ["rfq", "Teklif al"], ["quotes", "Teklif"], ["compare", "Karar"], ["approval", "Onay"], ["order", "Sipariş"], ["delivery", "Teslim"]] as const;
const SON_ADIM = ADIMLAR.length - 1;
export const KARAR_SONRASI = ["approval", "order", "delivery"];
/** Şimdiki adımın sırası: 7 bütün adımlar bitti, -1 iptal. Reddedilen karar karar adımına döner. */
export function adimSirasi(r: PurchaseRequest): number {
  switch (r.status) {
    case "cancelled": return -1;
    case "reqApproval": return 0;
    case "draft": return (r.items || []).length ? 1 : 0;
    case "rfq": return 2;
    case "eval": return 3;
    case "approval": { const st = approvalState(r).state; return st === "rejected" ? 3 : st === "approved" ? 5 : 4; }
    case "ordered": return 6;
    case "received": return 7;
  }
}
/** Talebin aşamasına göre açık olacak bölüm */
/** Liste ve panoda talebin ilerlemesi: adım başına nokta, biten yeşil, şimdiki koyu. */
export function ilerlemeNoktalari(r: PurchaseRequest): string {
  const i = adimSirasi(r);
  const etiket = i < 0 ? "İptal" : i > SON_ADIM ? "Bütün adımlar tamam" : `Adım ${i + 1}/${ADIMLAR.length}: ${ADIMLAR[i]![1]}`;
  return `<span class="sa-noktalar" role="img" aria-label="${etiket}" title="${etiket}">${ADIMLAR.map((_, k) => `<i class="${i < 0 ? "" : k < i ? "done" : k === i ? "cur" : ""}"></i>`).join("")}</span>`;
}
/** İşin kimde beklediği; biten ya da iptal talepte null. */
function kimde(r: PurchaseRequest): string | null {
  const hal = talepOnayiHali(r);
  if (hal) return hal === "reddedildi" ? "Talep sahibi" : planlamaBekliyorMu(r) ? "Planlama Müdürü (1. onay)" : "Onaylayan (2. onay)";
  const i = adimSirasi(r);
  if (i < 0 || i > SON_ADIM) return null;
  if (i === 4) { const tt = awardTotals(r); const req = tt ? requiredApprover(tt.totalTRY) : null; return req?.role || "Onaylayan"; }
  if (i === 6) return "Tedarikçi (teslimat)";
  const rfqs = r.rfqs || [];
  if (i === 2 && rfqs.length && rfqs.some(x => !(r.quotes || []).some(q => q.supplierId === x.supplierId)) && !(r.quotes || []).length) return "Tedarikçi (teklif)";
  return "Satın alma";
}
/** Açık adım: adreste ya da sekmede seçilen, yoksa talebin şimdiki adımı. Eski "sim" ve "decision" bağlantıları karşılığına gider. */
function defaultSection(r: PurchaseRequest): string {
  const i = adimSirasi(r);
  return i < 0 ? "items" : ADIMLAR[Math.min(i, SON_ADIM)]![0];
}
export function talepBolumu(r: PurchaseRequest): string {
  // 3696: Talepler listesi Kalemler adımını açar (satır tıklaması sekmeyi verir); iş satırı (Bugün, Ana sayfa) sıradaki iş adımını açar.
  const tab = V.tab || defaultSection(r);
  const curI = adimSirasi(r);
  return tab === "sim" ? "compare" : tab === "decision" ? (curI >= 4 ? ADIMLAR[Math.min(curI, SON_ADIM)]![0] : "approval") : tab;
}
const DEGISIKLIK_SONUCU: Record<string, string> = { onaysiz: "onaysız değişiklik", onaylandi: "onaylandı", reddedildi: "reddedildi", "geri-alindi": "geri alındı" };
/** 4453: sipariş sayfasının verisi; başlık (ekran/SiparisSayfasi.tsx) ve gövde aynı veriden çizer. Sipariş yoksa ya da verilmemişse null. */
export interface SiparisSayfasiVerisi {
  s: SiparisSatiri; o: OrderInfo;
  /** Aşama şeridi: Sipariş, Teslim, Kalite, Fatura; sira sıradaki aşama, bilgi her aşamanın alt satırı, durdu sürecin durduğu aşama. */
  sira: number; bilgi: (string | null)[]; durdu: number | null;
  ust: string; bolumler: SiparisBolumu[];
  /** 4708: takip okununca dolar; fason adıma bağlı olmayan siparişte null. */
  fason: SiparisFasonu | null;
}
// Kapatmanın günü ve gerekçesi talebin geçmişindedir (sunucu siparisKapat).
function kapatmaHareketi(r: PurchaseRequest, o: OrderInfo): Hareket[] {
  const on = `Sipariş ${o.orderNo || o.poNo} kalanı kapatıldı`;
  return (r.log ?? []).filter((l) => l.t.startsWith(on)).map((l) => ({ zaman: new Date(l.at).toISOString(), baslik: KAPANIS_ADLARI[o.kapanis ?? "kalani"], ayrinti: l.t.slice(on.length).replace(/^: /, "") }));
}
export function siparisSayfasiVerisi(r: PurchaseRequest, qid: string): SiparisSayfasiVerisi | null {
  const orders = awardOrders(r);
  const o = orders.find((x) => x.qid === qid);
  const s = siparisListesi(todayStr()).find((x) => x.anahtar === `${r.id}:${qid}`);
  if (!o || !s || !r.award || !COMMITTED.includes(r.status)) return null;
  const a = r.award;
  const takip = takipParcalari(r, orders, qid);
  const oneri = degisiklikOnerisiHTML(r, onaylayabilir(), r.siparisOnerisi?.onerenId === S.me?.id);
  // Düzenleme başlıktaki "Siparişi düzenle" ile açılır; alanlar, teslim yöntemi ve öteki sipariş işlemleri bu paneldedir.
  const kalemler = (a.lines ?? []).filter((l) => l.quoteId === qid);
  const gelen = kalemler.filter((l) => (l.received ?? 0) >= (l.qty ?? 0)).length;
  const hazir = takip.durum === "hazir";
  const mk = takip.malKabuller ?? [];
  const fason = siparisTakibi(r.id, qid)?.fason ?? null;
  const kalite = `<dl class="sa-si-ozet" aria-label="Kalite özeti"><div><dt class="k">Giriş kalite kontrolü</dt><dd class="v">${o.gkkBekleyen > 0 ? `<span class="flag warn">GKK bekliyor</span>` : o.quality ? esc(QUALITY[o.quality]) : "–"}</dd><dd class="d">${o.gkkBekleyen > 0 ? `${o.gkkBekleyen} parti bekliyor` : "Kalite'de giriş kontrolüyle girilir"}</dd></div>
    <div><dt class="k">Fazla teslim</dt><dd class="v">${o.excess.length ? o.excess.map((f) => `${esc(f.item)}: ${esc(fazlaMetni(f.ozet))}`).join(", ") : "yok"}</dd></div></dl>
    <div class="row"><button class="btn" data-act="order-certs">Sertifikalar ve raporlar</button><span class="small muted">Sertifika ve rapor sipariş satırına bağlanır; belge Çizim Merkezi'nde saklanır.</span></div>`;
  const degisiklikler = r.siparisGecmisi?.[qid]?.degisiklikler ?? [];
  const hareketler: Hareket[] = [
    ...(o.orderDate ? [{ zaman: o.orderDate, baslik: "Sipariş verildi", ayrinti: [o.orderNo, o.poNo ? `dış no ${o.poNo}` : ""].filter(Boolean).join(", ") }] : []),
    ...degisiklikler.filter((d) => d.degisiklikNo !== null && d.degisiklikNo > 0).map((d) => ({ zaman: d.zaman, baslik: `Değişiklik R${String(d.degisiklikNo)}`, ayrinti: [DEGISIKLIK_SONUCU[d.sonuc] ?? d.sonuc, d.gerekce].filter(Boolean).join(", ") })),
    ...mk.map((m) => ({ zaman: m.zaman, baslik: "Mal kabul", ayrinti: [m.malKabulNo, m.irsaliyeNo ? `irsaliye ${m.irsaliyeNo}` : ""].filter(Boolean).join(", ") })),
    ...takip.faturalar.map((f) => ({ zaman: f.belgeTarihi, baslik: "Fatura bağlandı", ayrinti: f.belgeNo ?? "" })),
    ...(o.deliveredDate && !s.kapanis ? [{ zaman: o.deliveredDate, baslik: "Teslim tamamlandı", ayrinti: "" }] : []),
    ...(s.kapanis ? kapatmaHareketi(r, o) : []),
  ];
  const gecmis = degisiklikGecmisiHTML(r, qid);
  const bolumler: SiparisBolumu[] = [
    { anahtar: "kalemler", baslik: "Kalemler", sayi: kalemler.length, icerik: siparisKalemleriHTML(r, { tedarikciSutunu: false, baslik: false, teklifId: qid, ilerleme: true }) || '<p class="small muted">Kalem yok.</p>' },
    ...(fason || (s.fason && !hazir) ? [{ anahtar: "fason" as const, baslik: "Fason gidiş ve dönüş", sayi: fason ? fason.hareketler.length : null, icerik: fason ? fasonSekmesiHTML(fason) : takip.malKabulHTML }] : []),
    { anahtar: "malkabul", baslik: "Mal kabul ve irsaliye", sayi: hazir ? mk.length : null, icerik: takip.malKabulHTML },
    { anahtar: "kalite", baslik: "Kalite", sayi: o.gkkBekleyen > 0 ? o.gkkBekleyen : null, icerik: kalite },
    { anahtar: "fatura", baslik: "Fatura ve ödeme", sayi: hazir ? takip.faturalar.length : null, icerik: `${takip.faturaHTML}<div class="row"><button class="btn" data-act="order-invoices" data-qid="${esc(qid)}">Fatura bağla</button></div>${takip.odemeHTML}` },
    { anahtar: "hareketler", baslik: "Hareketler ve geçmiş", sayi: hareketler.length, icerik: `${hareketlerHTML(hareketler)}${gecmis ? `<details class="adv" data-sa-sd-gecmis-kati><summary>Değişiklik geçmişi (önce ve sonra)</summary>${gecmis}</details>` : ""}<p class="small muted">Talebin bütün geçmişi talep sayfasındadır.</p>` },
  ];
  // Şerit: teslim bitmeden Teslim, GKK bekliyorsa Kalite, fatura yoksa Fatura sıradadır; hepsi bittiyse şerit tamamdır.
  const teslimBitti = !siparisAcikMi(o) || (kalemler.length > 0 && gelen === kalemler.length);
  // Hiç mal gelmeden kapatılan siparişin süreci Teslim'de durur; kalite ve fatura beklenmez.
  const durdu = s.kapanis?.tur === "gelmeden" ? 1 : null;
  const sira = !teslimBitti || durdu !== null ? 1 : o.gkkBekleyen > 0 ? 2 : hazir && !takip.faturalar.length ? 3 : hazir ? 4 : 3;
  const bilgi = [
    s.siparisTarihi ? fmtDate(s.siparisTarihi) : null,
    // Gelen kalem sayısı başlığın Teslim kartındadır (4545); şerit yalnız sırayı ve kapanışı gösterir.
    s.kapanis ? KAPANIS_ADLARI[s.kapanis.tur] : null,
    o.gkkBekleyen > 0 ? `GKK bekliyor, ${o.gkkBekleyen} parti` : o.quality ? QUALITY[o.quality] : null,
    hazir && takip.faturalar.length ? `${takip.faturalar.length} fatura` : null,
  ];
  return { s, o, sira, bilgi, durdu, ust: oneri, bolumler, fason };
}
export function siparisSayfasi(r: PurchaseRequest, qid: string): string | null {
  const d = siparisSayfasiVerisi(r, qid);
  if (!d) return null;
  return siparisSayfasiHTML(`${r.id}:${qid}`, d.ust, d.bolumler, siparisSekmesi(V.siparisSekme));
}
function viewRequest(): string {
  const r = S.requests[V.id!];
  if (!r) return "";
  if (V.siparis && getRole() !== "requester") { const h = siparisSayfasi(r, V.siparis); if (h !== null) return h; }
  if (getRole() === "approver") return onaySayfasiMi(r) ? "" : viewApproval(r).ust;
  if (getRole() === "requester") return viewRequestRequester(r);
  // Satın almacının talep gövdesi yoktur: talep sayfası (talep/TalepSayfasi.tsx) herkesindir, merkez aşamanın sayfasına yönlenir.
  return "";
}
/** Talebin adım şeridi ve başlığı için: adımın kısa bilgisi (liste ve sekme ipucu). */
export function adimBilgisi(r: PurchaseRequest): Record<string, string> {
  const nq = (r.quotes || []).length, nr = (r.rfqs || []).length;
  const kapanis = statuKapanisi(r.statu);
  const tt = r.award ? awardTotals(r) : null;
  const aps = approvalState(r);
  const req = tt ? requiredApprover(tt.totalTRY) : null;
  return {
    items: `${(r.items || []).length} kalem`,
    rfq: nr ? `${nr} tedarikçiden istendi` : "istenmedi",
    quotes: nq ? `${nq} teklif${nr > nq ? ` / ${nr} istendi` : ""}` : nr ? "cevap bekleniyor" : "teklif yok",
    compare: tt ? (tt.x ? supName(tt.x.q) : "kalem bazlı") : "bekliyor",
    approval: aps.state === "approved" || COMMITTED.includes(r.status) ? "onaylandı" : aps.state === "rejected" ? "reddedildi" : r.award ? `${req?.role || "onay"} bekliyor` : "",
    order: COMMITTED.includes(r.status) ? "verildi" : "",
    delivery: r.status === "received" ? (kapanis !== null ? KAPANIS_ADLARI[kapanis].toLocaleLowerCase("tr-TR") : "alındı") : r.status === "ordered" ? "bekleniyor" : "",
  };
}
export { ADIMLAR, kimde };
/**
 * Başlıktaki tutar (3466-3): karar varsa karar tutarı; karar yoksa ve bütün kalemlere teklif veren uygun teklif varsa en iyisinin
 * net bugünkü maliyeti ("Şimdi yapılacak" ile aynı sayı); teklif yoksa son alış fiyatıyla tahmin. Hiçbiri yoksa boş.
 */
export function basliktakiTutar(r: PurchaseRequest): { tur: "karar" | "teklif" | "tahmin"; tl: number } | null {
  const tt = r.award ? awardTotals(r) : null;
  if (tt) return { tur: "karar", tl: tt.totalTRY };
  const ev = (r.quotes || []).length ? evaluate(r) : null;
  const best = ev ? ev.elig.filter(x => x.c.covered === (r.items || []).length).sort((a, b) => a.c.pvTRY - b.c.pvTRY)[0] : undefined;
  if (best) return { tur: "teklif", tl: best.c.pvTRY };
  const est = sum((r.items || []).map(it => { const mid = matOf(it); const st = mid ? matStats(mid) : null; return st && st.last ? st.last.unitTRY * (parseNum(it.qty) || 0) : 0; }));
  return est ? { tur: "tahmin", tl: est } : null;
}
export const TUTAR_ETIKETI: Record<"karar" | "teklif" | "tahmin", string> = { karar: "karar", teklif: "en iyi teklif, net", tahmin: "son alışa göre tahmini" };
/** Başlık satırında kısa sayılar: teklif durumu, tutar, bütçe */
export function headerFacts(r: PurchaseRequest): string[] {
  const out: string[] = [];
  const nq = (r.quotes || []).length, nr = (r.rfqs || []).length;
  out.push(`${nq} teklif${nr ? ` / ${nr} istendi` : ""}`);
  const t = basliktakiTutar(r);
  if (t) out.push(`${TUTAR_ETIKETI[t.tur]} <b class="num">${money(t.tl, "TRY", 0)}</b>`);
  const bu = r.department ? budgetUse(r.department, todayStr().slice(0, 4)) : null;
  if (bu && bu.budget !== null) out.push(`${esc(r.department)} bütçesi ${bu.budget === 0 ? "sıfır" : pct(bu.used / bu.budget * 100)}`);
  if (grupMetni(r)) out.push(esc(grupMetni(r)));
  return out;
}
export function tabLog(r: PurchaseRequest): string {
  const log = (r.log || []).slice().reverse();
  return `<div class="panel"><div class="panel-b">${log.length ? `<ul class="log">${log.map(l => `<li><time>${fmtTs(l.at)}</time><span>${esc(l.t)}${l.by ? `<span class="by"> ${esc(nameOf(l.by))}</span>` : ""}</span></li>`).join("")}</ul>` : '<p class="muted">Bu talepte henüz kayıtlı hareket yok. Teklif, karar, onay ve teslimat adımları burada tarih ve kişiyle birlikte tutulur.</p>'}</div></div>`;
}
/* 3121: kalemin kalite, durum, işlem ve ölçüsü ayrı sütunlarda (1280 ve üstü); daha dar ekranda sütunlar gizlenir, aynı değerler kalem
   hücresinin altında etiketli tek satırdır (tablo yatay kaymaz). Sipariş satırında değer siparişteki kart kopyasındandır (1105 a). */
const OZ_ALANLARI = [["kalite", "Kalite"], ["durum", "Durum"], ["islem", "İşlem"], ["olcu", "Ölçü"], ["aciklama", "Açıklama"]] as const;
const KAYITSIZ = "Sipariş verildiğinde kaydedilmemiş";
export const ozellikBasliklari = (): string => OZ_ALANLARI.map(([, b]) => `<th class="sa-oz">${b}</th>`).join("");
export function ozellikHucreleri(o: MalzemeOzelligi | undefined): string {
  return OZ_ALANLARI.map(([k]) => {
    const v = o?.[k] ?? null;
    if (v !== null) return `<td class="sa-oz" data-sa-oz="${k}"><span class="sa-oz-metin" title="${esc(v)}">${esc(v)}</span></td>`;
    const kayitsiz = o?.kayitsiz === true && (k === "islem" || k === "olcu");
    return `<td class="sa-oz sa-oz-bos" data-sa-oz="${k}"><span class="faint"${kayitsiz ? ` title="${KAYITSIZ}"` : ""}>–</span></td>`;
  }).join("");
}
export function ozellikAlti(o: MalzemeOzelligi | undefined): string {
  const dolu = OZ_ALANLARI.flatMap(([k, b]) => { const v = o?.[k] ?? null; return v === null ? [] : [`${b}: ${esc(v)}`]; });
  return (dolu.length ? `<span class="sub sa-oz-alt" data-sa-oz-alt="">${dolu.join(" · ")}</span>` : "") + ozellikAyrintisi(o);
}
const AYRINTI_SIMGESI = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="${SIMGELER.list}"/></svg>`;
/** 3133: malzeme kartının föyündeki ayrıntılar kalem hücresinde açılır; her genişlikte aynı (betik gerekmez). */
function ozellikAyrintisi(o: MalzemeOzelligi | undefined): string {
  if (!o?.ayrinti.length && !o?.ic?.length) return "";
  // 3706-2: iç alanlar aynı listede (aynı sütun hizası), başlıkla ayrılır; tedarikçiye gitmez.
  const ic = o.ic?.length ? `<dt class="sa-kart-ic-baslik" data-sa-kart-ic="">Satın alma iç bilgisi (tedarikçiye gitmez)</dt>${o.ic.map(x => `<dt>${esc(x.ad)}</dt><dd>${esc(x.deger)}</dd>`).join("")}` : "";
  return `<details class="sa-oz-ayrinti" data-sa-oz-ayrinti=""><summary>${AYRINTI_SIMGESI}<span>Kart ayrıntısı</span></summary><dl>${o.ayrinti.map(x => `<dt>${esc(x.ad)}</dt><dd>${esc(x.deger)}</dd>`).join("")}${ic}</dl></details>`;
}
/** 3100: miktar hücresinde ikinci satır; ayrı sütun açılmaz. */
const karsilikAlti = (it: RequestItem): string => (it.karsilik ? `<span class="sub" data-sa-karsilik="">${esc(it.karsilik)}</span>` : "");
/** 3696: teklif istenen tedarikçiler, istek ve son cevap tarihleri, kimden cevap geldi; teklif istenmemişse boş. */
function teklifIstekOzeti(r: PurchaseRequest): string {
  const rfqs = r.rfqs || [];
  if (!rfqs.length) return "";
  const gelen = (sid: string) => (r.quotes || []).some((q) => q.supplierId === sid);
  return `<ul class="sa-istek-ozeti" data-sa-istek-ozeti="">${rfqs.map((x) => `<li><b>${esc(S.suppliers[x.supplierId]?.name ?? "Silinmiş tedarikçi")}</b> <span class="small muted">${x.sentAt ? `istendi ${fmtDate(x.sentAt)}` : "eklendi, sorulmadı"}${x.dueDate ? `, son cevap ${fmtDate(x.dueDate)}` : ""}</span> ${gelen(x.supplierId) ? '<span class="flag good">teklif geldi</span>' : x.dueDate && x.dueDate < todayStr() ? '<span class="flag bad">süre geçti</span>' : '<span class="flag mute">bekleniyor</span>'}</li>`).join("")}</ul>`;
}
/** 3696: kalemin istenen termini (kalemin kendisi, yoksa talebin) ve ne kadar kaldığı; açık talepte gecikme kırmızı. */
function kalemTerminHucresi(r: PurchaseRequest, it: RequestItem): string {
  const t = it.istenenTermin || r.needDate;
  if (!t) return '<td data-l="İstenen termin"><span class="faint">–</span></td>';
  const d = dayDiff(todayStr(), t), acik = OPEN.includes(r.status) && r.status !== "approval";
  const not = acik ? (d < 0 ? `<span class="flag bad">${-d} gün geçti</span>` : `<span class="sub">${d === 0 ? "bugün" : `${d} gün var`}</span>`) : "";
  return `<td class="num" data-l="İstenen termin" data-sa-kalem-termin="">${fmtDate(t)}${it.istenenTermin ? "" : '<span class="sub">talepten</span>'}${not}</td>`;
}
/** 3696: kalem başına gelen teklif sayısı ve (fiyat görünüyorsa) en düşük birim fiyatı; teklifi düzenle düğmesi Teklifler adımına götürür. */
function kalemTeklifHucresi(r: PurchaseRequest, it: RequestItem, kilit: boolean): string {
  const fiyatli = (r.quotes || []).filter((q) => isNum(q.prices?.[it.id]));
  const istendi = (r.rfqs || []).length;
  const en = fiyatli.length ? fiyatli.reduce((a, q) => (q.prices[it.id]! < a.prices[it.id]! ? q : a)) : null;
  const metin = fiyatli.length ? `${fiyatli.length}${istendi ? ` / ${istendi}` : ""} teklif` : istendi ? `${istendi} istendi, gelmedi` : "istenmedi";
  const duzenle = OPEN.includes(r.status) && yazabilirKisi() ? `<div class="sa-kalem-duzenle"><button class="btn sm ghost" data-act="tab" data-tab="quotes" aria-label="${esc(it.name)} teklifini düzenle">Teklifi düzenle</button></div>` : "";
  return `<td data-l="Teklifler" data-sa-kalem-teklif=""><span>${metin}</span>${en && !kilit ? `<span class="sub" title="${esc(supName(en))}">en düşük ${money(en.prices[it.id]!, en.currency)}</span>` : ""}${duzenle}</td>`;
}
/** Talep edenin kalem tablosu (roles.ts viewRequestRequester). */
export function tabItems(r: PurchaseRequest): string {
  const items = r.items || [], taslak = r.status === "draft";
  if (!items.length) return `<div class="panel">${empty("Kalem yok", "Teklif istemeden önce ne alınacağını miktar ve birimiyle girin.", '<button class="btn primary" data-act="edit-request">Kalem ekle</button>')}</div>`;
  // 3401-1 a: son alış, ortalama teklif ve tahmini tutar sütunları fiyat görmeyene çizilmez; tablonun üstünde kilit notu durur.
  const kilit = fiyatKilitli();
  const onceki = oncekiAlimlar(r);
  const rows = items.map((it, i) => {
    const o = onceki.kalemler[i]!, m = o.malzemeId ? S.materials[o.malzemeId] : null, son = o.sonAlis;
    return `<tr><td class="lead"><b>${m ? matLink(o.malzemeId, it.name) : esc(it.name)}</b>${m ? `<span class="sub">${esc(m.code || "")}${m.category ? ", " + esc(m.category) : ""}</span>` : '<span class="sub">katalogda yok</span>'}${it.spec ? `<span class="sub">${esc(it.spec)}</span>` : ""}${kalemBagMetinleri(it).map(t => `<span class="sub" data-sa-kalem-bagi="">${esc(t)}</span>`).join("")}${ozellikAlti(it.malzeme)}${(it.alternatifler ?? []).map(a => `<span class="sub" data-sa-ak="">${esc(a.ad)}${a.tur === "sartli" ? " (şartlı)" : ""}: ${esc(a.ozet)}</span>`).join("")}</td>
      <td class="r num">${numIn(parseNum(it.qty))} ${esc(it.unit)}${karsilikAlti(it)}</td>
      ${kalemTerminHucresi(r, it)}${kalemTeklifHucresi(r, it, kilit)}
      ${kilit ? "" : `<td class="r num">${son ? `${money(son.unitTRY)}<span class="sub">${esc(son.supplier)}, ${fmtDate(son.date)}</span>` : '<span class="faint">ilk alım</span>'}</td>
      <td class="r num">${isNum(o.ortalama) ? money(o.ortalama) : "–"}${o.teklifKaydi ? `<span class="sub">${o.teklifKaydi} teklif kaydı</span>` : ""}</td>
      <td class="r num">${isNum(o.tahmini) ? money(o.tahmini, "TRY", 0) : "–"}</td>`}</tr>`;
  });
  return `<div class="stack">
  <div class="panel"><div class="panel-h"><h2>Kalemler</h2><span class="sub">${items.length} kalem${onceki.tahminiToplam && !kilit ? ", son fiyatlarla tahmini " + money(onceki.tahminiToplam, "TRY", 0) : ""}</span><span class="spacer"></span>${taslak ? '<button class="btn sm" data-act="edit-request">Kalemleri düzenle</button>' : ""}</div>
    ${kilit ? kilitPaneli("Fiyat sütunları") : ""}<div class="tw"><table class="rt sa-oz-tek"><thead><tr><th>Kalem</th><th class="r">Miktar</th><th>İstenen termin</th><th>Teklifler</th>${kilit ? "" : '<th class="r">Son alış (birim)</th><th class="r">12 ay ort. teklif</th><th class="r">Tahmini tutar</th>'}</tr></thead><tbody>${rows.join("")}</tbody></table></div>${teklifIstekOzeti(r)}${r.notes ? `<div class="panel-f small"><span class="muted">Talep notu:</span> ${esc(r.notes)}</div>` : ""}</div>
  </div>`;
}
export function tabQuotes(r: PurchaseRequest): string {
  const quotes = r.quotes || [], set = settings(), rfqs = r.rfqs || [];
  const pending = rfqs.filter(x => !quotes.some(q => q.supplierId === x.supplierId));
  const rfqPanel = pending.length ? `<div class="callout" data-sa-rfq-bekleyen=""><b>${pending.length} tedarikçiden cevap bekleniyor:</b> ${esc(pending.map(x => S.suppliers[x.supplierId]?.name ?? "Silinmiş tedarikçi").join(", "))}. <button class="btn sm ghost" data-act="tab" data-tab="rfq">Teklif isteklerini aç</button></div>` : "";
  return tabQuotesGovde(r, rfqPanel, quotes, set, rfqs);
}
/** Teklif al adımı (3467): gönderilen isteklerin takibi ve yeni istek (tedarikçi seçimi, e-posta taslağı, PDF form). */
export function tabRfq(r: PurchaseRequest): string {
  if (!(r.items || []).length) return `<div class="panel">${empty("Kalem yok", "Teklif istemeden önce ne alınacağını miktar ve birimiyle girin.", '<button class="btn primary" data-act="edit-request">Kalem ekle</button>')}</div>`;
  const tablo = rfqTablosu(r);
  const form = OPEN.includes(r.status) && S.ready ? rfqPanelHTML(r) : "";
  if (!tablo && !form) return `<div class="panel">${empty("Teklif istenmedi", "Bu talep için tedarikçilerden teklif istenmemiş.")}</div>`;
  return `<div class="stack">${tablo}${form}</div>`;
}
function rfqTablosu(r: PurchaseRequest): string {
  const quotes = r.quotes || [], rfqs = r.rfqs || [];
  const pending = rfqs.filter(x => !quotes.some(q => q.supplierId === x.supplierId));
  return rfqs.length ? `<section class="panel"><div class="panel-h"><h2>Teklif istekleri</h2><span class="sub">${rfqs.length - pending.length}/${rfqs.length} cevap geldi</span><span class="spacer"></span>${pending.length ? '<button class="btn sm" data-act="bulk">Teklifleri gir</button>' : ""}</div>
    <div class="tw"><table class="rt"><thead><tr><th>Tedarikçi</th><th>İstendi</th><th>Son cevap</th><th>Durum</th><th></th></tr></thead><tbody>
    ${rfqs.map(x => { const q = quotes.find(q => q.supplierId === x.supplierId); const late = !q && x.dueDate && x.dueDate < todayStr(); const s = S.suppliers[x.supplierId]; return `<tr><td class="lead">${supLink(x.supplierId, s ? s.name : "Silinmiş tedarikçi")}</td><td class="num">${x.sentAt ? fmtDate(x.sentAt) : "Sorulmadı"}</td><td class="num">${fmtDate(x.dueDate)}</td><td>${q ? `<span class="flag good">cevap geldi ${fmtDate(q.date)}</span>` : late ? '<span class="flag bad">süre geçti</span>' : '<span class="flag mute">bekleniyor</span>'}</td><td class="r acts">${q ? "" : `${belgeEpostasiVar() ? `<button class="btn sm" data-act="belge-eposta" data-sid="${x.supplierId}">E-posta gönder</button> ` : ""}<button class="btn sm" data-act="remind" data-sid="${x.supplierId}">Hatırlatma metni</button> <button class="btn sm" data-act="new-quote" data-sid="${x.supplierId}">Teklifini gir</button>`}</td></tr>`; }).join("")}
    </tbody></table></div></section>` : "";
}
function tabQuotesGovde(r: PurchaseRequest, rfqPanel: string, quotes: Quote[], set: ReturnType<typeof settings>, rfqs: NonNullable<PurchaseRequest["rfqs"]>, salt = false): string {
  if (!salt && OPEN.includes(r.status) && (r.items || []).length) return `<div class="stack">${rfqPanel}${inlineBulkHTML(r)}</div>`;
  if (!quotes.length) return `<div class="stack">${rfqPanel}<div class="panel">${empty("Henüz teklif yok", rfqs.length ? "Tedarikçilerden cevap geldikçe teklifleri girin. Fiyatları Excel sütunundan toplu yapıştırabilirsiniz." : "Önce Teklif al adımında tedarikçilere aynı formatta teklif isteyin; hafıza bu kalemleri daha önce veren tedarikçileri önerir.", `${rfqs.length ? "" : '<button class="btn" data-act="tab" data-tab="rfq">Teklif al adımına git</button>'}<button class="btn" data-act="new-quote" ${(r.items || []).length ? "" : "disabled"}>Tek teklif formu</button><button class="btn primary" data-act="bulk" ${(r.items || []).length ? "" : "disabled"}>Teklifleri gir</button>`)}</div></div>`;
  return `<div class="stack">${rfqPanel}
  <section class="panel"><div class="panel-h"><h2>Alınan teklifler</h2><span class="spacer"></span><button class="btn sm ghost" data-act="new-quote">Tek teklif formu</button><button class="btn sm" data-act="bulk">Teklifleri gir</button></div><div class="tw"><table class="rt"><thead><tr><th>Tedarikçi</th><th class="r">Toplam</th><th>Ödeme ve termin</th><th>Durum</th><th></th></tr></thead><tbody>
  ${quotes.map(q => {
    const c = quoteCalc(r, q, set), v = validity(q), s = S.suppliers[q.supplierId];
    const neg = isNum(q.firstTotal) && q.firstTotal - c.total > 0.005 ? `<span class="sub">ilk teklif ${money(q.firstTotal, q.currency)} ${deltaHTML((c.total - q.firstTotal) / q.firstTotal * 100)}</span>` : "";
    const fl: string[] = [];
    fl.push(q.compliant === false ? '<span class="flag bad">teknik uygun değil</span>' : c.covered < (r.items || []).length ? `<span class="flag warn">${c.covered}/${(r.items || []).length} kalem</span>` : '<span class="flag good">tüm kalemler</span>');
    if (v !== null) fl.push(v < 0 ? '<span class="flag bad">geçerlilik doldu</span>' : v <= 5 ? `<span class="flag warn">geçerlilik ${v} gün</span>` : `<span class="sub">geçerli ${fmtDate(q.validUntil)}</span>`);
    if (s && s.status === "suspended") fl.push('<span class="flag bad">askıda</span>');
    fl.push(...rehberRozetleri(r, q.supplierId));
    return `<tr><td class="lead"><b>${supLink(q.supplierId, supName(q))}</b><span class="sub">${fmtDate(q.date)}${q.revisions ? `, ${q.revisions}. revizyon` : ""}${q.note ? ", " + esc(q.note) : ""}</span></td>
    <td class="r num">${money(c.total, q.currency)}${q.currency !== "TRY" ? `<span class="sub">${money(c.totalTRY)}, kur ${nfx.format(c.rate)}</span>` : ""}${neg}</td>
    <td>${payText(q)}<span class="sub">${isNum(teklifTermini(q)) ? teklifTermini(q) + " gün termin" : "termin yok"}${q.deliveryTerm ? ", " + esc(q.deliveryTerm) : ""}</span></td>
    <td><div class="flags" data-sa-y="47">${fl.join("")}</div></td>
    <td class="acts"><div class="qacts"><button class="btn sm" data-act="edit-quote" data-qid="${q.id}">Düzenle</button><button class="btn sm ghost danger" data-act="del-quote" data-qid="${q.id}" aria-label="Teklifi sil">Sil</button></div></td></tr>`;
  }).join("")}</tbody></table></div></section>
</div>`;
}
export const PRESETS: Record<string, { l: string; d: string; w: Weights }> = {
  balanced: { l: "Dengeli", d: "Maliyet öncelikli, teslim ve güvenilirlik de önemli", w: { cost: 50, lead: 20, supplier: 20, warranty: 10 } },
  price: { l: "Fiyat odaklı", d: "Standart malzeme, acelesi yok", w: { cost: 70, lead: 10, supplier: 15, warranty: 5 } },
  urgent: { l: "Acil ihtiyaç", d: "Hat duruşu riski, zamanında gelmesi şart", w: { cost: 35, lead: 40, supplier: 20, warranty: 5 } },
  trust: { l: "Kalite ve güven", d: "Kritik parça, tedarikçi geçmişi belirleyici", w: { cost: 40, lead: 15, supplier: 35, warranty: 10 } }
};

/* ================= karar, onay, sipariş, teslim ================= */
/** Siparişin Logo durumu (#205 karar 1): durum, gönderildiyse Logo kayıt numarası, hatada metni. İptal varsa onun durumu öne geçer.
 *  Merkez rozeti (logoRozeti) ve sipariş sayfasının başlığı (4453) aynı metni kullanır. */
export interface LogoDurumu { ton: "info" | "mute" | "warn" | "bad" | "good"; metin: string; baslik: string }
export function logoDurumu(l: SiparisLogo | null | undefined): LogoDurumu | null {
  if (!l) return null;
  const r = (ton: LogoDurumu["ton"], metin: string, baslik = ""): LogoDurumu => ({ ton, metin, baslik });
  // 4419: Logo'dan alınan siparişin Logo kuyruğu yoktur (CORE yazmaz); kaynağı ve Logo kaydı görünür.
  if (l.logodanAlindi) return r("info", `Logo'dan alındı${l.kayitNo ? ` (${l.kayitNo})` : ""}`, "Satır, miktar, fiyat, iptal ve kapatma Logo'da yapılır.");
  if (l.iptalDurumu === "gonderildi") return r("mute", `Logo: iptal edildi${l.kayitNo ? ` (${l.kayitNo})` : ""}`);
  if (l.iptalDurumu === "bekliyor") return r("warn", "Logo: iptal bekliyor");
  if (l.iptalDurumu === "hata") return r("bad", "Logo: iptal hatası", l.iptalHata ?? "");
  if (l.kapatmaDurumu === "gonderildi") return r("mute", `Logo: kapatıldı${l.kayitNo ? ` (${l.kayitNo})` : ""}`);
  if (l.kapatmaDurumu === "bekliyor") return r("warn", "Kapatma Logo'ya gidiyor");
  if (l.kapatmaDurumu === "hata") return r("bad", "Logo: kapatma hatası", l.kapatmaHata ?? "");
  const bekletme = logoBekletmeDurumu(l, r);
  if (bekletme) return bekletme;
  if (l.guncellemeDurumu === "bekliyor") return r("warn", `Logo: düzenleme bekliyor${l.kayitNo ? ` (${l.kayitNo})` : ""}`);
  if (l.guncellemeDurumu === "hata") return r("bad", "Logo: düzenleme hatası", l.guncellemeHata ?? "");
  if (l.durum === "gonderildi") return r("good", `Logo: gönderildi${l.kayitNo ? ` (${l.kayitNo})` : ""}`);
  // 4468: hata metni rozette yazılmaz (sayfayı yana uzatıyordu); kısa neden rozette, tam metin ayrıntıda.
  // Kısa neden metnin tamamıysa ayrıntı rozetin tekrarı olur: ayrıntısız düz rozet.
  if (l.durum === "hata") { const k = kisaNeden(l.hata); return r("bad", k ? `Logo: ${k}` : "Logo: gönderilemedi", k && tekCumleMi(l.hata) ? "" : l.hata ?? ""); }
  return r("warn", "Logo: gönderim bekliyor");
}
export function logoRozeti(l: SiparisLogo | null | undefined): string {
  const d = logoDurumu(l);
  if (!d) return "";
  // 4468: ayrıntı rozete basınca açılır (dokunmatikte ipucu okunmaz); HTML ekranında yerleşik açılır kutu.
  return d.baslik ? ` <details class="flag-ayrinti"><summary class="flag ${d.ton}" title="${esc(d.baslik)}">${esc(d.metin)}</summary><span class="flag-ayrinti-metin">${esc(d.baslik)}</span></details>` : ` <span class="flag ${d.ton}">${esc(d.metin)}</span>`;
}
export const BEKLETME_IPUCU = "Logo'da öneri (kesinleşmemiş sipariş) durumunda. CORE MES'te düzenleme ve mal kabul sürer.";
function logoBekletmeDurumu(l: SiparisLogo, r: (ton: LogoDurumu["ton"], metin: string, baslik?: string) => LogoDurumu): LogoDurumu | null {
  if (l.bekletmeDurumu === "hata") return r("bad", l.bekletmeIstegi === "beklet" ? "Logo: bekletme hatası" : "Logo: serbest bırakma hatası", l.bekletmeHata ?? "");
  if (l.bekletmeDurumu === "bekliyor") return r("warn", l.bekletmeIstegi === "beklet" ? "Logo'da bekletme sırada" : "Logo'da serbest bırakma sırada");
  if (l.bekletmeIstegi === "beklet" && l.bekletmeDurumu === "gonderildi") return r("warn", `Logo'da bekletiliyor${l.kayitNo ? ` (${l.kayitNo})` : ""}`, BEKLETME_IPUCU);
  return null;
}
/** Beklet / serbest bırak yalnız Logo'ya gitmiş, iptal ya da kapatılmamış, sırada iş bekletmeyen siparişte. */
export function logoBekletilebilir(l: SiparisLogo | null | undefined): l is SiparisLogo {
  return !!l && l.durum === "gonderildi" && !!l.kayitNo && !l.iptalDurumu && !l.kapatmaDurumu && l.bekletmeDurumu !== "bekliyor";
}
export const logoBekletiliyor = (l: SiparisLogo): boolean => l.bekletmeIstegi === "beklet" && l.bekletmeDurumu !== "hata";
/** Pencerede seçilebilen siparişler: "beklet"te bekletilmeyenler, "serbest"te bekletilenler. */
export function bekletmePenceresiSiparisleri<T extends Pick<OrderInfo, "logo">>(orders: readonly T[], istek: "beklet" | "serbest"): T[] {
  return orders.filter(o => logoBekletilebilir(o.logo) && logoBekletiliyor(o.logo) === (istek === "serbest"));
}
export function logoBekletDugmeleri(orders: readonly Pick<OrderInfo, "logo">[]): string {
  const uygun = orders.filter(o => logoBekletilebilir(o.logo));
  const bekleyen = bekletmePenceresiSiparisleri(orders, "serbest");
  return `${uygun.length > bekleyen.length ? `<button class="btn" data-act="order-logo-hold" title="${esc(BEKLETME_IPUCU)}">Logo'da beklet</button>` : ""}${bekleyen.length ? '<button class="btn" data-act="order-logo-release">Logo\'da serbest bırak</button>' : ""}`;
}
// TMI: teslim stokta mal kabul belgesiyle alınır, kalite GKK adımından gelir; satın almada yalnız görüntülenir (SAT-37, SAT-38).
export function teslimBilgisiHTML(a: { deliveredDate?: string; quality?: Quality; gkkBekleyen?: number; expectedDate?: string }, orders: OrderInfo[], isSplit: boolean): string {
  const fazla = (x: ExcessLine[]) => x.map(f => ` <span class="flag ${f.ozet.durum === "acik" ? "warn" : "mute"}">${esc(f.item)}: ${esc(fazlaMetni(f.ozet))}</span>`).join("");
  // 4046: karar eksikken kalite sonucu gösterilmez; bekleyen GKK satırı sayısı görünür.
  const kaliteHucresi = (kalite: Quality | "" | undefined, bekleyen: number) =>
    bekleyen > 0 ? `<span class="flag warn" data-gkk-bekliyor>GKK bekliyor</span> <span class="xs muted">${bekleyen} parti</span>` : kalite ? esc(QUALITY[kalite]) : "–";
  const satir = (ad: string, teslim: string | undefined, kalite: Quality | "" | undefined, bekleyen: number, beklenen: string | undefined, asim: ExcessLine[]) =>
    `<tr><td>${esc(ad)}</td><td class="num">${fmtDate(beklenen)}</td><td class="num">${teslim ? fmtDate(teslim) : '<span class="muted">Stok mal kabulü bekleniyor</span>'}${fazla(asim)}</td><td>${kaliteHucresi(kalite, bekleyen)}</td></tr>`;
  const govde = isSplit
    ? orders.map(o => satir(supName(o.q), o.deliveredDate, o.quality as Quality | "", o.gkkBekleyen, o.expectedDate, o.excess)).join("")
    : satir(orders[0] ? supName(orders[0].q) : "", a.deliveredDate, a.quality, a.gkkBekleyen ?? 0, a.expectedDate, orders[0]?.excess ?? []);
  return `<div class="tw"><table class="rt"><thead><tr><th>Tedarikçi</th><th>Beklenen</th><th>Teslim</th><th>Kalite</th></tr></thead><tbody>${govde}</tbody></table></div>`;
}

export function summaryText(r: PurchaseRequest): string {
  const ev = evaluate(r), a: Partial<Award> = r.award || {};
  const tt = awardTotals(r);
  const L: string[] = [];
  L.push(`Satın alma karar özeti`);
  L.push(`${r.no}: ${r.title}`);
  if (r.department || r.requester) L.push([r.department ? `Birim: ${r.department}` : "", r.requester ? `Talep eden: ${r.requester}` : "", `Öncelik: ${PRIO[r.priority || "normal"]}`].filter(Boolean).join("   "));
  if (r.needDate) L.push(`İhtiyaç tarihi: ${fmtDate(r.needDate)}`);
  L.push("");
  L.push("Kalemler:");
  (r.items || []).forEach(i => { const mid = matOf(i); const st = mid ? matStats(mid) : null; const prev = st ? st.buys.filter(e => e.reqId !== r.id) : []; const last = prev[prev.length - 1]; L.push(`  - ${i.name}: ${numIn(parseNum(i.qty))} ${i.unit}${last ? ` (son alış ${money(last.unitTRY)}, ${last.supplier})` : ""}`); });
  L.push("");
  if (a.mode === "split") {
    L.push(`Karar: kalem bazlı sipariş, ${tt && tt.plan ? tt.plan.groups.length : ""} tedarikçi`);
    if (tt && tt.plan) tt.plan.groups.forEach(g => {
      const o = awardOrders(r).find(x => x.qid === g.x.q.id);
      L.push(`  ${supName(g.x.q)}${o && siparisEtiketi(o) ? " (" + siparisEtiketi(o) + ")" : ""}: ${g.items.map(it => it.name).join(", ")}; mal ${money(g.goods)}${g.extras > 0.5 ? ` + nakliye ve masraf ${money(g.extras)}` : ""}; ${payText(g.x.q)}, termin ${isNum(teklifTermini(g.x.q)) ? teklifTermini(g.x.q) + " gün" : "-"}`);
    });
    if (tt) { L.push(`Toplam: ${money(tt.totalTRY)} (KDV hariç, nakliye dahil), net bugünkü maliyet ${money(tt.pvTRY)}`); if (tt.ev.split && tt.ev.split.best) L.push(`En uygun tek tedarikçi ${supName(tt.ev.split.best.q)}: ${money(tt.ev.split.bestTotal)} net`); }
  } else if (tt && tt.x) {
    const x = tt.x;
    L.push(`Seçilen tedarikçi: ${supName(x.q)}`);
    L.push(`Tutar: ${money(x.c.total, x.q.currency)}${x.q.currency !== "TRY" ? ` (${money(x.c.totalTRY)}, kur ${nfx.format(x.c.rate)})` : ""}, KDV hariç`);
    L.push(`Ödeme: ${payText(x.q)}   Termin: ${isNum(teklifTermini(x.q)) ? teklifTermini(x.q) + " gün" : "-"}   Teslim: ${x.q.deliveryTerm || "-"}`);
    L.push(`Net bugünkü maliyet: ${money(x.c.pvTRY)}`);
    if (isNum(x.q.firstTotal) && x.q.firstTotal - x.c.total > 0.005) L.push(`Pazarlık kazancı: ${money(x.q.firstTotal - x.c.total, x.q.currency)}`);
  }
  if (tt) { const ap = requiredApprover(tt.totalTRY); if (ap) L.push(`Gereken onay: ${ap.role}`); }
  L.push("");
  L.push(`Değerlendirilen ${ev.all.length} teklif (ağırlıklar: maliyet ${ev.w.cost}, termin ${ev.w.lead}, tedarikçi ${ev.w.supplier}, garanti ${ev.w.warranty}):`);
  ev.ranking.forEach((x, i) => L.push(`  ${i + 1}. ${supName(x.q)}: ${money(x.c.pvTRY)} net, ${isNum(teklifTermini(x.q)) ? teklifTermini(x.q) + " gün" : "termin yok"}, ${payText(x.q)}, puan ${nf0.format(x.score)}`));
  ev.all.filter(x => !ev.elig.includes(x)).forEach(x => L.push(`  -  ${supName(x.q)}: değerlendirme dışı`));
  if (a.reason) { L.push(""); L.push(`Gerekçe: ${a.reason}`); }
  if (a.by) L.push(`Karar veren: ${a.by}`);
  L.push(`Karar tarihi: ${fmtDate(a.decidedAt || todayStr())}`);
  return L.join("\n");
}
