/**
 * 3442-5: karar adımında kalem kalem karşılaştırma ve kalemi miktarla tedarikçilere bölme; sipariş adımında kalem tablosu.
 * Bölme Dağıtım denemesiyle aynı yoldan gider (kalem-bol.ts): bölünen kalem talepte tedarikçi başına ayrı satır olur.
 */
import { fazlaMetni } from "#paylasilan/fazla-miktari.ts";
import type { PurchaseRequest, RequestItem } from "./tipler.ts";
import { COMMITTED, OPEN } from "./constants.ts";
import { S, V, backend, canWrite, saveRequest, settings } from "./store.ts";
import { kalemCarpani, kalemTermini, approvalState, awardOrders, basamakFiyati, evaluate, itemCost, miktarSayisi, rateFor, siparisKalemFiyati, siparisKalemTutari, supName, type EvalRow, type Evaluation } from "./calc.ts";
import { $, esc, fiyatKilitli, isNum, kokIcinde, money, numIn } from "./util.ts";
import { onaylayabilir } from "./roles.ts";
import { render } from "./views.ts";
import { closeModal, openModal, toast } from "./ui.ts";
import { kalemleriBol, paylarTamam } from "./kalem-bol.ts";
import { bolmeyiTaslagaIsle, seciliTeklif } from "./karar-matrisi.ts";

/** Kalemin kendisi bölünebilir mi; bölünemiyorsa nedeni. */
export function bolunemezNedeni(it: RequestItem): string | null {
  if (it.sabit === "bag") return "Parçaya, fason adımına ya da satış siparişine bağlı kalem bölünemez: bağ yeni satıra geçmez.";
  if (it.sabit === "kaynak") return "Birleştirilen talebin kalemi bölünemez; önce kalemi kaynağına ayırın.";
  if (!isNum(it.qty) || it.qty <= 0) return "Miktarı girilmemiş kalem bölünemez.";
  return null;
}
/**
 * Talep edenin daralttığı kabul sınırı kalem kimliğine bağlıdır; bölünen kalemin yeni satırına geçmez, o kalem bölünmez.
 * Sınır talep görünümünde gelmez, kalem zarflarından okunur; okunamazsa bölme kapalı kalır. Bölme penceresi ve Dağıtım denemesi ortak kullanır.
 */
export async function kabulReddi(talepId: string, kalemIdleri: readonly string[]): Promise<string | null> {
  if (!kalemIdleri.length) return null;
  const l = await backend.kalemZarflari(talepId);
  if (l === null) return "Kabul sınırı okunamadı; bölme şimdilik kapalı.";
  const ad = l.find((z) => kalemIdleri.includes(z.kalemId) && z.kabul !== null);
  return ad ? "Talep eden bu kalemin kabul sınırını daraltmış; sınır yeni satıra geçmediği için bölünemez." : null;
}
/** Talep bölmeye açık mı; değilse nedeni. */
export function bolmeKapaliNedeni(r: PurchaseRequest): string | null {
  if (COMMITTED.includes(r.status)) return "Sipariş verildi; miktar sipariş adımında \"Değiştir\" ile güncellenir.";
  if (approvalState(r).state === "approved") return "Onaylanmış karar değişmez; bölmek için önce Düzenle ile değerlendirmeye alın.";
  if (!OPEN.includes(r.status)) return "Talep açık değil.";
  return null;
}

/** Şu anki atama: verilmiş karar, yoksa önerilen tek teklif, o kaleme fiyat vermemişse kalemin en ucuzu. */
export function kalemAtamasi(r: PurchaseRequest, ev: Evaluation): Record<string, string> {
  const a = r.award;
  const o: Record<string, string> = {};
  for (const it of r.items ?? []) {
    const fiyatli = ev.elig.filter((x) => itemCost(x, it) !== null);
    const tek = a ? (a.mode === "split" ? a.splits?.[it.id] : a.quoteId) : ev.ranking[0]?.q.id;
    const sec = fiyatli.find((x) => x.q.id === tek) ?? [...fiyatli].sort((p, q) => itemCost(p, it)! - itemCost(q, it)!)[0];
    if (sec) o[it.id] = sec.q.id;
  }
  return o;
}


