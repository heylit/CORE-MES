/**
 * Belgeler: tedarikçiye sipariş metni ve yazdırma; onay formunun ödeme hücreleri (onay formu onay-formu.ts).
 */
import type { PurchaseRequest } from "./tipler.ts";
import { S, settings } from "./store.ts";
import type { awardTotals } from "./calc.ts";
import { awardOrders, orderDue, payText, siparisEtiketi, siparisKalemFiyati, siparisKalemTutari, supName, type OrderInfo } from "./calc.ts";
import { belgeMasrafi, siparisSatirTutari } from "#paylasilan/satin-alma-belgeleri.ts";
import { odemeAyrintisi } from "./karar-ayrintisi.ts";
import { siparisKalemTanimi, teklifMetniSatirlari } from "./kalem-bagi.ts";
import { talepRehberi } from "./onayli-ekran.ts";
import { esc, fmtDate, money, nfx, numIn, parseNum } from "./util.ts";

/* ---------------- onay formu ---------------- */
/** Kararın tedarikçi payının ödemesi: karara düşen tutar, kur, avans ve vadeli kısım tahmini günleriyle, yöntem ve vade faizi. */
export function odemeHucreleri(r: PurchaseRequest, o: OrderInfo | undefined, tt: ReturnType<typeof awardTotals>): { tutar: string; odeme: string } {
  const x = o && tt ? tt.ev.all.find((y) => y.q.id === o.qid) : undefined;
  if (!o || !x) return { tutar: "–", odeme: "" };
  const tl = o.items.reduce((t, it) => t + (x.c.lines[it.id]?.line ?? 0) * x.c.unitTRY, 0) + (x.c.ship + x.c.other) * x.c.rate;
  // Pay yalnız tedarikçiye ödenendendir; başkasına ödenen masraf kararın tutarındadır, tedarikçinin avansında ve vadelisinde değil.
  const d = odemeAyrintisi(r, x, o.items.map((it) => it.id)), tedarikciye = x.c.totalTRY - d.baskasina, pay = tedarikciye > 0 ? (tl - d.baskasina) / tedarikciye : 0;
  const kur = x.q.currency === "TRY" ? "" : `kur ${nfx.format(d.kur)} (${d.kurKaynagi === "guncel" ? "güncel" : d.kurKaynagi === "kilit" ? "onaya gönderimde sabit" : d.kurKaynagi === "sabit" ? "sipariş günü" : "teklif günü"})`;
  const avans = d.avans ? `avans ${money(d.avans.tl * pay, "TRY", 0)}, ${fmtDate(d.avans.gun)}` : "";
  const kalan = d.kalan ? `vadeli ${money(d.kalan.tl * pay, "TRY", 0)}, ${d.kalan.aralik ? `${d.kalan.aralik}, kaleme göre` : d.kalan.gun ? fmtDate(d.kalan.gun) : "teslim günü bilinmiyor"}` : "";
  const faiz = d.aylikFaiz === null ? "" : `aylık faiz %${nfx.format(d.aylikFaiz)}`;
  const baskasina = d.baskasina > 0 ? `başkasına ödenen ${money(d.baskasina, "TRY", 0)}` : "";
  return { tutar: money(tl, "TRY", 0), odeme: [d.yontem, kur, avans, kalan, baskasina, faiz].filter(Boolean).map(esc).join("<br>") };
}
/** Siparişin kalem, iskonto, nakliye ve masraf satırları ile KDV hariç toplamı; sipariş metni ve grup metni ortak kullanır. */
function siparisKalemSatirlari(r: PurchaseRequest, o: OrderInfo, rev: number, degisen: ReadonlySet<string>): { satirlar: string[]; toplam: number } {
  const L: string[] = [];
  const disc = (parseNum(o.q.discountPct) || 0) / 100;
  const ship = o.q.deliveryIncluded ? 0 : parseNum(o.q.shipping) || 0;
  let brut = 0, mal = 0;
  o.items.forEach((it, i) => {
    const k = siparisKalemFiyati(r, o, it), p = k.fiyat ?? 0, qty = k.miktar ?? 0, tutar = siparisSatirTutari(p, qty);
    brut += tutar; mal += siparisKalemTutari(r, o, it) ?? 0;
    const satir = (r.award?.lines ?? []).find((l) => l.itemId === it.id && l.quoteId === o.qid);
    // Alternatifle verilen satırda metin de Sipariş Emri gibi alternatifi anlatır.
    const { ad, kod: tanim } = satir?.ikame && satir.malzeme?.kod !== undefined ? siparisKalemTanimi(it, satir, null) : { ad: it.name, kod: it.spec };
    L.push(`${i + 1}. ${ad}${tanim ? ` (${tanim})` : ""}: ${numIn(qty)} ${it.unit} × ${money(p, o.q.currency)} = ${money(tutar, o.q.currency)}${degisen.has(it.id) ? ` [R${rev} değişti]` : ""}`);
    // 2875: fason firması hangi parçaya hangi işlemi yapacağını siparişte de görür; teklif isteme metniyle aynı satırlar.
    for (const t of teklifMetniSatirlari(it, satir?.parcaRevizyonu ?? null)) L.push(`   ${t}`);
    // 3574-1: satırın kendi termini (siparişinkinden ayrıysa) tedarikçiye yazılır; satır notu iç nottur, yazılmaz.
    if (satir?.expectedDate) L.push(`   Termin: ${fmtDate(satir.expectedDate)}`);
  });
  // İskonto, yazılan satırlarla Sipariş Emri'nin ara toplamı arasındaki farktır; metin ile belge aynı toplamı söyler.
  if (disc) L.push(`İskonto %${numIn(disc * 100)}: −${money(brut - mal, o.q.currency)}`);
  if (ship) L.push(`Nakliye: ${money(ship, o.q.currency)}`);
  const masraf = belgeMasrafi(parseNum(o.q.otherCost), o.q.thirdPartyCost) ?? 0;
  if (masraf) L.push(`Diğer masraf: ${money(masraf, o.q.currency)}`);
  return { satirlar: L, toplam: mal + ship + masraf };
}
const odemeTeslimSatirlari = (o: OrderInfo): string[] => [`Ödeme: ${payText(o.q)}`, ...(o.q.deliveryTerm ? [`Teslim şekli: ${o.q.deliveryTerm}`] : [])];

