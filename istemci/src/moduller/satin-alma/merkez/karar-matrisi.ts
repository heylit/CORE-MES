/**
 * Teklif karşılaştırmada seçim ve onaya gönderme. Seçilen kalem gönderilecek kalemdir: öneri kendiliğinden seçilmez, seçilmeyen kalem
 * teklifleriyle talebin yeni ekine ayrılır (P1, sunucuda tek komut). Taslak yalnız ekranda tutulur; onaya gönderilince yazılır.
 */
import type { Award, PurchaseRequest, RequestItem } from "./tipler.ts";
import { OPEN } from "./constants.ts";
import { S, V, backend, canWrite, saveRequest } from "./store.ts";
import { kayitsizsaDurdur } from "./kayitsiz-firma-kopru.ts";
import { onayaGonderildiIsaretle } from "./karar-onayi.ts";
import { approvalState, awardTotals, evaluate, itemCost, itemLineCost, optimalSplit, planCost, requiredApprover, kurVar, supName, type Evaluation, type Plan } from "./calc.ts";
import { isNum, money, todayStr } from "./util.ts";
import { eskiFiyat, secilemezAlternatif, secilemezSatir } from "./alternatif.ts";
import { PRESETS, render } from "./views.ts";
import { eylemCalistir, openModal, toast } from "./ui.ts";
import { tabSim } from "./sim.ts";
import { acikOneri, gerekceyiAyir, gerekceyiKur, kosulKotulesti, oneriKosulu, satirKalemiAnlatir, type AcikOneri } from "./onay-onerisi.ts";
import { digerParcaTutari, kararAtamasi } from "./talep-ailesi.ts";
import { teklifFirmasi } from "./teklif-listesi.ts";

/** Kalem kimliği → teklif kimliği. */
export type Atama = Record<string, string>;
interface Taslak {
  rid: string; atama: Atama; gerekce: string;
  /** Gerekçeyi kişi bu seçim için yazdı; değilse dönen kararın gerekçesidir. */
  gerekceElle?: boolean;
  /** Seçili teklifin son görülen adı: teklif silinince uyarı onu yazar. */
  adlar?: Record<string, string>;
  /** Kişi basmadan kalkan seçimler ve nedenleri; kişi yeniden seçince silinir. */
  kalkan?: string[];
  /** "Temizle"den önceki seçim; geri alınabilsin diye bir sonraki seçime kadar durur. */
  temizlenen?: Atama;
}
const TASLAK: { x: Taslak | null } = { x: null };
/** "Yok say" denen öneri kayıtları (yalnız bu oturum; öneri kaydı silinmez). */
const GIZLI_ONERILER = new Set<string>();
/** Kalemlerin bir kısmı gidince kalan parça, ayırmadan önceki önerisini teklifleri değişene kadar korur. */
const TASINAN_ONERI = new Map<string, { iz: string; oneri: Atama }>();

/** Seçim kararın kendisiyle başlar; kararı olmayan talepte boştur. Arka plandaki yenileme seçimi silmez; artık seçilemeyen seçim kalkar ve nedeni saklanır. */
export function taslak(r: PurchaseRequest): Taslak {
  if (TASLAK.x?.rid !== r.id) TASLAK.x = { rid: r.id, atama: kararAtamasi(r), gerekce: gerekceyiAyir(r.award?.reason ?? "").kendi };
  const t = TASLAK.x;
  if (kilitli(r)) return t;
  const adlar = (t.adlar ??= {}), dusen = new Map<string, number>();
  for (const [kalemId, qid] of Object.entries(t.atama)) {
    const q = (r.quotes ?? []).find((x) => x.id === qid), neden = q ? secilemezNedeni(r, kalemId, qid) : 'teklif silindi';
    if (q) adlar[qid] = supName(q);
    if (neden === null) continue;
    delete t.atama[kalemId];
    // Talepten ayrılan ya da silinen kalemin satırı da yoktur; söylenecek seçim kalmaz.
    if ((r.items ?? []).some((it) => it.id === kalemId)) { const k = `${adlar[qid] ?? 'Tedarikçi'} seçimi kalktı: ${neden.charAt(0).toLocaleLowerCase('tr')}${neden.slice(1)}`; dusen.set(k, (dusen.get(k) ?? 0) + 1); }
  }
  if (dusen.size) t.kalkan = [...new Set([...(t.kalkan ?? []), ...[...dusen].map(([k, n]) => (n > 1 ? `${k} (${String(n)} kalem)` : k))])];
  return t;
}
export function taslagiBirak(): void { TASLAK.x = null; }
export const seciliTeklif = (r: PurchaseRequest, kalemId: string): string | null => taslak(r).atama[kalemId] ?? null;
/** Gönderilmemiş seçim var mı: sayfadan çıkarken sorulur. */
export function secimDegisti(r: PurchaseRequest): boolean {
  if (TASLAK.x?.rid !== r.id || kilitli(r)) return false;
  const a = taslak(r).atama, b = kararAtamasi(r);
  return Object.keys(a).length !== Object.keys(b).length || Object.entries(a).some(([k, q]) => b[k] !== q);
}