/* ---------------- bölme penceresi ---------------- */
interface Pay { x: EvalRow; miktar: number }
function paylar(r: PurchaseRequest, it: RequestItem, ev: Evaluation): Pay[] {
  return ev.elig.filter((x) => itemCost(x, it) !== null).map((x) => {
    const v = miktarSayisi($<HTMLInputElement>(`[data-kk-q="${x.q.id}"]`)?.value ?? "");
    return { x, miktar: typeof v === "number" ? v : v === null ? 0 : Number.NaN };
  });
}
/** Payın birim ve tutarı payın kendi miktarıyla (kademe ve en az miktar), TL. */
export function payHesabi(x: EvalRow, kalemId: string, miktar: number): { birim: number; tutar: number; enAz: number | null; kademe: boolean } | null {
  if (miktar <= 0) return null;
  const l = basamakFiyati(x.q, kalemId, miktar);
  if (!l) return null;
  return { birim: l.unit * kalemCarpani(x.c, kalemId), tutar: l.line * kalemCarpani(x.c, kalemId), enAz: l.alinan ?? null, kademe: l.tier !== undefined };
}
/** Bölme penceresi; bölünemeyen kalemde nedenini söyler. */
export function bolPenceresi(r: PurchaseRequest, it: RequestItem): void {
  const neden = canWrite() ? bolunemezNedeni(it) ?? bolmeKapaliNedeni(r) : "Yazma yetkiniz yok.";
  if (neden) { toast(neden); return; }
  const ev = evaluate(r);
  const alici = seciliTeklif(r, it.id) ?? kalemAtamasi(r, ev)[it.id];
  const teklifler = ev.elig.filter((x) => itemCost(x, it) !== null).sort((a, b) => itemCost(a, it)! - itemCost(b, it)!);
  openModal(`<div class="mh"><h2>Miktarı böl: ${esc(it.name)}</h2></div><div class="mb stack" data-kk-pencere="${it.id}">
    <p><b>${esc(it.name)}</b>, toplam <b class="num">${numIn(it.qty)} ${esc(it.unit)}</b>. Miktarı tedarikçilere paylaştırın; toplam kalem miktarına eşit olmalı.</p>
    <div class="tw"><table class="itbl rt"><thead><tr><th>Tedarikçi</th><th class="r">Birim (net TL)</th><th class="r">Miktar (${esc(it.unit)})</th><th class="r">Tutar (net TL)</th></tr></thead><tbody>
    ${teklifler.map((x) => `<tr><td class="lead"><b>${esc(supName(x.q))}</b><span class="sub">${kalemTermini(x.q, it.id) !== null ? `termin ${kalemTermini(x.q, it.id)} gün` : "termin yok"}</span></td>
      <td class="r num" data-l="Birim (net TL)" data-kk-u="${x.q.id}">${money(itemCost(x, it))}</td>
      <td class="r" data-l="Miktar (${esc(it.unit)})"><input type="text" inputmode="decimal" class="num" data-kk-q="${x.q.id}" value="${alici === x.q.id ? numIn(it.qty) : "0"}" aria-label="${esc(supName(x.q))} miktarı"></td>
      <td class="r num" data-l="Tutar (net TL)" data-kk-t="${x.q.id}"></td></tr>`).join("")}
    </tbody></table></div>
    <div id="kk-ozet" aria-live="polite"></div>
    <div id="kk-kabul" class="small muted">Kabul sınırı denetleniyor...</div>
    <details class="xs muted" data-kk-yardim=""><summary>Bölme nasıl çalışır</summary><p>Bölünen kalemin teklif fiyatı, kademesi, en az miktarı ve alternatifi yeni satırlara kopyalanır; alternatif uygunluğu yeni satırda yeniden değerlendirilir. Bölme karar vermez; bölünen satırlar kendi tedarikçisiyle seçili gelir, onaya siz gönderirsiniz.</p></details>
  </div><div class="mf"><button class="btn primary" data-act="kk-bol-yes" data-item="${it.id}" disabled>Böl</button><button class="btn ghost" data-act="close">Vazgeç</button></div>`, true, true);
  ozetiYaz(r, it);
  void kabulReddi(r.id, [it.id]).catch(() => "Kabul sınırı okunamadı; bölme şimdilik kapalı.").then((red) => {
    const kutu = $<HTMLElement>("#kk-kabul"); if (!kutu || $<HTMLElement>(`[data-kk-pencere="${it.id}"]`) === null) return;
    kutu.textContent = red ?? ""; kutu.dataset.kkKabul = red === null ? "tamam" : "red";
    ozetiYaz(r, it);
  });
}
function ozetiYaz(r: PurchaseRequest, it: RequestItem): void {
  const ev = evaluate(r);
  const ps = paylar(r, it, ev);
  const uyarilar: string[] = [];
  let toplam = 0;
  for (const p of ps) {
    const h = payHesabi(p.x, it.id, p.miktar);
    const u = $<HTMLElement>(`[data-kk-u="${p.x.q.id}"]`), t = $<HTMLElement>(`[data-kk-t="${p.x.q.id}"]`);
    const tam = itemCost(p.x, it);
    if (u) u.innerHTML = `${h ? money(h.birim) : money(tam)}${h && tam !== null && Math.abs(h.birim - tam) >= 0.005 ? `<span class="sub" data-kk-kademe>${numIn(p.miktar)} ${esc(it.unit)} payında; ${numIn(it.qty)} ${esc(it.unit)}'da ${money(tam)}</span>` : ""}`;
    if (t) t.textContent = h ? money(h.tutar, "TRY", 0) : "–";
    if (h) toplam += h.tutar;
    if (h?.enAz !== null && h) uyarilar.push(`${supName(p.x.q)} en az ${numIn(h.enAz)} ${it.unit} satıyor: talepteki pay ${numIn(p.miktar)} ${it.unit} kalır, sipariş ve tutar ${numIn(h.enAz)} ${it.unit} ile verilir`);
  }
  const dagitilan = ps.reduce((a, p) => a + Math.max(0, p.miktar), 0);
  const tamam = paylarTamam(it.qty ?? 0, ps.map((p) => p.miktar));
  const tekPay = ps.filter((p) => p.miktar > 0).length;
  const kabul = $<HTMLElement>("#kk-kabul")?.dataset.kkKabul;
  const dugme = $<HTMLButtonElement>('[data-act="kk-bol-yes"]');
  if (dugme) dugme.disabled = !tamam || tekPay < 2 || kabul !== "tamam";
  const kutu = $<HTMLElement>("#kk-ozet");
  const neden = !tamam ? "Paylar kalem miktarına eşit olmalı." : tekPay < 2 ? "En az iki tedarikçiye pay verin." : kabul === undefined ? "Kabul sınırı denetleniyor." : kabul !== "tamam" ? "Kabul sınırı bölmeye izin vermiyor (aşağıdaki nota bakın)." : null;
  if (kutu) kutu.innerHTML = `<div class="note small"><div class="row"><span>Dağıtılan <b class="num">${numIn(dagitilan)} / ${numIn(it.qty)} ${esc(it.unit)}</b></span>
    ${tamam ? "" : '<span class="flag warn">toplam kalem miktarına eşit değil</span>'}${tamam && tekPay < 2 ? '<span class="flag mute">en az iki tedarikçiye pay verin</span>' : ""}
    <span class="spacer"></span><span>Kalem tutarı <b class="num">${money(toplam, "TRY", 0)}</b></span></div>
    ${neden ? `<div class="small" data-kk-neden="">Düğmeler kapalı: ${esc(neden)}</div>` : ""}
    ${uyarilar.map((u) => `<div class="xs">${esc(u)}</div>`).join("")}</div>`;
}
/** Böl yalnız kalemi satırlara ayırır; karar karşılaştırmanın çubuğundan gönderilir. */
export function bolunmusTalep(r: PurchaseRequest, kalemId: string, pay: Record<string, number>): { talep: PurchaseRequest; atama: Record<string, string>; metin: string } {
  const ad = (qid: string) => supName(r.quotes.find((q) => q.id === qid)!);
  const { talep: n, atama, bolunenler } = kalemleriBol(r, { [kalemId]: pay }, ad);
  n.award = null;
  return { talep: n, atama, metin: `Kalem bölündü: ${bolunenler.join("; ")}.` };
}

