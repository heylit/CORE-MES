// 3696, 5499: onaylayan kararı değiştirmez; tabloda başka teklif seçip gerekçesiyle geri gönderir (ret kaydı + öneri). Öneri satın almacının seçimini değiştirmez.
import { evaluate, type EvalRow } from "./calc.ts";
import { S } from "./store.ts";
import { kararAtamasi } from "./talep-ailesi.ts";
import { teklifFirmasi } from "./teklif-listesi.ts";
import { teklifleri } from "./teklif-sutunlari.ts";
import type { Approval, OneriKosulu, PurchaseRequest } from "./tipler.ts";
import { isNum } from "./util.ts";

export const ONERI_GEREKCESI_SINIRI = 500;

/** Kalemin bu teklifteki koşulu, teklifin kendi para biriminde: kur değişimi koşulu değiştirmez. */
export function oneriKosulu(x: EvalRow | undefined, kalemId: string, miktar: number | null): OneriKosulu | null {
  const l = x?.c.lines[kalemId];
  if (!x || !l) return null;
  // Alınacak en az miktar fiyatı artırabilir; bu yüzden birim, tutarın istenen miktara bölümüdür.
  return { birim: (miktar ? l.line / miktar : l.unit) * (1 - x.c.disc), para: x.q.currency, masraf: x.c.ship + x.c.other, vade: x.q.lineTerms?.[kalemId]?.pay ?? (x.q.payDays || 0), avans: x.q.advancePct || 0 };
}
const FIYAT_PAYI = 0.0001, PAY = 0.005;
/** Önerildiği günkünden pahalı ya da kısa vadeli mi; o günün koşulu saklanmadıysa bilinmez, kötüleşmiş sayılır. */
export const kosulKotulesti = (eski: OneriKosulu | null, yeni: OneriKosulu | null): boolean => eski === null || yeni === null
  || yeni.para !== eski.para || yeni.birim > eski.birim + FIYAT_PAYI || yeni.masraf > eski.masraf + PAY || yeni.vade < eski.vade || yeni.avans > eski.avans + PAY;

/** Onaya gönderim satırları. Bütün cümle aranır: ret ve düzenleme satırı kişinin yazdığı metni de taşır. */
const GONDERIM_SATIRI = /^(?:(?:Kalem bazlı karar|Karar): |Kalan \d+ kalem .+; \d+ kalem onaya gönderildi\.$|Talep yeniden onaya gönderildi$)/;
interface OneriKaydi { ret: Approval; sahip: PurchaseRequest }
/** Son kararı öneriyle ret olan ve ondan sonra yeniden onaya gönderilmemiş kayıt. Ayrılan parçanın kendi kaydı yoksa ayrıldığı talebin o günkü hâline bakılır. */
function oneriKaydi(r: PurchaseRequest, once: number): OneriKaydi | null {
  const son = (r.award?.approvals ?? []).filter((a) => a.at < once).at(-1), ust = son ? undefined : S.requests[r.ayrilma?.ayrildigi?.id ?? ""];
  const k = son ? (son.decision === "rejected" && son.oneri ? { ret: son, sahip: r } : null) : ust ? oneriKaydi(ust, Math.min(once, r.createdAt)) : null;
  if (!k) return null;
  // Parçayı ayıran gönderim parçanın açılışıyla aynı andadır; kalan kalemin önerisini kapatmaz.
  return (r.log ?? []).some((h) => GONDERIM_SATIRI.test(h.t) && h.at > k.ret.at && h.at < once) ? null : k;
}
/**
 * Önerilen teklifin bu talepteki kimliği; yoksa null. Ayrılan parçada kimlikler yenidir ve yalnız ayrılan kaleme fiyat veren teklifler vardır:
 * aynı firmanın aynı para biriminde bu kaleme fiyat veren teklifi, birden çoksa öneri günündeki fiyatı tutan. Tek teklife inmiyorsa undefined.
 */