/** Kalemler ayrı gönderilemiyor ya da ayrı onaylanamıyorsa nedeni (sunucu da reddeder); ayrılabiliyorsa null. */
export function ayrilamazNedeni(r: PurchaseRequest): string | null {
  if (r.status !== "rfq" && r.status !== "eval" && r.status !== "approval") return "Kalemler ancak teklif istendikten sonra ayrı gönderilir.";
  if ((r.items ?? []).some((it) => it.sabit === "kaynak")) return "Birleştirilen talebin kalemleri ayrılmaz; hepsi birlikte gider.";
  if ((r.guncellemeGrubu ?? []).some((u) => u.id !== r.id && u.status !== "cancelled")) return "Güncellemesi olan talebin kalemleri ayrılmaz; hepsi birlikte gider.";
  return null;
}
export const kilitli = (r: PurchaseRequest): boolean => !canWrite() || !OPEN.includes(r.status) || approvalState(r).state === "approved";

/* ---------------- öneri ---------------- */
/** Bölmek kârlıysa en uygun dağılım, değilse sıralamanın birincisi; o kaleme fiyat vermemişse kalemin en ucuzu. Seçilemeyen teklif önerilmez. */
export function oneriHesabi(r: PurchaseRequest, ev: Evaluation): Atama {
  const o: Atama = {}, ilk = ev.ranking[0]?.q.id;
  for (const it of r.items ?? []) {
    const l = ev.elig.filter((x) => itemCost(x, it) !== null && kurVar(r, x.q) && !secilemezSatir(x.q, it.id)).sort((a, b) => itemCost(a, it)! - itemCost(b, it)!);
    const tercih = ev.split?.suggested ? ev.split.plan.assign[it.id] : ilk;
    const s = l.find((x) => x.q.id === tercih) ?? l[0];
    if (s) o[it.id] = s.q.id;
  }
  return o;
}
const teklifIzi = (r: PurchaseRequest): string => JSON.stringify([r.weights ?? null, r.items.map((it) => [it.id, it.qty]),
  r.quotes.map((q) => [q.id, q.compliant, q.currency, q.fxRate, q.prices, q.lineTerms, q.tiers, q.minQty, q.discountPct, q.shipping, q.deliveryIncluded, q.otherCost, q.thirdPartyCost, q.leadDays, q.payDays, q.advancePct, q.warrantyMonths, q.talepDegisimi])]);
/** Seçerken gösterilen öneri. */
export function onerilen(r: PurchaseRequest): Atama {
  const t = TASINAN_ONERI.get(r.id);
  if (t?.iz === teklifIzi(r)) return t.oneri;
  return oneriHesabi(r, evaluate(r));
}
/** Onaya gitmiş kararda gönderildiği andaki öneri; saklanmamış eski kararda bugünkü hesap (`bugunku`). */
export function karardakiOneri(r: PurchaseRequest): { oneri: Atama; bugunku: boolean } {
  const s = r.award?.suggested;
  return s ? { oneri: s, bugunku: false } : { oneri: oneriHesabi(r, evaluate(r)), bugunku: true };
}

