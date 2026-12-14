import type { SiparisLogo } from "#paylasilan/sozlesme/satin-alma.ts";
import type { Award, ExcessLine, MalzemeOzelligi, Priority, PurchaseRequest, Quality, Quote, RequestItem, RequestStatus, Weights } from "./tipler.ts";
import { CRIT, FLOW, OPEN, COMMITTED, PRIO, QUALITY, stLabel } from "./constants.ts";
import { SIMGELER } from "../../../ortak/tasarim/simgeler.ts";
import { kisaNeden, tekCumleMi } from "../../../ortak/arayuz/kisa-neden.ts";
import { S, V, memo, nameOf, settings, teklifToplamaMi, type Page } from "./store.ts";
import { kararVeren, onaylayabilecekler } from "./onaylayan.ts";
import { sonTalepOnayi, talepOnayiHali } from "./talep-onayi.ts";
import { kararAyrintisiHTML, kilitMetni, kurFarkiHTML, onaylayanOzeti } from "./karar-ayrintisi.ts";
import {
  awardTotals, budgetUse, evaluate, lateBy, matOf, matStats, payText, priceHistory, quoteCalc, requiredApprover,
  savingsOf, spendLines, supName, supplierStats, validity, vsLast, fiyatUyarisi, type EvalRow, type Evaluation, type PriceEntry,
  awardOrders, orderDue, itemCost, itemLineCost, planCost, type OrderInfo,
  approvalState, durumEtiketi, gecikenSiparisSayisi, siparisEtiketi, siparisListesi, terminMetni, type SiparisSatiri,
} from "./calc.ts";
import {
  $, $$, addDays, clamp, dayDiff, deltaHTML, esc, fiyatKilitli, fmtDate, fmtTs, isNum, kilitPaneli, money, MONTHS, nf0, nf2, nfx, norm, numIn,
  pad, parseNum, pct, short, sum, todayStr, tsDate, type FormEl,
} from "./util.ts";
import { viewMaterial, viewReports, viewSettings, viewSupplier } from "./memory.ts";
import { siparisTakibiHTML, takipParcalari } from "./takip.ts";
import { inlineBulkHTML, rfqPanelHTML } from "./ui.ts";
import { kalemAdiParcayla, kalemBagMetinleri, parcaAltSatiri, uygulananSatiri } from "./kalem-bagi.ts";
import { grupMetni, ikinciAlimUyarisi } from "./guncelleme-grubu.ts";
import { rehberRozetleri } from "./onayli-ekran.ts";
import { belgeEpostasiVar } from "./belge-epostasi-kopru.ts";
import { getRole, onaylayabilir, viewApproval, viewApprovals, viewRequesterHome, viewRequestRequester } from "./roles.ts";
import { secilemezAlternatif, sonucRozeti } from "./alternatif.ts";
import { alternatifOzetleriniDoldur } from "./alternatif-ozeti.ts";
import { siparisKalemleriHTML } from "./kalem-kalem.ts";
import { siparisIciHTML } from "./siparis-ici.ts";
import { hareketlerHTML, siparisSayfasiHTML, siparisSekmesi, type Hareket, type SiparisBolumu } from "./siparis-sayfasi.ts";
import { ayrilmaBagi, kararSayfasiHTML } from "./karar-matrisi.ts";
import { siparisOnerisiHTML, siparisOzeti, siparisSatirlariHTML, taslak } from "./siparis-satirlari.ts";
import { degisecekSiparisler, degisiklikGecmisiHTML, degisiklikOnerisiHTML, siparisDegistirDugmesi } from "./siparis-degistir.ts";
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
  || (getRole() === "approver" && V.page === "approvals");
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
  alternatifOzetleriniDoldur($("#main"));
  drawCharts();
  AFTER.forEach(fn => fn());
  if ($("#split-sum")) updateSplitSum();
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
        const due = orderDue(o); if (!due || o.deliveredDate) return;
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
  let ySave = 0; reqs.filter(r => r.award && COMMITTED.includes(r.status) && String(r.award.orderDate || r.award.decidedAt || "").startsWith(year)).forEach(r => { const s = savingsOf(r); ySave += s.avg + s.neg; });
  const sst = supplierStats(); const dl = sum(Object.values(sst).map(s => s.deliveries)), ot = sum(Object.values(sst).map(s => s.onTime));
  const al = alerts(), mi = memoryInsights();
  const upcoming = reqs.filter(r => r.status === "ordered").flatMap(r => awardOrders(r).filter(o => !o.deliveredDate && orderDue(o)).map(o => ({ r, o, due: orderDue(o) }))).sort((a, b) => a.due < b.due ? -1 : 1).slice(0, 5);
  const months: string[] = []; for (let i = 5; i >= 0; i--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); months.push(d.getFullYear() + "-" + pad(d.getMonth() + 1)); }
  const mv = months.map(m => ({ m, v: sum(sl.filter(l => l.month === m).map(l => l.amount)) }));
  const recent = [...reqs].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 6);
  return `
  <div class="phead"><div><h1>Satın alma panosu</h1><p class="lead">${new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}. Önce ilgilenmeniz gerekenler, ardından hafızanın söyledikleri.</p></div></div>
  <div class="strip">
    <div><div class="v">${open.length}</div><div class="k">Açık talep</div><div class="d">${urgent ? urgent + " acil" : "acil yok"}</div></div>
    <div><div class="v">${short(mSpend)}</div><div class="k">Bu ay sipariş</div><div class="d">${mOrders} sipariş</div></div>
    <div><div class="v">${short(ySave)}</div><div class="k">${year} tasarrufu</div><div class="d">ortalama teklife göre + pazarlık</div></div>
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
  if (hal) return hal === "reddedildi" ? "Talep sahibi" : "Onaylayan (talep onayı)";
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
/** Talep ayrıntısının seçili adımının içeriği; başlık, adım şeridi ve "Şimdi yapılacak" ortak parçalarla çizilir (2412-2, 2420 a). */
export function talepGovdesi(r: PurchaseRequest): string {
  if (TEK_SAYFA) return tekSayfaHTML(r);
  const sec = talepBolumu(r);
  const iptal = r.status === "cancelled" ? `<div class="callout" data-sa-y="1">Bu talep iptal edildi${r.cancelReason ? ": " + esc(r.cancelReason) : "."} Kayıt ve teklifler hafızada kalır.${ikinciAlimUyarisi(r) ? ` <b>Uyarı:</b> ${esc(ikinciAlimUyarisi(r))}` : ""}</div>` : "";
  let govde: string;
  // 3401-1 a: teklif girişi, karşılaştırma ve karar/onay adımı fiyat taşır; fiyat görmeyen okuyucuya kilit paneli çizilir.
  // 4442: Teklif adımı ortak parçalarla çizilir (TalepAyrinti içinde teklif tablosu); merkezin gövdesi boş kalır.
  if (sec === "rfq" || sec === "quotes") govde = "";
  else if (fiyatKilitli() && (sec === "compare" || sec === "approval")) govde = kilitPaneli("Teklif ve karar fiyatları");
  else if (sec === "items") govde = tabItems(r);
  else if (sec === "compare") {
    // 3590 (D): teklifler, kalem fiyatları, şartlar ve dağıtma tek tabloda; karar alttaki tek çubukta (karar-matrisi.ts).
    govde = evaluate(r).elig.length ? kararSayfasiHTML(r) : tabCompare(r);
  } else if (sec === "approval" || sec === "order" || sec === "delivery") govde = tabDecision(r, sec);
  else govde = tabLog(r);
  return `${iptal}${sec === "compare" ? "" : ayrilmaBagi(r)}<div class="sa-adim-govde" data-sec="${sec}">${govde}</div>`;
}
/* 4438 b (kullanıcı 13:20Z): talep adım adım değil, tek sayfadır. Bölümler talebin akış sırasıyla alt alta durur; talebin geldiği
   bölüm açık, bitenler tek satırlık özetle kapalı (basınca açılır), gelinmemiş olanlar soluk tek satır. Bölüm içerikleri eski adımların
   aynısıdır (kural ve düğmeler değişmez); yalnız açık bölüm çizilir. */
const TEK_BOLUMLER: readonly (readonly [anahtar: string, baslik: string, adimlar: readonly string[]])[] = [
  ["kalemler", "Kalemler", ["items"]],
  ["teklifler", "Tedarikçiler ve teklifler", ["rfq", "quotes", "compare"]],
  ["onay", "Karar ve onay", ["approval"]],
  ["siparis", "Sipariş", ["order"]],
  ["teslim", "Teslim ve değerlendirme", ["delivery"]],
  ["gecmis", "Geçmiş", ["log"]],
];
/** Adımın tek sayfadaki bölümü. "decision" (eski bağlantı ve "Siparişi aç") karar sonrası talepte talebin geldiği adımdır. */
export function tekBolumu(adim: string, r?: PurchaseRequest): string {
  const i = r ? adimSirasi(r) : -1;
  const a = adim === "sim" ? "compare" : adim === "decision" ? (i > SON_ADIM ? "delivery" : i >= 5 ? "order" : "approval") : adim;
  return TEK_BOLUMLER.find(([, , x]) => x.includes(a))?.[0] ?? "kalemler";
}
const tekAcik = new Map<string, Set<string>>();
/** Kullanıcının açıp kapadığı bölümler; ilk açılışta talebin bulunduğu bölüm açıktır. Eylemle ya da listeden gelinen bölüm (V.tab) de açılır. */
function acikBolumler(r: PurchaseRequest): Set<string> {
  let a = tekAcik.get(r.id);
  if (!a) { a = new Set([tekBolumu(defaultSection(r), r)]); tekAcik.set(r.id, a); }
  if (V.tab) a.add(tekBolumu(V.tab, r));
  return a;
}
export const tekBolumAcik = (r: PurchaseRequest, k: string): boolean => TEK_SAYFA && acikBolumler(r).has(k);
export function tekBolumAcKapa(r: PurchaseRequest, k: string): void {
  const a = acikBolumler(r);
  if (a.has(k)) { a.delete(k); if (V.tab && tekBolumu(V.tab, r) === k) V.tab = null; } else a.add(k);
}
// 4438 b: tedarikçiler, teklif isteme (form, e-posta), toplu giriş, karşılaştırma ve seçim 4442'nin teklif tablosudur
// (TeklifToplamaGovdesi). Merkez HTML'i yalnız yerini bırakır; React gövdesi kalıcı düğümle buraya taşınır (ekran/TekSayfaTeklif.tsx).
// Kalem bölme (3442-5), parçalı karar ve karşılaştırma ayrıntısı yalnız karar tablosundadır (karar-matrisi.ts); tablonun altında
// katlı durur, "Karşılaştırmayı gör" ile açık gelir. Fiyat görmeyene katlı tablo çizilmez (teklif tablosu kendi kilit notunu yazar).
/** 4467 D4a: ayrıntılı karşılaştırma ve kalem bölme (karar tablosu); teklif toplama sayfasında da katlı durur. Fiyat görmeyene ve teklifsiz talepte boş. */
export function ayrintiliKararHTML(r: PurchaseRequest): string {
  if (fiyatKilitli() || !(r.quotes || []).length) return "";
  return evaluate(r).elig.length ? kararSayfasiHTML(r, true) : tabCompare(r);
}
function tekliflerIcerigi(r: PurchaseRequest): string {
  const kok = '<div class="sa-tek-teklif" data-tek-teklif-kok></div>';
  const karar = ayrintiliKararHTML(r);
  if (!karar) return kok;
  return `${kok}<details class="adv sa-tek-karar"${V.tab === "compare" ? " open" : ""}><summary>Ayrıntılı karşılaştırma ve kalem bölme</summary>${karar}</details>`;
}
function tekBolumIcerigi(r: PurchaseRequest, k: string): string {
  const kilit = fiyatKilitli();
  switch (k) {
    case "kalemler": return tabItems(r);
    case "teklifler": return tekliflerIcerigi(r);
    case "onay": return kilit ? kilitPaneli("Teklif ve karar fiyatları") : tabDecision(r, "approval");
    case "siparis": return tabDecision(r, "order");
    case "teslim": return tabDecision(r, "teslim");
    default: return tabLog(r);
  }
}
const BEKLEYEN_NOTU: Record<string, string> = { teklifler: "kalemlerden sonra", onay: "seçim onaya gönderilince", siparis: "onaydan sonra", teslim: "siparişten sonra" };
export function tekSayfaHTML(r: PurchaseRequest): string {
  const curI = adimSirasi(r);
  const bilgi = adimBilgisi(r);
  const acik = acikBolumler(r);
  const iptal = r.status === "cancelled";
  const bolumler = TEK_BOLUMLER.map(([k, baslik, adimlar]) => {
    const sira = adimlar.map((a) => ADIMLAR.findIndex(([x]) => x === a)).filter((i) => i >= 0);
    const ilk = sira.length ? Math.min(...sira) : 0, son = sira.length ? Math.max(...sira) : 0;
    const ulasti = k === "gecmis" || iptal || curI < 0 || ilk <= curI;
    const hal = k === "gecmis" ? "gecmis" : iptal ? "bitti" : curI > son ? "bitti" : ulasti ? "simdi" : "bekliyor";
    const ozet = k === "gecmis" ? `${(r.log || []).length} kayıt` : adimlar.map((a) => bilgi[a]).filter(Boolean).join(", ");
    const isaret = hal === "bitti" ? `<span class="sa-tek-isaret" data-hal="bitti" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="${SIMGELER.check ?? ""}"/></svg></span>` : hal === "simdi" ? '<span class="sa-tek-isaret" data-hal="simdi" aria-hidden="true"></span>' : '<span class="sa-tek-isaret" aria-hidden="true"></span>';
    if (!ulasti) return `<section class="sa-tek-bolum" data-tek-bolum="${k}" data-hal="bekliyor"><h2 class="sa-tek-h"><span class="sa-tek-bas">${isaret}<span class="sa-tek-ad">${baslik}</span><span class="sub">${BEKLEYEN_NOTU[k] ?? ""}</span></span></h2></section>`;
    const ac = acik.has(k);
    return `<section class="sa-tek-bolum" data-tek-bolum="${k}" data-hal="${hal}"${ac ? " data-acik" : ""}>
      <h2 class="sa-tek-h"><button type="button" class="sa-tek-bas" data-act="tek-bolum" data-bolum="${k}" aria-expanded="${ac}">${isaret}<span class="sa-tek-ad">${baslik}</span><span class="sub">${esc(ozet)}</span><span class="sa-tek-ok" aria-hidden="true"></span></button></h2>
      ${ac ? `<div class="sa-tek-ic">${tekBolumIcerigi(r, k)}</div>` : ""}</section>`;
  });
  const uyari = iptal ? `<div class="callout" data-sa-y="1">Bu talep iptal edildi${r.cancelReason ? ": " + esc(r.cancelReason) : "."} Kayıt ve teklifler hafızada kalır.${ikinciAlimUyarisi(r) ? ` <b>Uyarı:</b> ${esc(ikinciAlimUyarisi(r))}` : ""}</div>` : "";
  return `${uyari}${ayrilmaBagi(r)}<div class="sa-tek-sayfa sa-adim-govde" data-sec="${talepBolumu(r)}">${bolumler.join("")}</div>`;
}
const DEGISIKLIK_SONUCU: Record<string, string> = { onaysiz: "onaysız değişiklik", onaylandi: "onaylandı", reddedildi: "reddedildi", "geri-alindi": "geri alındı" };
/** 4453: tek siparişin sayfası (Siparişler listesinden). Sipariş yoksa ya da verilmemişse null: talebin sayfası çizilir. */
/** 4453: sipariş sayfasının verisi; başlık (ekran/TalepAyrinti.tsx) ve gövde aynı veriden çizer. Sipariş yoksa ya da verilmemişse null. */
export interface SiparisSayfasiVerisi {
  s: SiparisSatiri; o: OrderInfo;
  /** Aşama şeridi: Sipariş, Teslim, Kalite, Fatura; sira sıradaki aşama, bilgi her aşamanın alt satırı. */
  sira: number; bilgi: (string | null)[];
  ust: string; bolumler: SiparisBolumu[];
}
export function siparisSayfasiVerisi(r: PurchaseRequest, qid: string): SiparisSayfasiVerisi | null {
  const orders = awardOrders(r);
  const o = orders.find((x) => x.qid === qid);
  const s = siparisListesi(todayStr()).find((x) => x.anahtar === `${r.id}:${qid}`);
  if (!o || !s || !r.award || !COMMITTED.includes(r.status)) return null;
  const a = r.award;
  const isSplit = a.mode === "split";
  const takip = takipParcalari(r, orders, qid);
  const oneri = degisiklikOnerisiHTML(r, onaylayabilir(), r.siparisOnerisi?.onerenId === S.me?.id);
  // Düzenleme başlıktaki "Siparişi düzenle" ile açılır; alanlar, teslim yöntemi ve öteki sipariş işlemleri bu paneldedir.
  const duzenle = V.siparisDuzenle
    ? `<section class="panel sa-si sa-sp-duzenle" data-sp-duzenle aria-label="Siparişi düzenle"><div class="panel-h"><h2>Siparişi düzenle</h2></div><div class="panel-b stack">
      ${siparisBasligiHTML(r, [o])}${isSplit ? ordersFormHTML(r, [o]) : singleOrderHTML(r, a, false)}${teslimYontemiHTML(r)}
      <div class="row sa-sp-eylem"><button class="btn primary" data-act="place-order">Kaydet</button><button type="button" class="btn ghost" data-act="si-vazgec">Vazgeç</button>${digerIslemlerHTML(r, [o])}</div></div></section>`
    : "";
  const kalemler = (a.lines ?? []).filter((l) => l.quoteId === qid);
  const gelen = kalemler.filter((l) => (l.received ?? 0) >= (l.qty ?? 0)).length;
  const hazir = takip.durum === "hazir";
  const mk = takip.malKabuller ?? [];
  const kalite = `<dl class="sa-si-ozet" aria-label="Kalite özeti"><div><dt class="k">Giriş kalite kontrolü</dt><dd class="v">${o.gkkBekleyen > 0 ? `<span class="flag warn">GKK bekliyor</span>` : o.quality ? esc(QUALITY[o.quality]) : "–"}</dd><dd class="d">${o.gkkBekleyen > 0 ? `${o.gkkBekleyen} parti bekliyor` : "Kalite'de giriş kontrolüyle girilir"}</dd></div>
    <div><dt class="k">Fazla teslim</dt><dd class="v">${o.excess.length ? o.excess.map((f) => `${esc(f.item)} +${numIn(f.qty)} ${esc(f.unit)}`).join(", ") : "yok"}</dd></div></dl>
    <div class="row"><button class="btn" data-act="order-certs">Sertifikalar ve raporlar</button><span class="small muted">Sertifika ve rapor sipariş satırına bağlanır; belge Çizim Merkezi'nde saklanır.</span></div>`;
  const degisiklikler = r.siparisGecmisi?.[qid]?.degisiklikler ?? [];
  const hareketler: Hareket[] = [
    ...(o.orderDate ? [{ zaman: o.orderDate, baslik: "Sipariş verildi", ayrinti: [o.orderNo, o.poNo ? `dış no ${o.poNo}` : ""].filter(Boolean).join(", ") }] : []),
    ...degisiklikler.filter((d) => d.degisiklikNo !== null && d.degisiklikNo > 0).map((d) => ({ zaman: d.zaman, baslik: `Değişiklik R${String(d.degisiklikNo)}`, ayrinti: [DEGISIKLIK_SONUCU[d.sonuc] ?? d.sonuc, d.gerekce].filter(Boolean).join(", ") })),
    ...mk.map((m) => ({ zaman: m.zaman, baslik: "Mal kabul", ayrinti: [m.malKabulNo, m.irsaliyeNo ? `irsaliye ${m.irsaliyeNo}` : ""].filter(Boolean).join(", ") })),
    ...takip.faturalar.map((f) => ({ zaman: f.belgeTarihi, baslik: "Fatura bağlandı", ayrinti: f.belgeNo ?? "" })),
    ...(o.deliveredDate ? [{ zaman: o.deliveredDate, baslik: "Teslim tamamlandı", ayrinti: "" }] : []),
  ];
  const gecmis = degisiklikGecmisiHTML(r, qid);
  const bolumler: SiparisBolumu[] = [
    { anahtar: "kalemler", baslik: "Kalemler", sayi: kalemler.length, icerik: siparisKalemleriHTML(r, { tedarikciSutunu: false, baslik: false, teklifId: qid }) || '<p class="small muted">Kalem yok.</p>' },
    { anahtar: "malkabul", baslik: "Mal kabul ve irsaliye", sayi: hazir ? mk.length : null, icerik: takip.malKabulHTML },
    { anahtar: "kalite", baslik: "Kalite", sayi: o.gkkBekleyen > 0 ? o.gkkBekleyen : null, icerik: kalite },
    { anahtar: "fatura", baslik: "Fatura ve ödeme", sayi: hazir ? takip.faturalar.length : null, icerik: `${takip.faturaHTML}<div class="row"><button class="btn" data-act="order-invoices" data-qid="${esc(qid)}">Fatura bağla</button></div>${takip.odemeHTML}` },
    { anahtar: "hareketler", baslik: "Hareketler ve geçmiş", sayi: hareketler.length, icerik: `${hareketlerHTML(hareketler)}${gecmis ? `<details class="adv" data-sa-sd-gecmis-kati><summary>Değişiklik geçmişi (önce ve sonra)</summary>${gecmis}</details>` : ""}<p class="small muted">Talebin bütün geçmişi talep sayfasındadır.</p>` },
  ];
  // Şerit: teslim bitmeden Teslim, GKK bekliyorsa Kalite, fatura yoksa Fatura sıradadır; hepsi bittiyse şerit tamamdır.
  const teslimBitti = !!o.deliveredDate || (kalemler.length > 0 && gelen === kalemler.length);
  const sira = !teslimBitti ? 1 : o.gkkBekleyen > 0 ? 2 : hazir && !takip.faturalar.length ? 3 : hazir ? 4 : 3;
  const bilgi = [
    s.siparisTarihi ? fmtDate(s.siparisTarihi) : null,
    kalemler.length ? `${gelen}/${kalemler.length} kalem geldi` : null,
    o.gkkBekleyen > 0 ? `GKK bekliyor, ${o.gkkBekleyen} parti` : o.quality ? QUALITY[o.quality] : null,
    hazir && takip.faturalar.length ? `${takip.faturalar.length} fatura` : null,
  ];
  return { s, o, sira, bilgi, ust: `${oneri}${duzenle}`, bolumler };
}
export function siparisSayfasi(r: PurchaseRequest, qid: string): string | null {
  const d = siparisSayfasiVerisi(r, qid);
  if (!d) return null;
  return siparisSayfasiHTML(`${r.id}:${qid}`, d.ust, d.bolumler, siparisSekmesi(V.siparisSekme));
}
function viewRequest(): string {
  const r = S.requests[V.id!];
  if (!r) return "";
  if (V.siparis && TEK_SAYFA && getRole() !== "requester") { const h = siparisSayfasi(r, V.siparis); if (h !== null) return h; }
  if (getRole() === "approver") return viewApproval(r);
  if (getRole() === "requester") return viewRequestRequester(r);
  return talepGovdesi(r);
}
/** 4438 b: talep ayrıntısı tek sayfa (bölümler alt alta); kapatılırsa eski adım adım gövde çizilir (testler ve geri dönüş için). */
export let TEK_SAYFA = true;
export const tekSayfaAyarla = (v: boolean): void => { TEK_SAYFA = v; };
/** Talebin adım şeridi ve başlığı için: adımın kısa bilgisi (liste ve sekme ipucu). */
export function adimBilgisi(r: PurchaseRequest): Record<string, string> {
  const nq = (r.quotes || []).length, nr = (r.rfqs || []).length;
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
    delivery: r.status === "received" ? "alındı" : r.status === "ordered" ? "bekleniyor" : "",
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
  if (bu && bu.budget) out.push(`${esc(r.department)} bütçesi ${pct(bu.used / bu.budget * 100)}`);
  if (grupMetni(r)) out.push(esc(grupMetni(r)));
  return out;
}
/** Talep işlemleri menüsü: işlem adı, başlık, tehlikeli mi. */
export function talepIslemleri(r: PurchaseRequest): [act: string, baslik: string, tehlike?: true][] {
  const open = OPEN.includes(r.status);
  return [
    ["req-edit", "Talebi düzenle"],
    ...(open && (r.items || []).length ? [["rfq", "Teklif iste"] as [string, string]] : []),
    ...(r.award ? [["approval-form", "Onay formunu göster"] as [string, string]] : []),
    // 2413 a: durum elle seçilmez; iptal edilen talebin tek işi "İptali geri al"dır, sıradaki iş olarak başlıkta durur (nextStep).
    ...(r.status !== "cancelled" && r.status !== "received" ? [["req-cancel", "Talebi iptal et", true] as [string, string, true]] : []),
    ...(r.status === "draft" ? [["req-delete", "Talebi sil", true] as [string, string, true]] : []),
  ];
}
/* talebin bulunduğu aşamaya göre tek, net bir sonraki adım */
export type NextBtn = [act: string, label: string, primary: number, tab?: string];
export function nextStep(r: PurchaseRequest): { cls: string; t: string; s: string; b: NextBtn[] } {
  const set = settings(), items = (r.items || []).length, q = (r.quotes || []).length, rfqs = r.rfqs || [];
  const pending = rfqs.filter(x => !(r.quotes || []).some(qq => qq.supplierId === x.supplierId));
  const a = r.award, ap = a && (a.approvals || []).slice(-1)[0];
  if (r.status === "cancelled") {
    // 2876 (Arayüz N1): grupta alım yapılmışsa geri alma engellenmez ama birincil iş değildir; önce gruptaki sipariş denetlenir.
    const risk = ikinciAlimUyarisi(r);
    return risk
      ? { cls: "warn", t: "İptali geri almadan önce gruptaki alımı denetleyin", s: [r.cancelReason, `Uyarı: ${risk}`].filter(Boolean).join(" "), b: [["req-uncancel", "İptali geri al", 0]] }
      : { cls: "done", t: "Talep iptal edildi", s: r.cancelReason || "Kayıt ve teklifler hafızada kalır.", b: [["req-uncancel", "İptali geri al", 1]] };
  }
  // 4416 a: talep onayı bitmeden satın alma teklif istemez; düğme yok.
  const hal = talepOnayiHali(r);
  if (hal === "reddedildi") return { cls: "bad", t: "Talep onayında reddedildi", s: `Ret notu: ${sonTalepOnayi(r)?.notlar ?? ""}. Talep sahibi düzeltip yeniden gönderir.`, b: [] };
  if (hal === "bekliyor") return { cls: "warn", t: "Talep onayı bekleniyor", s: "Onaylanınca teklif istenebilir; o zamana kadar teklif istenmez.", b: [] };
  if (!items) return { cls: "warn", t: "Kalemleri ekleyin", s: "Ne alınacağını miktar ve birimiyle girin.", b: [["edit-request", "Kalem ekle", 1]] };
  if (r.status === "received") return a && !a.lessons ? { cls: "done", t: "Alım tamamlandı", s: "Bir sonraki alıma not bırakın: neler iyi gitti, neye dikkat edilmeli?", b: [["tab", "Not ekle", 0, "decision"]] } : { cls: "done", t: "Alım tamamlandı", s: a && a.deliveredDate ? `Teslim ${fmtDate(a.deliveredDate)}${a.quality ? ", kalite: " + QUALITY[a.quality as Quality] : ""}` : "", b: [] };
  if (r.status === "ordered") {
    const os = awardOrders(r), wait = os.filter(o => !o.deliveredDate);
    const lateO = wait.filter(o => orderDue(o) && dayDiff(todayStr(), orderDue(o)) < 0);
    const next = wait.map(o => orderDue(o)).filter(Boolean).sort()[0];
    const head = os.length > 1 ? `${os.length - wait.length}/${os.length} sipariş teslim alındı` : "Teslimat bekleniyor";
    return { cls: lateO.length ? "bad" : "", t: lateO.length ? `${lateO.map(o => supName(o.q)).join(", ")} teslimatı gecikti` : head, s: next ? `Sıradaki beklenen teslim ${fmtDate(next)}${os.length > 1 ? "; bekleyenler: " + wait.map(o => supName(o.q)).join(", ") : a && siparisEtiketi(a) ? ", sipariş " + siparisEtiketi(a) : ""}` : "", b: [["tab", "Siparişi aç", 1, "decision"]] };
  }
  const aps = approvalState(r);
  if (aps.state === "rejected") return { cls: "bad", t: "Karar reddedildi", s: `${aps.last?.name || "Onaylayan"}: ${aps.last?.note || "gerekçe yazılmadı"}. Kararı gözden geçirip yeniden onaya gönderin.`, b: [["tab", "Kararı gözden geçir", 1, "compare"]] };
  if (a && ap && aps.state === "approved") return { cls: "", t: "Onaylandı, siparişi verin", s: `${ap.name || "Onaylayan"} onayladı. Sipariş verildiğinde kurlar sabitlenir.`, b: [["tab", "Sipariş ver", 1, "decision"]] };
  if (a) { const tt = awardTotals(r); const req = tt ? requiredApprover(tt.totalTRY) : null; return { cls: "warn", t: "Onay bekleniyor", s: `${[req ? req.role + " onayı gerekli" : "", tt ? money(tt.totalTRY, "TRY", 0) : ""].filter(Boolean).join(", ")}. Karar özetini onaylayana gönderebilirsiniz.`.replace(/^\. /, ""), b: [["tab", "Onay ekranı", 1, "decision"], ["copy-summary", "Özeti kopyala", 0]] }; }
  if (!rfqs.length && !q) return { cls: "", t: "Tedarikçilerden teklif isteyin", s: "Hafıza bu kalemleri daha önce veren tedarikçileri önerir; hepsine aynı formatta soru gider.", b: [["rfq", "Tedarikçi ekle", 1], ["bulk", "Elimde teklifler var", 0]] };
  const ev = q ? evaluate(r) : null;
  if (!ev || !ev.elig.length) return { cls: "", t: pending.length ? `${pending.length} tedarikçiden cevap bekleniyor` : "Teklifleri girin", s: pending.length ? pending.map(x => (S.suppliers[x.supplierId] || {}).name).filter(Boolean).join(", ") : "", b: ([["bulk", "Teklifleri gir", 1], pending.length ? ["tab", "Hatırlat", 0, "rfq"] : null] as (NextBtn | null)[]).filter((x): x is NextBtn => !!x) };
  if (ev.elig.length < set.minQuotes && pending.length) return { cls: "warn", t: `${ev.elig.length} teklif geldi, ${pending.length} cevap bekleniyor`, s: `En az ${set.minQuotes} teklifle karar vermek önerilir. Beklemek istemiyorsanız şimdiki tekliflerle karar verebilirsiniz.`, b: [["bulk", "Teklifleri gir", 1], ["tab", "Hatırlat", 0, "rfq"], ["tab", "Karşılaştır", 0, "compare"]] };
  const top = ev.ranking[0]!;
  return { cls: "", t: `Karar verin: önerilen ${supName(top.q)}`, s: `${ev.elig.length} teklif karşılaştırıldı, net maliyet ${money(top.c.pvTRY, "TRY", 0)}, puan ${nf0.format(top.score)}.`, b: [["tab", "Karşılaştırmayı gör", 1, "compare"], ["pick-top", "Önerileni seç", 0]] };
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
/** simple: talep eden ve onaylayan için sade liste (hafıza paneli ve satın alma düzenlemesi yok) */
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
  const duzenle = OPEN.includes(r.status) ? `<div class="sa-kalem-duzenle"><button class="btn sm ghost" data-act="tab" data-tab="quotes" aria-label="${esc(it.name)} teklifini düzenle">Teklifi düzenle</button></div>` : "";
  return `<td data-l="Teklifler" data-sa-kalem-teklif=""><span>${metin}</span>${en && !kilit ? `<span class="sub" title="${esc(supName(en))}">en düşük ${money(en.prices[it.id]!, en.currency)}</span>` : ""}${duzenle}</td>`;
}
export function tabItems(r: PurchaseRequest, simple = false): string {
  const items = r.items || [];
  if (!items.length) return `<div class="panel">${empty("Kalem yok", "Teklif istemeden önce ne alınacağını miktar ve birimiyle girin.", '<button class="btn primary" data-act="edit-request">Kalem ekle</button>')}</div>`;
  const prevSup: Record<string, { id: string; name: string; items: Set<string>; wins: number }> = {}; const lessons: { r: PurchaseRequest; t: string }[] = [];
  let est = 0;
  // 3401-1 a: son alış, ortalama teklif ve tahmini tutar sütunları fiyat görmeyene çizilmez; tablonun üstünde kilit notu durur.
  const kilit = fiyatKilitli();
  const rows = items.map(it => {
    const mid = matOf(it), m = mid ? S.materials[mid] : null, st = mid ? matStats(mid) : null;
    const prev = st ? st.buys.filter(e => e.reqId !== r.id) : [];
    const last = prev[prev.length - 1];
    if (last) est += last.unitTRY * (parseNum(it.qty) || 0);
    if (st) st.suppliers.forEach(s => { prevSup[s.supplierId] = prevSup[s.supplierId] || { id: s.supplierId, name: s.name, items: new Set(), wins: 0 }; prevSup[s.supplierId]!.items.add(it.name); prevSup[s.supplierId]!.wins += s.wins; });
    if (mid) Object.values(S.requests).forEach(o => { if (o.id !== r.id && o.award && o.award.lessons && (o.items || []).some(x => matOf(x) === mid)) lessons.push({ r: o, t: o.award.lessons! }); });
    return `<tr><td class="lead"><b>${m ? matLink(mid, it.name) : esc(it.name)}</b>${m ? `<span class="sub">${esc(m.code || "")}${m.category ? ", " + esc(m.category) : ""}</span>` : '<span class="sub">katalogda yok</span>'}${it.spec ? `<span class="sub">${esc(it.spec)}</span>` : ""}${kalemBagMetinleri(it).map(t => `<span class="sub" data-sa-kalem-bagi="">${esc(t)}</span>`).join("")}${ozellikAlti(it.malzeme)}${!simple && it.materialId ? `<span class="sub" data-sa-alt-ozet="${esc(it.id)}" data-sa-alt-talep="${esc(r.id)}">Alternatif: –</span>` : ""}${(it.alternatifler ?? []).map(a => `<span class="sub" data-sa-ak="">${esc(a.ad)}${a.tur === "sartli" ? " (şartlı)" : ""}: ${esc(a.ozet)}</span>`).join("")}</td>
      <td class="r num">${numIn(parseNum(it.qty))} ${esc(it.unit)}${karsilikAlti(it)}</td>
      ${kalemTerminHucresi(r, it)}${kalemTeklifHucresi(r, it, kilit)}
      ${kilit ? "" : `<td class="r num">${last ? `${money(last.unitTRY)}<span class="sub">${esc(last.supplier)}, ${fmtDate(last.date)}</span>` : '<span class="faint">ilk alım</span>'}</td>
      <td class="r num">${st && isNum(st.avgTRY) ? money(st.avgTRY) : "–"}${st && st.quotes ? `<span class="sub">${st.quotes} teklif kaydı</span>` : ""}</td>
      <td class="r num">${last ? money(last.unitTRY * (parseNum(it.qty) || 0), "TRY", 0) : "–"}</td>`}</tr>`;
  });
  const ps = Object.values(prevSup).sort((a, b) => b.wins - a.wins);
  const uniq: { r: PurchaseRequest; t: string }[] = []; const seen = new Set<string>(); lessons.forEach(l => { if (!seen.has(l.r.id)) { seen.add(l.r.id); uniq.push(l); } });
  return `<div class="stack">
  <div class="panel"><div class="panel-h"><h2>Kalemler</h2><span class="sub">${items.length} kalem${est && !kilit ? ", son fiyatlarla tahmini " + money(est, "TRY", 0) : ""}</span><span class="spacer"></span>${simple && r.status !== "draft" ? "" : `<button class="btn sm" data-act="edit-request">Düzenle</button>`}</div>
    ${kilit ? kilitPaneli("Fiyat sütunları") : ""}<div class="tw"><table class="rt sa-oz-tek"><thead><tr><th>Kalem</th><th class="r">Miktar</th><th>İstenen termin</th><th>Teklifler</th>${kilit ? "" : '<th class="r">Son alış (birim)</th><th class="r">12 ay ort. teklif</th><th class="r">Tahmini tutar</th>'}</tr></thead><tbody>${rows.join("")}</tbody></table></div>${teklifIstekOzeti(r)}${r.notes ? `<div class="panel-f small"><span class="muted">Talep notu:</span> ${esc(r.notes)}</div>` : ""}</div>
  ${!simple && (ps.length || uniq.length) ? `<div class="callout memory"><h3>Hafıza bu kalemler hakkında ne diyor</h3>
    ${ps.length ? `<p class="small" data-sa-y="5">Bu kalemler için daha önce teklif veren tedarikçiler:</p><div class="chips" data-sa-y="20">${ps.map(p => `<button class="chip" data-act="open-sup" data-id="${p.id}">${esc(p.name)}${p.wins ? ` <span class="faint">${p.wins} kez seçildi</span>` : ""}</button>`).join("")}</div>` : ""}
    ${uniq.length ? `<p class="small" data-sa-y="14">Önceki alımlardan notlar:</p>${uniq.slice(0, 4).map(l => `<div class="note" data-sa-y="20"><span class="xs muted">${esc(l.r.no)}, ${esc(l.r.title)}</span><br>${esc(l.t)}</div>`).join("")}` : ""}
  </div>` : ""}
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
    <td>${payText(q)}<span class="sub">${isNum(parseNum(q.leadDays)) ? parseNum(q.leadDays) + " gün termin" : "termin yok"}${q.deliveryTerm ? ", " + esc(q.deliveryTerm) : ""}</span></td>
    <td><div class="flags" data-sa-y="47">${fl.join("")}</div></td>
    <td class="acts"><div class="qacts"><button class="btn sm" data-act="edit-quote" data-qid="${q.id}">Düzenle</button><button class="btn sm ghost danger" data-act="del-quote" data-qid="${q.id}" aria-label="Teklifi sil">Sil</button></div></td></tr>`;
  }).join("")}</tbody></table></div></section>