function buTalepteki(sahip: PurchaseRequest, r: PurchaseRequest, kalemId: string, teklifId: string, kosul: OneriKosulu | undefined): string | null | undefined {
  const q = sahip.quotes.find((x) => x.id === teklifId);
  if (sahip === r || !q) return q?.id ?? null;
  const l = teklifleri(r, teklifFirmasi(q)).filter((x) => x.currency === q.currency && isNum(x.prices[kalemId]));
  if (l.length < 2) return l[0]?.id ?? null;
  const satirlar = evaluate(r).all, miktar = r.items.find((it) => it.id === kalemId)?.qty ?? null;
  const tutan = l.filter((x) => { const k = oneriKosulu(satirlar.find((y) => y.q.id === x.id), kalemId, miktar); return k && kosul && Math.abs(k.birim - kosul.birim) <= FIYAT_PAYI; });
  return tutan.length === 1 ? tutan[0]!.id : undefined;
}
export interface AcikOneri {
  id: string; ad: string; gerekce: string;
  /** Kalem → önerilen teklif; teklif artık yoksa null, hangisi olduğu bilinemiyorsa undefined. Yalnız satın almanın dönen kararından farklı olanlar. */
  teklifler: Record<string, string | null | undefined>;
  kosullar: Record<string, OneriKosulu>;
  /** Kalemi bölünmüş ya da silinmiş öneri sayısı. */
  kalemsiz: number;
  /** Öneri bu talebin kendi kaydında mı (değilse ayrıldığı talepten okundu). */
  kendi: boolean;
}
/** Satın almanın henüz cevaplamadığı öneri; talep yeniden onaya gidince kapanır. */
export function acikOneri(r: PurchaseRequest): AcikOneri | null {
  const k = r.status === "eval" ? oneriKaydi(r, Infinity) : null;
  if (!k) return null;
  const { ret, sahip } = k, o = ret.oneri!, kendi = sahip === r, donen = kendi ? kararAtamasi(r) : {}, kalemler = new Set(r.items.map((it) => it.id));
  // Eski kayıt dokunulmayan kalemleri de taşır. Dönen karar ayrılan parçada okunamadığından orada eski kaydın yalnız gerekçesi görünür.
  const farkli = Object.entries(o.atama).filter(([id, q]) => donen[id] !== q && (kendi || o.kosullar !== undefined));
  return {
    id: ret.id, ad: `${ret.name || "Onaylayan"}${ret.vekaleten ? `, vekaleten ${ret.vekaleten}` : ""}`, gerekce: o.gerekce, kendi, kosullar: o.kosullar ?? {},
    teklifler: Object.fromEntries(farkli.filter(([id]) => kalemler.has(id)).map(([id, q]) => [id, buTalepteki(sahip, r, id, q, o.kosullar?.[id])])),
    kalemsiz: kendi ? farkli.filter(([id]) => !kalemler.has(id)).length : 0,
  };
}

/* ---------------- kayda giden gerekçe ---------------- */
const KAYIT_SINIRI = 2000, CUMLE_SINIRI = 900, KALEM_SINIRI = 300;
/** Onaylayanın önerisi alındığında satın almacının kendi cümlesine kalan yer. */
export const KENDI_GEREKCE_SINIRI = 600;
const ONERDI = /^[^:]{1,200}? önerdi \(/;
const kisalt = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
/** Kayıttaki gerekçe: baştaki "… önerdi (…)" satırları onaylayanların, gerisi satın almanın sözüdür. */
export function gerekceyiAyir(metin: string): { onaylayanlar: string[]; kendi: string } {
  const satirlar = metin.split("\n"), ilk = satirlar.findIndex((s) => !ONERDI.test(s)), n = ilk < 0 ? satirlar.length : ilk;
  return n ? { onaylayanlar: satirlar.slice(0, n), kendi: satirlar.slice(n).join("\n").replace(/^[^:\n]{1,120}: /, "") } : { onaylayanlar: [], kendi: metin };
}
/** Onaylayanın satırı bu kalemi mi anlatıyor; kalemler sayıyla yazıldıysa hangileri olduğu bilinmez, hepsi sayılır. */
export const satirKalemiAnlatir = (satir: string, kalemAdi: string): boolean => / önerdi \(\d+ kalem\): /.test(satir)
  || [`(${kalemAdi}, `, `(${kalemAdi}): `, `, ${kalemAdi}, `, `, ${kalemAdi}): `].some((p) => satir.includes(p));
/** Gerekçe kimin sözüyse onun adıyla yazılır; ikinci onaylayan ayırt eder. `onceki`: önceki turların seçimi hâlâ duran önerileri. */
export function gerekceyiKur(o: Pick<AcikOneri, "ad" | "gerekce">, kalemler: readonly string[], satinAlmaci: string, kendi: string, onceki: readonly string[] = []): string {
  const adlar = kalemler.join(", ");
  const ilk = `${o.ad} önerdi (${adlar.length > KALEM_SINIRI ? `${String(kalemler.length)} kalem` : adlar}): ${kisalt(o.gerekce.replace(/\s+/g, " ").trim(), CUMLE_SINIRI)}`;
  const son = kendi.trim() ? `\n${satinAlmaci || "Satın alma"}: ${kendi.trim()}` : "", pay = Math.floor((KAYIT_SINIRI - ilk.length - son.length) / (onceki.length || 1)) - 1;
  return kisalt([ilk, ...(pay > 0 ? onceki.map((s) => kisalt(s, pay)) : [])].join("\n") + son, KAYIT_SINIRI);
}

/* ---------------- onaylayanın seçimi ---------------- */
export interface OneriTaslagi { talepId: string; /** Yalnız satın almanınkinden farklı kalemler. */ atama: Record<string, string>; gerekce: string; /** Kipe girmeden önce kaldırılan onay işaretleri ve yazılan not. */ isaretsiz: ReadonlySet<string>; not: string }
/** Cevabı beklenen ya da reddedilen gönderim: sayfa bu sırada yeniden çizilse de seçimler ve gerekçe kaybolmaz. */
export const GIDEN_ONERI: { x: OneriTaslagi | null } = { x: null };
export const kosullariTopla = (r: PurchaseRequest, all: readonly EvalRow[], atama: Record<string, string>): Record<string, OneriKosulu> => Object.fromEntries(Object.entries(atama).flatMap(([id, q]) => {
  const it = r.items.find((x) => x.id === id), k = oneriKosulu(all.find((x) => x.q.id === q), id, isNum(it?.qty) ? it.qty : null);
  return k ? [[id, k]] : [];
}));
