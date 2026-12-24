// 4539: onaylayanın karar için baktığı şey (ne, kimden, kaça, daha ucuzu var mı) tek bakışta: üstte ön tablo ve karar, altında tam
// genişlikte kalem x tedarikçi karşılaştırması. Kapalı "Ayrıntılar" (teklif kartları, dağılım, hareketler) yoktur; seçilen teklif
// her kalem satırında işaretlidir, önceki kararlar ön tabloda yazılır.
import type { PurchaseRequest, RequestItem } from "./tipler.ts";
import type { EvalRow, Evaluation } from "./calc.ts";
import { payText, supName } from "./calc.ts";
import { esc, fmtDate, fmtTs, money, numIn, parseNum } from "./util.ts";
import { faizUyarisi } from "./views.ts";
import { simge } from "./onay-karsilastirma.ts";
import { kararVeren } from "./onaylayan.ts";
import { nameOf } from "./store.ts";
import { BASKA_ONAY_BEKLENIYOR } from "./karar-onayi.ts";
import { butceHucresi, type ButceSatiri } from "./onay-butcesi.ts";

export interface OnayIciGirdisi {
  r: PurchaseRequest;
  ev: Evaluation;
  toplamTL: number;
  netTL: number;
  bekliyor: boolean;
  /** 4661 D2: dört göz açık ve kararı bu kişi verdi; Onayla yerine bekleme yazısı çıkar. */
  baskaOnayBekler?: boolean;
  /** 4947: alımın onaylı yıl bütçesindeki yeri; bütçe yoksa boş. */
  butce?: readonly ButceSatiri[];
  /** Aşımı bu kişi onaylayamıyorsa nedeni: Onayla kapalı, Reddet açık kalır. */
  butceEngeli?: string | null;
  gerekenOnay: string;
  onaylayanlar: string | null;
  onerilenSecildi: boolean;
  /** Talebin onaya geliş günü (YYYY-MM-DD); bilinmiyorsa null. */
  gelis: string | null;
  /** Son karar "Onaylandı" olarak sayfanın üstünde yazıyor; karar kutusu onu yinelemez. */
  sonOnayUstte?: boolean;
}

const tl = (n: number | null, k = 0) => (n === null ? "–" : money(n, "TRY", k));
// Tutar teklifin para biriminden kurla TL'ye, iskonto düşülerek; nakliye ve masraf kaleme dağıtılmaz (toplamdadır).
export const kalemTutariTL = (x: EvalRow, it: RequestItem): number | null => { const l = x.c.lines[it.id]; return l ? l.line * x.c.unitTRY : null; };
const birimTL = (x: EvalRow, it: RequestItem): number | null => { const l = x.c.lines[it.id]; return l ? l.unit * x.c.unitTRY : null; };

export function kalemTeklifi(r: PurchaseRequest, ev: Evaluation, it: RequestItem): EvalRow | null {
  const qid = r.award?.mode === "split" ? r.award.splits?.[it.id] : r.award?.quoteId;
  return ev.all.find((x) => x.q.id === qid) ?? null;
}