</div>`;
}
export const UI: { wDraft: { id: string; w: Weights } | null; adv: Record<string, boolean> } = { wDraft: null, adv: {} };
function tabCompare(r: PurchaseRequest, detay = false): string {
  if (!(r.quotes || []).length) return `<div class="panel">${empty("Karşılaştırılacak teklif yok", "Teklifler girildikçe sıralama, kalem bazlı tablo ve geçmiş fiyatlarla kıyas burada oluşur.", '<button class="btn primary" data-act="bulk">Teklifleri gir</button>')}</div>`;
  const ev = evaluate(r, UI.wDraft && UI.wDraft.id === r.id ? UI.wDraft.w : null);
  const tw = sum(CRIT.map(c => +ev.w[c.k] || 0)) || 1;
  const preset = Object.entries(PRESETS).find(([, p]) => CRIT.every(c => Math.round((+ev.w[c.k] || 0) / tw * 100) === p.w[c.k]));
  return `<div class="stack">
    ${detay ? "" : `<div class="verdict-wrap" id="verdict">${verdictHTML(r, ev)}</div>`}
    <details class="adv" data-adv="weights" ${UI.adv.weights ? "open" : ""}><summary>Ağırlıklar: <b>${preset ? PRESETS[preset[0]]!.l : "özel"}</b> <span class="muted">(maliyet %${nf0.format((+ev.w.cost || 0) / tw * 100)}, termin %${nf0.format((+ev.w.lead || 0) / tw * 100)}, tedarikçi %${nf0.format((+ev.w.supplier || 0) / tw * 100)}, garanti %${nf0.format((+ev.w.warranty || 0) / tw * 100)})</span> · değiştir</summary>
    <section class="panel"><div class="panel-h"><h2>Neye önem veriyorsunuz?</h2><span class="spacer"></span><div class="presets">${Object.entries(PRESETS).map(([k, p]) => `<button class="chip" data-act="preset" data-k="${k}" aria-pressed="${!!preset && preset[0] === k}" title="${p.d}">${p.l}</button>`).join("")}</div></div>
      <div class="panel-b"><div class="weights">${CRIT.map(c => `<label><span class="wv"><span><i class="${c.c}" data-sa-y="48"></i>${c.l}</span><b id="wv-${c.k}">%${nf0.format((+ev.w[c.k] || 0) / tw * 100)}</b></span><input type="range" min="0" max="100" step="5" value="${+ev.w[c.k] || 0}" data-w="${c.k}" aria-label="${c.l} ağırlığı"></label>`).join("")}</div></div>
    </section></details>
    ${detay ? "" : `<section class="panel" id="rank-panel">${rankHTML(r, ev)}</section>`}
    ${ev.split && ev.split.suggested ? `<div class="callout"><h3>Kalemleri tedarikçilere dağıtma seçeneği</h3><p data-sa-y="20">${ev.split.best ? `Kalemleri ${ev.split.used.length} tedarikçiye dağıtırsanız nakliye ve masraflar dahil net maliyet ${money(ev.split.total, "TRY", 0)} olur; en uygun tek tedarikçi ${esc(supName(ev.split.best.q))} ile ${money(ev.split.bestTotal, "TRY", 0)}. Fark <b>${money(ev.split.saving, "TRY", 0)}</b>.` : `Hiçbir tedarikçi tüm kalemlere teklif vermedi; alım ancak kalemler dağıtılarak yapılabilir. En uygun dağılım nakliye dahil ${money(ev.split.total, "TRY", 0)}.`}</p>
      <ul data-sa-y="49">${ev.split.plan.groups.map(g => `<li>${esc(supName(g.x.q))}: ${g.items.map(it => `${esc(it.name)} ${numIn(parseNum(it.qty))} ${esc(it.unit)}`).join(", ")}${g.extras > 0.5 ? ` <span class="muted small">(+${money(g.extras, "TRY", 0)} nakliye ve masraf)</span>` : ""}${g.late ? ` <span class="flag bad">ihtiyaç tarihini ${g.late} gün kaçırır</span>` : ""}</li>`).join("")}</ul>
      <div class="row" data-sa-y="16"><button class="btn sm" data-act="split-review">Dağılımı karar ekranında incele</button><button class="btn sm" data-act="paylastir-git">Paylaştırmada dene</button><span class="small muted">Ayrı siparişler, ayrı teslimat takibi gerektirir.</span></div></div>` : ""}
    <details class="adv" data-adv="matrix" ${UI.adv.matrix ? "open" : ""}><summary>Teklif şartları tablosu <span class="muted">(fiyat, ödeme, teslimat, geçmiş)</span></summary><section class="panel"><div class="panel-h"><h2>Teklif şartları karşılaştırması</h2><span class="spacer"></span><button class="btn sm" data-act="csv">CSV indir</button></div>${matrixHTML(r, ev)}</section></details>
    ${faizUyarisi(ev.all.filter(x => x.c.faizYok).map(x => x.q.currency))}
    <p class="small muted">Tutarlar KDV hariç. Net maliyet: vade etkisi dahil, ${OPEN.includes(r.status) ? "güncel" : "sipariş günü"} kurla TL. Her teklifin adım adım hesabı için "Hesabı göster".</p>
  </div>`;
}
export const PRESETS: Record<string, { l: string; d: string; w: Weights }> = {
  balanced: { l: "Dengeli", d: "Maliyet öncelikli, teslim ve güvenilirlik de önemli", w: { cost: 50, lead: 20, supplier: 20, warranty: 10 } },
  price: { l: "Fiyat odaklı", d: "Standart malzeme, acelesi yok", w: { cost: 70, lead: 10, supplier: 15, warranty: 5 } },
  urgent: { l: "Acil ihtiyaç", d: "Hat duruşu riski, zamanında gelmesi şart", w: { cost: 35, lead: 40, supplier: 20, warranty: 5 } },
  trust: { l: "Kalite ve güven", d: "Kritik parça, tedarikçi geçmişi belirleyici", w: { cost: 40, lead: 15, supplier: 35, warranty: 10 } }
};
/* sıralamanın birincisini sade bir dille gerekçelendirir */
/** Önerilen teklifin gerekçeleri (öneri kartı ve onaylayan ekranı ortak kullanır) */
export function verdictReasons(r: PurchaseRequest, ev: Evaluation): string[] {
  const top = ev.ranking[0]!; if (!top) return [];
  const sec = ev.ranking[1];
  const why: string[] = [];
  const cheapest = ev.elig.filter(x => x.c.covered === (r.items || []).length).sort((a, b) => a.c.pvTRY - b.c.pvTRY)[0];
  if (cheapest && cheapest.q.id === top.q.id) why.push(`En düşük net maliyet: ${money(top.c.pvTRY, "TRY", 0)}${sec ? `, ikinciden ${money(sec.c.pvTRY - top.c.pvTRY, "TRY", 0)} ucuz` : ""}`);
  else if (cheapest) why.push(`Net maliyet ${money(top.c.pvTRY, "TRY", 0)}; en ucuz teklif (${supName(cheapest.q)}) ${money(top.c.pvTRY - cheapest.c.pvTRY, "TRY", 0)} daha düşük`);
  const ld = parseNum(top.q.leadDays);
  if (ld !== null) { const late = top.late; const slack = r.needDate ? dayDiff(addDays(todayStr(), ld), r.needDate) : null; why.push(late ? `Termin ${ld} gün; ihtiyaç tarihini ${late} gün kaçırıyor` : `Termin ${ld} gün${slack !== null ? `, ihtiyaç tarihine ${slack} gün pay` : ""}`); }
  if (top.c.vadeGain > 1) why.push(`${payText(top.q)}: vade avantajı ${money(top.c.vadeGain, "TRY", 0)}`);
  const st = supplierStats()[top.q.supplierId];
  if (st && st.deliveries) why.push(`Geçmiş teslimatların ${pct(st.onTimeRate)} kadarı zamanında (${st.onTime}/${st.deliveries})`);
  return why;
}
export function verdictHTML(r: PurchaseRequest, ev: Evaluation): string {
  const top = ev.ranking[0]!; if (!top) return "";
  const sec = ev.ranking[1];
  const why = verdictReasons(r, ev), warn: string[] = [];
  if (top.fill > 0) warn.push(`${(r.items || []).length - top.c.covered} kaleme teklif vermedi`);
  if (top.suspended) warn.push("tedarikçi askıda");
  const v = validity(top.q); if (v !== null && v <= 3) warn.push(v < 0 ? "teklifin geçerliliği doldu" : `teklif ${v} gün içinde geçersiz olacak`);
  let vs = "";
  if (sec) {
    const dc = sec.c.pvTRY - top.c.pvTRY, dl = (parseNum(sec.q.leadDays) ?? 0) - (parseNum(top.q.leadDays) ?? 0);
    const parts = [];
    if (Math.abs(dc) >= 1) parts.push(dc > 0 ? `${money(dc, "TRY", 0)} daha pahalı` : `${money(-dc, "TRY", 0)} daha ucuz`);
    if (dl) parts.push(dl > 0 ? `${dl} gün daha yavaş` : `${-dl} gün daha hızlı`);
    vs = `İkinci sıradaki ${supName(sec.q)} (puan ${nf0.format(sec.score)})${parts.length ? ": " + parts.join(", ") : ""}.${Math.abs(top.score - sec.score) < 3 ? " Puanlar çok yakın; ağırlıkları değiştirerek sonucu sınayın." : ""}`;
  }
  if (ev.split && ev.split.suggested && ev.split.best) vs += ` Alternatif: kalemleri ${ev.split.used.length} tedarikçiye bölmek nakliye dahil ${money(ev.split.saving, "TRY", 0)} daha ucuz.`;
  return `<div class="verdict"><div><div class="vk">Önerilen teklif</div><h2>${esc(supName(top.q))}</h2><ul>${why.map(w => `<li>${esc(w)}</li>`).join("")}</ul>${warn.length ? `<div class="flags" data-sa-y="5">${warn.map(w => `<span class="flag warn">${esc(w)}</span>`).join("")}</div>` : ""}${vs ? `<p class="vs">${esc(vs)}</p>` : ""}</div>
    <div class="vside"><div class="vscore">${nf0.format(top.score)}<small> / 100</small></div><div class="row"><button class="btn" data-act="calc" data-qid="${top.q.id}">Hesabı göster</button>${OPEN.includes(r.status) ? `<button class="btn primary" data-act="pick" data-qid="${top.q.id}">Bu teklifi seç</button>` : ""}</div></div></div>`;
}
export function rankHTML(r: PurchaseRequest, ev: Evaluation): string {
  const off = ev.all.filter(x => !ev.elig.includes(x));
  const awardQ = r.award && r.award.mode !== "split" ? r.award.quoteId : null;
  return `<div class="panel-h"><h2>Sıralama</h2><span class="spacer"></span><div class="legend">${CRIT.map(c => `<span><i class="${c.c}"></i>${c.l}</span>`).join("")}</div></div>
  ${ev.ranking.length ? `<ol class="rank">${ev.ranking.map((x, i) => {
    const v = validity(x.q), fl: string[] = [];
    if (x.fill > 0) fl.push(`<span class="flag warn">${(r.items || []).length - x.c.covered} kalem eksik, tek başına seçilemez</span>`);
    if (x.late) fl.push(`<span class="flag bad">ihtiyaç tarihini ${x.late} gün kaçırır</span>`);
    if (x.suspended) fl.push('<span class="flag bad">askıdaki tedarikçi</span>');
    fl.push(...rehberRozetleri(r, x.q.supplierId));
    if (v !== null && v < 0) fl.push('<span class="flag bad">geçerlilik doldu</span>');
    else if (v !== null && v <= 5) fl.push(`<span class="flag warn">geçerlilik ${v} gün</span>`);
    if (awardQ === x.q.id) fl.push('<span class="flag good">seçildi</span>');
    return `<li class="${i === 0 ? "top" : ""}"><span class="pos">${i + 1}</span>
      <div class="who"><b>${esc(supName(x.q))}</b><div class="facts"><span>${money(x.c.pvTRY, "TRY", 0)} net</span><span>${isNum(parseNum(x.q.leadDays)) ? parseNum(x.q.leadDays) + " gün termin" : "termin yok"}</span><span>${payText(x.q)}</span></div></div>
      <div class="barwrap"><div class="bar" role="img" aria-label="Puan dağılımı">${CRIT.map(c => `<span class="${c.c}" style="width:${x.parts[c.k].toFixed(2)}%" title="${c.l}: ${x.s[c.k] === null ? "veri yok" : nf0.format(x.s[c.k]!) + " / 100"}"></span>`).join("")}</div>${fl.length ? `<div class="flags">${fl.join("")}</div>` : ""}</div>
      <div class="row" data-sa-y="10"><span class="score">${nf0.format(x.score)}</span><button class="btn sm ghost" data-act="calc" data-qid="${x.q.id}">Hesabı göster</button>${OPEN.includes(r.status) ? `<button class="btn sm ${i === 0 ? "primary" : ""}" data-act="pick" data-qid="${x.q.id}">Seç</button>` : ""}</div></li>`;
  }).join("")}</ol>` : `<div class="empty">Değerlendirmeye uygun teklif yok. Fiyatları ve teknik uygunluk işaretini kontrol edin.</div>`}
  ${off.length ? `<div class="panel-f small muted">Sıralama dışı: ${off.map(x => esc(supName(x.q)) + (x.q.compliant === false ? " (teknik uygun değil)" : " (fiyat girilmemiş)")).join(", ")}</div>` : ""}`;
}
// Finansta faiz yoksa vade sıfır faizle indirgenir (çarpan 1); sessiz kalırsa vade girilmemiş gibi görünür.
export function faizUyarisi(paraBirimleri: string[]): string {
  const pb = [...new Set(paraBirimleri)];
  return pb.length ? `<div class="flag warn" data-sa-faiz-yok>${esc(pb.join(", "))} faizi Finans'ta girilmemiş; vade bu tekliflerde hesaba katılmadı. Finans > Ayarlar > Kur ve faiz dosyasından faiz girilince karşılaştırma vadeyi de hesaba katar.</div>` : "";
}
function matrixHTML(r: PurchaseRequest, ev: Evaluation): string {
  const cols = ev.all, items = r.items || [];
  const eligSet = new Set(ev.elig.map(x => x.q.id));
  const winner = ev.ranking[0] ? ev.ranking[0].q.id : null;
  const best = (vals: (number | null)[], dir: "min" | "max"): Set<number> => {
    const ok = vals.map((v, i) => ({ v, i })).filter((o): o is { v: number; i: number } => isNum(o.v) && eligSet.has(cols[o.i]!.q.id));
    if (ok.length < 2) return new Set<number>();
    const target = dir === "min" ? Math.min(...ok.map(o => o.v)) : Math.max(...ok.map(o => o.v));
    if (ok.every(o => Math.abs(o.v - target) < 1e-9)) return new Set<number>();
    return new Set(ok.filter(o => Math.abs(o.v - target) < 1e-9).map(o => o.i));
  };
  const row = (label: string, cells: string[], vals?: (number | null)[] | null, dir?: "min" | "max" | null, cls = ""): string => {
    const b = dir && vals ? best(vals, dir) : new Set<number>();
    return `<tr class="${cls}"><td class="rl">${label}</td>${cells.map((c, i) => `<td class="r ${b.has(i) ? "best" : ""} ${eligSet.has(cols[i]!.q.id) ? "" : "off"}">${c}</td>`).join("")}</tr>`;
  };
  const sec = (l: string) => `<tr class="sec"><td class="rl">${l}</td>${cols.map(() => "<td></td>").join("")}</tr>`;
  const sst = supplierStats();
  let h = `${cols.length > 2 ? `<p class="xs muted sa-kaydir-ipucu">${cols.length} teklif var; öteki tedarikçiler için tabloyu yana kaydırın.</p>` : ""}<div class="tw"><table class="matrix${cols.length <= 2 ? " sa-matris-dar" : ""}"><thead><tr><th class="rl">Kalem / şart</th>${cols.map(x => `<th class="r ${x.q.id === winner ? "win" : ""}"><span class="sn">${esc(supName(x.q))}</span>${esc(x.q.currency)}, ${fmtDate(x.q.date)}</th>`).join("")}</tr></thead><tbody>`;
  h += sec("Birim fiyatlar");
  items.forEach(it => {
    // 3437 a: sınır dışı alternatif seçilemez; en düşük fiyat vurgusunu almaz.
    const vals = cols.map(x => x.c.lines[it.id] && !secilemezAlternatif(x.q.altResults?.[it.id]) ? x.c.lines[it.id]!.unit * x.c.unitTRY : null);
    const any = vals.find(isNum); const vl = isNum(any) ? vsLast(r, it, any) : null;
    h += row(`${esc(it.name)}<span class="sub">${numIn(parseNum(it.qty))} ${esc(it.unit)}${it.karsilik ? ` (${esc(it.karsilik)})` : ""}${vl ? `, son alış ${money(vl.last.unitTRY)}` : ""}</span>${parcaAltSatiri(it)}`,
      cols.map(x => { const l = x.c.lines[it.id]; if (!l) return '<span class="faint">teklif yok</span>'; const d = vsLast(r, it, l.unit * x.c.unitTRY); return `${money(l.unit, x.q.currency)}${kademeRozeti(x.q, it)}${alternatifRozeti(x.q, it)}<span class="sub">${money(l.line, x.q.currency)}${d ? " " + deltaHTML(d.pct) : ""}</span>${l.ust ? `<span class="sub">${esc(numIn(l.ust.min))} ${esc(it.unit)} alınırsa ${money(l.ust.line, x.q.currency)}</span>` : ""}`; }), vals, "min");
  });
  h += sec("Ticari şartlar");
  // 3799: nakliye ve masrafın altında TL karşılığı (talebin kuruyla; onayda sabit kur). Ara toplam iskontodan önce olduğu için TL almaz.
  const tl = (x: EvalRow, n: number) => `${money(n, x.q.currency)}${x.q.currency === "TRY" ? "" : `<span class="sub">${money(n * x.c.rate)}</span>`}`;
  const kilit = kilitMetni(r);
  h += row("Ara toplam", cols.map(x => money(x.c.sub, x.q.currency)));
  h += row("İskonto", cols.map(x => x.c.disc ? "%" + nfx.format(x.c.disc * 100) : "–"));
  h += row("Nakliye ve diğer masraflar", cols.map(x => x.q.deliveryIncluded && !x.c.other ? "dahil" : tl(x, x.c.ship + x.c.other)));
  h += row("Toplam (teklif para birimi)", cols.map(x => money(x.c.total, x.q.currency)));
  h += row(kilit !== null ? "Kur (onaya gönderimde sabit)" : OPEN.includes(r.status) ? "Kur (güncel)" : "Kur (sipariş günü)", cols.map(x => x.q.currency === "TRY" ? "–" : `${nfx.format(x.c.rate)}${kilit !== null && isNum(r.award?.fx?.[x.q.currency]) ? `<span class="sub">${esc(kilit)}</span>` : ""}${isNum(x.q.fxRate) && Math.abs(x.q.fxRate - x.c.rate) > 1e-6 ? `<span class="sub">teklif günü ${nfx.format(x.q.fxRate)}</span>` : ""}`));
  h += row("Toplam TL", cols.map(x => `${money(x.c.totalTRY)}${kurFarkiHTML(r, x)}`), cols.map(x => x.c.covered === items.length ? x.c.totalTRY : null), "min", "key");
  h += row("Ödeme şekli", cols.map(x => payText(x.q)), cols.map(x => (parseNum(x.q.payDays) || 0) * (1 - clamp((parseNum(x.q.advancePct) || 0) / 100, 0, 1))), "max", "wrap");
  h += row("Vade avantajı", cols.map(x => x.c.faizYok ? "faiz girilmedi" : x.c.vadeGain > 0.5 ? money(x.c.vadeGain) : "–"));
  h += row("Net bugünkü maliyet", cols.map(x => money(x.c.pvTRY)), cols.map(x => x.c.covered === items.length ? x.c.pvTRY : null), "min", "key");
  h += sec("Teslimat");
  h += row("Termin", cols.map(x => { const l = parseNum(x.q.leadDays); const late = lateBy(r, x.q); return l === null ? "–" : `${terminMetni(x.q, (r.award && r.award.orderDate) || todayStr())}${late ? `<span class="sub"><span class="flag bad">${late} gün geç</span></span>` : ""}`; }), cols.map(x => parseNum(x.q.leadDays)), "min");
  h += row("Tahmini teslim", cols.map(x => { const l = parseNum(x.q.leadDays); return l === null ? "–" : fmtDate(addDays((r.award && r.award.orderDate) || todayStr(), l)); }));
  h += row("Teslim şekli", cols.map(x => esc(x.q.deliveryTerm || "–")), null, null, "wrap");
  h += row("Garanti", cols.map(x => isNum(parseNum(x.q.warrantyMonths)) ? parseNum(x.q.warrantyMonths) + " ay" : "–"), cols.map(x => parseNum(x.q.warrantyMonths)), "max");
  h += row("Teklif geçerliliği", cols.map(x => { const v = validity(x.q); return v === null ? "–" : v < 0 ? '<span class="flag bad">doldu</span>' : fmtDate(x.q.validUntil); }));
  h += sec("Tedarikçi geçmişi");
  h += row("Puanınız", cols.map(x => { const s = S.suppliers[x.q.supplierId]; return s ? stars(s.rating) : "–"; }), cols.map(x => { const s = S.suppliers[x.q.supplierId]; return s ? parseNum(s.rating) : null; }), "max");
  h += row("Zamanında teslim", cols.map(x => { const st = sst[x.q.supplierId]; return st && st.deliveries ? `${pct(st.onTimeRate)}<span class="sub">${st.onTime}/${st.deliveries} teslimat</span>` : '<span class="faint">kayıt yok</span>'; }), cols.map(x => { const st = sst[x.q.supplierId]; return st && st.deliveries ? st.onTimeRate : null; }), "max");
  h += row("Kalite", cols.map(x => { const st = sst[x.q.supplierId]; return st && st.qualityN ? pct(st.qualityRate) + " sorunsuz" : '<span class="faint">kayıt yok</span>'; }));
  h += row("Teknik uygunluk", cols.map(x => x.q.compliant === false ? '<span class="flag bad">uygun değil</span>' : '<span class="flag good">uygun</span>'));
  h += row("Toplam puan", cols.map(x => { const e = ev.elig.find(y => y.q.id === x.q.id); return e ? nf0.format(e.score) : "–"; }), cols.map(x => { const e = ev.elig.find(y => y.q.id === x.q.id); return e ? e.score : null; }), "max", "key");
  return h + "</tbody></table></div>";
}