/* ---------------- seçim ---------------- */
/** Seçilemeyen hücrede kullanıcıya gösterilecek kısa neden; seçilebiliyorsa null. */
export function secilemezNedeni(r: PurchaseRequest, kalemId: string, teklifId: string): string | null {
  return kilitli(r) ? "Seçim kilitli" : teklifEngeli(r, kalemId, teklifId);
}
/** Teklifin bu kalemde seçilmesine engel; seçimin kime açık olduğuna bakmaz (onaylayanın önerisi de buna uyar). */
export function teklifEngeli(r: PurchaseRequest, kalemId: string, teklifId: string): string | null {
  const ev = evaluate(r), it = (r.items ?? []).find((x) => x.id === kalemId), y = ev.all.find((z) => z.q.id === teklifId);
  if (!it || !y) return "Teklif yok";
  if (y.q.compliant === false) return "Teknik şartlara uygun değil";
  if (y.q.source === "siparis") return "Sipariş kaydı";
  if (itemCost(y, it) === null) return "Bu kalem için fiyat yok";
  if (!kurVar(r, y.q)) return `${y.q.currency} kuru yok`;
  if (secilemezAlternatif(y.q.altResults?.[kalemId])) return "Alternatif onaylanmadı";
  if (eskiFiyat(y.q, kalemId)) return "Talep değişti; fiyatı yenileyin";
  return null;
}
function yaz(r: PurchaseRequest, atama: Atama): void { const t = taslak(r); t.atama = atama; delete t.kalkan; delete t.temizlenen; render(); }
/** Seçili teklife bir daha basınca seçim kalkar. */
export function kalemiSec(r: PurchaseRequest, kalemId: string, teklifId: string): void {
  const { [kalemId]: eski, ...kalan } = taslak(r).atama;
  if (eski === teklifId) { if (!kilitli(r)) yaz(r, kalan); return; }
  if (secilemezNedeni(r, kalemId, teklifId) === null) yaz(r, { ...kalan, [kalemId]: teklifId });
}
/** Verilen atamanın seçilebilen kalemleri seçime eklenir; ötekiler olduğu gibi kalır. */
export function topluSec(r: PurchaseRequest, atama: Atama): void {
  yaz(r, { ...taslak(r).atama, ...Object.fromEntries(Object.entries(atama).filter(([k, q]) => secilemezNedeni(r, k, q) === null)) });
}
/** Öneri yalnız seçilmemiş kalemleri doldurur: elle seçilen kalem ve gerekçesi ezilmez. */
export const onerileriSec = (r: PurchaseRequest, oneri: Atama): void => { topluSec(r, { ...oneri, ...taslak(r).atama }); };
export const firmaninTumunuSec = (r: PurchaseRequest, teklifId: string): void => { topluSec(r, Object.fromEntries((r.items ?? []).map((it) => [it.id, teklifId]))); };
export function secimiTemizle(r: PurchaseRequest): void { if (kilitli(r)) return; const eski = taslak(r).atama; yaz(r, {}); taslak(r).temizlenen = eski; render(); }
export function temizligiGeriAl(r: PurchaseRequest): void { const t = taslak(r); if (t.temizlenen) topluSec(r, t.temizlenen); }
export function gerekceyiYaz(r: PurchaseRequest, metin: string): void { const t = taslak(r); t.gerekce = metin; t.gerekceElle = true; }

export interface OnaylayaninOnerisi { id: string; ad: string; gerekce: string; /** Alınabilen öneriler. */ atama: Atama; /** İşareti çıkmayan önerilerin nedeni. */ dusen: string[] }
/** Onaylayanın karşı önerisi (geri gönderilen kararda); "Kapat" denmişse null. */
export function onaylayaninOnerisi(r: PurchaseRequest): OnaylayaninOnerisi | null {
  const o = acikOneri(r);
  if (!o || GIZLI_ONERILER.has(o.id)) return null;
  const atama: Atama = {}, dusen = o.kalemsiz ? [`${String(o.kalemsiz)} kalem öneriden sonra bölündü ya da silindi`] : [];
  for (const it of r.items) {
    if (!(it.id in o.teklifler)) continue;
    const q = o.teklifler[it.id], engel = q === null ? "teklif silindi" : q === undefined ? "firmanın hangi teklifi olduğu anlaşılamadı" : teklifEngeli(r, it.id, q);
    if (engel === null) atama[it.id] = q!; else dusen.push(`${it.name}: ${engel.charAt(0).toLocaleLowerCase("tr")}${engel.slice(1)}`);
  }
  return { id: o.id, ad: o.ad, gerekce: o.gerekce, atama, dusen };
}
export function onaylayaninOnerisiniGizle(id: string): void { GIZLI_ONERILER.add(id); render(); }

