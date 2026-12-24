import { SIMGELER } from "../../../ortak/tasarim/simgeler.ts";
import { vadeIndirimCarpani } from "#paylasilan/sozlesme/finansman.ts";
import type { DepartmentSetting, PurchaseRequest, Quote, RequestItem, Settings } from "./tipler.ts";
import type { AlimKalemi } from "#paylasilan/sozlesme/finans.ts";
import { ALIM_KALEMI_ADI, CRIT, OPEN, SUP_STATUS } from "./constants.ts";
import { S, V, nameOf, settings } from "./store.ts";
import {
  budgetUse, isCommitted, matOf, matStats, payText, perfDesc, perfScore, quoteCalc, supRating, savingsOf, spendLines,
  supplierStats, EMPTY_STATS, type QuoteCalc,
} from "./calc.ts";
import {
  addDays, dayDiff, deltaHTML, esc, fmtDate, isNum, money, MONTHS, nf0, nf1, nf2, nfx, norm, numIn, pad, parseNum, pct,
  short, sum, todayStr, toCSV, tsDate, SYM,
} from "./util.ts";
import { partilerPaneli } from "./partiler.ts";
import { empty, hbars, matLink, priceChart, reqTable, stars, supLink, vbars, type BarDatum } from "./views.ts";
import { CURRENCIES as CURS } from "./tipler.ts";
/* ================= malzemeler ================= */
export function unlinkedItems(): { r: PurchaseRequest; it: RequestItem }[] {
  const out: { r: PurchaseRequest; it: RequestItem }[] = [];
  // İptal talebin kalemi bağlanmaz: kayıt reddedilir, liste boşuna uzar (3984).
  Object.values(S.requests).filter(r => r.status !== "cancelled").forEach(r => (r.items || []).forEach(it => { if (!matOf(it) && it.name) out.push({ r, it }); }));
  return out;
}
// Malzemeler listesi ortak ızgarayla çizilir (ekran/Malzemeler.tsx, 3906 b).
export function viewMaterial(): string {
  const m = S.materials[V.id!];
  if (!m) return `<div class="panel">${empty("Malzeme bulunamadı", "Silinmiş olabilir.", '<button class="btn" data-act="go" data-page="materials">Malzemelere dön</button>')}</div>`;
  const st = matStats(m.id);
  const reqs = Object.values(S.requests).filter(r => (r.items || []).some(it => matOf(it) === m.id));
  const lessons = reqs.filter(r => r.award && r.award.lessons).map(r => ({ r, t: r.award!.lessons! }));
  const openReqs = reqs.filter(r => OPEN.includes(r.status));
  return `<div class="crumb"><button data-act="go" data-page="materials">Malzemeler</button> / <span class="num">${esc(m.code || "")}</span></div>
  <div class="phead"><div class="ttl"><h1>${esc(m.name)}</h1><p class="small muted" data-sa-y="5">${[m.category, m.unit && "Birim: " + m.unit, m.spec].filter(Boolean).map(esc).join("&ensp;&ensp;")}</p></div>
    <div class="row"><button class="btn" data-act="edit-material">Düzenle</button></div></div>
  <div class="kv" data-sa-y="6">
    <div><div class="k">Son alış</div><div class="v">${st.last ? money(st.last.unitTRY) : "–"}</div><div class="d">${st.last ? esc(st.last.supplier) + ", " + fmtDate(st.last.date) : "henüz alınmadı"}</div></div>
    <div><div class="k">İlk alışa göre</div><div class="v">${isNum(st.change) ? deltaHTML(st.change) : "–"}</div><div class="d">${st.first && st.first !== st.last ? "ilk " + money(st.first.unitTRY) + ", " + fmtDate(st.first.date) : "karşılaştırma için 2 alım gerekir"}</div></div>
    <div><div class="k">12 ay ortalama teklif</div><div class="v">${isNum(st.avgTRY) ? money(st.avgTRY) : "–"}</div><div class="d">en düşük görülen ${isNum(st.minTRY) ? money(st.minTRY) : "–"}</div></div>
    <div><div class="k">Toplam alım</div><div class="v">${st.count} kez</div><div class="d">${st.qty ? numIn(st.qty) + " " + esc(m.unit || "") : ""}</div></div>
    <div><div class="k">Teklif veren</div><div class="v">${st.suppliers.length}</div><div class="d">${st.quotes} teklif kaydı</div></div>
  </div>
  <section class="panel" data-sa-y="6"><div class="panel-h"><h2>Birim fiyat geçmişi</h2><span class="sub">TL, iskonto sonrası, KDV hariç</span></div><div class="panel-b">${priceChart(m.id)}</div></section>
  ${partilerPaneli(m.malzemeNo)}
  <div class="cols" data-sa-y="6">
    <section class="panel"><div class="panel-h"><h2>Tedarikçi kıyası</h2></div>${st.suppliers.length ? `<div class="tw"><table class="rt"><thead><tr><th>Tedarikçi</th><th class="r">Ort. birim</th><th class="r">Teklif</th><th class="r">Seçildi</th><th>Son teklif</th></tr></thead><tbody>${st.suppliers.map((s, i) => `<tr><td class="lead">${supLink(s.supplierId, s.name)}${i === 0 && st.suppliers.length > 1 ? ' <span class="flag good">en uygun</span>' : ""}</td><td class="r num">${money(s.avgTRY)}</td><td class="r num">${s.n}</td><td class="r num">${s.wins}</td><td class="num">${fmtDate(s.last.date)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="panel-b small muted">Bu malzeme için henüz teklif kaydı yok.</div>`}</section>
    <section class="stack">
      <div class="panel"><div class="panel-h"><h2>Notlar ve öğrenilenler</h2></div><div class="panel-b stack" data-sa-y="7">
        ${m.notes ? `<div class="note">${esc(m.notes)}</div>` : ""}
        ${lessons.length ? lessons.map(l => `<div class="note"><span class="xs muted">${esc(l.r.no)}, ${fmtDate(l.r.award!.deliveredDate || l.r.award!.decidedAt)}</span><br>${esc(l.t)}</div>`).join("") : (m.notes ? "" : '<p class="small muted">Teslimat sonrası "öğrenilenler" notları ve malzeme notları burada toplanır.</p>')}
      </div></div>
    </section>
  </div>
  <div class="stack">
    <section class="panel"><div class="panel-h"><h2>Tüm teklif kayıtları</h2><span class="sub">${st.h.length} kayıt</span></div>${st.h.length ? `<div class="tw"><table class="rt"><thead><tr><th>Tarih</th><th>Talep</th><th>Tedarikçi</th><th class="r">Birim</th><th class="r">TL</th><th></th></tr></thead><tbody>${st.h.slice().reverse().map(e => `<tr class="click" data-act="open" data-id="${e.reqId}"><td class="num">${fmtDate(e.date)}</td><td class="num muted">${esc(e.no)}</td><td class="lead">${esc(e.supplier)}<span class="sub">${esc(e.payText)}${isNum(e.leadDays) ? ", " + e.leadDays + " gün" : ""}</span></td><td class="r num">${money(e.unit, e.currency)}</td><td class="r num">${money(e.unitTRY)}</td><td>${e.won ? '<span class="flag good">alındı</span>' : ""}</td></tr>`).join("")}</tbody></table></div>` : `<div class="panel-b small muted">Kayıt yok.</div>`}</section>
    ${openReqs.length ? `<div class="panel"><div class="panel-h"><h2>Açık talepler</h2></div>${reqTable(openReqs)}</div>` : ""}
  </div>`;
}

/* ================= tedarikçiler ================= */
// Tedarikçiler listesi ortak ızgarayla çizilir (ekran/Tedarikciler.tsx, 3906 b).
export function viewSupplier(): string {
  const s = S.suppliers[V.id!];
  if (!s) return `<div class="panel">${empty("Tedarikçi bulunamadı", "Silinmiş olabilir.", '<button class="btn" data-act="go" data-page="suppliers">Tedarikçilere dön</button>')}</div>`;
  const st = supplierStats()[s.id] || EMPTY_STATS, p = perfScore(s.id);
  const hist: { r: PurchaseRequest; q: Quote; c: QuoteCalc; won: boolean }[] = [];
  Object.values(S.requests).forEach(r => (r.quotes || []).forEach(q => {
    if (q.supplierId !== s.id) return;
    const c = quoteCalc(r, q); const won = !!r.award && isCommitted(r) && (r.award.mode === "split" ? Object.values(r.award.splits || {}).includes(q.id) : r.award.quoteId === q.id);
    hist.push({ r, q, c, won });
  }));
  hist.sort((a, b) => (b.q.date || "") > (a.q.date || "") ? 1 : -1);
  const mats: Record<string, { mid: string | null; name: string; n: number; last: { unitTRY: number; date: string } }> = {};
  hist.forEach(h => (h.r.items || []).forEach(it => { if (!h.q.prices || !isNum(h.q.prices[it.id])) return; const mid = matOf(it); const key = mid || norm(it.name); const o = mats[key] || (mats[key] = { mid, name: it.name, n: 0, last: { unitTRY: 0, date: "" } }); o.n++; o.last = { unitTRY: h.q.prices[it.id]! * h.c.unitTRY, date: h.q.date }; }));
  const lessons = hist.filter(h => h.won && h.r.award && h.r.award.lessons);
  const evals = (s.evals || []).slice().reverse();
  return `<div class="crumb"><button data-act="go" data-page="suppliers">Tedarikçiler</button> / ${esc(s.name)}</div>
  <div class="phead"><div class="ttl"><h1>${esc(s.name)} ${s.status && s.status !== "approved" ? `<span class="flag ${s.status === "suspended" ? "bad" : s.status === "unregistered" ? "mute" : "info"}" data-sa-y="12">${esc(s.kaliteDurumu ?? SUP_STATUS[s.status])}</span>` : ""}</h1>
    <p class="small muted" data-sa-y="13">${[(s.categories || []).join(", "), s.city, s.contact, s.phone, s.email, s.taxNo && "VKN " + s.taxNo].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join("")}</p></div>
    <div class="row"><button class="btn" data-act="edit-supplier" data-sid="${s.id}">Düzenle</button><button class="btn primary" data-act="add-eval">Değerlendirme ekle</button></div></div>
  <div class="kv" data-sa-y="6">
    <div><div class="k">Performans puanı</div><div class="v">${p === null ? "–" : nf0.format(p)}</div><div class="d">${supRating(s) === null ? "puan verilmemiş" : `puanınız ${supRating(s)}/5`} + teslim + kalite</div></div>
    <div><div class="k">Cevap oranı</div><div class="v">${st.asked ? pct(st.responseRate) : "–"}</div><div class="d">${st.asked ? `${st.answered}/${st.asked} istek${isNum(st.avgResp) ? ", ort. " + nf1.format(st.avgResp) + " gün" : ""}` : "teklif isteği kaydı yok"}</div></div>
    <div><div class="k">Seçilme oranı</div><div class="v">${st.quotes ? pct(st.winRate) : "–"}</div><div class="d">${st.wins} / ${st.quotes} teklif</div></div>
    <div><div class="k">En iyi teklife uzaklık</div><div class="v">${isNum(st.avgGap) ? "+" + pct(st.avgGap, 1) : "–"}</div><div class="d">${st.evaluated ? st.evaluated + " karşılaştırmada ortalama" : "karşılaştırma yok"}</div></div>
    <div><div class="k">Zamanında teslim</div><div class="v">${st.deliveries ? pct(st.onTimeRate) : "–"}</div><div class="d">${st.deliveries ? `${st.onTime}/${st.deliveries}${st.lateDays.length ? ", gecikme ort. " + nf1.format(sum(st.lateDays) / st.lateDays.length) + " gün" : ""}` : "teslimat ölçülmedi"}</div></div>
    <div><div class="k">Kalite</div><div class="v">${st.qualityN ? pct(st.qualityRate) : "–"}</div><div class="d">${st.qualityN ? st.qualityOk + "/" + st.qualityN + " sorunsuz" : "kayıt yok"}</div></div>
    <div><div class="k">Toplam harcama</div><div class="v">${st.spendTRY ? short(st.spendTRY) : "–"}</div><div class="d">${isNum(st.avgLead) ? "ort. termin " + nf0.format(st.avgLead) + " gün" : ""}</div></div>
  </div>
  <div class="cols" data-sa-y="6">
    <section class="panel"><div class="panel-h"><h2>Teklif geçmişi</h2><span class="sub">${hist.length} teklif</span></div>${hist.length ? `<div class="tw"><table class="rt"><thead><tr><th>Tarih</th><th>Talep</th><th class="r">Tutar</th><th>Şartlar</th><th></th></tr></thead><tbody>${hist.slice(0, 30).map(h => `<tr class="click" data-act="open" data-id="${h.r.id}"><td class="num">${fmtDate(h.q.date)}</td><td class="lead"><span class="num muted xs">${esc(h.r.no)}</span><br>${esc(h.r.title)}</td><td class="r num">${money(h.c.totalTRY, "TRY", 0)}</td><td class="small">${payText(h.q)}${isNum(parseNum(h.q.leadDays)) ? ", " + parseNum(h.q.leadDays) + " gün" : ""}</td><td>${h.won ? '<span class="flag good">seçildi</span>' : h.r.award && isCommitted(h.r) ? '<span class="flag mute">kaybetti</span>' : ""}</td></tr>`).join("")}</tbody></table></div>` : `<div class="panel-b small muted">Henüz teklif vermedi.</div>`}</section>
    <section class="panel"><div class="panel-h"><h2>Teklif verdiği malzemeler</h2></div>${Object.keys(mats).length ? `<div class="tw"><table class="rt"><thead><tr><th>Malzeme</th><th class="r">Teklif</th><th class="r">Son birim fiyat</th></tr></thead><tbody>${Object.values(mats).sort((a, b) => b.n - a.n).map(x => `<tr><td class="lead">${x.mid ? matLink(x.mid, x.name) : esc(x.name)}</td><td class="r num">${x.n}</td><td class="r num">${money(x.last.unitTRY)}<span class="sub">${fmtDate(x.last.date)}</span></td></tr>`).join("")}</tbody></table></div>` : `<div class="panel-b small muted">Kayıt yok.</div>`}</section>
  </div>
  <div class="cols">
    <section class="panel"><div class="panel-h"><h2>Değerlendirmeler</h2><span class="spacer"></span><button class="btn sm" data-act="add-eval">Ekle</button></div><div class="panel-b">${evals.length ? `<ul class="log">${evals.map(e => `<li><time>${fmtDate(e.date)}</time><span>${stars(e.rating)} ${esc(e.text || "")}<span class="by"> ${esc(e.name || nameOf(e.by))}</span></span></li>`).join("")}</ul>` : '<p class="small muted">Görüşme, ziyaret veya sorun sonrası kısa notlar ekleyin; puan ortalaması karneye yansır.</p>'}</div></section>
    <section class="panel"><div class="panel-h"><h2>Alımlardan öğrenilenler</h2></div><div class="panel-b stack" data-sa-y="7">${s.notes ? `<div class="note">${esc(s.notes)}</div>` : ""}${lessons.length ? lessons.map(h => `<div class="note"><span class="xs muted">${esc(h.r.no)}, ${esc(h.r.title)}</span><br>${esc(h.r.award!.lessons)}</div>`).join("") : '<p class="small muted">Teslim sonrası yazılan notlar burada birikir.</p>'}</div></section>
  </div>`;
}

/* ================= raporlar ================= */
function periodStart(): string {
  const t = todayStr();
  if (V.period === "ytd") return t.slice(0, 4) + "-01-01";
  if (V.period === "12m") return addDays(t, -365);
  return "0000-00-00";
}
export function viewReports(): string {
  const from = periodStart();
  const sl = spendLines().filter(l => l.date >= from);
  const total = sum(sl.map(l => l.amount));
  const reqIds = new Set(sl.map(l => l.reqId));
  const reqs = [...reqIds].map(id => S.requests[id]).filter((r): r is PurchaseRequest => r !== undefined);
  let sAvg = 0, sNeg = 0; reqs.forEach(r => { const s = savingsOf(r); sAvg += s.avg; sNeg += s.neg; });
  const cycles = reqs.filter(r => r.award && r.award.orderDate && r.createdAt).map(r => dayDiff(tsDate(r.createdAt), r.award!.orderDate!)).filter(d => d >= 0);
  const qcount = reqs.map(r => (r.quotes || []).length);
  const sst = supplierStats();
  const dl = sum(Object.values(sst).map(s => s.deliveries)), ot = sum(Object.values(sst).map(s => s.onTime));
  // aylık
  const months: string[] = []; const now = new Date(); const n = 12;
  for (let i = n - 1; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(d.getFullYear() + "-" + pad(d.getMonth() + 1)); }
  const mv = months.map(m => ({ label: MONTHS[+m.slice(5) - 1] ?? "", value: sum(sl.filter(l => l.month === m).map(l => l.amount)), cur: m === todayStr().slice(0, 7) }));
  const group = (key: "category" | "supplierId", name?: (k: string) => string): BarDatum[] => { const o: Record<string, number> = {}; sl.forEach(l => { const k = l[key] || "–"; o[k] = (o[k] || 0) + l.amount; }); return Object.entries(o).map(([k, v]) => ({ k, label: name ? name(k) : k, value: v })).sort((a, b) => b.value - a.value); };
  const byCat = group("category");
  const bySup = group("supplierId", k => (S.suppliers[k] || {}).name || "Bilinmeyen");
  const top1 = bySup[0]; const conc = total && top1 ? top1.value / total * 100 : null;
  const top3 = total ? sum(bySup.slice(0, 3).map(x => x.value)) / total * 100 : null;
  const year = todayStr().slice(0, 4);
  const depts = (settings().departments || []).map(d => ({ d, u: budgetUse(d.name, year) })).filter(x => x.u.budget !== null || x.u.used);
  const priceRows = Object.values(S.materials).map(m => ({ m, st: matStats(m.id) })).filter(x => x.st.count >= 2 && isNum(x.st.change)).sort((a, b) => (b.st.change ?? 0) - (a.st.change ?? 0));
  const single = Object.values(S.materials).map(m => ({ m, st: matStats(m.id) })).filter(x => x.st.count >= 1 && x.st.suppliers.length <= 1);
  const supRank = Object.values(S.suppliers).map(s => ({ s, st: sst[s.id] || EMPTY_STATS, p: perfScore(s.id) })).filter((x): x is typeof x & { p: number } => x.st.quotes > 0 && x.p !== null).sort((a, b) => perfDesc(a.p, b.p));
  const pl = { ytd: "bu yıl", "12m": "son 12 ay", all: "tüm zamanlar" }[V.period];
  return `<div class="phead"><div><h1>Raporlar</h1><p class="lead">Siparişe dönmüş alımlardan hesaplanır (KDV hariç, sipariş günündeki kurla). Veri biriktikçe harcama dağılımı, fiyat değişimi ve tedarik riskleri netleşir.</p></div><span class="spacer"></span>
    <div class="seg" role="group" aria-label="Dönem">${[["ytd", "Bu yıl"], ["12m", "Son 12 ay"], ["all", "Tümü"]].map(([k, l]) => `<button data-act="period" data-v="${k}" aria-pressed="${V.period === k}">${l}</button>`).join("")}</div>
    <button class="btn" data-act="export-report">Raporu indir (CSV)</button></div>
  <div class="strip">
    <div><div class="v">${short(total)}</div><div class="k">Sipariş hacmi</div><div class="d">${reqs.length} sipariş, ${pl}</div></div>
    <div><div class="v">${short(sAvg + sNeg)}</div><div class="k">Tasarruf</div><div class="d">${short(sAvg)} seçim + ${short(sNeg)} pazarlık</div></div>
    <div><div class="v">${cycles.length ? nf0.format(sum(cycles) / cycles.length) + " gün" : "–"}</div><div class="k">Talepten siparişe</div><div class="d">ortalama süre</div></div>
    <div><div class="v">${qcount.length ? nf1.format(sum(qcount) / qcount.length) : "–"}</div><div class="k">Talep başına teklif</div><div class="d">hedef en az ${settings().minQuotes}</div></div>
    <div><div class="v">${dl ? pct(ot / dl * 100) : "–"}</div><div class="k">Zamanında teslim</div><div class="d">${dl} teslimat</div></div>
  </div>
  <div class="stack">
    <section class="panel"><div class="panel-h"><h2>Aylık sipariş hacmi</h2><span class="sub">son 12 ay</span></div><div class="panel-b">${vbars(mv)}</div></section>
    <div class="cols">
      <section class="panel"><div class="panel-h"><h2>Kategoriye göre</h2></div><div class="panel-b">${hbars(byCat.slice(0, 10), { empty: "Bu dönemde sipariş yok." })}</div></section>
      <section class="panel"><div class="panel-h"><h2>Tedarikçiye göre</h2>${isNum(conc) ? `<span class="sub">en büyük tedarikçi ${pct(conc)}, ilk üç ${pct(top3)}</span>` : ""}</div><div class="panel-b">${hbars(bySup.slice(0, 10).map(x => Object.assign(x, { html: S.suppliers[x.k!] ? supLink(x.k, x.label) : esc(x.label) })), { empty: "Bu dönemde sipariş yok." })}${isNum(conc) && conc > 40 ? '<p class="small" data-sa-y="14"><span class="flag warn">yoğunlaşma</span> Harcamanın büyük kısmı tek tedarikçide; alternatif kaynak geliştirmeyi düşünün.</p>' : ""}</div></section>
    </div>
    <div class="cols">
      <section class="panel"><div class="panel-h"><h2>Bütçe kullanımı</h2><span class="sub">${esc(butceKaynagiMetni(year))}</span></div><div class="panel-b stack">${hbars(depts.map(x => ({ label: x.d.name, value: x.u.used, max: Math.max(x.u.budget ?? 0, x.u.used), over: x.u.budget !== null && x.u.used > x.u.budget, text: butceKullanimMetni(x.d, x.u) })), { empty: "Birim bütçesi Sistem Ayarları'nda tanımlanır." })}${birimsizButceNotu()}</div></section>
      <section class="panel"><div class="panel-h"><h2>Tedarikçi sıralaması</h2><span class="sub">performans puanına göre</span></div>${supRank.length ? `<div class="tw"><table class="rt"><thead><tr><th>Tedarikçi</th><th class="r">Puan</th><th class="r">Seçildi</th><th class="r">Zamanında</th><th class="r">En iyiye uzaklık</th></tr></thead><tbody>${supRank.slice(0, 10).map(x => `<tr class="click" data-act="open-sup" data-id="${x.s.id}"><td class="lead">${esc(x.s.name)}</td><td class="r num">${nf0.format(x.p)}</td><td class="r num">${x.st.wins}/${x.st.quotes}</td><td class="r num">${x.st.deliveries ? pct(x.st.onTimeRate) : "–"}</td><td class="r num">${isNum(x.st.avgGap) ? "+" + pct(x.st.avgGap, 1) : "–"}</td></tr>`).join("")}</tbody></table></div>` : '<div class="panel-b small muted">Teklif kaydı oluştukça dolar.</div>'}</section>
    </div>
    <div class="cols">
      <section class="panel"><div class="panel-h"><h2>Fiyat değişimi</h2><span class="sub">en az iki kez alınan malzemeler, ilk ve son alış</span></div>${priceRows.length ? `<div class="tw"><table class="rt"><thead><tr><th>Malzeme</th><th class="r">İlk</th><th class="r">Son</th><th class="r">Değişim</th></tr></thead><tbody>${priceRows.slice(0, 15).map(x => `<tr class="click" data-act="open-mat" data-id="${x.m.id}"><td class="lead">${esc(x.m.name)}<span class="sub">${fmtDate(x.st.first!.date)} → ${fmtDate(x.st.last!.date)}</span></td><td class="r num">${money(x.st.first!.unitTRY)}</td><td class="r num">${money(x.st.last!.unitTRY)}</td><td class="r">${deltaHTML(x.st.change)}</td></tr>`).join("")}</tbody></table></div>` : '<div class="panel-b small muted">Aynı malzeme ikinci kez alındığında burada görünür.</div>'}</section>
      <section class="panel"><div class="panel-h"><h2>Tek kaynak riski</h2><span class="sub">hiç alternatif teklif alınmamış malzemeler</span></div>${single.length ? `<div class="tw"><table class="rt"><thead><tr><th>Malzeme</th><th>Tek tedarikçi</th><th class="r">Alım</th></tr></thead><tbody>${single.slice(0, 15).map(x => `<tr class="click" data-act="open-mat" data-id="${x.m.id}"><td class="lead">${esc(x.m.name)}</td><td>${esc(x.st.suppliers[0] ? x.st.suppliers[0].name : "–")}</td><td class="r num">${x.st.count}</td></tr>`).join("")}</tbody></table></div>` : '<div class="panel-b small muted">Tek kaynağa bağlı malzeme yok.</div>'}</section>
    </div>
  </div>`;
}
export function reportCSV(): string {
  const from = periodStart();
  const rows: (string | number)[][] = [["Tarih", "Talep", "Birim", "Kategori", "Malzeme", "Tedarikçi", "Tutar TL"]];
  spendLines().filter(l => l.date >= from).forEach(l => rows.push([fmtDate(l.date), l.no, l.department, l.category, (l.materialId ? S.materials[l.materialId]?.name ?? "" : ""), (S.suppliers[l.supplierId] || {}).name || "", nf2.format(l.amount)]));
  return toCSV(rows);
}

/* ================= ayarlar ================= */
// 2397-5 a: basamakları, eşikleri ve rolleri yalnız yönetici (ayarlar.yaz) değiştirir; öteki ayarlar satin-alma.ayar ile yazılır.
let basamakYazar = false;
let ROLLER: readonly { id: number; ad: string }[] = [];
export function setBasamakYazar(v: boolean): void { basamakYazar = v; }
export function basamakYazabilir(): boolean { return basamakYazar; }
export function setRoller(l: readonly { id: number; ad: string }[]): void { ROLLER = l; }
let ONAY_KISILERI: readonly { id: number; ad: string }[] = [];
export function setOnayKisileri(l: readonly { id: number; ad: string }[]): void { ONAY_KISILERI = l; }
const simge = (d: string) => `<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
type Basamak = Settings["approvalLimits"][number];
function onayBasamaklariPaneli(s: Settings): string {
  const L = s.approvalLimits || [];
  const limit = (m: number | null | undefined) => (m === null || m === undefined ? "" : numIn(m));
  const rolAdi = (l: Basamak) => l.rolAdi ?? (l.rolId ? ROLLER.find(r => r.id === l.rolId)?.ad ?? null : null);
  const kademe = s.onayKademesi === undefined ? "" : `<p class="small">${s.onayKademesi
    ? `<span class="flag good">${simge(SIMGELER.check)} Basamak denetimi açık</span> <span class="muted">Onaylayan, karar tutarının düştüğü basamağın ya da üst basamağın rolünü taşımalı ya da o basamaklardan birinde kişi olarak yazılı olmalı.</span>`
    : `<span class="flag mute">Basamak denetimi kapalı</span> <span class="muted">Onay yetkisi olan herkes onaylar; roller ve kişiler kayıtlı kalır, denetim açılınca geçerli olur.</span>`}${basamakYazar ? ' <span class="muted">Açıp kapatmak: Sistem Ayarları, “Satın alma onay basamakları”.</span>' : ""}</p>`;
  const rolSecenekleri = (l: Basamak) => {
    const bilinen = ROLLER.some(r => r.id === l.rolId);
    const eski = !bilinen && l.rolId ? `<option value="${l.rolId}" selected>${esc(rolAdi(l) ?? `Rol #${l.rolId}`)}</option>` : "";
    return `<option value="">Rol yok</option>${eski}${ROLLER.map(r => `<option value="${r.id}"${l.rolId === r.id ? " selected" : ""}>${esc(r.ad)}</option>`).join("")}`;
  };
  // 3442-7b a: basamağa yazılı kişi rolü olmasa da o basamağı ve alttakileri onaylar; seçenekler satın alma onaylama yetkisi taşıyanlar.
  const kisiHucresi = (l: Basamak, i: number) => {
    const yazili = l.kisiler ?? [];
    const ciplar = yazili.map(k => `<span class="chip sa-onay-kisi" data-apk-kisi="${k.id}" data-ad="${esc(k.ad)}">${esc(k.ad)} <button type="button" class="sa-onay-kisi-cikar" data-act="ap-kisi-cikar" data-i="${i}" data-kisi="${k.id}" aria-label="${esc(`${k.ad}: basamaktan çıkar`)}">${simge(SIMGELER.x)}</button></span>`).join("");
    const secilebilir = ONAY_KISILERI.filter(k => !yazili.some(y => y.id === k.id));
    const ekle = secilebilir.length
      ? `<span class="row sa-onay-kisi-ekle"><select data-apk="kisiSec" aria-label="Basamağa kişi ekle"><option value="">Kişi seç</option>${secilebilir.map(k => `<option value="${k.id}">${esc(k.ad)}</option>`).join("")}</select><button type="button" class="btn sm" data-act="ap-kisi-ekle" data-i="${i}">${simge(SIMGELER.plus)} Ekle</button></span>`
      : "";
    // Arayüz 3442-7b 1: denetim kapalıyken yazılı kişi bir şeyi kısıtlamaz; ekran bunu söyler.
    const kapali = yazili.length && s.onayKademesi === false ? `<p class="xs muted" data-ap-kisi-kapali>Denetim kapalı; bu kişi şimdilik kısıtlamaz.</p>` : "";
    return `<div class="chips">${ciplar}</div>${kapali}${ekle}`;
  };
  const kisiAdlari = (l: Basamak) => (l.kisiler ?? []).map(k => esc(k.ad)).join(", ");
  const satirlar = basamakYazar
    ? L.map((l, i) => `<tr data-ap="${i}"><td><input type="text" inputmode="decimal" data-apk="max" value="${limit(l.max)}" placeholder="limitsiz" aria-label="Üst limit (TL)"></td><td><input type="text" data-apk="role" value="${esc(l.role)}" aria-label="Basamak adı"></td><td><select data-apk="rolId" aria-label="Onaylayan rol">${rolSecenekleri(l)}</select></td><td>${kisiHucresi(l, i)}</td><td class="acts"><button class="btn ghost danger sa-kaldir" data-act="rm-ap" data-i="${i}" aria-label="${esc(`${l.role || "Basamak"}: kaldır`)}" title="Kaldır; kaydedene kadar geri alınabilir">${simge(SIMGELER.trash)}</button></td></tr>`).join("")
    : L.map(l => { const r = rolAdi(l); return `<tr><td class="num">${l.max === null || l.max === undefined ? '<span class="muted">limitsiz</span>' : `${numIn(l.max)} ₺`}</td><td>${esc(l.role)}</td><td>${r ? esc(r) : l.rolId ? '<span class="muted">Rol atanmış</span>' : '<span class="muted">Rol yok</span>'}</td><td>${kisiAdlari(l) || '<span class="muted">–</span>'}</td></tr>`; }).join("");
  return `<section class="panel" data-sa-basamaklar><div class="panel-h"><h2>Onay limitleri</h2><span class="sub">karar tutarı (KDV hariç TL) bu değere kadar bu basamağın onayıyla</span></div><div class="panel-b">
      ${kademe}
      ${basamakYazar ? "" : `<p class="small"><span class="flag mute">${simge(SIMGELER.lock)} Salt okunur</span> <span class="muted">Basamakları, eşikleri, rolleri ve kişileri yalnız yönetici değiştirir. Diğer ayarları kaydedebilirsiniz.</span></p>`}
      <table class="itbl rt"><thead><tr><th>Üst limit (TL)</th><th>Basamak</th><th>Onaylayan rol</th><th>Onaylayan kişiler</th>${basamakYazar ? "<th></th>" : ""}</tr></thead><tbody id="ap-rows">${satirlar}</tbody></table>
      ${basamakYazar ? `<div class="row" data-sa-y="5"><button class="btn sm" data-act="add-ap">${simge(SIMGELER.plus)} Basamak ekle</button><span class="small muted">Boş limit en üst basamaktır. Rolü ve kişisi boş basamak, rolü ya da kişisi olan basamağın üstünde olamaz. Basamağa yazılan kişi rolü olmasa da o basamağı ve alttakileri onaylar.</span></div>` : ""}</div></section>`;
}
// 3492: kayıt adı boş basamağı düşürür; bu yüzden limiti, rolü ya da kişisi girilmiş ama adı boş basamak ve "Ekle"ye basılmadan
// seçili bırakılan kişi kaydı durdurur ("kaydedildi" deyip sessizce kaybetmesin). Tamamen boş satır sorun değildir, düşer.
export function basamakEksigi(kok: ParentNode = document): { ileti: string; not: string; odak: HTMLElement } | null {
  if (!basamakYazar) return null;
  for (const [i, tr] of [...kok.querySelectorAll<HTMLElement>("#ap-rows tr")].entries()) {
    const ad = tr.querySelector<HTMLInputElement>("[data-apk=role]");
    const dolu = (tr.querySelector<HTMLInputElement>("[data-apk=max]")?.value.trim() ?? "") !== ""
      || (tr.querySelector<HTMLSelectElement>("[data-apk=rolId]")?.value ?? "") !== ""
      || tr.querySelector("[data-apk-kisi]") !== null;
    if (ad && ad.value.trim() === "" && dolu) return { ileti: `${i + 1}. basamağın adı boş. Basamak sütununa bir ad yazıp yeniden kaydedin.`, not: "Basamak adı gerekli.", odak: ad };
    const sec = tr.querySelector<HTMLSelectElement>("[data-apk=kisiSec]");
    if (sec && sec.value !== "") return { ileti: `${i + 1}. basamakta seçilen kişi eklenmedi. Önce "Ekle"ye basın ya da seçimi kaldırın.`, not: "Seçilen kişi eklenmedi.", odak: sec };
  }
  return null;
}
function butceKaynagiMetni(yil: string): string {
  const b = settings().butceDurumu;
  return b?.kaynak === "yil" ? `${yil} bütçesi, onay ${fmtDate(tsDate(Date.parse(b.onay!)))}; personel hariç` : yil;
}
function butceKullanimMetni(d: DepartmentSetting, u: { budget: number | null; used: number }): string {
  if (u.budget !== null) return `${short(u.used)} / ${short(u.budget)} (${u.budget === 0 ? "bütçe sıfır" : pct(u.used / u.budget * 100)})`;
  if (settings().butceDurumu?.kaynak !== "yil") return short(u.used) + ", bütçe yok";
  return `${short(u.used)}, ${d.departmanNo == null ? "departmana eşlenmemiş" : "bütçe girilmemiş"}`;
}
function birimsizButceNotu(): string {
  const b = settings().butceDurumu;
  const satir = (ad: string, t: number | null | undefined) => (t == null ? "" : `<p class="small muted">${ad}: ${money(t, "TRY", 0)}</p>`);
  return satir("Birime bölünmemiş (Şirket geneli) bütçe", b?.sirketGeneli) + satir("Birime bağlı olmayan departmanların bütçesi", b?.birimsizDepartman);
}
function butceNotu(s: Settings): string {
  const b = s.butceDurumu;
  if (b?.kapaliYil) return `<p class="small muted" role="note">${b.kapaliYil} bütçesi onaylandı; birim bütçesi ${b.kapaliYil} yılından başlayarak Finans &gt; Bütçe'deki yıl bütçesinden okunur, burada değişmez.${b.kaynak === "yil" ? "" : ` Aşağıdaki tutarlar ${b.yil} yılınındır.`} Birimin hangi departmanın bütçesini okuyacağını buradan seçin.</p>`;
  return b?.kaynak === "kayit" ? `<p class="small muted" role="note">${b.yil} raporu, yıl bütçesi ilk onaylandığında saklanan tutarları gösterir; buradaki değişiklik ${b.yil + 1} yılından itibaren geçerlidir.</p>` : "";
}
function departmanSecimi(s: Settings, d: DepartmentSetting): string {
  if (!s.departmanlar) return "";
  const kapanan = d.departmanNo != null && !s.departmanlar.some(x => x.no === d.departmanNo) ? [{ no: d.departmanNo, ad: "Kapatılmış departman" }] : [];
  return `<td><select data-dk="departman" aria-label="${esc(d.name || "Yeni birim")} departmanı"><option value="">Eşlenmemiş</option>${[...s.departmanlar, ...kapanan].map(x => `<option value="${x.no}"${x.no === d.departmanNo ? " selected" : ""}>${esc(x.ad)}</option>`).join("")}</select></td>`;
}
// 4947: stok, emir, proje ve fason alımı üretim maliyetidir; yalnız genel gider alımının kalemi kategorisinden okunur. Yeni kategori
// kaydedilince listeye girer: kalemi adla eşlenir.
function kategoriKalemiBolumu(s: Settings): string {
  if (!s.kategoriKalemleri?.length) return "";
  const satir = (k: { ad: string; kalem: AlimKalemi | null }) => `<label class="f"><span>${esc(k.ad)}</span><select data-kategori-kalemi="${esc(k.ad)}" aria-label="${esc(k.ad)} bütçe kalemi"><option value="">Eşlenmemiş</option>${(Object.keys(ALIM_KALEMI_ADI) as AlimKalemi[]).map(x => `<option value="${x}"${x === k.kalem ? " selected" : ""}>${ALIM_KALEMI_ADI[x]}</option>`).join("")}</select></label>`;
  return `<section class="panel"><div class="panel-h"><h2>Kategorilerin bütçe kalemi</h2><span class="sub">stoğa, emre, projeye ve fasona giden alım üretim maliyetidir; öteki alımın kalemi buradan okunur</span></div><div class="panel-b stack"><div class="grid g4">${s.kategoriKalemleri.map(satir).join("")}</div><p class="small muted">Yeni kategorinin kalemi, ayarlar kaydedilince seçilir.</p></div></section>`;
}
function kapaliButceMetni(s: Settings, d: DepartmentSetting): string {
  const tutar = s.butceDurumu?.kaynak === "yil" ? d.gecerli ?? null : parseNum(d.budget) || null;
  return tutar === null ? "–" : money(tutar, "TRY", 0);
}
export function viewSettings(draft?: Settings | null): string {
  const s = draft ?? settings();
  return `<div class="phead"><div><h1>Ayarlar</h1><p class="lead">Onay limitleri kararın kimin onayına gideceğini belirler; kurlar, fırsat maliyeti ve bütçeler karşılaştırmayı etkiler.</p></div><span class="spacer"></span><button class="btn primary" data-act="save-settings">Ayarları kaydet</button></div>
  <div class="stack" id="settings-form">
  ${onayBasamaklariPaneli(s)}
  <section class="panel"><div class="panel-h"><h2>Kurlar ve vade maliyeti</h2>${s.ratesDate ? `<span class="sub">kurlar finanstan, ${fmtDate(s.ratesDate)}</span>` : '<span class="flag warn">finansta kur yok</span>'}</div>
    <div class="panel-b"><div class="tw"><table class="rt"><thead><tr><th>Para birimi</th><th>TL kuru</th><th>Aylık fırsat maliyeti (%)</th></tr></thead><tbody>
    ${CURS.map(c => `<tr><td class="lead"><b>${c}</b> ${SYM[c]}</td><td class="num">${c === "TRY" ? "1" : isNum(s.currencies[c].rate) ? nfx.format(s.currencies[c].rate!) : '<span class="muted">finansta kur yok</span>'}</td><td class="num" data-sa-y="15">%${numIn(parseNum(s.currencies[c].monthly))}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="small muted" data-sa-y="16">Kur ve faiz finansın tablolarından okunur; burada değiştirilmez, Satın Alma ana sayfasındaki kur ve faiz şeridinden girilir. Teklif kendi günündeki kurla saklanır ve sonradan değişmez; finansta o günün kuru yoksa teklifte girilir. Finansta faiz yoksa fırsat maliyeti sıfır sayılır. Şu anki ayarla 90 gün vadeli 100.000 ₺ bugün yaklaşık ${money(100000 * vadeIndirimCarpani(parseNum(s.currencies.TRY.monthly) || 0, 90), "TRY", 0)} değerinde.</p></div></section>
  <section class="panel"><div class="panel-h"><h2>Değerlendirme varsayılanları</h2></div><div class="panel-b grid g4">
    ${CRIT.map(c => `<label class="f"><span>${c.l} ağırlığı</span><input type="number" min="0" max="100" data-set="w" data-k="${c.k}" value="${+s.weights[c.k] || 0}"></label>`).join("")}
    <label class="f"><span>Teklif geçerliliği (gün)</span><input type="number" min="1" data-set="validityDays" value="${s.validityDays}"></label>
    <label class="f"><span>Önerilen en az teklif</span><input type="number" min="1" data-set="minQuotes" value="${s.minQuotes}"></label>
    <label class="f"><span>Fiyat artış uyarısı (%)</span><input type="number" min="1" data-set="priceAlertPct" value="${s.priceAlertPct}"></label>
    <label class="f"><span>Şirket adı <small>— Sistem Ayarları &gt; Firma adı'ndan gelir</small></span><input type="text" readonly value="${esc(s.company)}"></label>
  </div><div class="panel-b" data-sa-agirlik-aciklama><p class="small muted">Ağırlıklar her talepte karşılaştırma ekranından o talebe özel değiştirilebilir; burada yeni talebin başlangıcıdır. Puan 0-100 arasıdır:</p>
    <ul class="small muted">
      <li>Maliyet: en düşük net maliyet 100; diğerleri en düşük ÷ kendi maliyeti. Net maliyet TL'ye çevrilmiş, vadeyle bugüne indirgenmiş toplamdır (iskonto, nakliye, masraf dahil); teklif verilmeyen kalem en pahalı teklifin fiyatıyla doldurulur.</li>
      <li>Termin: ihtiyaç tarihi varsa her gecikme günü puan düşürür, 15 günde sıfır; yoksa en kısa termin 100, 30 gün fazlası sıfır.</li>
      <li>Tedarikçi: yıldız puanı, zamanında teslim oranı (1,5 kat) ve kalite oranının ortalaması.</li>
      <li>Garanti: 12 aya kadar orantılı; fazlası ek puan getirmez.</li>
      <li>Bilinmeyen ölçüt (termin girilmemiş, tedarikçinin verisi yok) o teklifte hesaba katılmaz; ağırlığı bilinen ölçütlere dağılır. Sıralamada önce bütün kalemlere teklif verenler gelir.</li>
    </ul></div></section>
  <div class="cols">
    <section class="panel"><div class="panel-h"><h2>Birimler ve yıllık bütçe</h2></div><div class="panel-b">
      ${butceNotu(s)}<table class="itbl rt"><thead><tr><th>Birim</th>${s.departmanlar ? "<th>Departman</th>" : ""}<th>${s.butceDurumu && (s.butceDurumu.kaynak === "yil" || s.butceDurumu.kapaliYil) ? `${s.butceDurumu.yil} bütçesi (TL)` : "Yıllık bütçe (TL)"}</th><th></th></tr></thead><tbody id="dep-rows">${(s.departments || []).map((d, i) => `<tr data-dep="${i}"><td><input type="text" data-dk="name" aria-label="Birim" value="${esc(d.name)}"></td>${departmanSecimi(s, d)}<td class="num">${s.butceDurumu?.kapaliYil ? esc(kapaliButceMetni(s, d)) : `<input type="text" inputmode="decimal" data-dk="budget" aria-label="Yıllık bütçe" value="${numIn(parseNum(d.budget))}" placeholder="tanımsız">`}</td><td class="acts"><button class="btn sm ghost danger" data-act="rm-dep" data-i="${i}">Kaldır</button></td></tr>`).join("")}</tbody></table>
      <div class="row" data-sa-y="5"><button class="btn sm" data-act="add-dep">Birim ekle</button></div></div></section>
  </div>
  <section class="panel"><div class="panel-h"><h2>Malzeme kategorileri</h2><span class="sub">her satıra bir kategori</span></div><div class="panel-b"><textarea id="set-cats" data-sa-y="17">${esc((s.categories || []).join("\n"))}</textarea></div></section>
  ${s.talepCategories === undefined ? "" : `<section class="panel"><div class="panel-h"><h2>Talep kategorileri</h2><span class="sub">her satıra bir kategori; talep açarken önerilir, serbest ad da yazılabilir</span></div><div class="panel-b"><textarea id="set-talep-cats" data-sa-y="17" aria-label="Talep kategorileri">${esc(s.talepCategories.join("\n"))}</textarea></div></section>`}
  ${kategoriKalemiBolumu(s)}
  <section class="panel"><div class="panel-h"><h2>Veriler</h2></div><div class="panel-b stack" data-sa-y="18">
    <p class="small muted">Veriler CORE sunucusunda tutulur; yedeği CORE alır. ${Object.keys(S.requests).length} talep, ${Object.keys(S.materials).length} malzeme, ${Object.keys(S.suppliers).length} tedarikçi kayıtlı.</p>
  </div></section>
  <div class="row"><button class="btn primary" data-act="save-settings">Ayarları kaydet</button></div>
  </div>`;
}
export function hasSampleData(): boolean { return (["requests", "suppliers", "materials"] as const).some(c => Object.values(S[c]).some(x => x.sample)); }