/* ---------------- sipariş adımı: kalem tablosu ---------------- */
export function siparisKalemleriHTML(r: PurchaseRequest, { tedarikciSutunu = true, baslik = true, teklifId = null, ilerleme = false }: { tedarikciSutunu?: boolean; baslik?: boolean; /** 4453: yalnız bu siparişin kalemleri. */ teklifId?: string | null; /** 4545: sipariş sayfasında teslim çubuğu ve toplam satırı. */ ilerleme?: boolean } = {}): string {
  const a = r.award;
  if (!a) return "";
  const ordered = COMMITTED.includes(r.status);
  // 4419 Madde 1 a: Logo'dan alınan siparişin satırı Logo'da değişir; o siparişin satırında Değiştir yoktur.
  const degistir = ordered && onaylayabilir() && awardOrders(r).some((o) => !o.logo?.logodanAlindi);
  const toplam = new Map<string, number>();
  const satirlar = awardOrders(r).filter((o) => teklifId === null || o.qid === teklifId).flatMap((o) => o.items.map((it) => {
    const l = a.lines?.find((x) => x.itemId === it.id && x.quoteId === o.qid);
    const { miktar, fiyat } = siparisKalemFiyati(r, o, it), tutar = siparisKalemTutari(r, o, it);
    const alinan = l?.received ?? null;
    const fazla = o.excess.find((f) => f.satirId === l?.id)?.ozet;
    // Mal kabul yoksa teslim alınan sıfırdır (bilinmiyor değil): sunucu teslimsiz satırda boş gönderir.
    const birim = l?.unit ?? it.unit;
    // 3799: döviz tutarın altında TL karşılığı, talebin kuruyla (siparişte sabit kur).
    if (tutar !== null) toplam.set(o.q.currency, (toplam.get(o.q.currency) ?? 0) + tutar);
    const tl = (n: number) => `${money(n, o.q.currency)}${o.q.currency === "TRY" ? "" : `<span class="sub">${money(n * rateFor(r, o.q, settings()))}</span>`}`;
    return `<tr><td class="lead"><b>${esc(it.name)}</b>${it.spec ? `<span class="sub">${esc(it.spec)}</span>` : ""}${l?.ikame ? `<span class="sub">Alternatif: <span class="sa-kirilmaz">${esc(l.ikame.kod)}</span> (istenen <span class="sa-kirilmaz">${esc(l.ikame.istenenKod)}</span>)</span>` : ""}</td>
      ${tedarikciSutunu ? `<td data-l="Tedarikçi">${esc(supName(o.q))}${o.orderNo ? `<span class="sub">${esc(o.orderNo)}</span>` : ""}</td>` : ""}
      <td class="r num" data-l="Sipariş miktarı">${isNum(miktar) ? `${numIn(miktar)} ${esc(birim)}` : "–"}</td>
      <td class="r num" data-l="Birim fiyat">${fiyat === null ? "–" : tl(fiyat)}</td>
      <td class="r num" data-l="Tutar">${tutar === null ? "–" : tl(tutar)}</td>
      <td class="r num" data-l="Teslim alınan">${ordered ? `${numIn(alinan ?? 0)} ${esc(birim)}` : "–"}${ilerleme && ordered && isNum(miktar) && miktar > 0 ? `<span class="tc-ilerleme sa-sp-cubuk" data-boy="ince" data-ton="${(alinan ?? 0) >= miktar ? "tamam" : "calisiyor"}"><progress max="${miktar}" value="${Math.min(miktar, alinan ?? 0)}" aria-label="${esc(it.name)} teslim"></progress></span>` : ""}${fazla ? ` <span class="flag ${fazla.durum === "acik" ? "warn" : "mute"}" data-sa-fazla>${esc(fazlaMetni(fazla))}</span>` : ""}</td>
      <td class="r num" data-l="Kalan">${ordered && isNum(miktar) ? `${numIn(Math.max(0, miktar - (alinan ?? 0)))} ${esc(birim)}${o.kapanis && miktar > (alinan ?? 0) ? '<span class="sub">kapatıldı</span>' : ""}` : "–"}</td>
      <td class="acts">${degistir && !o.logo?.logodanAlindi ? `<button class="btn sm" data-act="order-item-change" data-item="${it.id}">Değiştir</button>` : ""}</td></tr>`;
  }));
  if (!satirlar.length) return "";
  return `<div data-sa-siparis-kalemleri>${baslik ? '<h3 class="small">Kalem kalem sipariş</h3>' : ""}<div class="tw"><table class="itbl rt"><thead><tr><th>Kalem</th>${tedarikciSutunu ? "<th>Tedarikçi</th>" : ""}<th class="r">Sipariş miktarı</th><th class="r">Birim fiyat</th><th class="r">Tutar</th><th class="r">Teslim alınan</th><th class="r">Kalan</th><th><span class="sr-only">Değiştir</span></th></tr></thead>
    <tbody>${satirlar.join("")}</tbody>${ilerleme && toplam.size && !fiyatKilitli() ? `<tfoot><tr class="sa-sp-toplam"><td class="lead"><b>Toplam</b></td><td></td><td></td><td class="r num" data-l="Toplam tutar"><b>${[...toplam].map(([c, n]) => money(n, c)).join(" + ")}</b></td><td></td><td></td><td></td></tr></tfoot>` : ""}</table></div>
    <p class="xs muted">Tutarlar iskonto düşülmüş, KDV hariç, teklif para biriminde; nakliye ve masraf hariç.${degistir ? " Miktar ve birim \"Değiştir\" ile güncellenir; gerekçesiyle geçmişe yazılır, Logo'ya gitmiş siparişe düzenleme gider." : ""}</p></div>`;
}