/* ---------------- sipariş metni ---------------- */
export function poText(r: PurchaseRequest, o: OrderInfo): string {
  const set = settings(), s = S.suppliers[o.supplierId];
  const L: string[] = [];
  // Sipariş numarası sipariş verilince oluşur; öncesinde talep numarası sipariş numarası sanılmasın diye ayrı yazılır.
  // 3574-2a: değişmiş sipariş revizyon numarasıyla gider; son uygulanan değişikliğin satırları işaretlenir.
  const gecmis = r.siparisGecmisi?.[o.qid];
  const rev = gecmis && gecmis.no > 0 ? gecmis.no : 0;
  const degisen = new Set((gecmis?.degisiklikler ?? []).find((d) => d.degisiklikNo === rev)?.ozet.flatMap((x) => (x.kalemId ? [x.kalemId] : [])) ?? []);
  L.push(`Konu: ${siparisEtiketi(o) ? `Sipariş ${siparisEtiketi(o)}` : `Sipariş (talep ${r.no})`}${rev ? ` R${rev} (değişiklik)` : ""}, ${r.title}`);
  L.push("");
  L.push(s?.contact ? `Sayın ${s.contact},` : `${supName(o.q)} yetkilisine,`);
  L.push("");
  L.push(rev ? `Siparişimizde aşağıdaki değişiklik yapılmıştır; geçerli hâli R${rev}'dir. İşaretli satırlar değişmiştir.` : `${fmtDate(o.q.date)} tarihli teklifinize istinaden aşağıdaki kalemleri sipariş ediyoruz.`);
  L.push("");
  const { satirlar, toplam } = siparisKalemSatirlari(r, o, rev, degisen);
  L.push(...satirlar);
  L.push(`Toplam: ${money(toplam, o.q.currency)} (KDV hariç)`);
  L.push("");
  L.push(...odemeTeslimSatirlari(o));
  // 3279 a: Kalite'nin şartlı onayındaki şart tedarikçiye giden sipariş metnine yazılır (on izleme: "şart sipariş notuna eklenir").
  const rehber = talepRehberi(r, o.supplierId);
  for (const sart of rehber?.sartlar ?? []) L.push(`Kalite şartı: ${sart}`);
  // 3279-2 a: proje müşterisinin şartlı onayındaki şart da yazılır.
  for (const sart of rehber?.musteri?.sartlar ?? []) L.push(`${rehber?.musteri?.ad ?? 'Müşteri'} şartı: ${sart}`);
  const due = orderDue(o);
  if (due) L.push(`Beklenen teslim tarihi: ${fmtDate(due)}`);
  // 3574-1: teslim yeri ve tedarikçiye not firma başlığından; boşsa satır yazılmaz (veri yoksa yazılmaz). İç not yazılmaz.
  const baslik = r.award?.mode === "split" ? r.award.orders?.[o.qid] : r.award;
  if (baslik?.teslimYeri) L.push(`Teslim yeri: ${baslik.teslimYeri}`);
  if (baslik?.tedarikciNotu) L.push(`Not: ${baslik.tedarikciNotu}`);
  L.push("");
  L.push("Siparişi teyit etmenizi ve sevkiyat bilgisini paylaşmanızı rica ederiz.");
  L.push("");
  L.push("Saygılarımızla,");
  if (set.company) L.push(set.company);
  return L.join("\n");
}