/* ================= karar, onay, sipariş, teslim ================= */
export function tabDecision(r: PurchaseRequest, part: "select" | "split" | "approval" | "order" | "delivery" | "teslim" | "all" = "all"): string {
  const ev = (r.quotes || []).length ? evaluate(r) : null;
  // 4419: Logo'dan alınan siparişte tek firma kaydı kaynak "siparis"tir ve değerlendirmeye girmez; sipariş ve teslim adımı yine açılır.
  const logodan = !!r.award?.logo?.logodanAlindi && !!ev?.all.length && (part === "order" || part === "delivery" || part === "teslim");
  if ((!ev || !ev.elig.length) && part === "split") return "";
  if ((!ev || !ev.elig.length) && !logodan) return `<div class="panel">${empty("Karar için teklif gerekiyor", "Fiyatı girilmiş ve teknik olarak uygun en az bir teklif olmalı.", '<button class="btn primary" data-act="bulk">Teklifleri gir</button>')}</div>`;
  const a: Partial<Award> = r.award || {}, top = (ev!.ranking[0] ?? ev!.all[0])!;
  const sel = a.quoteId || top.q.id;
  const canSplit = !!ev.split;
  const tt = r.award ? awardTotals(r) : null;
  const ap = tt ? requiredApprover(tt.totalTRY) : null;
  const oz = onaylayanOzeti(r, tt ? tt.totalTRY : null);
  const approvals = a.approvals || [];
  const aps = approvalState(r);
  const approved = aps.state === "approved";
  // Sunucu durum dışı onay ve siparişi zaten reddeder; düğme yalnız işlem geçerliyken görünür (SA4).
  const canApprove = aps.state === "pending" && r.status === "approval" && onaylayabilir();
  const baskasiOnaylar = aps.state === "pending" && r.status === "approval" && !onaylayabilir();
  const bu = r.department && tt ? budgetUse(r.department, todayStr().slice(0, 4)) : null;
  const decided = !!r.award;
  const ordered = COMMITTED.includes(r.status);
  const isSplit = decided && a.mode === "split";
  const orders = awardOrders(r);
  const assign = a.mode === "split" && a.splits ? a.splits : (canSplit ? ev.split!.plan.assign : {});
  const panel = (_n: number, title: string, state: string, body: string, open: boolean) => `<section class="panel"><div class="panel-h"><h2>${title}</h2><span class="spacer"></span>${state}</div>${open ? `<div class="panel-b stack">${body}</div>` : ""}</section>`;
  const splitLabel = !ev.split ? "" : ev.split.suggested ? ` <span class="flag good">${ev.split.best ? money(ev.split.saving, "TRY", 0) + " daha uygun" : "gerekli"}</span>` : ' <span class="muted small">(en uygun seçenek tek tedarikçi)</span>';
  const delivered = orders.filter(o => o.deliveredDate).length;
  // Kart #956: teklifler tek tabloda; önerilen seçili gelir, satıra basmak seçer, önerilenden ayrılınca gerekçe açılır; tek düğme.
  const lock = ordered ? "disabled" : "";
  const tekSecili = (qid: string) => !isSplit && qid === sel;
  const nitelik = (x: EvalRow): string[] => {
    const v = validity(x.q), fl: string[] = [];
    if (x.fill > 0) fl.push(`<span class="flag warn">${(r.items || []).length - x.c.covered} kalem eksik</span>`);
    if (x.late) fl.push(`<span class="flag bad">ihtiyacı ${x.late} gün kaçırır</span>`);
    if (x.suspended) fl.push('<span class="flag bad">askıdaki tedarikçi</span>');
    fl.push(...rehberRozetleri(r, x.q.supplierId));
    if (v !== null && v < 0) fl.push('<span class="flag bad">geçerlilik doldu</span>');
    else if (v !== null && v <= 5) fl.push(`<span class="flag warn">geçerlilik ${v} gün</span>`);
    return fl;
  };
  const satir = (x: EvalRow, i: number) => {
    const ld = parseNum(x.q.leadDays), gm = parseNum(x.q.warrantyMonths), fl = nitelik(x);
    return `<tr class="click${tekSecili(x.q.id) ? " sel" : ""}" data-act="sec-teklif" data-qid="${x.q.id}">
      <td><input type="radio" name="d-sec" value="${x.q.id}" ${tekSecili(x.q.id) ? "checked" : ""} ${lock} aria-label="${esc(supName(x.q))} teklifini seç"></td>
      <td class="lead"><b>${esc(supName(x.q))}</b>${i === 0 ? ' <span class="flag good">Önerilen</span>' : ""}${fl.length ? `<span class="sub">${fl.join(" ")}</span>` : ""}</td>
      <td class="r num">${money(x.c.pvTRY, "TRY", 0)}</td><td class="num">${isNum(ld) ? ld + " gün" : "–"}</td><td>${esc(payText(x.q))}</td>
      <td class="num">${isNum(gm) ? gm + " ay" : "–"}</td><td class="r num"><b>${nf0.format(x.score)}</b></td>
      <td class="r"><button class="btn sm ghost" data-act="calc" data-qid="${x.q.id}">Hesap</button></td></tr>`;
  };
  const disarida = ev.all.filter(x => !ev.elig.includes(x) && x.q.source !== "siparis");
  const neden = verdictReasons(r, ev);
  const tekGerekce = !isSplit && sel !== top.q.id;
  const p1 = `<section class="panel sa-karar" data-top="${top.q.id}">
    <div class="panel-h"><h2>Teklifler</h2><span class="sub">${ordered ? "Sipariş verildiği için seçim kilitli" : "Önerilen seçili gelir; başka teklif için satırına basın"}</span><span class="spacer"></span>${decided ? '<span class="flag good">karar verildi</span>' : ""}</div>
    ${isSplit ? '<div class="callout small">Karar kalemler tedarikçilere dağıtılarak verildi; ayrıntısı "Ayrıntılar ve bölme" altında. Tek tedarikçiye dönmek için bir satır seçip onaya gönderin.</div>' : ""}
    <div class="tw"><table class="rt sa-karar-t"><thead><tr><th><span class="sr-only">Seç</span></th><th>Tedarikçi</th><th class="r">Net maliyet</th><th>Termin</th><th>Ödeme</th><th>Garanti</th><th class="r">Puan</th><th></th></tr></thead><tbody>
      ${ev.ranking.map(satir).join("")}
      ${disarida.map(x => `<tr class="off"><td></td><td class="lead">${esc(supName(x.q))}<span class="sub">${x.q.compliant === false ? "teknik uygun değil" : "fiyat girilmemiş"}</span></td><td colspan="6" class="muted small">Değerlendirme dışı</td></tr>`).join("")}
    </tbody></table></div>
    ${neden.length ? `<p class="small muted">Neden önerildi: ${neden.map(esc).join("; ")}.</p>` : ""}
    <input type="hidden" id="d-quote" value="${esc(sel)}">
    <input type="hidden" id="d-by" value="${esc(a.by || S.me?.name || "")}">
    <label class="f" id="d-reason-wrap" ${tekGerekce ? "" : "hidden"}><span>Gerekçe <small>— önerilen teklif seçilmediği için zorunlu</small></span><textarea id="d-reason" placeholder="Örn. termin kritik, ikinci sıradaki tedarikçi stoktan teslim ediyor" ${lock}>${esc(!isSplit ? a.reason || "" : "")}</textarea></label>
    ${ordered ? "" : `<div class="row"><button class="btn primary" data-act="save-decision" data-mode="single">${aps.state === "rejected" ? "Yeniden onaya gönder" : decided ? "Kararı güncelle ve onaya gönder" : "Onaya gönder"}</button>${decided ? '<button class="btn ghost danger" data-act="clear-decision">Kararı kaldır</button>' : ""}</div>`}
  </section>`;
  const bolme = canSplit ? `<section class="panel" id="d-split-panel"><div class="panel-h"><h2>Kalemleri tedarikçilere dağıt</h2>${splitLabel}</div><div class="panel-b stack">
    <div id="d-split">${splitEditorHTML(r, ev, assign, ordered)}</div>
    <label class="f"><span>Gerekçe <small>— en uygun dağılım seçilmezse zorunlu</small></span><textarea id="d-reason-split" ${lock}>${esc(isSplit ? a.reason || "" : "")}</textarea></label>
    ${ordered ? "" : '<div class="row"><button class="btn" data-act="save-decision" data-mode="split">Dağıtarak onaya gönder</button></div>'}
  </div></section>` : "";
  const p2 = `${panel(2, "Onay", approved ? '<span class="flag good">onaylandı</span>' : aps.state === "rejected" ? '<span class="flag bad">reddedildi</span>' : aps.resubmitted ? '<span class="flag warn">yeniden onay bekliyor</span>' : decided ? '<span class="flag warn">onay bekliyor</span>' : '<span class="flag mute">karardan sonra</span>', `
    <div class="kv">
      <div><div class="k">Tutar</div><div class="v">${tt ? money(tt.totalTRY, "TRY", 0) : "–"}</div><div class="d">KDV hariç${isSplit ? ", nakliye dahil" : ""}</div></div>
      <div><div class="k">Gereken onay</div><div class="v" data-sa-y="22">${ap ? esc(ap.role) : "Limit tanımlı değil"}</div><div class="d${ap ? " sa-onaylayan" : ""}">${ap ? esc(onaylayabilecekler(settings(), ap)) : "Ayarlar'da onay limiti girilince yazılır"}</div></div>
      ${oz ? `<div data-sa-onaylayan-ozeti><div class="k">Onaylayan</div><div class="v">${esc(oz.baslik)}</div><div class="d">${esc(oz.ayrinti)}</div></div>` : ""}
      ${bu && tt ? `<div><div class="k">${esc(r.department)} bütçesi</div><div class="v">${bu.budget ? pct((bu.used + (ordered ? 0 : tt!.totalTRY)) / bu.budget * 100) : "–"}</div><div class="d">${bu.budget ? `bu alımla ${short(bu.used + (ordered ? 0 : tt!.totalTRY))} / ${short(bu.budget)}` : "bütçe tanımlı değil"}</div></div>` : ""}
    </div>
    ${approvals.length ? `<ul class="log">${approvals.map(x => `<li><time>${fmtTs(x.at)}</time><span><b>${x.decision === "approved" ? "Onaylandı" : "Reddedildi"}</b>, ${esc(kararVeren(x, nameOf(x.by)))}${x.note ? `: ${esc(x.note)}` : ""}</span></li>`).join("")}</ul>` : ""}
    ${canApprove ? `<label class="f"><span>Not</span><input type="text" id="ap-note" placeholder="İsteğe bağlı" data-onay-eylemi="reddet"></label>
    <div class="row"><button class="btn good" id="ap-onayla" data-act="approve" data-onay-eylemi="onayla">Onayla</button><button class="btn" data-act="approval-form">Onay formu</button><button class="btn bad" data-act="reject">Reddet ve değerlendirmeye geri gönder</button><span class="small muted">Onay özetini e-postayla göndermek için aşağıdaki karar özetini kopyalayın.</span></div>` : ordered ? "" : `<div class="row"><button class="btn" data-act="approval-form">Onay formu</button><span class="small muted">${aps.state === "rejected" ? "Karar reddedildi. Seçimi güncelleyip yeniden onaya gönderin." : approved ? "Karar onaylandı; sipariş verilebilir." : baskasiOnaylar ? "Onay, onay yetkisi olan kişide; Onaylar sayfasından verilir." : "Onay, karar onaya gönderildiğinde açılır."}</span></div>`}`, decided)}`;
  const secilenler = new Set(isSplit ? Object.values(a.splits ?? {}) : [sel]);
  const pd = decided ? `<section class="panel" data-sa-karar-ayrintisi><div class="panel-h"><h2>Ödeme, kur ve faiz</h2><span class="sub">Kararın ve diğer uygun tekliflerin ödeme karşılaştırması</span></div><div class="panel-b stack">
    ${kararAyrintisiHTML(r, ev.elig, secilenler)}
    ${faizUyarisi(ev.elig.filter(x => x.c.faizYok).map(x => x.q.currency))}
    <p class="small muted">Tutarlar KDV hariç. ${OPEN.includes(r.status) ? "Kur güncel kurdur; karar onaya gönderildiğinde sabitlenen kur ayrıca yazılır." : "Kur sipariş günü sabitlenen kurdur."} Ödeme günleri tahminidir: avans sipariş günü, vadeli kısım ${a.vadeBaslangici === "siparis" ? "siparişten" : "beklenen teslimden"} sayılır.${isSplit ? " Kalem bazlı kararda sütunlar tekliflerin tamamıdır; siparişlere düşen tutar Onay formundadır." : ""}</p>
  </div></section>` : "";
  const p3 = `${panel(3, isSplit ? `Siparişler (${orders.length} tedarikçi)` : "Sipariş", ordered ? '<span class="flag good">sipariş verildi</span>' : '<span class="flag mute">onaydan sonra</span>', `
    ${r.siparisOnerisi && r.siparisOnerisi.tur !== "siparis-degistir" ? siparisOnerisiHTML(r, onaylayabilir(), r.siparisOnerisi.onerenId === S.me?.id) : approved && !ordered ? `${siparisSatirlariHTML(r, taslak(r))}
    <div class="row"><button class="btn primary" data-act="sp-siparis-ver">${siparisOzeti(r, taslak(r)).onayGerekir ? "Onaya gönder" : "Siparişi ver"}</button></div>
    ${teslimYontemiHTML(r)}` : approved || ordered ? `${isSplit ? ordersFormHTML(r, orders) : singleOrderHTML(r, a)}
    ${teslimYontemiHTML(r)}
    ${siparisBasligiHTML(r, orders)}
    ${siparisKalemleriHTML(r)}
    ${ordered ? degisiklikOnerisiHTML(r, onaylayabilir(), r.siparisOnerisi?.onerenId === S.me?.id) : ""}
    <div class="row sa-sp-eylem"><button class="btn primary" data-act="place-order">${ordered ? "Sipariş bilgisini güncelle" : isSplit ? "Siparişleri verildi olarak işaretle" : "Siparişi verildi olarak işaretle"}</button>${ordered ? digerIslemlerHTML(r, orders) : ""}</div>
    ${ordered ? gecmisKatiHTML(degisecekSiparisler(r).map((o) => degisiklikGecmisiHTML(r, o.quoteId)).join("")) : ""}` : '<p class="small muted">Sipariş, karar onaylandıktan sonra verilir.</p>'}`, decided)}`;
  // Kart #1124: sipariş verilince üzerinde mal kabul ve finans takibi ile ödeme planı görünür.
  const pt = ordered ? `<section class="panel" data-sa-takip-paneli><div class="panel-h"><h2>Sipariş takibi</h2><span class="sub">mal kabul, fatura ve ödeme planı</span></div><div class="panel-b">${siparisTakibiHTML(r, orders)}</div></section>` : "";
  const p4 = `${panel(4, "Teslim ve değerlendirme", r.status === "received" ? '<span class="flag good">teslim alındı</span>' : isSplit && delivered ? `<span class="flag warn">${delivered}/${orders.length} teslim alındı</span>` : '<span class="flag mute">siparişten sonra</span>', `
    ${teslimBilgisiHTML(a, orders, isSplit)}
    <label class="f"><span>Bu alımdan öğrenilenler <small>— bir sonraki alımda kalemlerin ve tedarikçinin sayfasında görünür</small></span><textarea id="t-lessons" placeholder="Örn. Muadil marka sorunsuz çıktı. Ambalaj hasarlı geldi, sevkiyatta palet şartı koyun.">${esc(a.lessons || "")}</textarea></label>
    <div class="row"><button class="btn primary" data-act="save-lessons">Öğrenilenleri kaydet</button><span class="small muted">Teslim stokta mal kabul belgesiyle alınır, kalite GKK adımından gelir; burada yalnız görüntülenir.</span></div>`, ordered)}`;
  const ps = `${decided ? `<section class="panel"><div class="panel-h"><h2>Karar özeti</h2><span class="sub">Onay e-postası veya dosya için</span><span class="spacer"></span><button class="btn sm" data-act="approval-form">Onay formu</button><button class="btn sm" data-act="copy-summary">Kopyala</button><button class="btn sm" data-act="csv">CSV indir</button></div><div class="panel-b"><pre class="out">${esc(summaryText(r))}</pre></div></section>` : ""}`;
  if (part === "select") return p1;
  if (part === "split") return bolme;
  // 4438: verilmiş siparişin içi sade düzende (özet, kalemler, takip); kurallar ve düğmelerin işi aynı.
  if (part === "order" && ordered && !(r.siparisOnerisi && r.siparisOnerisi.tur !== "siparis-degistir")) {
    const logolar = new Map(orders.map((o) => [`${r.id}:${o.qid}`, logoRozeti(o.logo)]));
    return siparisIciHTML(r, {
      oneri: degisiklikOnerisiHTML(r, onaylayabilir(), r.siparisOnerisi?.onerenId === S.me?.id),
      alanlar: isSplit ? ordersFormHTML(r, orders) : singleOrderHTML(r, a, false),
      teslimYontemi: teslimYontemiHTML(r),
      notlar: siparisBasligiHTML(r, orders),
      kalemler: siparisKalemleriHTML(r, { tedarikciSutunu: isSplit, baslik: false }),
      guncelle: '<button class="btn primary" data-act="place-order">Sipariş bilgisini güncelle</button>',
      diger: digerIslemlerHTML(r, orders),
      gecmis: degisecekSiparisler(r).map((o) => degisiklikGecmisiHTML(r, o.quoteId)).join(""),
      takip: siparisTakibiHTML(r, orders),
      logo: (k) => logolar.get(k) ?? "",
    });
  }
  // 4438 b: tek sayfada takip Sipariş bölümündedir; Teslim bölümü yalnız teslim ve değerlendirmeyi taşır.
  if (part === "teslim") return decided ? `<div class="stack">${p4}</div>` : "";
  if (part !== "all") return decided ? `<div class="stack">${part === "approval" ? p2 + pd + ps : part === "order" ? p3 + pt : pt + p4}</div>` : `<div class="panel">${empty("Henüz karar verilmedi", "Önce karşılaştırıp bir teklif ya da dağılım seçin; karar onaya gönderilince bu bölüm açılır.", '<button class="btn primary" data-act="tab" data-tab="compare">Karşılaştır ve karar ver</button>')}</div>`;
  return `<div class="stack">${p1}${p2}${pd}${p3}${pt}${p4}${ps}</div>`;
}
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
  if (l.kapatmaDurumu === "gonderildi") return r("mute", `Logo: kalanı kapatıldı${l.kayitNo ? ` (${l.kayitNo})` : ""}`);
  if (l.kapatmaDurumu === "bekliyor") return r("warn", "Logo: kapatma bekliyor");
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
/* Verilmiş siparişte tek ana düğme (bilgiyi güncelle), öteki işlemler "Diğer işlemler" altında, sırası aynı (4435): sık iş öne çıkar. */
function digerIslemlerHTML(r: PurchaseRequest, orders: OrderInfo[]): string {
  return `<details class="sa-sp-diger"><summary class="btn">Diğer işlemler</summary><div class="sa-sp-diger-menu" role="group" aria-label="Diğer sipariş işlemleri">${siparisDegistirDugmesi(r)}${r.award?.logo?.logodanAlindi ? "" : `<button class="btn" data-act="order-close">Kalanı kapat</button>${logoBekletDugmeleri(orders)}`}<button class="btn" data-act="order-invoices">Faturalar</button><button class="btn" data-act="order-certs">Sertifikalar</button></div></details>`;
}
/* Değişiklik geçmişi katlı (4435): sipariş alanlarını aşağı itmez; geçmiş yoksa hiç çizilmez. */
function gecmisKatiHTML(ic: string): string {
  return ic ? `<details class="adv" data-sa-sd-gecmis-kati><summary>Değişiklik geçmişi</summary>${ic}</details>` : "";
}
/* Kart #1310: malzemeyi tedarikçi mi getirir, biz mi alırız; "biz alacağız" siparişi sevkiyat bekleme listesine alım olarak düşer */
function teslimYontemiHTML(r: PurchaseRequest): string {
  const dugme = (v: string, l: string) => `<button data-act="teslim-yontemi" data-v="${v}" aria-pressed="${r.teslimYontemi === v}">${l}</button>`;
  return `<div class="row" data-sa-teslim-yontemi><span class="small">Teslim</span><div class="seg" role="group" aria-label="Teslim yöntemi">${dugme("firma_getirir", "Tedarikçi getirir")}${dugme("biz_alacagiz", "Biz alacağız")}</div><span class="small muted">${r.teslimYontemi === "biz_alacagiz" ? "Sipariş sevkiyatta tedarikçiden alım olarak bekler." : "Biz alacaksak sipariş sevkiyatta alım olarak bekler."}</span></div>`;
}
/* 3574-1: verilmiş siparişin firma başlığı ve satır termini, notu (yalnız okunur; değişiklik 3574-2 penceresinde). */
function siparisBasligiHTML(r: PurchaseRequest, orders: OrderInfo[]): string {
  const a = r.award;
  if (!a) return "";
  const satirlar = orders.flatMap(o => {
    const h = a.mode === "split" ? a.orders?.[o.qid] : a;
    const parca = [h?.teslimYeri ? `Teslim yeri: ${esc(h.teslimYeri)}` : "", h?.tedarikciNotu ? `Tedarikçiye not: ${esc(h.tedarikciNotu)}` : "", h?.icNot ? `İç not: ${esc(h.icNot)}` : ""].filter(Boolean);
    const kalem = (a.lines ?? []).filter(l => l.quoteId === o.qid && (l.expectedDate || l.note)).map(l => {
      const it = r.items.find(x => x.id === l.itemId);
      return `${esc(it?.name ?? "")}: ${[l.expectedDate ? `termin ${fmtDate(l.expectedDate)}` : "", l.note ? esc(l.note) : ""].filter(Boolean).join(", ")}`;
    });
    return parca.length || kalem.length ? [`<li><b>${esc(supName(o.q))}</b> ${[...parca, ...kalem].join("; ")}</li>`] : [];
  });
  return satirlar.length ? `<ul class="small" data-sa-siparis-basligi>${satirlar.join("")}</ul>` : "";
}
export function singleOrderHTML(r: PurchaseRequest, a: Partial<Award>, noSatiri = true): string {
  const selQ = (r.quotes || []).find(q => q.id === a.quoteId);
  const ld = selQ ? parseNum(selQ.leadDays) : null;
  // Sipariş verilmeden sipariş tarihi boştur ama alan bugünü gösterir; öneri de ondan sayılır (boş kalıp termin yeniden girilmesin).
  const expDefault = a.expectedDate || (ld !== null ? addDays(a.orderDate || todayStr(), ld) : "");
  return `${noSatiri ? `<p class="small muted">Sipariş no: ${a.orderNo ? `<b>${esc(a.orderNo)}</b>` : "sipariş verilince CORE verir (numara kuralı)"}${logoRozeti(a.logo)}</p>` : ""}<div class="grid g3">
      <label class="f"><span>Tedarikçi / dış sipariş no</span><input type="text" id="o-po" value="${esc(a.poNo || "")}"></label>
      <label class="f"><span>Sipariş tarihi</span><input type="date" id="o-date" value="${esc(a.orderDate || todayStr())}"></label>
      <label class="f"><span>Beklenen teslim <small>— termine göre önerildi</small></span><input type="date" id="o-exp" value="${esc(expDefault)}"${ld !== null ? ` data-termin="${ld}" data-oneri="${esc(a.expectedDate ? "" : expDefault)}"` : ""}></label>
    </div>${selQ ? `<div class="row"><button class="btn sm" data-act="po-text" data-qid="${selQ.id}">Sipariş metni</button><span class="small muted">Tedarikçiye gönderilecek sipariş e-postası</span></div>` : ""}`;
}
/* kalem bazlı kararda her tedarikçiye ayrı sipariş satırı */
function ordersFormHTML(r: PurchaseRequest, orders: OrderInfo[]): string {
  return `<div class="tw"><table class="itbl rt" id="orders-form"><thead><tr><th>Tedarikçi</th><th>Sipariş no</th><th>Tedarikçi / dış sipariş no</th><th>Sipariş tarihi</th><th>Beklenen teslim</th><th></th></tr></thead><tbody>
  ${orders.map(o => { const ld = parseNum(o.q.leadDays); return `<tr data-order="${o.qid}"><td class="lead"><b>${esc(supName(o.q))}</b><span class="sub">${o.items.map(it => esc(kalemAdiParcayla(it))).join(", ")}${ld !== null ? `, termin ${ld} gün` : ""}</span></td>
    <td class="num">${o.orderNo ? esc(o.orderNo) : '<span class="muted">sipariş verilince</span>'}${logoRozeti(o.logo)}</td>
    <td><input type="text" data-of="poNo" value="${esc(o.poNo)}"></td>
    <td><input type="date" data-of="orderDate" value="${esc(o.orderDate || todayStr())}"></td>
    <td>${(() => { const oneri = !o.expectedDate && ld !== null ? addDays(o.orderDate || todayStr(), ld) : ""; return `<input type="date" data-of="expectedDate" value="${esc(o.expectedDate || oneri)}" title="Sipariş tarihi + termin"${ld !== null ? ` data-termin="${ld}" data-oneri="${esc(oneri)}"` : ""}>`; })()}</td>
    <td class="acts"><button class="btn sm" data-act="po-text" data-qid="${o.qid}">Sipariş metni</button></td></tr>`; }).join("")}
  </tbody></table></div><p class="small muted">Beklenen teslim sipariş tarihi + terminle önerilir; elle değiştirilebilir.</p>`;
}
// TMI: teslim stokta mal kabul belgesiyle alınır, kalite GKK adımından gelir; satın almada yalnız görüntülenir (SAT-37, SAT-38).
export function teslimBilgisiHTML(a: { deliveredDate?: string; quality?: Quality; gkkBekleyen?: number; expectedDate?: string }, orders: OrderInfo[], isSplit: boolean): string {
  const fazla = (x: ExcessLine[]) => x.map(f => ` <span class="flag warn">fazla teslim: ${esc(f.item)} +${nfx.format(f.qty)} ${esc(f.unit)}</span>`).join("");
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

/* kalem → tedarikçi ataması; toplam canlı hesaplanır (updateSplitSum) */
function splitEditorHTML(r: PurchaseRequest, ev: Evaluation, assign: Record<string, string>, locked: boolean): string {
  const opt = ev.split!.plan.assign;
  return `<p class="small muted" data-sa-y="30">Her kalemi hangi tedarikçiden alacağınızı seçin. Başlangıçta nakliye dahil en uygun dağılım seçilidir. Her tedarikçinin nakliye ve diğer masrafları sipariş başına tam eklenir. Bir kalemin miktarını birden fazla tedarikçiye bölmek için yukarıdaki <button class="btn sm ghost" data-sa-y="51" data-act="paylastir-git">Paylaştırma</button> bölümünü kullanın.</p>
  <div class="tw"><table class="itbl rt"><thead><tr><th>Kalem</th>${ozellikBasliklari()}<th>Tedarikçi</th><th class="r">Birim (net)</th><th class="r">Tutar (net)</th></tr></thead><tbody>
  ${(r.items || []).map(it => { const opts = ev.elig.map(x => ({ x, u: itemCost(x, it) })).filter((o): o is { x: EvalRow; u: number } => o.u !== null).sort((a, b) => a.u - b.u);
    return `<tr><td class="lead"><b>${esc(it.name)}</b><span class="sub">${numIn(parseNum(it.qty))} ${esc(it.unit)}${it.karsilik ? ` (${esc(it.karsilik)})` : ""}</span>${ozellikAlti(it.malzeme)}</td>${ozellikHucreleri(it.malzeme)}
    <td><select data-split="${it.id}" ${locked ? "disabled" : ""} aria-label="${esc(it.name)} tedarikçisi">${opts.map(o => `<option value="${o.x.q.id}" ${assign[it.id] === o.x.q.id ? "selected" : ""}>${esc(supName(o.x.q))}, ${money(o.u)}${o.x.q.id === opt[it.id] ? " (en uygun dağılım)" : ""}</option>`).join("")}</select></td>
    <td class="r num" data-su="${it.id}"></td><td class="r num" data-st="${it.id}"></td></tr>`; }).join("")}
  </tbody></table></div>
  <div id="split-sum" data-sa-y="14"></div>`;
}
export function readSplitAssign(): Record<string, string> { const o: Record<string, string> = {}; $$("[data-split]").forEach(s => { o[s.dataset.split!] = s.value; }); return o; }
export function updateSplitSum(): void {
  const r = S.requests[V.id ?? ""]; const box = $("#split-sum"); if (!r || !box) return;
  const ev = evaluate(r); if (!ev.split) return;
  const plan = planCost(r, ev.all, readSplitAssign());
  (r.items || []).forEach(it => { const g = plan.groups.find(g => g.items.includes(it)); const u = g ? itemCost(g.x, it) : null, t = g ? itemLineCost(g.x, it) : null;
    const su = $(`[data-su="${it.id}"]`), st = $(`[data-st="${it.id}"]`); if (su) su.textContent = u === null ? "–" : money(u); if (st) st.textContent = t === null ? "–" : money(t); });
  const opt = ev.split.plan, best = ev.split.best;
  const diffOpt = plan.total - opt.total;
  box.innerHTML = `<div class="note">
    ${plan.groups.map(g => `<div class="row" data-sa-y="52"><b>${esc(supName(g.x.q))}</b><span class="small">${g.items.length} kalem, mal ${money(g.goods, "TRY", 0)}${g.extras > 0.5 ? ` + nakliye ve masraf ${money(g.extras, "TRY", 0)}` : ", nakliye dahil"}</span>${g.late ? `<span class="flag bad">ihtiyaç tarihini ${g.late} gün kaçırır</span>` : ""}</div>`).join("")}
    <div class="row" data-sa-y="53"><span>Toplam net maliyet: <b class="num">${money(plan.total, "TRY", 0)}</b></span>
    ${best ? `<span class="small">${plan.total < best.c.pvTRY - 0.5 ? `<span class="flag good">tek tedarikçiden ${money(best.c.pvTRY - plan.total, "TRY", 0)} ucuz</span>` : `<span class="flag warn">tek tedarikçiden (${esc(supName(best.q))}) ${money(plan.total - best.c.pvTRY, "TRY", 0)} pahalı</span>`}</span>` : '<span class="small muted">hiçbir tedarikçi tüm kalemlere teklif vermedi</span>'}
    ${diffOpt > 0.5 ? `<span class="small"><span class="flag warn">en uygun dağılımdan ${money(diffOpt, "TRY", 0)} pahalı; gerekçe yazın</span> <button class="btn sm" data-act="split-optimal">En uygun dağılımı uygula</button></span>` : ""}</div>
    <p class="xs muted" data-sa-y="20">Fiyatların parça siparişte de geçerli olduğunu tedarikçiden teyit edin; paket fiyatı vermiş olabilir.</p></div>`;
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
      L.push(`  ${supName(g.x.q)}${o && siparisEtiketi(o) ? " (" + siparisEtiketi(o) + ")" : ""}: ${g.items.map(it => it.name).join(", ")}; mal ${money(g.goods)}${g.extras > 0.5 ? ` + nakliye ve masraf ${money(g.extras)}` : ""}; ${payText(g.x.q)}, termin ${isNum(parseNum(g.x.q.leadDays)) ? parseNum(g.x.q.leadDays) + " gün" : "-"}`);
    });
    if (tt) { L.push(`Toplam: ${money(tt.totalTRY)} (KDV hariç, nakliye dahil), net bugünkü maliyet ${money(tt.pvTRY)}`); if (tt.ev.split && tt.ev.split.best) L.push(`En uygun tek tedarikçi ${supName(tt.ev.split.best.q)}: ${money(tt.ev.split.bestTotal)} net`); }
  } else if (tt && tt.x) {
    const x = tt.x;
    L.push(`Seçilen tedarikçi: ${supName(x.q)}`);
    L.push(`Tutar: ${money(x.c.total, x.q.currency)}${x.q.currency !== "TRY" ? ` (${money(x.c.totalTRY)}, kur ${nfx.format(x.c.rate)})` : ""}, KDV hariç`);
    L.push(`Ödeme: ${payText(x.q)}   Termin: ${isNum(parseNum(x.q.leadDays)) ? parseNum(x.q.leadDays) + " gün" : "-"}   Teslim: ${x.q.deliveryTerm || "-"}`);
    L.push(`Net bugünkü maliyet: ${money(x.c.pvTRY)}`);
    if (isNum(x.q.firstTotal) && x.q.firstTotal - x.c.total > 0.005) L.push(`Pazarlık kazancı: ${money(x.q.firstTotal - x.c.total, x.q.currency)}`);
  }
  if (tt) { const ap = requiredApprover(tt.totalTRY); if (ap) L.push(`Gereken onay: ${ap.role}`); }
  L.push("");
  L.push(`Değerlendirilen ${ev.all.length} teklif (ağırlıklar: maliyet ${ev.w.cost}, termin ${ev.w.lead}, tedarikçi ${ev.w.supplier}, garanti ${ev.w.warranty}):`);
  ev.ranking.forEach((x, i) => L.push(`  ${i + 1}. ${supName(x.q)}: ${money(x.c.pvTRY)} net, ${isNum(parseNum(x.q.leadDays)) ? parseNum(x.q.leadDays) + " gün" : "termin yok"}, ${payText(x.q)}, puan ${nf0.format(x.score)}`));
  ev.all.filter(x => !ev.elig.includes(x)).forEach(x => L.push(`  -  ${supName(x.q)}: değerlendirme dışı`));
  if (a.reason) { L.push(""); L.push(`Gerekçe: ${a.reason}`); }
  if (a.by) L.push(`Karar veren: ${a.by}`);
  L.push(`Karar tarihi: ${fmtDate(a.decidedAt || todayStr())}`);
  return L.join("\n");
}