/* ---------------- gönderme ---------------- */
/** Cevabı beklenen ayırma: bitmeden ikinci kalem gönderilirse eski sürümle gider ve reddedilir. */
const GONDERILEN = new Set<string>();
export const gonderiliyor = (r: Pick<PurchaseRequest, "id">): boolean => GONDERILEN.has(r.id);
export interface Gonderim {
  secilen: RequestItem[]; kalan: RequestItem[]; plan: Plan; teklifler: string[]; tutar: number;
  /** Vade düşülmeden ödenecek TL, KDV hariç; ekranda esas sayı ve onay sınırının baktığı tutar. */
  odenecek: number;
  /** Gerekçe zorunlu mu: seçim öneriden farklı ve en uygun dağılımdan pahalı. */
  gerekceIster: boolean;
  /** Satın almacının kendi sözü; dönen kararın gerekçesi yalnız anlattığı seçim duruyorsa. */
  gerekce: string;
  /** Önceki turlarda alınan, seçimi hâlâ duran önerilerin satırları: yeni önerinin altında kayda yeniden girer. */
  oncekiOneriler: string[];
  /** Alınan onaylayan önerisi: gerekçesi kayda onun adıyla girer. */
  alinan: { oneri: AcikOneri; kalemler: RequestItem[] } | null;
  onaylayan: string | null;
  /** Gönderilemiyorsa nedeni; gerekçe eksikliği buraya girmez. */
  neden: string | null;
}
/**
 * Alınan önerinin gerekçesi onaylayanındır: gönderilen, dönen kararın alınan önerilerle birlikte toplamını aşmıyorsa satın almacıya sorulmaz.
 * Öneriden sonra pahalanan teklifte ve hiç öneri alınmadıysa olağan kural geçer. Dokunulmayan kalemin gerekçesi giden kayıtta yazmayacaksa ölçüsü sistemin önerisidir.
 */