function gecmisHTML(r: PurchaseRequest, sonuAtla = false): string {
  const o = (r.award?.approvals ?? []).slice(0, sonuAtla ? -1 : undefined);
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
  // 4454: karşılaştırma tablosu; satır kalem, sütun tedarikçi (değerlendirmeye girenler puan sırasıyla, sonra dışarıdakiler).
  const sutunlar = [...ev.ranking, ...ev.all.filter((x) => !ev.elig.includes(x))];
  const kararSutunu = (x: EvalRow) => (r.items ?? []).some((it) => kalemTeklifi(r, ev, it)?.q.id === x.q.id);
  const kars = (r.items ?? []).map((it) => {
    const secilen = kalemTeklifi(r, ev, it);
    const tutarlar = sutunlar.map((x) => (ev.elig.includes(x) ? kalemTutariTL(x, it) : null));
    const enAz = Math.min(...tutarlar.filter((t): t is number => t !== null));
    const hucreler = sutunlar.map((x, i) => {
      const t = kalemTutariTL(x, it), b = birimTL(x, it);
      if (t === null) return '<td class="r muted">–</td>';
      const enUcuz = tutarlar[i] === enAz && tutarlar.filter((u) => u !== null).length > 1;
      const sinif = [x.q.id === secilen?.q.id ? "sa-oi-secilen" : "", enUcuz ? "sa-oi-enaz" : "", ev.elig.includes(x) ? "" : "muted"].filter(Boolean).join(" ");
      return `<td class="r num ${sinif}"${x.q.id === secilen?.q.id ? ' aria-label="seçilen"' : ""}><b>${tl(b, 2)}</b><div class="xs">${tl(t)}${enUcuz ? '<span class="sa-oi-enaz-yazi"> en ucuz</span>' : ""}</div></td>`;
    }).join("");
    return `<tr data-kalem="${esc(it.id)}"><th scope="row" class="sa-oi-kalem">${esc(kalemAdi(it))}<div class="xs muted sa-oi-tel">${numIn(it.qty ?? 0)} ${esc(it.unit ?? "")}</div></th><td class="num r sa-oi-miktar">${numIn(it.qty ?? 0)} ${esc(it.unit ?? "")}</td>${hucreler}</tr>`;
  }).join("");
  const kararTutari = (x: EvalRow) => (r.items ?? []).reduce((t, it) => t + (kalemTeklifi(r, ev, it)?.q.id === x.q.id ? kalemTutariTL(x, it) ?? 0 : 0), 0);
  // 3799: dövizli teklifte kur ve onaya gönderimde sabitlendiyse "sabit"; tutarlar bu kurla TL'dir.
  const dovizVar = sutunlar.some((x) => x.q.currency !== "TRY");
  const kurHucresi = (x: EvalRow) => (x.q.currency === "TRY" ? "–"
    : `${esc(x.q.currency)} ${x.c.rate.toLocaleString("tr-TR", { maximumFractionDigits: 4 })}${r.award?.kurKilidi && typeof r.award.fx?.[x.q.currency] === "number" ? ' <span class="flag info">sabit</span>' : ""}`);
  const alt = (ad: string, f: (x: EvalRow) => string, sinif = "") => `<tr class="${sinif}"><th scope="row" class="sa-oi-kalem">${ad}</th><td class="sa-oi-miktar"></td>${sutunlar.map((x) => `<td class="r">${f(x)}</td>`).join("")}</tr>`;
  const karsTablo = `${sutunlar.length > 1 ? `<p class="xs muted sa-oi-tel">${sutunlar.length} firma yan yana; tablo yana kayar.</p>` : ""}<div class="tw sa-oi-kars-kap"><table class="sa-oi-kars"><thead><tr><th scope="col" class="sa-oi-kalem">Kalem</th><th scope="col" class="r sa-oi-miktar">Miktar</th>${sutunlar.map((x) => `<th scope="col" class="r sa-oi-firma"><span class="sa-oi-firma-ad" title="${esc(supName(x.q))}">${esc(supName(x.q))}</span>${kararSutunu(x) ? `<div class="xs sa-oi-iyi">${simge("check")} kararda ${(r.items ?? []).filter((it) => kalemTeklifi(r, ev, it)?.q.id === x.q.id).length} kalem</div>` : ev.elig.includes(x) ? "" : '<div class="xs muted">değerlendirme dışı</div>'}</th>`).join("")}</tr></thead>
    <tbody>${kars}</tbody>
    <tfoot>${alt("Teklif toplamı", (x) => (ev.elig.includes(x) ? `${tl(x.c.totalTRY)}${x.c.covered < (r.items ?? []).length ? '<div class="xs muted">eksik kalemli</div>' : ""}` : "–"))}${dovizVar ? alt("Kur", kurHucresi) : ""}${alt("Termin", (x) => `${parseNum(x.q.leadDays) ?? "–"} gün`)}${alt("Ödeme", (x) => esc(payText(x.q)))}${alt("Puan", (x) => (ev.elig.includes(x) ? numIn(Math.round(x.score)) : "–"))}${alt("Bu karar", (x) => (kararSutunu(x) ? `<b>${tl(kararTutari(x))}</b>` : ""), "sa-oi-bu-karar")}</tfoot></table></div>
    <p class="xs muted">Hücrede birim fiyat ve altında kalem tutarı; KDV hariç TL. Teklif toplamı tedarikçinin bütün kalemleri aldığındaki tutardır (nakliye, masraf dahil); bu kararın tutarı "Bu karar" satırındadır.</p>`;
  const engel = g.butceEngeli ? ' disabled aria-describedby="ap-butce-engeli"' : "";
  const karar = g.bekliyor ? `<div class="sa-oi-karar">
      <label class="f sa-oi-not"><span>Not <small>ret için zorunlu</small></span><input type="text" id="ap-note" placeholder="Örn. vade kısa" data-onay-eylemi="reddet"></label>
      ${g.baskaOnayBekler ? `<p class="small muted" role="status">${esc(BASKA_ONAY_BEKLENIYOR)}</p>` : `<div class="row sa-oy-dugmeler" data-sa-y="14"><button class="btn good" id="ap-onayla" data-act="approve" data-onay-eylemi="onayla"${engel}>${simge("check")} Onayla</button><button class="btn bad" data-act="reject">Reddet</button><button class="btn" data-act="oneri-penceresi">${simge("route")} Öneriyle geri gönder</button></div>${g.butceEngeli ? `<p class="small sa-oi-uyari" id="ap-butce-engeli" role="status">${esc(g.butceEngeli)}</p>` : ""}`}
      ${(r.award?.approvals ?? []).length ? `<div class="sa-oi-gecmis">${gecmisHTML(r)}</div>` : ""}
    </div>` : g.sonOnayUstte && (r.award?.approvals ?? []).length <= 1 ? "" : `<div class="sa-oi-karar sa-oi-gecmis">${gecmisHTML(r, g.sonOnayUstte)}</div>`;
  const disarida = ev.all.filter((x) => !ev.elig.includes(x));
  const altCubuk = g.bekliyor && !g.baskaOnayBekler ? `<div class="sa-oy-alt" role="group" aria-label="Onay"><button class="btn good" data-act="approve"${engel}>${simge("check")} Onayla</button><button class="btn bad" data-act="ret-penceresi">Reddet</button><button class="btn" data-act="oneri-penceresi" aria-label="Öneriyle geri gönder">${simge("route")} Geri gönder</button></div>` : "";
  const firmalar = r.award?.mode === "split" ? [...new Set((r.items ?? []).map((it) => kalemTeklifi(r, ev, it)).filter((x): x is EvalRow => !!x).map((x) => supName(x.q)))] : [];
  const bilgi = (k: string, v: string) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`;
  const sol = [
    bilgi("RFQ no", r.rfqNo ? `<span class="num">${esc(r.rfqNo)}</span>` : "–"),
    bilgi("Talep eden", esc(r.requester || "–")), bilgi("Birim", esc(r.department || "–")),
    bilgi("Talep tarihi", g.gelis ? fmtDate(g.gelis) : "–"), bilgi("İstenen termin", r.needDate ? fmtDate(r.needDate) : "–"),
  ].join("");
  const sag = [
    bilgi("Seçilen firma", tekTeklif ? `<b>${esc(supName(tekTeklif.q))}</b>` : `<b>${tedarikciler} tedarikçi</b><div class="xs muted">${esc(firmalar.join(", "))}</div>`),
    bilgi("Sipariş tutarı", `<b class="num">${tl(g.toplamTL)}</b> <span class="xs muted">KDV hariç</span>${Math.round(g.netTL) !== Math.round(g.toplamTL) ? `<div class="xs muted">net bugünkü maliyet ${tl(g.netTL)}</div>` : ""}`),
    bilgi("Ödeme", tekTeklif ? esc(payText(tekTeklif.q)) : "tedarikçiye göre, tabloda"),
    bilgi("Teslim", tekTeklif ? `${parseNum(tekTeklif.q.leadDays) ?? "?"} gün${tekTeklif.q.deliveryTerm ? `, ${esc(tekTeklif.q.deliveryTerm)}` : ""}` : "tedarikçiye göre, tabloda"),
    bilgi("Gereken onay", `<b>${esc(g.gerekenOnay)}</b>${g.onaylayanlar ? `<div class="xs muted sa-onaylayan">${esc(g.onaylayanlar)}</div>` : ""}`),
    ...(g.butce?.length ? [bilgi("Bütçe", butceHucresi(g.butce))] : []),
    bilgi("Gerekçe", r.award?.reason ? esc(r.award.reason) : !g.onerilenSecildi && r.award?.mode === "single" ? '<span class="sa-oi-uyari">Önerilen teklif seçilmedi; gerekçe yazılmamış.</span>' : '<span class="muted">–</span>'),
  ].join("");
  const onPanel = `<section class="panel sa-oi sa-oi-on-panel"><div class="panel-b stack">
    <div class="sa-oi-on"><table class="sa-oi-bilgi"><caption class="sr-only">Talep</caption><tbody>${sol}</tbody></table><table class="sa-oi-bilgi"><caption class="sr-only">Sipariş</caption><tbody>${sag}</tbody></table>${karar}</div>
  </div></section>`;
  const karsPanel = `<section class="panel sa-oi sa-oi-kars-panel"><div class="panel-h"><h2>Karşılaştırma</h2><span class="cnt">${sutunlar.length} teklif</span></div><div class="panel-b stack">${karsTablo}
    ${disarida.length ? `<p class="xs muted">Değerlendirme dışı: ${disarida.map((x) => esc(supName(x.q)) + (x.q.compliant === false ? " (teknik uygun değil)" : " (fiyat girilmemiş)")).join(", ")}</p>` : ""}
    ${faizUyarisi(ev.elig.filter((x) => x.c.faizYok).map((x) => x.q.currency))}</div></section>`;
  return `<div class="sa-oi-yan">${onPanel}${karsPanel}</div>${altCubuk}`;
}