/** Sipariş metni penceresinin gövdesi: metin (Kalite şartı satırları dahil) önceden dolu ve gönderilmeden değiştirilebilir; kopyalanan, alandaki son haldir. */
export function siparisMetniGovdesi(r: PurchaseRequest, o: OrderInfo): string {
  return `<label class="f"><span>Sipariş metni ve notu <small>— gönderilmeden değiştirilebilir</small></span><textarea id="po-out" rows="18" aria-describedby="po-out-not">${esc(poText(r, o))}</textarea></label>
    <p class="small muted" id="po-out-not">Değişiklik kaydedilmez; kopyalayıp tedarikçiye gönderin.</p>`;
}

/** 4217 D3: grubun tek sipariş metni. Üyeler sırayla (sipariş no, kalemler, ara toplam); ödeme ve teslim üyelerde aynıysa bir kez,
 * farklıysa her siparişin altında. Para birimi grupta tektir (grup kuralı). Okunamayan üye (store'da yok) adıyla yazılır, tutarı katılmaz. */
export interface GrupMetniGirdisi { no: string; uyeler: readonly { siparisId: number; talepId: string; talepNo: string; no: string | null; siparisNo: string }[] }
export function grupSiparisMetni(g: GrupMetniGirdisi): string {
  const set = settings();
  const uyeler = g.uyeler.map((u) => {
    const r = S.requests[u.talepId];
    const o = r ? awardOrders(r).find((x) => x.siparisId === u.siparisId) : undefined;
    return { u, r, o };
  });
  const bulunan = uyeler.flatMap((x) => (x.r && x.o ? [{ ...x, r: x.r, o: x.o }] : []));
  const ilk = bulunan[0]?.o;
  const tekOdeme = bulunan.every((x) => odemeTeslimSatirlari(x.o).join("\n") === (ilk ? odemeTeslimSatirlari(ilk).join("\n") : ""));
  const s = ilk ? S.suppliers[ilk.supplierId] : undefined;
  const L: string[] = [];
  L.push(`Konu: Sipariş grubu ${g.no} (${String(g.uyeler.length)} sipariş)`);
  L.push("");
  L.push(s?.contact ? `Sayın ${s.contact},` : `${ilk ? supName(ilk.q) : "Tedarikçi"} yetkilisine,`);
  L.push("");
  L.push(`Aşağıdaki siparişlerimizi ${g.no} numaralı tek grup olarak iletiyoruz; her sipariş kendi numarasıyla sevk edilir.`);
  let genel = 0;
  for (const x of uyeler) {
    L.push("");
    const etiket = x.o ? siparisEtiketi(x.o) || x.u.siparisNo : (x.u.no ?? x.u.siparisNo);
    L.push(`Sipariş ${etiket} (talep ${x.u.talepNo})${x.r ? `, ${x.r.title}` : ""}`);
    if (!x.r || !x.o) { L.push("   Sipariş ayrıntısı okunamadı."); continue; }
    const { satirlar, toplam } = siparisKalemSatirlari(x.r, x.o, 0, new Set());
    L.push(...satirlar);
    L.push(`Ara toplam: ${money(toplam, x.o.q.currency)} (KDV hariç)`);
    genel += toplam;
    const due = orderDue(x.o);
    if (due) L.push(`Beklenen teslim tarihi: ${fmtDate(due)}`);
    if (!tekOdeme) L.push(...odemeTeslimSatirlari(x.o));
  }
  L.push("");
  if (ilk) L.push(`Grup toplamı: ${money(genel, ilk.q.currency)} (KDV hariç)`);
  if (ilk && tekOdeme) L.push(...odemeTeslimSatirlari(ilk));
  L.push("");
  L.push("Siparişleri teyit etmenizi ve sevkiyat bilgisini paylaşmanızı rica ederiz.");
  L.push("");
  L.push("Saygılarımızla,");
  if (set.company) L.push(set.company);
  return L.join("\n");
}
/** Grup metninin yazdırılan hâli (tarayıcıdan PDF olarak kaydedilir). */
export const grupSiparisBelgesi = (g: GrupMetniGirdisi): string => `<div class="doc"><pre class="sa-sg-belge">${esc(grupSiparisMetni(g))}</pre></div>`;

/** Yazdırma: belgeyi sayfanın dışındaki yazdırma alanına koyar ve yazdırma penceresini açar. Alan body'nin doğrudan çocuğudur
 * (pencereler body'ye açılır); baskıda body'nin öteki çocukları gizlenir, kağıt ölçeksiz ve beyaz zeminle A4'e basılır. */
export function printDoc(html: string): void {
  let root = document.getElementById("print-root");
  if (!root) { root = document.createElement("div"); root.id = "print-root"; root.className = "sa-kok sa-baski-koku"; document.body.appendChild(root); }
  root.innerHTML = html;
  document.body.classList.add("sa-baskida");
  const done = () => { document.body.classList.remove("sa-baskida"); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  try { window.print(); } catch { /* yazdırma bu görünümde engellenmiş olabilir */ }
  setTimeout(done, 1500);
}