function onerininGerekcesiYeter(r: PurchaseRequest, ev: Evaluation, secilen: RequestItem[], atama: Atama, tutar: number, g: Pick<Gonderim, "alinan" | "gerekce" | "oncekiOneriler">): boolean {
  const o = g.alinan?.oneri, gecen = g.alinan?.kalemler.filter((it) => !kosulKotulesti(o!.kosullar[it.id] ?? null, oneriKosulu(ev.all.find((x) => x.q.id === atama[it.id]), it.id, it.qty))) ?? [];
  if (!o || !gecen.length) return false;
  const donen = o.kendi && r.award ? kararAtamasi(r) : {}, yazar = (it: RequestItem) => g.gerekce.trim() !== "" || g.oncekiOneriler.some((s) => satirKalemiAnlatir(s, it.name)), sistem = onerilen(r), olcu: Atama = {};
  for (const it of secilen) {
    const q = gecen.includes(it) ? atama[it.id] : donen[it.id] && yazar(it) && teklifEngeli(r, it.id, donen[it.id]!) === null ? donen[it.id] : sistem[it.id];
    if (!q) return false;
    olcu[it.id] = q;
  }
  return tutar <= planCost({ ...r, items: secilen }, ev.all, olcu).total + 0.5;
}
/** Dönen kararın gerekçesi, pahalı seçtiği tekliflerden biri hâlâ seçiliyse geçerlidir; yoksa başka bir seçimi anlatır. */
function kendiGerekcesi(r: PurchaseRequest, secilen: RequestItem[], atama: Atama): string {
  const t = taslak(r), karar = r.award ? kararAtamasi(r) : {}, oneri = r.award?.suggested;
  if (t.gerekceElle || !r.award) return t.gerekce;
  const farkli = Object.keys(karar).filter((id) => oneri && oneri[id] !== karar[id]), anlattigi = farkli.length ? farkli : Object.keys(karar);
  return secilen.some((it) => anlattigi.includes(it.id) && atama[it.id] === karar[it.id]) ? t.gerekce : "";
}
/** Dönen karardaki "… önerdi" satırlarından, anlattığı kalemin seçimi hâlâ duranlar. */
function duranOneriler(r: PurchaseRequest, secilen: RequestItem[], atama: Atama): string[] {
  const karar = r.award ? kararAtamasi(r) : {}, duran = secilen.filter((it) => atama[it.id] === karar[it.id]);
  return gerekceyiAyir(r.award?.reason ?? "").onaylayanlar.filter((s) => duran.some((it) => satirKalemiAnlatir(s, it.name)));
}
function gerekceGerekir(r: PurchaseRequest, ev: Evaluation, secilen: RequestItem[], atama: Atama, tutar: number): boolean {
  const oneri = onerilen(r);
  if (secilen.every((it) => oneri[it.id] === atama[it.id])) return false;
  const alt = { ...r, items: secilen }, en = optimalSplit(alt, ev.elig);
  const onerininTutari = secilen.every((it) => oneri[it.id]) ? planCost(alt, ev.all, oneri).total : Infinity;
  return tutar > Math.min(en?.total ?? Infinity, onerininTutari) + 0.5;
}
/** Seçilenlerin (verilirse yalnız o kalemlerin) onaya gidince ne olacağı. */
export function gonderim(r: PurchaseRequest, kalemIdleri?: readonly string[]): Gonderim {
  const t = taslak(r), ev = evaluate(r), items = r.items ?? [];
  const secilen = items.filter((it) => t.atama[it.id] && (!kalemIdleri || kalemIdleri.includes(it.id))), kalan = items.filter((it) => !secilen.includes(it));
  const atama = Object.fromEntries(secilen.map((it) => [it.id, t.atama[it.id]!]));
  const plan = planCost({ ...r, items: secilen }, ev.all, atama), tutar = secilen.length ? plan.total : 0;
  // N1 b: basamak ailenin toplamından; kalan kalem ayrılsa da en düşük teklifiyle sayılır (sunucu aynı kuralı uygular).
  const kalanEnAz = kalan.reduce((a, it) => { const l = ev.elig.filter((x) => kurVar(r, x.q)).map((x) => itemLineCost(x, it)).filter(isNum); return a + (l.length ? Math.min(...l) : 0); }, 0);
  // Onaydaki karar kısmen değil, onaylayanın eliyle bölünür; satın alma onu önce düzenlemeye açar.
  const ayrilmaz = !kalan.length ? null : r.status === "approval" ? "Onaydaki kararın kalemleri ayrı gönderilmez; önce Düzenle ile değerlendirmeye alın." : ayrilamazNedeni(r);
  const o = secilen.length ? acikOneri(r) : null, kalemler = o ? secilen.filter((it) => o.teklifler[it.id] === atama[it.id]) : [], alinan = o && kalemler.length ? { oneri: o, kalemler } : null;
  const soz = { gerekce: kendiGerekcesi(r, secilen, atama), oncekiOneriler: duranOneriler(r, secilen, atama), alinan };
  return {
    secilen, kalan, plan, teklifler: [...new Set(Object.values(atama))], tutar, odenecek: plan.odenecek, ...soz,
    gerekceIster: secilen.length > 0 && gerekceGerekir(r, ev, secilen, atama, tutar) && !onerininGerekcesiYeter(r, ev, secilen, atama, tutar, soz),
    onaylayan: secilen.length ? requiredApprover(plan.odenecek + kalanEnAz + digerParcaTutari(r))?.role ?? null : null,
    neden: gonderiliyor(r) ? "Kalemler onaya gönderiliyor." : !secilen.length ? "Kalemlere tedarikçi seçin." : ayrilmaz,
  };
}
function karari(r: PurchaseRequest, g: Gonderim): Award {
  const atama = Object.fromEntries(g.secilen.map((it) => [it.id, taslak(r).atama[it.id]!])), tek = g.teklifler.length === 1, eski: Partial<Award> = r.award ?? {};
  const oneri = onerilen(r);
  return {
    mode: tek ? "single" : "split", quoteId: tek ? g.teklifler[0]! : null, ...(tek ? {} : { splits: atama }),
    suggested: Object.fromEntries(g.secilen.flatMap((it) => (oneri[it.id] ? [[it.id, oneri[it.id]!]] : []))),
    reason: g.alinan ? gerekceyiKur(g.alinan.oneri, g.alinan.kalemler.map((it) => it.name), (taslak(r).gerekceElle ? "" : eski.by) || S.me?.name || "", g.gerekce, g.oncekiOneriler) : g.gerekce.trim(), by: eski.by || S.me?.name || "", decidedAt: eski.decidedAt || todayStr(), approvals: [],
    ...(eski.fx ? { fx: eski.fx } : {}),
  };
}
/** Ayrılan talepte teklif kimlikleri yenidir: seçim ve öneri, aynı firmanın o kalemde aynı fiyatı veren teklifine çevrilir. */
export function atamayiCevir(eski: PurchaseRequest, yeni: PurchaseRequest, atama: Atama): Atama {
  return Object.fromEntries(yeni.items.flatMap((it) => {
    const q = eski.quotes.find((x) => x.id === atama[it.id]);
    const y = q && (yeni.quotes.find((x) => x.id === q.id) ?? yeni.quotes.find((x) => teklifFirmasi(x) === teklifFirmasi(q) && x.currency === q.currency && x.prices[it.id] === q.prices[it.id]));
    return y ? [[it.id, y.id]] : [];
  }));
}
/** Seçilenleri (verilirse yalnız o kalemleri) onaya gönderir. `bitti`, kalemler ayrıldıysa açık kalan talebin kimliğini alır. */
export function onayaGonder(r: PurchaseRequest, kalemIdleri?: readonly string[], bitti?: (acikKalanId: string | null) => void): void {
  if (kilitli(r)) return;
  const g = gonderim(r, kalemIdleri);
  if (g.neden !== null) { toast(g.neden); return; }
  if (g.gerekceIster && !g.gerekce.trim()) { toast("Seçimin peşin değeri öneriden yüksek; kısa bir gerekçe yazın."); return; }
  // 4661 a: seçili kayıtlı olmayan tedarikçi önce firmaya bağlanır; pencerede hepsi bağlanınca aynı gönderim sürer.
  if (kayitsizsaDurdur(r, g.teklifler, { etiket: "Onaya gönder", yap: () => { const x = S.requests[r.id]; if (x) onayaGonder(x, kalemIdleri, bitti); } })) return;
  const n: PurchaseRequest = JSON.parse(JSON.stringify(r)) as PurchaseRequest, karar = karari(r, g), eski: Partial<Award> = r.award ?? {};
  const ayni = eski.mode === karar.mode && eski.quoteId === karar.quoteId && JSON.stringify(eski.splits ?? {}) === JSON.stringify(karar.splits ?? {});
  n.award = ayni && eski.approvals?.length && approvalState(r).state !== "rejected" ? { ...karar, approvals: eski.approvals } : karar;
  if (g.kalan.length) {
    const kalanSecim = { ...taslak(r).atama }, oneri = onerilen(r);
    GONDERILEN.add(r.id); render();
    void backend.parcaliOnayaGonder(r.id, g.kalan.map((x) => x.id), n).finally(() => { GONDERILEN.delete(r.id); }).then((s) => {
      if (!s) { render(); return; }
      onayaGonderildiIsaretle(r.id, S.me?.id);
      const y = S.requests[s.ayrilanId];
      if (y) {
        TASINAN_ONERI.set(y.id, { iz: teklifIzi(y), oneri: atamayiCevir(r, y, oneri) });
        TASLAK.x = { rid: y.id, atama: atamayiCevir(r, y, kalanSecim), gerekce: "" };
      } else taslagiBirak();
      toast(`${String(g.secilen.length)} kalem onaya gönderildi; ${String(g.kalan.length)} kalem ${s.ayrilanNo} numarasıyla burada kaldı`);
      bitti?.(s.ayrilanId);
    });
    return;
  }
  const tt = awardTotals(n), ad = (qid: string) => supName(r.quotes.find((q) => q.id === qid)!);
  n.status = "approval";
  V.tab = "decision";
  onayaGonderildiIsaretle(r.id, S.me?.id);
  taslagiBirak();
  saveRequest(n, `${karar.mode === "split" ? "Kalem bazlı karar" : "Karar"}: ${g.teklifler.map(ad).join(", ")}, ${tt ? money(tt.totalTRY, "TRY", 0) : ""}. Onaya gönderildi.`);
  toast("Karar kaydedildi, onay bekliyor");
  bitti?.(null);
}

