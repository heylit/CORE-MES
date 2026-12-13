// 4440 a (düzen A, tek kart): onaylayanın karar için baktığı şey (ne, kimden, kaça, daha ucuzu var mı) tek kartta; teklif kartları,
// dağılım matrisi, onay geçmişi ve hareketler kapalı "Ayrıntılar"da durur, silinmez.
import type { PurchaseRequest, RequestItem } from "./tipler.ts";
import type { EvalRow, Evaluation } from "./calc.ts";
import { payText, supName } from "./calc.ts";
import { esc, fmtTs, money, numIn, parseNum } from "./util.ts";
import { faizUyarisi, tabItems, tabLog } from "./views.ts";
import { simge, teklifKartlariHTML } from "./onay-karsilastirma.ts";
import { onayDagilimiHTML } from "./karar-matrisi.ts";
import { kararVeren } from "./onaylayan.ts";
import { nameOf } from "./store.ts";

export interface OnayIciGirdisi {
  r: PurchaseRequest;
  ev: Evaluation;
  toplamTL: number;
  netTL: number;
  secilen: ReadonlySet<string>;
  bekliyor: boolean;
  gerekenOnay: string;
  onaylayanlar: string | null;
  onerilenSecildi: boolean;
}

const tl = (n: number | null, k = 0) => (n === null ? "–" : money(n, "TRY", k));
// Tutar teklifin para biriminden kurla TL'ye, iskonto düşülerek; nakliye ve masraf kaleme dağıtılmaz (toplamdadır).
export const kalemTutariTL = (x: EvalRow, it: RequestItem): number | null => { const l = x.c.lines[it.id]; return l ? l.line * x.c.unitTRY : null; };
const birimTL = (x: EvalRow, it: RequestItem): number | null => { const l = x.c.lines[it.id]; return l ? l.unit * x.c.unitTRY : null; };

export function kalemTeklifi(r: PurchaseRequest, ev: Evaluation, it: RequestItem): EvalRow | null {
  const qid = r.award?.mode === "split" ? r.award.splits?.[it.id] : r.award?.quoteId;
  return ev.all.find((x) => x.q.id === qid) ?? null;
}

// Kalemde seçilenden ucuz değerlendirmeye giren teklif varsa adı ve farkı; yoksa "en ucuz"; başka teklif yoksa "tek teklif".
export function digerTeklifler(ev: Evaluation, it: RequestItem, x: EvalRow | null): { tur: "ucuz" | "en-ucuz" | "tek"; ad?: string; fark?: number } | null {
  if (!x) return null;
  const s = kalemTutariTL(x, it);
  const digerleri = ev.elig.filter((y) => y.q.id !== x.q.id).map((y) => ({ y, t: kalemTutariTL(y, it) })).filter((d): d is { y: EvalRow; t: number } => d.t !== null);
  if (s === null || digerleri.length === 0) return { tur: "tek" };
  const en = digerleri.reduce((a, b) => (b.t < a.t ? b : a));
  return en.t < s ? { tur: "ucuz", ad: supName(en.y.q), fark: s - en.t } : { tur: "en-ucuz" };
}
const digerMetni = (d: ReturnType<typeof digerTeklifler>) => (!d ? "" : d.tur === "tek" ? '<span class="muted">tek teklif</span>'
  : d.tur === "en-ucuz" ? '<span class="sa-oi-iyi">en ucuz</span>' : `<span class="sa-oi-uyari">${esc(d.ad ?? "")} ${tl(d.fark ?? null)} ucuz</span>`);

function gecmisHTML(r: PurchaseRequest): string {
  const o = r.award?.approvals ?? [];
  return o.length ? `<ul class="sa-oy-gecmis">${o.map((x) => `<li>${simge(x.decision === "approved" ? "check" : "x")} <span><b>${x.decision === "approved" ? "Onaylandı" : "Reddedildi"}</b>, ${esc(kararVeren(x, nameOf(x.by)))}, ${fmtTs(x.at)}${x.note ? `: “${esc(x.note)}”` : ""}</span></li>`).join("")}</ul>`
    : '<p class="small muted">Henüz karar yok.</p>';
}