/* ---------------- olaylar ---------------- */
document.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (!kokIcinde(e) || !t.dataset?.kkQ) return;
  const r = S.requests[V.id ?? ""]; const id = t.closest<HTMLElement>("[data-kk-pencere]")?.dataset.kkPencere;
  const it = r?.items?.find((x) => x.id === id);
  if (r && it) ozetiYaz(r, it);
});
document.addEventListener("click", (e) => {
  if (!kokIcinde(e)) return;
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act^='kk-']"); if (!el) return;
  const r = S.requests[V.id ?? ""]; const it = r?.items?.find((x) => x.id === el.dataset.item);
  if (!r || !it || !canWrite()) return;
  const neden = bolunemezNedeni(it) ?? bolmeKapaliNedeni(r);
  if (neden) { toast(neden); return; }
  if (el.dataset.act !== "kk-bol-yes") return;
  const ev = evaluate(r);
  const ps = paylar(r, it, ev);
  if (!paylarTamam(it.qty ?? 0, ps.map((p) => p.miktar)) || ps.filter((p) => p.miktar > 0).length < 2) { toast("Miktarı en az iki tedarikçiye, toplamı kalem miktarına eşit olacak şekilde paylaştırın."); return; }
  if ($<HTMLElement>("#kk-kabul")?.dataset.kkKabul !== "tamam") { toast("Bu kalem bölünemez; kabul sınırı notuna bakın."); return; }
  const pay = Object.fromEntries(ps.filter((p) => p.miktar > 0).map((p) => [p.x.q.id, p.miktar]));
  const b = bolunmusTalep(r, it.id, pay);
  // Bölünen kalemin kararı düşer: talep değerlendirmeye geçer.
  b.talep.status = "eval";
  closeModal();
  saveRequest(b.talep, b.metin);
  bolmeyiTaslagaIsle(b.talep, it.id, b.atama);
  render();
  toast("Kalem bölündü; karar çubuğundan gönderin");
});