/* ---------------- bölme, paylaştırma, ağırlık, form ---------------- */
/** Paylaştırma denemesinin "Karara aktar"ı: bölünen kalemler kaydedilir, atama seçime yazılır; gönderme karşılaştırma sayfasındandır. */
export function dagilimiTaslagaAktar(r: PurchaseRequest, atama: Atama): void {
  const eski = TASLAK.x?.rid === r.id ? TASLAK.x : null;
  TASLAK.x = { rid: r.id, atama: { ...atama }, gerekce: eski?.gerekce ?? "", ...(eski?.gerekceElle ? { gerekceElle: true } : {}) };
}
/** Böl yalnız kalemi satırlara ayırır; öteki kalemlerin seçimi korunur. */
export function bolmeyiTaslagaIsle(r: PurchaseRequest, kalemId: string, yeni: Atama): void {
  if (TASLAK.x?.rid !== r.id) return;
  const { [kalemId]: _bolunen, ...kalan } = TASLAK.x.atama;
  TASLAK.x.atama = { ...kalan, ...yeni };
}
export function paylastirmaDenemesi(r: PurchaseRequest): void {
  openModal(`<div class="mh"><h2>Paylaştırma denemesi</h2><span class="spacer"></span><button class="btn ghost" data-act="close" aria-label="Kapat">×</button></div><div class="mb">${tabSim(r)}</div>`, "wide");
}
/** Değerlendirme ağırlığı hazır kümeden seçilir; öneri ve puan ona göre değişir. */
export function agirligiYaz(r: PurchaseRequest, anahtar: string): void {
  const p = PRESETS[anahtar];
  if (!p || !canWrite() || !OPEN.includes(r.status)) return;
  saveRequest({ ...r, weights: { ...p.w } }, `Değerlendirme ağırlıkları: ${p.l}`);
}
export function agirlikAnahtari(r: PurchaseRequest): string | null {
  const w = evaluate(r).w, t = Object.values(w).reduce((a, v) => a + (+v || 0), 0) || 1;
  return Object.entries(PRESETS).find(([, p]) => (Object.keys(p.w) as (keyof typeof p.w)[]).every((k) => Math.round(((+w[k] || 0) / t) * 100) === p.w[k]))?.[0] ?? null;
}
/** Onay formu: karar verilmişse kararın, değilse seçimin önizlemesi (yalnız seçilen kalemlerle). */
export function secimFormu(r: PurchaseRequest): void {
  if (r.award && (!OPEN.includes(r.status) || r.status === "approval")) { eylemCalistir("approval-form"); return; }
  const g = gonderim(r);
  if (!g.secilen.length) { toast("Onay formu için önce kalemlere tedarikçi seçin."); return; }
  ONIZLEME.talep = { ...r, items: g.secilen, award: karari(r, g), kalanKalemSayisi: g.kalan.length };
  try { eylemCalistir("approval-form"); } finally { ONIZLEME.talep = null; }
}
/** Onay formu önizlemesinde kullanılan geçici talep (ui.ts approval-form okur). */
export const ONIZLEME: { talep: (PurchaseRequest & { kalanKalemSayisi?: number }) | null } = { talep: null };