export function onayIciHTML(g: OnayIciGirdisi): string {
  const { r, ev } = g;
  const tekTeklif = r.award?.mode === "split" ? null : ev.all.find((y) => y.q.id === r.award?.quoteId) ?? null;
  const tedarikciler = r.award?.mode === "split" ? new Set(Object.values(r.award.splits ?? {})).size : 1;
  // Bölünmüş kalem aynı adla birden çok satırdadır (3442-5): o adda miktar da yazılır, tedarikçiler arası pay görünsün.
  const adSayisi = new Map<string, number>(); for (const it of r.items || []) adSayisi.set(it.name, (adSayisi.get(it.name) ?? 0) + 1);
  const kalemAdi = (it: RequestItem) => ((adSayisi.get(it.name) ?? 0) > 1 ? `${it.name} ${numIn(it.qty ?? 0)} ${it.unit ?? ""}`.trim() : it.name);
  const satirlar = (r.items ?? []).map((it) => {
    const x = kalemTeklifi(r, ev, it);
    return `<tr data-kalem="${esc(it.id)}"><td class="lead"><b>${esc(kalemAdi(it))}</b></td><td class="num" data-l="Miktar">${numIn(it.qty ?? 0)} ${esc(it.unit ?? "")}</td>
      <td data-l="Tedarikçi">${x ? esc(supName(x.q)) : "–"}</td><td class="r num" data-l="Birim fiyat">${tl(x ? birimTL(x, it) : null, 2)}</td>
      <td class="r num" data-l="Tutar"><b>${tl(x ? kalemTutariTL(x, it) : null)}</b></td><td data-l="Diğer teklifler">${digerMetni(digerTeklifler(ev, it, x))}</td></tr>`;
  }).join("");
  const gerekce = r.award?.reason ? `<div class="sa-oi-gerekce"><div class="xs muted">Gerekçe</div><div>${esc(r.award.reason)}</div></div>`
    : !g.onerilenSecildi && r.award?.mode === "single" ? '<div class="sa-oi-gerekce"><div class="xs muted">Gerekçe</div><div class="sa-oi-uyari">Önerilen teklif seçilmedi; gerekçe yazılmamış.</div></div>' : "";
  const karar = g.bekliyor ? `<div class="sa-oi-karar">
      <label class="f sa-oi-not"><span>Not <small>ret için zorunlu</small></span><input type="text" id="ap-note" placeholder="Örn. vade kısa" data-onay-eylemi="reddet"></label>
      <div class="row sa-oy-dugmeler" data-sa-y="14"><button class="btn good" id="ap-onayla" data-act="approve" data-onay-eylemi="onayla">${simge("check")} Onayla</button><button class="btn bad" data-act="reject">Reddet</button><button class="btn" data-act="oneri-penceresi">${simge("route")} Öneriyle geri gönder</button></div>
    </div>` : `<div class="sa-oi-karar sa-oi-gecmis">${gecmisHTML(r)}</div>`;
  const disarida = ev.all.filter((x) => !ev.elig.includes(x));
  const alt = g.bekliyor ? `<div class="sa-oy-alt" role="group" aria-label="Onay"><button class="btn good" data-act="approve">${simge("check")} Onayla</button><button class="btn bad" data-act="ret-penceresi">Reddet</button><button class="btn" data-act="oneri-penceresi" aria-label="Öneriyle geri gönder">${simge("route")}</button></div>` : "";
  return `<section class="panel sa-oi"><div class="panel-b stack">
    <div class="sa-oi-serit">
      <div><div class="xs muted">Tutar (KDV hariç)</div><b class="sa-oy-tutar num">${tl(g.toplamTL)}</b>${Math.round(g.netTL) !== Math.round(g.toplamTL) ? `<div class="xs muted">net bugünkü maliyet ${tl(g.netTL)}</div>` : ""}</div>
      <div><div class="xs muted">Tedarikçi</div><b>${tekTeklif ? esc(supName(tekTeklif.q)) : `${tedarikciler} tedarikçi`}</b>${tekTeklif ? `<div class="xs muted">${esc(payText(tekTeklif.q))}, termin ${parseNum(tekTeklif.q.leadDays) ?? "?"} gün</div>` : ""}</div>
      <div><div class="xs muted">Gereken onay</div><b data-sa-y="22">${esc(g.gerekenOnay)}</b>${g.onaylayanlar ? `<div class="xs muted sa-onaylayan">${esc(g.onaylayanlar)}</div>` : ""}</div>
      ${gerekce}
    </div>
    ${karar}
    <div class="tw"><table class="rt sa-oi-kalemler"><thead><tr><th>Kalem</th><th>Miktar</th><th>Tedarikçi</th><th class="r">Birim fiyat</th><th class="r">Tutar</th><th>Diğer teklifler</th></tr></thead><tbody>${satirlar}</tbody></table></div>
    <p class="xs muted">Tutarlar KDV hariç TL; nakliye ve masraf kalemlere dağıtılmaz, toplam tutardadır.</p>
  </div></section>
  <details class="adv sa-oi-ayrinti"><summary>Ayrıntılar: teklifler, ödeme, teslimat, geçmiş</summary><div class="stack">
    ${r.award?.mode === "split" ? onayDagilimiHTML(r) : ""}
    ${teklifKartlariHTML(r, ev, g.secilen, g.netTL)}
    ${disarida.length ? `<p class="small muted">Değerlendirme dışı: ${disarida.map((x) => esc(supName(x.q)) + (x.q.compliant === false ? " (teknik uygun değil)" : " (fiyat girilmemiş)")).join(", ")}</p>` : ""}
    ${faizUyarisi(ev.elig.filter((x) => x.c.faizYok).map((x) => x.q.currency))}
    ${g.bekliyor ? `<h3>Onay geçmişi</h3>${gecmisHTML(r)}` : ""}${tabItems(r, true)}${tabLog(r)}
  </div></details>${alt}`;
}
