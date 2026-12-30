import { onayiKalkti, sonTalepOnayi } from "./talep-onayi.ts";
import { vadeIndirimCarpani } from "#paylasilan/sozlesme/finansman.ts";
import type { KayitIzi, KayitOnayi } from "#paylasilan/kayit-izi.ts";
import type { OnaysizTedarikci, SiparisGrubuOzeti, SiparisLogo } from "#paylasilan/sozlesme/satin-alma.ts";
import { kapanisGelenMetni, siparisKapanisi, statuKapanisi, type SiparisKapanisi } from "#paylasilan/siparis-kapanisi.ts";
import type { SiparisDegerlendirmesi } from "#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts";
import { TALEP_STATU_ADLARI } from "#paylasilan/sozlesme/talep-statu-sabitleri.ts";
import type { Approval, ApprovalLimit, Currency, ExcessLine, OrderLine, PriceTier, PurchaseRequest, Quality, Quote, RequestItem, Settings, Supplier, Weights } from "./tipler.ts";
import { COMMITTED, CRIT, OPEN, stLabel, type CritKey } from "./constants.ts";
import type { BekleyenAlim } from "../talep/bekleyen-alim.ts";
import { memo, S, settings, type SiparisFasonOzeti } from "./store.ts";
import { digerParcalar } from "./aile.ts";
import { addDays, clamp, dayDiff, fmtDate, isNum, norm, parseNum, sum, todayStr, tsDate, money } from "./util.ts";
import { siparisSatirTutari } from "#paylasilan/satin-alma-belgeleri.ts";
import { teklifVadeleri, vadeAraligi } from "#paylasilan/teklif-kosulu.ts";
import { belirsizMiktarVar, miktarGirdisi } from "../../../ortak/veri/miktar.ts";

/* ---------------- teklif hesabı ---------------- */
export interface QuoteCalc {
  rate: number; sub: number; disc: number; net: number; ship: number; other: number; total: number;
  /** Masrafın (`other`) başkasına ödenen bölümü: maliyete girer, siparişin tutarına girmez. */
  third: number;
  totalTRY: number; pvTRY: number; factor: number; vadeGain: number; covered: number; coverage: number;
  /** tier: uygulanan ek basamağın eşiği (taban fiyatsa yok); ust: daha ucuz toplam veren üst basamak (yalnız bilgi, 2974-2). */
  /** unit ve line kalemin kendi iskontosu düşülmüş hâlidir. vade: kalemin vadesi genelden farklıysa çarpanının genel çarpana oranı. */
  /** alinan: en az miktar yüzünden talepten fazla alınan miktar (2974-1 a; yalnız fark varsa). */
  lines: Record<string, { unit: number; line: number; tier?: number; alinan?: number; ust?: { min: number; line: number }; vade?: number }>;
  /** birim fiyatı TL'ye ve net bugünkü değere çeviren çarpan */
  unitFactorTRY: number;
  /** birim fiyatı iskonto sonrası TL'ye çeviren çarpan */
  unitTRY: number;
  monthly: number;
  /** vadeli kısım var ama finansta o para biriminin faizi yok: vade hesaba katılamadı */
  faizYok: boolean;
}

export function rateOf(q: Quote, set: Settings): number {
  if (isNum(q.fxRate) && q.fxRate > 0) return q.fxRate;
  return liveRate(q.currency, set) ?? 1;
}

/**
 * Açık taleplerde güncel kur kullanılır (ödeme bugünün/yarının kuruyla yapılacak).
 * Sipariş verilince kurlar karara sabitlenir; sabit kur yoksa teklif günü kuru kullanılır.
 */
export const liveRates = (req: PurchaseRequest): boolean => OPEN.includes(req.status);
/** Onaya gönderilince sunucu kuru karara sabitler (1096 a). Onaydaki talep TL karşılığını bu kurla gösterir; sunucunun onay
 *  basamağı ve karar tutarı da bu kurla hesaplanır, onaycının gördüğü sayı kur oynadıkça değişmez. */
export const kurKilitli = (req: PurchaseRequest): boolean => req.status === "approval" && !!req.award?.kurKilidi;
/** Finansın güncel kuru; finansta yoksa boş (SA3 a). */
export function liveRate(c: Currency, set: Settings): number | null {
  if (c === "TRY") return 1;
  const v = parseNum(set.currencies[c]?.rate);
  return v !== null && v > 0 ? v : null;
}
/** Güncel kur yoksa teklifin kendi günündeki kuru kullanılır (sunucu döviz teklifinde kuru hep saklar). */
export function rateFor(req: PurchaseRequest, q: Quote, set: Settings): number {
  if (q.currency === "TRY") return 1;
  const own = isNum(q.fxRate) && q.fxRate > 0 ? q.fxRate : null;
  const cur = liveRate(q.currency, set);
  if (liveRates(req) && !kurKilitli(req)) return cur ?? own ?? 1;
  const fx = req.award?.fx?.[q.currency];
  if (isNum(fx) && fx > 0) return fx;
  return own ?? cur ?? 1;
}
/** Kur ne teklifte, ne kararda, ne finansta varsa TL karşılığı bilinmez; 1 sayılıp ucuz görünmesin. */
export const kurVar = (r: Pick<PurchaseRequest, "award">, q: Pick<Quote, "currency" | "fxRate">): boolean => q.currency === "TRY" || (isNum(q.fxRate) && q.fxRate > 0) || isNum(r.award?.fx?.[q.currency]) || liveRate(q.currency, settings()) !== null;
/** Karşılaştırma para biriminin kuru (TL karşılığı), teklif kuruyla aynı kaynaktan (rateFor): açık talepte Finans'ın güncel kuru,
 *  onayda ve siparişte karara sabitlenen kur. Kur yoksa 1 ya da bugünkü kur uydurulmaz; boş döner, ekran seçtirmez. Teklifin kendi
 *  para birimi seçildiyse bölen teklifin kuru (x.c.rate) olur; bu işlev o durumda çağrılmaz (teklif-matrisi.ts). */
export function hedefKuru(req: PurchaseRequest, c: Currency, set: Settings): number | null {
  if (c === "TRY") return 1;
  if (liveRates(req) && !kurKilitli(req)) return liveRate(c, set);
  const fx = req.award?.fx?.[c];
  return isNum(fx) && fx > 0 ? fx : null;
}
/** Kur yoksa nedeni: açık talepte Finans'ta yok, onay ya da siparişte kararda yok. */
export const hedefKurYokNedeni = (req: PurchaseRequest): string => (liveRates(req) && !kurKilitli(req) ? "Finans'ta kur yok" : "Kararda kur yok");
/** Sabit kurlu tutarın bugünkü kurla karşılığı ve farkı (yalnız bilgi). Kilit yoksa, TL teklifte, güncel kur yoksa ya da kur
 *  aynıysa boş. */
export function guncelKurFarki(req: PurchaseRequest, q: Quote, c: Pick<QuoteCalc, "rate" | "total" | "totalTRY">, set: Settings): { tl: number; yuzde: number } | null {
  if (!kurKilitli(req) || q.currency === "TRY") return null;
  const g = liveRate(q.currency, set);
  if (g === null || Math.abs(g - c.rate) < 1e-9) return null;
  const tl = c.total * g;
  return { tl, yuzde: c.totalTRY > 0 ? ((tl - c.totalTRY) / c.totalTRY) * 100 : 0 };
}
/** Sipariş anında sabitlenen kur: güncel kur, finansta yoksa o para birimindeki ilk teklifin kuru. */
export function fixedRates(r: PurchaseRequest, set: Settings): Record<string, number> {
  const fx: Record<string, number> = {};
  for (const q of r.quotes ?? []) {
    if (q.currency === "TRY" || fx[q.currency]) continue;
    const v = liveRate(q.currency, set) ?? (isNum(q.fxRate) && q.fxRate > 0 ? q.fxRate : null);
    if (v !== null) fx[q.currency] = v;
  }
  return fx;
}

/** Miktarın düştüğü en yüksek basamağın birim fiyatı; basamak yoksa ya da ilk eşiğin altındaysa taban fiyat. */
export function kademeSec(taban: number, basamaklar: readonly PriceTier[] | undefined, miktar: number): { unit: number; tier?: number } {
  let unit = taban, tier: number | undefined;
  for (const t of basamaklar ?? []) if (isNum(t.min) && isNum(t.price) && miktar >= t.min && (tier === undefined || t.min > tier)) { unit = t.price; tier = t.min; }
  return tier === undefined ? { unit } : { unit, tier };
}
/** Kalemin kendi iskontosu yüzde; yoksa 0. */
export const satirIskontosu = (q: Pick<Quote, 'lineTerms'> | undefined, kalemId: string): number => q?.lineTerms?.[kalemId]?.disc ?? 0;
const kalemIskontosu = (q: Quote | undefined, kalemId: string): number => 1 - clamp(satirIskontosu(q, kalemId) / 100, 0, 1);
/** Sipariş penceresindeki payın hesabı: birim fiyat payın miktarının kademesinden, miktar teklifin en az miktarından az olmaz (sipariş
 *  kaydıyla aynı). Kademesi ve en az miktarı olmayan payda girilen fiyat ve miktarın kendisidir. net: kalemin kendi iskontosu düşülmüş birim. */
export function payHesabi(q: Quote | undefined, kalemId: string, miktar: number | null, fiyat: number | null): { birim: number; net: number; miktar: number; kademe?: number } | null {
  if (!isNum(miktar) || !isNum(fiyat)) return null;
  const enAz = q?.minQty?.[kalemId];
  const alinan = isNum(enAz) && enAz > miktar ? enAz : miktar;
  const k = kademeSec(fiyat, q?.tiers?.[kalemId], alinan);
  return { birim: k.unit, net: k.unit * kalemIskontosu(q, kalemId), miktar: alinan, ...(k.tier === undefined ? {} : { kademe: k.tier }) };
}
/** Kademeli fiyat (2975): miktarın düştüğü en yüksek basamağın birim fiyatı; basamak yoksa taban fiyat (bugünkü davranış).
 *  Üst basamak daha ucuz toplam veriyorsa yalnız bilgi olarak döner; miktar değiştirilmez. */
export function basamakFiyati(q: Quote, kalemId: string, qty: number): QuoteCalc["lines"][string] | null {
  const p = q.prices ? q.prices[kalemId] : undefined;
  if (!isNum(p)) return null;
  const tiers = (q.tiers?.[kalemId] ?? []).filter((t) => isNum(t.min) && isNum(t.price)).sort((a, b) => a.min - b.min);
  // Sunucudaki hesap-kurallar.ts teklifHesabi ile aynı: alınan = en büyük(talep, en az miktar).
  const enAz = q.minQty?.[kalemId];
  const alinan = isNum(enAz) && enAz > qty ? enAz : qty;
  const { unit: brut, tier } = kademeSec(p, tiers, alinan);
  const kalan = kalemIskontosu(q, kalemId), unit = brut * kalan;
  const line = unit * alinan;
  let ust: { min: number; line: number } | undefined;
  for (const t of tiers) {
    const tutar = t.price * kalan * t.min;
    if (t.min > alinan && tutar < line && (!ust || tutar < ust.line)) ust = { min: t.min, line: tutar };
  }
  return { unit, line, ...(tier !== undefined ? { tier } : {}), ...(alinan !== qty ? { alinan } : {}), ...(ust ? { ust } : {}) };
}

export function quoteCalc(req: PurchaseRequest, q: Quote, set: Settings = settings()): QuoteCalc {
  const cur = set.currencies[q.currency] ?? { rate: 1, monthly: 0 };
  const rate = rateFor(req, q, set);
  const m = (parseNum(cur.monthly) ?? 0) / 100;
  let sub = 0, covered = 0;
  const lines: QuoteCalc["lines"] = {};
  for (const it of req.items ?? []) {
    const b = basamakFiyati(q, it.id, parseNum(it.qty) || 0);
    if (b) { sub += b.line; covered++; lines[it.id] = b; }
  }
  const disc = clamp((parseNum(q.discountPct) || 0) / 100, 0, 1);
  const net = sub * (1 - disc);
  const ship = q.deliveryIncluded ? 0 : parseNum(q.shipping) || 0;
  const third = parseNum(q.thirdPartyCost) || 0;
  const other = (parseNum(q.otherCost) || 0) + third;
  const total = net + ship + other;
  const adv = clamp((parseNum(q.advancePct) || 0) / 100, 0, 1);
  const days = parseNum(q.payDays) || 0;
  // 1383 a: sunucudaki hesap-kurallar.ts teklifHesabi ile aynı; basit faiz, 365 günlük yıl.
  const carpan = (gun: number) => adv + (1 - adv) * vadeIndirimCarpani(m * 100, gun);
  const factor = carpan(days);
  // Kendi vadesi olan kalem yalnız farkını getirir; nakliye ve masraf genel vadededir.
  let vadeFarki = 0, enUzun = 0, kendi = false;
  for (const [id, l] of Object.entries(lines)) {
    const gun = q.lineTerms?.[id]?.pay ?? days;
    enUzun = Math.max(enUzun, gun);
    if (gun === days) continue;
    kendi = true;
    l.vade = carpan(gun) / factor;
    vadeFarki += l.line * (1 - disc) * (carpan(gun) - factor);
  }
  const vadeGunu = kendi ? Math.max(enUzun, ship + other > 0 ? days : 0) : days;
  const totalTRY = total * rate, pvTRY = totalTRY * factor + vadeFarki * rate;
  const n = (req.items ?? []).length;
  return { rate, sub, disc, net, ship, other, third, total, totalTRY, pvTRY, factor, vadeGain: totalTRY - pvTRY, covered, coverage: n ? covered / n : 0, lines, unitFactorTRY: rate * (1 - disc) * factor, unitTRY: rate * (1 - disc), monthly: m, faizYok: vadeGunu > 0 && adv < 1 && parseNum(cur.monthly) === null };
}

/** Tek teklif ve toplu giriş aynı iletiyi gösterir: döviz teklifi kursuz kaydedilmez (SA3 a). */
export const KUR_ILETISI = "Teklif günündeki kuru girin.";
/** Finansın o günkü kuru ekranda bilinmiyorken boş kutunun ne olacağı. */
export const KUR_IPUCU = "Boşsa o günün kuru finanstan alınır; finansta yoksa yazmanız istenir.";
/** Finansın güncel kuru yalnız kur gününün teklifine önerilir; başka günün teklifinde kur boşsa sunucu o günün kurunu finanstan alır
 *  ya da kuru ister (SA3 a: o günün kuru saklanır). */
export function otomatikKur(c: Currency, tarih: string, set: Settings): number | null {
  if (c === "TRY") return 1;
  return tarih !== "" && tarih === set.ratesDate ? liveRate(c, set) : null;
}
/** Teklifin kaydedilecek kuru: TRY için 1, girilen kur, yoksa kur gününün teklifinde finansın kuru; değilse boş (sunucu çözer). */
export function kaydedilecekKur(c: Currency, girilen: number | null | undefined, set: Settings, tarih: string): number | null {
  if (c === "TRY") return 1;
  return isNum(girilen) && girilen > 0 ? girilen : otomatikKur(c, tarih, set);
}
/** Ekran kursuz kaydı yalnız kur gününün teklifinde ve finansta kur yokken durdurur; başka günün kurunu sunucu finanstan alır ya da ister. */
export const kurIstenir = (c: Currency, girilen: number | null | undefined, set: Settings, tarih: string): boolean =>
  c !== "TRY" && kaydedilecekKur(c, girilen, set, tarih) === null && tarih === set.ratesDate;
/** S6 b: kalem karta bağlanınca birim kartın birimi olur; yazılan birim farklıysa kullanıcıya söylenecek ileti, değilse boş. */
/** Denetim #37: kalem miktarı ortak ayrıştırıcıdan okunur; virgülsüz "1.250" binlik mi ondalık mı belli değildir (soru 71). Fiyat buradan geçmez. */
export function miktarSayisi(v: string): number | null | "belirsiz" {
  const m = miktarGirdisi(v);
  if (belirsizMiktarVar(m)) return "belirsiz";
  return /^\d+(\.\d+)?$/.test(m) ? Number(m) : null;
}
/** SAT-41: finansta pasif firma, seçim listelerinde adın yanında görünür; sunucu o firmayla yeni teklifi reddeder. */
export const pasifEki = (s: Pick<Supplier, "active">): string => (s.active === false ? " (pasif)" : "");
export function supName(q: Quote): string { const s = S.suppliers[q.supplierId]; return s ? s.name : q.supplierName || "Bilinmeyen tedarikçi"; }
type Kosullu = Partial<Pick<Quote, "prices" | "lineTerms">>;
/** Teklifin (verilirse yalnız o kalemlerin) farklı vadeleri, küçükten büyüğe; kalemin kendi vadesi yoksa teklifin geneli. */
export const kalemVadeleri = (q: Pick<Quote, "payDays"> & Kosullu, kalemIdleri?: Iterable<string>): number[] =>
  teklifVadeleri({ vadeGun: parseNum(q.payDays) || 0, fiyatlar: Object.keys(q.prices ?? {}).map((kalemId) => ({ kalemId, vadeGun: q.lineTerms?.[kalemId]?.pay })) }, kalemIdleri && new Set(kalemIdleri));
/** Ödenecek vade günleri: kalemlerin ve (tedarikçiye ödenen masraf varsa) teklifin geneli, küçükten büyüğe. */
export const vadeGunleri = (q: Quote, c: Pick<QuoteCalc, "ship" | "other" | "third">, kalemIdleri?: Iterable<string>): number[] =>
  [...new Set([...kalemVadeleri(q, kalemIdleri), ...(c.ship + c.other - c.third > 0 ? [parseNum(q.payDays) || 0] : [])])].sort((x, y) => x - y);
/** Kalemin termini: kendi günü, yoksa teklifin geneli. */
export const kalemTermini = (q: Pick<Quote, "leadDays"> & Kosullu, kalemId: string): number | null => q.lineTerms?.[kalemId]?.lead ?? parseNum(q.leadDays);
/** Teklifin (verilirse yalnız o kalemlerin) termini: en geç gelen kalemin günü (sunucudaki teklifHesabi ile aynı). */
export function teklifTermini(q: Pick<Quote, "leadDays"> & Kosullu, kalemIdleri?: readonly string[]): number | null {
  if (!q.lineTerms) return parseNum(q.leadDays);
  const gunler = (kalemIdleri ?? Object.keys(q.prices ?? {})).map((id) => kalemTermini(q, id)).filter((g): g is number => g !== null);
  return gunler.length ? Math.max(...gunler) : parseNum(q.leadDays);
}
/** Kalemlerin vadesi farklıysa aralık yazılır ("30-60 gün vade"); kalem verilirse yalnız onlara bakılır. */
export function payText(q: Quote, kalemIdleri?: Iterable<string>): string {
  const adv = parseNum(q.advancePct) || 0, vadeler = kalemVadeleri(q, kalemIdleri), pesin = vadeler.at(-1) === 0;
  if (pesin && !adv) return "Peşin";
  if (adv >= 100) return "%100 avans";
  return (adv ? `%${Math.round(adv)} avans, kalan ` : "") + (pesin ? "peşin" : `${vadeAraligi(vadeler)} vade`);
}
export const validity = (q: Quote): number | null => (q.validUntil ? dayDiff(todayStr(), q.validUntil) : null);

/* ---------------- katalog eşleme ---------------- */
export function matIndex(): Record<string, string> {
  return memo("matIndex", () => {
    const o: Record<string, string> = {};
    for (const m of Object.values(S.materials)) { o[norm(m.name)] = m.id; for (const a of m.aliases ?? []) o[norm(a)] = m.id; }
    return o;
  });
}
/** Kalem ve kart birimi ikisi de yazılı ve farklıysa uyuşmaz; sunucu bu bağı birimden reddeder (3984). */
export const birimUyusmaz = (kalem: string | null | undefined, kart: string | null | undefined): boolean => !!kalem && !!kart && norm(kalem) !== norm(kart);
// Adla eşleşme birimi tutmayan karta bağlanmaz: kalem bağsız kalır, Kataloğa bağla listesinde nedeniyle görünür.
export function matOf(it: Pick<RequestItem, "materialId" | "name"> & { unit?: string | null }): string | null {
  if (it.materialId && S.materials[it.materialId]) return it.materialId;
  const id = matIndex()[norm(it.name)] ?? null;
  return id !== null && birimUyusmaz(it.unit, S.materials[id]?.unit) ? null : id;
}
// Ekran adı katalogla eşleşen kalemi bağlı gösterir; talep kataloğa sonradan eklenen kalemden önce açıldıysa bağ kayıtta yoktur
// ve sunucu siparişi "kart bekliyor" diye reddeder. Siparişte eşleşen kalem bağlanır; elle verilmiş bağ değişmez.
export function kataloglaEslesenleriBagla(items: RequestItem[] | undefined): void {
  (items || []).forEach(it => { if (!it.materialId && it.name) it.materialId = matOf(it); });
}

/* ---------------- karar yardımcıları ---------------- */
export function awardedQuoteFor(r: PurchaseRequest, itemId: string): string | null {
  const a = r.award;
  if (!a) return null;
  if (a.mode === "split") return a.splits?.[itemId] ?? null;
  return a.quoteId ?? null;
}
export const isCommitted = (r: PurchaseRequest): boolean => !!r.award && (COMMITTED.includes(r.status) || r.status === "approval");

/* ---------------- harcama ---------------- */
export interface SpendLine { reqId: string; quoteId: string; no: string; date: string; month: string; supplierId: string; materialId: string | null; category: string; department: string; amount: number;
  /** Tutarın tedarikçiye ödenen bölümü (siparişin tutarı); başkasına ödenen masraf yalnız `amount`tadır. */ siparis: number }

export function spendLines(): SpendLine[] {
  return memo("spend", () => {
    const set = settings(), out: SpendLine[] = [];
    for (const r of Object.values(S.requests)) {
      if (!r.award || !COMMITTED.includes(r.status)) continue;
      const date = r.award.orderDate || r.award.decidedAt || tsDate(r.updatedAt);
      const byQ: Record<string, { q: Quote; items: RequestItem[] }> = {};
      for (const it of r.items ?? []) {
        const qid = awardedQuoteFor(r, it.id);
        const q = (r.quotes ?? []).find((x) => x.id === qid);
        if (!q || !q.prices || !isNum(q.prices[it.id])) continue;
        (byQ[q.id] ??= { q, items: [] }).items.push(it);
      }
      const orders = awardOrders(r);
      for (const { q, items } of Object.values(byQ)) {
        const c = quoteCalc(r, q, set);
        const qdate = orders.find((o) => o.qid === q.id)?.orderDate || date;
        const mal = (it: RequestItem) => siparisKalemTutari(r, { qid: q.id, q }, it) ?? 0;
        const goods = sum(items.map(mal));
        const extra = c.ship + c.other; // sipariş başına tam masraf, seçilen kalemlere dağıtılır
        for (const it of items) {
          const g = mal(it);
          const masrafli = (masraf: number) => (g + (goods ? (masraf * g) / goods : 0)) * c.rate;
          const mid = matOf(it); const mat = mid ? S.materials[mid] : undefined;
          out.push({ reqId: r.id, quoteId: q.id, no: r.no, date: qdate, month: String(qdate).slice(0, 7), supplierId: q.supplierId, materialId: mid, category: mat?.category || it.category || "Kategorisiz", department: r.department || "Belirtilmemiş", amount: masrafli(extra), siparis: masrafli(extra - c.third) });
        }
      }
    }
    return out;
  });
}

/* ---------------- iş kutusu sayıları ---------------- */
export interface PanoSayilari { onayBekleyen: number; acikTalep: number; acikSiparisTutari: number; acikSiparis: number; acikSiparisTalep: number; gecikenTeslim: number; gecikenTalep: number; buAyHarcama: number }
/** Siparişi verilmiş, teslim alınmamış ve termini geçmiş sipariş sayısı (iş kutusu "Geciken teslim" ve Talepler "Geciken" süzgeci). */
export function gecikenSiparisSayisi(r: PurchaseRequest, bugun: string = todayStr()): number {
  if (r.status !== "ordered") return 0;
  return awardOrders(r).filter((o) => { if (!siparisAcikMi(o)) return false; const gun = beklenenGun(orderDue(o), orderLines(r, o.qid)); return !!gun && gun < bugun; }).length;
}
const orderLines = (r: PurchaseRequest, qid: string): OrderLine[] => (r.award?.lines ?? []).filter((l) => l.quoteId === qid);
const eksikMi = (l: OrderLine): boolean => (l.received ?? 0) < (l.qty ?? 0);
/** 4829: iade edilenin yenisi bekleniyorsa bekleme iade gününden sayılır (sunucu SIPARIS_SATIRI_GELISI ile aynı); termin yazısı değişmez. */
export const iadeliBekleme = (termin: string, iadeBekleme: string | null | undefined): string => (termin && iadeBekleme && iadeBekleme > termin ? iadeBekleme : termin);
function beklenenGun(termin: string, hatlar: readonly OrderLine[]): string {
  const eksik = hatlar.filter(eksikMi);
  return eksik.length === 0 ? termin : eksik.map((l) => iadeliBekleme(termin, l.iadeBekleme)).sort()[0]!;
}
/** İş kutusunun üst şeridi. Tutarlar TL, iskonto ve masraf dahil (harcama satırlarıyla aynı hesap); açık sipariş yalnız tedarikçiye ödenendir. */
export function panoSayilari(bugun: string = todayStr()): PanoSayilari {
  const talepler = Object.values(S.requests);
  const satirlar = spendLines();
  // Kutular sipariş sayar, açtıkları liste talep gösterir (bir talep birden çok sipariş olabilir); ikisi de yazılır.
  let acikSiparisTutari = 0, acikSiparis = 0, acikSiparisTalep = 0, gecikenTeslim = 0, gecikenTalep = 0;
  for (const r of talepler) {
    if (r.status !== "ordered") continue;
    const geciken = gecikenSiparisSayisi(r, bugun);
    gecikenTeslim += geciken;
    if (geciken > 0) gecikenTalep++;
    if (awardOrders(r).some(siparisAcikMi)) acikSiparisTalep++;
    for (const o of awardOrders(r)) {
      if (!siparisAcikMi(o)) continue;
      acikSiparis++;
      acikSiparisTutari += sum(satirlar.filter((l) => l.reqId === r.id && l.quoteId === o.qid).map((l) => l.siparis));
    }
  }
  const ay = bugun.slice(0, 7);
  return {
    onayBekleyen: talepler.filter((r) => r.status === "approval" && approvalState(r).state !== "approved").length,
    acikTalep: talepler.filter((r) => OPEN.includes(r.status) || r.status === "reqApproval").length,
    acikSiparisTutari, acikSiparis, acikSiparisTalep, gecikenTeslim, gecikenTalep,
    buAyHarcama: sum(satirlar.filter((l) => l.month === ay).map((l) => l.amount)),
  };
}
export interface TeslimBasarimi { supplierId: string; ad: string; teslim: number; zamaninda: number; oran: number; ortGecikme: number | null }
/** Teslim alınmış siparişi olan tedarikçiler, en çok teslim edenden başlayarak. */
export function teslimBasarimi(): TeslimBasarimi[] {
  return Object.entries(supplierStats())
    .filter(([, s]) => s.deliveries > 0)
    .map(([id, s]) => ({
      supplierId: id, ad: S.suppliers[id]?.name ?? "Bilinmeyen tedarikçi", teslim: s.deliveries, zamaninda: s.onTime,
      oran: (s.onTime / s.deliveries) * 100, ortGecikme: s.lateDays.length ? sum(s.lateDays) / s.lateDays.length : null,
    }))
    .sort((a, b) => b.teslim - a.teslim || a.ad.localeCompare(b.ad, "tr"));
}

/* ---------------- fiyat hafızası ---------------- */
export interface PriceEntry {
  date: string; cAt: number; reqId: string; no: string; supplierId: string; supplier: string;
  unit: number; currency: string; unitTRY: number; qty: number; won: boolean; leadDays: number | null; payText: string;
  /** Alışın kalem birimi; adla eşleşmeyen, karta elle bağlanmış kalemde kart biriminden farklı olabilir. */
  birim: string; kurlu: boolean;
}
export function priceHistory(mid: string): PriceEntry[] {
  return memo("ph:" + mid, () => {
    const set = settings(), out: PriceEntry[] = [];
    for (const r of Object.values(S.requests)) for (const it of r.items ?? []) {
      if (matOf(it) !== mid) continue;
      for (const q of r.quotes ?? []) {
        const p = q.prices?.[it.id];
        if (!isNum(p)) continue;
        const rate = rateFor(r, q, set);
        const disc = clamp((parseNum(q.discountPct) || 0) / 100, 0, 1);
        out.push({ date: q.date || tsDate(r.createdAt), cAt: r.createdAt || 0, reqId: r.id, no: r.no, supplierId: q.supplierId, supplier: supName(q), unit: p, currency: q.currency, unitTRY: p * rate * kalemIskontosu(q, it.id) * (1 - disc), qty: parseNum(it.qty) || 0, won: awardedQuoteFor(r, it.id) === q.id && isCommitted(r), leadDays: kalemTermini(q, it.id), payText: payText(q, [it.id]), birim: it.unit, kurlu: kurVar(r, q) });
      }
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.cAt - b.cAt));
  });
}
export interface SupplierPrice { supplierId: string; name: string; n: number; wins: number; sumTRY: number; last: PriceEntry; avgTRY: number }
export interface MatStats {
  h: PriceEntry[]; buys: PriceEntry[]; last: PriceEntry | null; first: PriceEntry | null; count: number; quotes: number;
  avgTRY: number | null; minTRY: number | null; change: number | null; qty: number; suppliers: SupplierPrice[];
}
export function matStats(mid: string): MatStats {
  return memo("ms:" + mid, () => {
    const h = priceHistory(mid);
    const buys = h.filter((e) => e.won);
    const last = buys[buys.length - 1] ?? null, first = buys[0] ?? null;
    const yearAgo = addDays(todayStr(), -365);
    const recent = h.filter((e) => e.date >= yearAgo);
    const sups: Record<string, SupplierPrice> = {};
    for (const e of h) {
      const s = (sups[e.supplierId] ??= { supplierId: e.supplierId, name: e.supplier, n: 0, wins: 0, sumTRY: 0, last: e, avgTRY: 0 });
      s.n++; s.sumTRY += e.unitTRY; if (e.won) s.wins++; s.last = e;
    }
    return {
      h, buys, last, first, count: buys.length, quotes: h.length,
      avgTRY: recent.length ? sum(recent.map((e) => e.unitTRY)) / recent.length : null,
      minTRY: h.length ? Math.min(...h.map((e) => e.unitTRY)) : null,
      change: first && last && first !== last && first.unitTRY ? ((last.unitTRY - first.unitTRY) / first.unitTRY) * 100 : null,
      qty: sum(buys.map((e) => e.qty)),
      suppliers: Object.values(sups).map((s) => ({ ...s, avgTRY: s.sumTRY / s.n })).sort((a, b) => a.avgTRY - b.avgTRY),
    };
  });
}
/** Kalemin önceki alımları, eskiden yeniye. Aynı talepten ayrılan parça önceki alım değildir: aynı pazarlığın öteki yarısıdır. */
export function oncekiAlislar(r: PurchaseRequest, it: RequestItem): PriceEntry[] {
  const mid = matOf(it);
  if (!mid) return [];
  const aile = new Set([r.id, ...digerParcalar(r).map((p) => p.id)]);
  return matStats(mid).buys.filter((e) => !aile.has(e.reqId));
}
/** Firmanın başka taleplerdeki en yeni teklifi; koşulları yeni teklife örnek olur. Bölünen talebin parçaları aynı teklifin kopyasını taşır, sayılmaz. */
export function sonTeklif(r: PurchaseRequest, firmaId: string): Quote | null {
  const aile = new Set([r.id, ...digerParcalar(r).map((p) => p.id)]);
  const adaylar = Object.values(S.requests).filter((x) => !aile.has(x.id)).flatMap((x) => (x.quotes ?? []).filter((q) => q.supplierId === firmaId && q.date).map((q) => ({ q, c: x.createdAt || 0 })));
  return adaylar.sort((a, b) => (a.q.date === b.q.date ? b.c - a.c : a.q.date < b.q.date ? 1 : -1))[0]?.q ?? null;
}
/** Son alış bu kalemin fiyatıyla kıyaslanamıyorsa nedeni: başka birimden alınmış ya da kuru bilinmiyor. */
export const kiyaslanamaz = (it: Pick<RequestItem, "unit">, e: Pick<PriceEntry, "birim" | "kurlu">): string | null =>
  birimUyusmaz(it.unit, e.birim) ? `${e.birim} birimiyle alınmış` : e.kurlu ? null : "o günün kuru bilinmiyor";
/** Teklif kaleminin son alışa göre sapması */
export function vsLast(r: PurchaseRequest, it: RequestItem, unitTRY: number): { last: PriceEntry; pct: number } | null {
  const last = oncekiAlislar(r, it).at(-1);
  if (!last || !last.unitTRY || kiyaslanamaz(it, last) !== null) return null;
  return { last, pct: ((unitTRY - last.unitTRY) / last.unitTRY) * 100 };
}
/** SAT-61: fiyat artışı ayardaki uyarı yüzdesine eşit ya da üstündeyse uyarı ("pazarlık payı"); sapma yoksa uyarı yok */
export function fiyatUyarisi(pct: number | null | undefined, esikYuzde: number): boolean {
  return isNum(pct) && pct >= esikYuzde;
}

/* ---------------- tedarikçi karnesi ---------------- */
export interface SupplierStat {
  quotes: number; asked: number; answered: number; respDays: number[]; wins: number; evaluated: number;
  deliveries: number; onTime: number; qualityN: number; qualityOk: number; lateDays: number[]; gapPct: number[]; leads: number[];
  spendTRY: number; lastQuote: string | null;
  responseRate: number | null; avgResp: number | null; onTimeRate: number | null; qualityRate: number | null;
  avgGap: number | null; avgLead: number | null; winRate: number | null;
}
const emptyStat = (): SupplierStat => ({ quotes: 0, asked: 0, answered: 0, respDays: [], wins: 0, evaluated: 0, deliveries: 0, onTime: 0, qualityN: 0, qualityOk: 0, lateDays: [], gapPct: [], leads: [], spendTRY: 0, lastQuote: null, responseRate: null, avgResp: null, onTimeRate: null, qualityRate: null, avgGap: null, avgLead: null, winRate: null });
export const EMPTY_STATS: SupplierStat = emptyStat();

export function supplierStats(): Record<string, SupplierStat> {
  return memo("supStats", () => {
    const st: Record<string, SupplierStat> = {}, set = settings();
    const g = (id: string) => (st[id] ??= emptyStat());
    for (const r of Object.values(S.requests)) {
      const nItems = (r.items ?? []).length;
      const full = (r.quotes ?? []).filter((q) => q.compliant !== false && q.source !== "siparis").map((q) => ({ q, c: quoteCalc(r, q, set) })).filter((x) => nItems && x.c.covered === nItems);
      const bestPV = full.length ? Math.min(...full.map((x) => x.c.pvTRY)) : null;
      // 4450: eklenip sorulmamış firma karnede sorulmuş sayılmaz.
      for (const x of (r.rfqs ?? []).filter((y) => y.sentAt)) {
        const s = g(x.supplierId); s.asked++;
        const q = (r.quotes ?? []).find((q) => q.supplierId === x.supplierId && q.source !== "siparis");
        if (q) { s.answered++; if (x.sentAt && q.date) s.respDays.push(Math.max(0, dayDiff(x.sentAt, q.date))); }
      }
      for (const q of r.quotes ?? []) {
        if (!q.supplierId || q.source === "siparis") continue;
        const s = g(q.supplierId); s.quotes++;
        if (!s.lastQuote || (q.date || "") > s.lastQuote) s.lastQuote = q.date;
        const ld = teklifTermini(q); if (ld !== null) s.leads.push(ld);
        const me = full.find((x) => x.q.id === q.id);
        if (me && full.length >= 2 && bestPV !== null) { s.evaluated++; s.gapPct.push(bestPV ? ((me.c.pvTRY - bestPV) / bestPV) * 100 : 0); }
      }
      const a = r.award;
      if (!a || r.status === "cancelled" || !isCommitted(r)) continue;
      const winners = new Set<string>();
      if (a.mode === "split") for (const qid of Object.values(a.splits ?? {})) { const q = (r.quotes ?? []).find((x) => x.id === qid); if (q) winners.add(q.supplierId); }
      else { const q = (r.quotes ?? []).find((x) => x.id === a.quoteId); if (q) winners.add(q.supplierId); }
      winners.forEach((id) => g(id).wins++);
      // her sipariş ayrı ölçülür (kalem bazlı kararda her tedarikçinin kendi teslimi)
      if (COMMITTED.includes(r.status)) for (const o of awardOrders(r)) {
        if (!o.deliveredDate) continue;
        const s = g(o.supplierId), due = orderDue(o);
        if (due) { s.deliveries++; const late = dayDiff(due, o.deliveredDate); if (late <= 0) s.onTime++; else s.lateDays.push(late); }
        if (o.quality) { s.qualityN++; if (o.quality === "ok") s.qualityOk++; }
      }
    }
    for (const l of spendLines()) if (l.supplierId) g(l.supplierId).spendTRY += l.amount;
    for (const s of Object.values(st)) {
      s.responseRate = s.asked ? (s.answered / s.asked) * 100 : null;
      s.avgResp = s.respDays.length ? sum(s.respDays) / s.respDays.length : null;
      s.onTimeRate = s.deliveries ? (s.onTime / s.deliveries) * 100 : null;
      s.qualityRate = s.qualityN ? (s.qualityOk / s.qualityN) * 100 : null;
      s.avgGap = s.gapPct.length ? sum(s.gapPct) / s.gapPct.length : null;
      s.avgLead = s.leads.length ? sum(s.leads) / s.leads.length : null;
      s.winRate = s.quotes ? (s.wins / s.quotes) * 100 : null;
    }
    return st;
  });
}
/** 1-5 arası tam puan; boş ya da aralık dışıysa null (sıfır ya da orta değer uydurulmaz). */
export function puanDegeri(v: unknown): number | null {
  const n = parseNum(v);
  return n !== null && Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}
/** Elle verilen tedarikçi puanı; verilmemişse null (2157-1 a). */
export const supRating = (s: Pick<Supplier, "rating"> | undefined): number | null => puanDegeri(s?.rating);
/** Tedarikçi performans puanı (0-100): puanınız, zamanında teslim ve kalite; hiçbiri bilinmiyorsa null. */
export function perfScore(supId: string): number | null {
  const r = supRating(S.suppliers[supId]);
  const st = supplierStats()[supId] ?? EMPTY_STATS;
  const parts: [number, number][] = [];
  if (r !== null) parts.push([(r / 5) * 100, 1]);
  if (st.onTimeRate !== null) parts.push([st.onTimeRate, 1.5]);
  if (st.qualityRate !== null) parts.push([st.qualityRate, 1]);
  return parts.length ? sum(parts.map((p) => p[0] * p[1])) / sum(parts.map((p) => p[1])) : null;
}
/** Bilinmeyen puan sıralamada sona; ikisi de bilinmiyorsa eşit. */
export const perfDesc = (a: number | null, b: number | null): number => a === null ? (b === null ? 0 : 1) : b === null ? -1 : b - a;

/* ---------------- değerlendirme ---------------- */
export interface EvalRow {
  q: Quote; c: QuoteCalc; sup: Supplier | undefined;
  fill: number; scorePV: number; s: Record<CritKey, number | null>; parts: Record<CritKey, number>; score: number;
  late: number | null; suspended: boolean;
}
/** goods, extras ve total vade düşülmüş (bugünkü) tutardır, seçenekleri kıyaslar; odenecek vade düşülmeden ödenecek TL'dir, KDV hariç; baskasina onun siparişte olmayan, başkasına ödenen kısmıdır. */
export interface PlanGroup { x: EvalRow; items: RequestItem[]; goods: number; extras: number; odenecek: number; baskasina: number; late: number | null }
export interface Plan { ok: boolean; assign: Record<string, string>; goods: number; extras: number; total: number; odenecek: number; baskasina: number; groups: PlanGroup[] }
export interface Split { plan: Plan; total: number; used: string[]; best: EvalRow | null; bestTotal: number | null; saving: number | null; suggested: boolean }
export interface Evaluation { all: EvalRow[]; elig: EvalRow[]; ranking: EvalRow[]; bestUnit: Record<string, { u: number; qid: string }>; w: Weights; split: Split | null; set: Settings }

const zero = (): Record<CritKey, number> => ({ cost: 0, lead: 0, supplier: 0, warranty: 0 });

/* ---------------- kalem bazlı dağılım ----------------
   Kalem maliyeti: birim fiyat × miktar; TL'ye çevrilmiş, iskonto ve vade sonrası.
   Kullanılan her teklifin nakliye ve diğer masrafları sipariş başına TAM eklenir. */
/** Kalemin birim fiyatını ya da tutarını TL'ye ve kendi vadesiyle bugünkü değere çeviren çarpan. */
export const kalemCarpani = (c: Pick<QuoteCalc, "lines" | "unitFactorTRY">, kalemId: string): number => c.unitFactorTRY * (c.lines[kalemId]?.vade ?? 1);
export function itemCost(x: EvalRow, it: RequestItem): number | null { const l = x.c.lines[it.id]; return l ? l.unit * kalemCarpani(x.c, it.id) : null; }
/** Kalemin tutarı: en az miktar alınacaksa birim × miktar değil, alınan miktarın tutarı. */
export function itemLineCost(x: EvalRow, it: RequestItem): number | null { const l = x.c.lines[it.id]; return l ? l.line * kalemCarpani(x.c, it.id) : null; }
/** Kalemin vade düşülmeden ödenecek tutarı: TL, iskontolu, KDV hariç. Onay sınırı bu tutara bakar. */
export function odenecekTutar(x: EvalRow, it: RequestItem): number | null { const l = x.c.lines[it.id]; return l ? l.line * x.c.unitTRY : null; }
/** Vadeli alımda ikincil tutar: ödenecek paranın faizle bugüne indirilmiş karşılığı. Fark yoksa null. */
export const vadeDusulmus = (odenecek: number, bugunku: number, yaz: (tl: number) => string = (tl) => money(tl, "TRY", 0)): string | null => (Math.abs(odenecek - bugunku) < 0.5 ? null : `peşin değeri ${yaz(bugunku)}`);
/** Ödenecek tutarın yanındaki açıklama: siparişte olmayan kısım ve vadeli alımın peşin değeri. */
export const odenecekNotlari = (p: Pick<Plan, "odenecek" | "total" | "baskasina">, yaz: (tl: number) => string = (tl) => money(tl, "TRY", 0)): string[] =>
  [p.baskasina >= 0.5 ? `başkasına ödenen ${yaz(p.baskasina)} dahil` : null, vadeDusulmus(p.odenecek, p.total, yaz)].filter((x) => x !== null);
const extrasPV = (x: EvalRow): number => (x.c.ship + x.c.other) * x.c.rate * x.c.factor;

export function planCost(req: PurchaseRequest, rows: EvalRow[], assign: Record<string, string>): Plan {
  const by: Record<string, PlanGroup> = {};
  let goods = 0, ok = true;
  for (const it of req.items ?? []) {
    const qid = assign[it.id];
    const x = rows.find((y) => y.q.id === qid);
    const amt = x ? itemLineCost(x, it) : null;
    if (!x || amt === null || !qid) { ok = false; continue; }
    goods += amt;
    const g = (by[qid] ??= { x, items: [], goods: 0, extras: 0, odenecek: 0, baskasina: 0, late: null });
    g.items.push(it); g.goods += amt; g.odenecek += odenecekTutar(x, it) ?? 0;
  }
  const groups = Object.values(by);
  for (const g of groups) { g.extras = extrasPV(g.x); g.odenecek += (g.x.c.ship + g.x.c.other) * g.x.c.rate; g.baskasina = g.x.c.third * g.x.c.rate; g.late = g.x.late ?? lateBy(req, g.x.q); }
  const extras = sum(groups.map((g) => g.extras));
  return { ok, assign, goods, extras, total: goods + extras, odenecek: sum(groups.map((g) => g.odenecek)), baskasina: sum(groups.map((g) => g.baskasina)), groups };
}

/**
 * Tedarikçi alt kümelerini dener; her kümede kalemi kümedeki en ucuz teklife atar ve masraflarla toplamı en düşük olanı seçer.
 * Nakliye yüzünden "her kalemde en ucuz" yaklaşımı yanıltabildiği için tam arama yapılır (12 teklife kadar).
 */
export function optimalSplit(req: PurchaseRequest, rows: EvalRow[]): Plan | null {
  const items = req.items ?? [];
  let pool = rows.slice();
  if (pool.length > 12) pool = pool.sort((a, b) => b.c.covered - a.c.covered || a.c.pvTRY - b.c.pvTRY).slice(0, 12);
  let best: Plan | null = null;
  for (let mask = 1; mask < 1 << pool.length; mask++) {
    const sub = pool.filter((_, i) => mask & (1 << i));
    const assign: Record<string, string> = {};
    let ok = true;
    for (const it of items) {
      let bx: EvalRow | null = null, bu = Infinity;
      for (const x of sub) { const u = itemLineCost(x, it); if (u !== null && u < bu) { bu = u; bx = x; } }
      if (!bx) { ok = false; break; }
      assign[it.id] = bx.q.id;
    }
    if (!ok) continue;
    const p = planCost(req, rows, assign);
    if (!best || p.total < best.total - 1e-9) best = p;
  }
  return best;
}

/* ---------------- siparişler ---------------- */
export interface OrderInfo {
  qid: string; q: Quote; supplierId: string; items: RequestItem[];
  orderNo: string; poNo: string; orderDate: string; expectedDate: string; deliveredDate: string; kapanis?: SiparisKapanisi | null; quality: Quality | ""; gkkBekleyen: number; excess: ExcessLine[];
  logo: SiparisLogo | null;
  siparisId: number | null; grup: SiparisGrubuOzeti | null;
  /** 4509: teslim sonrası değerlendirme; eski veride ya da onaylanmış kararda yok. */
  degerlendirme: SiparisDegerlendirmesi | null;
  /** 4921: onaylı olmayan tedarikçiye verildiyse o günkü durum, gerekçe, yazan ve zaman. */
  onaysizTedarikci: OnaysizTedarikci | null;
}
/** Malı hâlâ beklenen sipariş: tamamı gelmemiş ve kalanı kapatılmamış. Açık, geciken ve yaklaşan sayılarının tek ölçüsü. */
export const siparisAcikMi = (o: Pick<OrderInfo, "deliveredDate" | "kapanis">): boolean => !o.deliveredDate && (o.kapanis ?? null) === null;
/** Kapatılan siparişte rozet ve yanındaki gelen miktar. */
export interface KapanisBilgisi { tur: SiparisKapanisi; gelen: string | null }
export function kapanisBilgisi(r: PurchaseRequest, o: Pick<OrderInfo, "qid" | "kapanis">): KapanisBilgisi | null {
  if (!o.kapanis) return null;
  return { tur: o.kapanis, gelen: kapanisGelenMetni(o.kapanis, orderLines(r, o.qid).map((l) => ({ miktar: l.qty ?? 0, gelen: l.received ?? null, birim: l.unit ?? "" }))) };
}
/** Kapatılan siparişin tek kalemi: tamamı gelen kalem kapanmış sayılmaz. */
export const kalemKapanisi = (o: Pick<OrderInfo, "kapanis">, l: OrderLine | undefined): SiparisKapanisi | null => (l === undefined ? o.kapanis ?? null
  : siparisKapanisi({ kapatildi: !!o.kapanis, tamGeldi: !eksikMi(l), teslimVar: (l.received ?? 0) > 0 || (l.iade ?? 0) > 0 }));
/** Görünen sipariş numarası: TMI numarası, varsa yanında Logo / tedarikçi numarası (kart #544). */
export function siparisEtiketi(o: { orderNo?: string; poNo?: string }): string {
  return [o.orderNo, o.poNo].filter(Boolean).join(" / ");
}
/** Karara bağlı siparişler: tek tedarikçide bir, kalem bazlı kararda her tedarikçiye bir sipariş */
export function awardOrders(r: PurchaseRequest): OrderInfo[] {
  const a = r.award;
  if (!a) return [];
  if (a.mode === "split") {
    const by: Record<string, RequestItem[]> = {};
    for (const it of r.items ?? []) { const qid = a.splits?.[it.id]; if (qid) (by[qid] ??= []).push(it); }
    return Object.entries(by).flatMap(([qid, items]) => {
      const q = (r.quotes ?? []).find((x) => x.id === qid);
      const o = a.orders?.[qid] ?? {};
      return q ? [{ qid, q, supplierId: q.supplierId, items, orderNo: o.orderNo ?? "", poNo: o.poNo ?? "", orderDate: o.orderDate ?? "", expectedDate: o.expectedDate ?? "", deliveredDate: o.deliveredDate ?? "", kapanis: o.kapanis ?? null, quality: o.quality ?? "", gkkBekleyen: o.gkkBekleyen ?? 0, excess: o.excess ?? [], logo: o.logo ?? null, siparisId: o.siparisId ?? null, grup: o.grup ?? null, degerlendirme: o.degerlendirme ?? null, onaysizTedarikci: o.onaysizTedarikci ?? null }] : [];
    });
  }
  const q = (r.quotes ?? []).find((x) => x.id === a.quoteId);
  if (!q) return [];
  return [{ qid: q.id, q, supplierId: q.supplierId, items: (r.items ?? []).filter((it) => isNum(q.prices?.[it.id])), orderNo: a.orderNo ?? "", poNo: a.poNo ?? "", orderDate: a.orderDate ?? "", expectedDate: a.expectedDate ?? "", deliveredDate: a.deliveredDate ?? "", kapanis: a.kapanis ?? null, quality: a.quality ?? "", gkkBekleyen: a.gkkBekleyen ?? 0, excess: a.excess ?? [], logo: a.logo ?? null, siparisId: a.siparisId ?? null, grup: a.grup ?? null, degerlendirme: a.degerlendirme ?? null, onaysizTedarikci: a.onaysizTedarikci ?? null }];
}
/** Siparişe yazılan miktar ve birim fiyat (2975): sipariş satırı varsa onun miktarı ve o miktarın kademesi (sunucudaki sipariş tutarı gibi);
 *  yoksa alınacak miktar (en az miktar dahil) ve onun kademesi. Fiyatı ya da miktarı yoksa null. */
export function siparisKalemFiyati(r: PurchaseRequest, o: Pick<OrderInfo, "qid" | "q">, it: RequestItem): { miktar: number | null; fiyat: number | null } {
  const satirMiktari = (r.award?.lines ?? []).find((l) => l.itemId === it.id && l.quoteId === o.qid)?.qty;
  if (satirMiktari !== undefined) return { miktar: satirMiktari, fiyat: basamakFiyati({ ...o.q, minQty: {} }, it.id, satirMiktari)?.unit ?? null };
  const istenen = parseNum(it.qty);
  const b = basamakFiyati(o.q, it.id, istenen ?? 0);
  return { miktar: istenen === null ? null : b?.alinan ?? istenen, fiyat: b?.unit ?? null };
}
/** Sipariş satırının tutarı: teklif iskontosu düşülmüş, satırda kuruşa yuvarlanmış (Sipariş Emri ve ödeme planı ile aynı); fiyatı ya da miktarı yoksa null. */
export function siparisKalemTutari(r: PurchaseRequest, o: Pick<OrderInfo, "qid" | "q">, it: RequestItem): number | null {
  const k = siparisKalemFiyati(r, o, it);
  return k.fiyat === null || k.miktar === null ? null : siparisSatirTutari(k.fiyat * (1 - clamp((parseNum(o.q.discountPct) || 0) / 100, 0, 1)), k.miktar);
}
export function orderDue(o: { q: Quote; expectedDate: string; orderDate: string; items?: readonly RequestItem[] }): string {
  const ld = teklifTermini(o.q, o.items?.map((it) => it.id));
  return o.expectedDate || (o.orderDate && ld !== null ? addDays(o.orderDate, ld) : "");
}
/**
 * Teklifte termin gün olarak saklanır (siparişten teslime takvim günü). Tarih yalnız girişte kolaylıktır:
 * teklif tarihinden sayılır, tedarikçinin teklifine yazdığı tarih yeniden açılınca kaymaz. Tarih tabandan önceyse
 * gün eksi çıkar; eksi değer kayıtta reddedilir (TMI A5).
 */
export const terminTarihi = (baz: string, gun: number | null): string => (gun === null || !baz ? "" : addDays(baz, gun));
export const terminGunu = (baz: string, tarih: string): number | null => (!baz || !tarih ? null : dayDiff(baz, tarih));
/** Karar aşamasında termin: gün ve siparişin verileceği günden sayılan teslim tarihi ("12 gün · 07.12.2026"); gün yoksa null. */
export function terminMetni(q: Pick<Quote, "leadDays"> & Kosullu, siparisGunu: string = todayStr()): string | null {
  const l = teklifTermini(q);
  if (!isNum(l)) return null;
  const t = terminTarihi(siparisGunu, l);
  return t ? `${l} gün · ${fmtDate(t)}` : `${l} gün`;
}
export const terminTabani = (teklifTarihi: string | undefined): string => teklifTarihi || todayStr();

/**
 * Termin puanı:
 * - İhtiyaç tarihi varsa zamanında yetişen her teklif 100; her gecikme günü 100/15 puan düşürür.
 * - İhtiyaç tarihi yoksa en kısa termine göre her fazla gün 100/30 puan düşürür.
 * - Termin bilinmiyorsa ölçüt yok (null); ağırlığı bilinen ölçütlere dağılır.
 */
export const LATE_ZERO_DAYS = 15, SPREAD_ZERO_DAYS = 30, WARRANTY_CAP = 12;
// Termin girilmemişse ölçüt bilinmez (null); ağırlığı bilinen ölçütlere dağılır (sunucudaki terminPuani ile aynı).
export function leadScore(req: PurchaseRequest, q: Quote, minLead: number): number | null {
  const ld = teklifTermini(q);
  if (ld === null) return null;
  if (req.needDate) return clamp(100 - ((lateBy(req, q) ?? 0) * 100) / LATE_ZERO_DAYS, 0, 100);
  return clamp(100 - ((ld - minLead) * 100) / SPREAD_ZERO_DAYS, 0, 100);
}

export function lateBy(req: PurchaseRequest, q: Quote): number | null {
  const ld = teklifTermini(q);
  if (!req.needDate || ld === null) return null;
  const base = req.award?.orderDate || todayStr();
  const d = dayDiff(req.needDate, addDays(base, ld));
  return d > 0 ? d : null;
}

// Sunucudaki esitVadeOrtami ile aynı: bir vadeli teklifin para biriminde faiz yoksa hiçbir teklif indirgenmez; yoksa vade yalnız
// faizi bilinen tekliflere avantaj olur. Her vadeli teklif faizYok taşır, uyarı bütün para birimlerini sayar.
export function esitVadeAyari(req: PurchaseRequest, set: Settings): Settings {
  if (!(req.quotes ?? []).some((q) => quoteCalc(req, q, set).faizYok)) return set;
  const currencies = Object.fromEntries(Object.entries(set.currencies).map(([k, v]) => [k, { ...v, monthly: null }])) as Settings["currencies"];
  return { ...set, currencies };
}
/** Onaydaki kilitli kararda vade faizi de onaya gönderimde sabitlenendir (sunucunun kararKurlari'yla aynı); sabit faizi boş
 *  para birimi "faiz girilmedi" sayılır. Kilit yoksa ayar olduğu gibi döner. */
export function kararFaizAyari(req: PurchaseRequest, set: Settings): Settings {
  const sabit = kurKilitli(req) ? req.award?.sabitFaiz : undefined;
  if (!sabit || Object.keys(sabit).length === 0) return set;
  const currencies = Object.fromEntries(Object.entries(set.currencies).map(([k, v]) => [k, k in sabit ? { ...v, monthly: sabit[k] ?? null } : v])) as Settings["currencies"];
  return { ...set, currencies };
}
/** Vade hesaba katılmadıysa nedeni olan para birimleri: yalnız faizi gerçekten girilmemiş olanlar (eşitlemeyle indirgenmeyenler değil). */
export function faiziEksikler(req: PurchaseRequest): Currency[] {
  const set = kararFaizAyari(req, settings());
  return [...new Set((req.quotes ?? []).filter((q) => quoteCalc(req, q, set).faizYok).map((q) => q.currency))];
}
export function evaluate(req: PurchaseRequest, wOverride?: Weights | null): Evaluation {
  const run = (): Evaluation => {
    const set = esitVadeAyari(req, kararFaizAyari(req, settings())), items = req.items ?? [];
    const all: EvalRow[] = (req.quotes ?? []).map((q) => ({ q, c: quoteCalc(req, q, set), sup: S.suppliers[q.supplierId], fill: 0, scorePV: 0, s: zero(), parts: zero(), score: 0, late: null, suspended: false }));
    // 3574-1 R2: siparişte eklenen firma (teklifsiz) karşılaştırmaya girmez; all içinde kalır, karar tutarı ondan hesaplanır.
    const elig = all.filter((x) => x.q.compliant !== false && x.c.covered > 0 && x.q.source !== "siparis");
    const maxUnit: Record<string, number> = {}, bestUnit: Evaluation["bestUnit"] = {};
    for (const it of items) for (const x of elig) {
      const l = x.c.lines[it.id];
      if (!l) continue;
      const u = l.unit * kalemCarpani(x.c, it.id);
      if (maxUnit[it.id] === undefined || u > maxUnit[it.id]!) maxUnit[it.id] = u;
      if (!bestUnit[it.id] || u < bestUnit[it.id]!.u) bestUnit[it.id] = { u, qid: x.q.id };
    }
    for (const x of elig) {
      let fill = 0;
      for (const it of items) if (!x.c.lines[it.id] && maxUnit[it.id] !== undefined) fill += maxUnit[it.id]! * (parseNum(it.qty) || 0);
      x.fill = fill; x.scorePV = x.c.pvTRY + fill;
    }
    const w = wOverride ?? req.weights ?? set.weights;
    const minPV = elig.length ? Math.min(...elig.map((x) => x.scorePV)) : 0;
    const leads = elig.map((x) => teklifTermini(x.q)).filter((v): v is number => v !== null);
    const minLead = leads.length ? Math.min(...leads) : 0;
    const maxW = Math.max(0, ...elig.map((x) => parseNum(x.q.warrantyMonths) || 0));
    for (const x of elig) {
      x.s = {
        cost: x.scorePV > 0 ? (minPV / x.scorePV) * 100 : 100,
        lead: leadScore(req, x.q, minLead),
        supplier: perfScore(x.q.supplierId),
        // garanti 12 aya kadar orantılı; üstü ek puan getirmez
        warranty: maxW > 0 ? (Math.min(parseNum(x.q.warrantyMonths) || 0, WARRANTY_CAP) / Math.min(maxW, WARRANTY_CAP)) * 100 : 100,
      };
      x.score = 0;
      // bilinmeyen ölçüt (puanı olmayan tedarikçi) hesaba katılmaz; ağırlığı bu teklifte bilinen ölçütlere dağılır
      const twx = sum(CRIT.map((cr) => (x.s[cr.k] === null ? 0 : +w[cr.k] || 0))) || 1;
      for (const cr of CRIT) { const v = x.s[cr.k]; const p = v === null ? 0 : (v * (+w[cr.k] || 0)) / twx; x.parts[cr.k] = p; x.score += p; }
      x.late = lateBy(req, x.q);
      x.suspended = x.sup?.status === "suspended";
    }
    // tüm kalemlere teklif verenler önce: eksik kalemli teklif tek başına seçilemez
    const nIt = items.length;
    const ranking = [...elig].sort((a, b) => Number(b.c.covered === nIt) - Number(a.c.covered === nIt) || b.score - a.score);
    // kalem bazlı bölme: nakliye ve masraflar dahil en uygun dağılım, en uygun tek tedarikçiyle kıyaslanır
    let split: Split | null = null;
    if (elig.length >= 2 && items.length >= 2) {
      const opt = optimalSplit(req, elig);
      if (opt) {
        const full = elig.filter((x) => x.c.covered === items.length);
        const best = full.length ? full.reduce((a, b) => (a.c.pvTRY <= b.c.pvTRY ? a : b)) : null;
        const saving = best ? best.c.pvTRY - opt.total : null;
        split = { plan: opt, total: opt.total, used: opt.groups.map((g) => g.x.q.id), best, bestTotal: best ? best.c.pvTRY : null, saving, suggested: opt.groups.length >= 2 && (!best || (saving ?? 0) > 0.5) };
      }
    }
    return { all, elig, ranking, bestUnit, w, split, set };
  };
  // Kalem listesi anahtarda: onay formu önizlemesi aynı talebi yalnız karara giren kalemlerle değerlendirir (3590).
  return wOverride ? run() : memo(`ev:${req.id}:${req.updatedAt ?? 0}:${(req.items ?? []).map((it) => `${it.id}=${it.qty}`).join(",")}`, run);
}

export interface AwardTotals { totalTRY: number; pvTRY: number; ev: Evaluation; x?: EvalRow; suppliers: string[]; plan?: Plan }
export function awardTotals(r: PurchaseRequest): AwardTotals | null {
  const a = r.award;
  if (!a) return null;
  const ev = evaluate(r);
  if (a.mode === "split" && a.splits) {
    const plan = planCost(r, ev.all, a.splits);
    return { totalTRY: plan.odenecek, pvTRY: plan.total, ev, suppliers: [...new Set(plan.groups.map((g) => g.x.q.supplierId))], plan };
  }
  const x = ev.all.find((x) => x.q.id === a.quoteId);
  return x ? { totalTRY: x.c.totalTRY, pvTRY: x.c.pvTRY, ev, x, suppliers: [x.q.supplierId] } : null;
}
/** Pazarlıkla inen tutar (TL): seçilen teklifin ilk toplamı eksi son toplamı. Öteki tekliflere göre kazanç yalnız Analiz'dedir
 *  (sunucu, kaçınılan maliyet): aynı alımın iki yerde iki ayrı hesabı olmaz (2477-1 a). İlk toplam yazılmamışsa null. */
export function pazarlikIndirimi(r: PurchaseRequest): number | null {
  const t = awardTotals(r);
  return t?.x && isNum(t.x.q.firstTotal) ? Math.max(0, (t.x.q.firstTotal - t.x.c.total) * t.x.c.rate) : null;
}
/** Hiçbir alımda ilk toplam yazılmamışsa null; sıfır uydurulmaz. */
export function pazarlikToplami(reqs: readonly PurchaseRequest[]): number | null {
  const l = reqs.map(pazarlikIndirimi).filter((x): x is number => x !== null);
  return l.length ? sum(l) : null;
}
export function requiredApprover(amountTRY: number): ApprovalLimit | null {
  const lim = [...(settings().approvalLimits ?? [])].sort((a, b) => (a.max ?? Infinity) - (b.max ?? Infinity));
  return lim.find((l) => l.max === null || l.max === undefined || amountTRY <= l.max) ?? lim[lim.length - 1] ?? null;
}
/** budget null: bütçe yok. Eski tutarda sıfır "tanımsız"dır; onaylı yıl bütçesinde sıfır girilmiş bir bütçedir. */
export function budgetUse(dept: string, year: string | number): { budget: number | null; used: number } {
  const d = (settings().departments ?? []).find((x) => norm(x.name) === norm(dept));
  const used = sum(spendLines().filter((l) => norm(l.department) === norm(dept) && String(l.date).startsWith(String(year))).map((l) => l.amount));
  const tutar = d === undefined ? null : d.gecerli === undefined ? parseNum(d.budget) : d.gecerli;
  return { budget: settings().butceDurumu?.kaynak === "yil" ? tutar : tutar || null, used };
}

/**
 * Onay durumu, tek kaynaktan:
 *  - "approved": son onay kaydı onay ve talep onay/sipariş aşamasında
 *  - "rejected": son kayıt ret ve talep değerlendirmeye dönmüş
 *  - "pending":  karar onaya gönderilmiş (ret sonrası yeniden gönderilmiş olabilir)
 */
export function approvalState(r: PurchaseRequest): { state: "none" | "pending" | "approved" | "rejected"; last: Approval | null; resubmitted: boolean } {
  const a = r.award;
  if (!a) return { state: "none", last: null, resubmitted: false };
  const last = (a.approvals ?? []).slice(-1)[0] ?? null;
  // 4658: düzenlenip yeniden onaya gönderilen kararda kur kilidinden önceki onay sayılmaz (sunucu kararGecerliOnayliMi ile aynı).
  const kilittenOnce = r.status === "approval" && !!a.kurKilidi && !!last && last.at < Date.parse(a.kurKilidi);
  if (last?.decision === "approved" && ["approval", "ordered", "received"].includes(r.status) && !kilittenOnce) return { state: "approved", last, resubmitted: false };
  if (last?.decision === "rejected" && r.status === "eval") return { state: "rejected", last, resubmitted: false };
  return { state: "pending", last, resubmitted: last?.decision === "rejected" };
}

/** Talebin görünen durumu: onaylanıp sipariş bekleyen talep kayıtta hâlâ "onay"dadır; başlık bunu ayırır. */
// 4416 a: etiket sunucunun hesapladığı statüdür (kalemlerin sipariş ve teslim hâli dahil); gelmezse merkezin durumu.
export function durumEtiketi(r: PurchaseRequest): string {
  if (r.status === "approval" && approvalState(r).state === "approved") return TALEP_STATU_ADLARI.teklif_onaylandi;
  if (onayiKalkti(r)) return TALEP_STATU_ADLARI.onayi_kaldirildi;
  if (r.status === "reqApproval" && sonTalepOnayi(r)?.tur === "ret") return "Reddedildi, sahibinde";
  return r.statu ? TALEP_STATU_ADLARI[r.statu] : stLabel(r.status);
}
/** Merkezin durum adı; kalanı kapatılan talep "Teslim alındı" yazmaz. */
export const durumAdi = (r: Pick<PurchaseRequest, "status" | "statu">): string => (r.statu && statuKapanisi(r.statu) !== null ? TALEP_STATU_ADLARI[r.statu] : stLabel(r.status));

/* ---------------- Siparişler sayfası (2430) ---------------- */
export interface SiparisSatiri {
  /** 4418 D6: onaylanmış, siparişi verilmemiş karar (sipariş no boş); teslim, gecikme ve bu hafta sayılarına girmez. */
  onaylandi: boolean;
  anahtar: string; talepId: string; talepNo: string; /** 4414: talebin RFQ numarası; eski talepte null. */ rfqNo: string | null; talepAdi: string; /** 3710: talebin açıldığı gün (YYYY-MM-DD); kayıt zamanı yoksa boş. */ talepTarihi: string; /** 3571: talebin çizim sayısı. */ cizimSayisi: number; orderNo: string; poNo: string; tedarikci: string; supplierId: string;
  /** TL, KDV hariç, iskonto ve tedarikçiye ödenen masraf dahil (Sipariş Emri ve iş kutusu "Açık sipariş" tutarıyla aynı hesap); hesaplanamazsa null. */
  tutar: number | null;
  siparisTarihi: string; termin: string; teslim: string; kalem: number; gelenKalem: number; kalemAdlari: string;
  /** Tek kalemli siparişte miktarla okunur. */
  tek: { /** Teslim kaydı olmadan kapanmış eski siparişte null: gelen bilinmiyor. */ gelen: number | null; miktar: number; birim: string } | null;
  /** 4827: siparişin fazla gelen kalemleri (kabul edilmişler dahil). */
  fazlalar: ExcessLine[];
  /** 4829: iade edilip yenisi beklenen kalemler. */
  iadeler: IadeBekleyen[];
  /** Termini geçmiş, teslimi bitmemiş siparişte geciken gün; değilse null. */
  gecikme: number | null; buHafta: boolean; logo: SiparisLogo | null;
  /** 5692: kalanı kapatılmış siparişte nasıl kapandığı ve gelen miktar; `teslim` boş kalır. */
  kapanis?: KapanisBilgisi | null;
  /** 4217-2: grup birleştirme kuralının ekran aynası için siparişin kendi alanları (sunucu karar verir). */
  siparisId: number | null; grup: SiparisGrubuOzeti | null; paraBirimi: string; projeId: number | null; teslimVar: boolean;
  /** 4615: siparişin projesi talebin projesidir (emirli talepte emrin projesi); projesizde null. */
  proje: { kod: string; ad: string } | null;
  /** 4708: talebin sebebi; sunucudan gelmediyse null (tahmin yazılmaz). */
  sebep: PurchaseRequest["sebep"] | null;
  /** 4708: fason adıma bağlı siparişin gidiş ve dönüş toplamı; öteki siparişte null. */
  fason: SiparisFasonOzeti | null;
  /** 4509: değerlendirme bekliyor mu, kaydı ve pencere önerisi; onaylanmış kararda null. */
  degerlendirme: SiparisDegerlendirmesi | null;
  /** 5047: siparişi açan ve son düzenleyen; onaylanmış kararda null. */
  iz: KayitIzi | null;
  /** Kararın ve sipariş değişikliklerinin yürürlükteki onayları, yeniden eskiye. */
  onaylar: readonly KayitOnayi[];
  onaysizTedarikci: OnaysizTedarikci | null;
  emirIptali: SiparisEmirIptali | null;
}
/** Verilmiş her sipariş bir satır. Geciken ve "bu hafta" tanımları iş kutusuyla aynıdır (2425): bitmemiş teslim, termin bugünden önce
 * ya da bugün ile bugün+6 arasında; beklenen teslim yoksa sipariş tarihi + teklif termini. */
/** 4418 D6: karar onaylanmış, sipariş henüz verilmemiş (talep kayıtta hâlâ onayda). */
const onayliKarar = (r: PurchaseRequest): boolean => r.status === "approval" && approvalState(r).state === "approved";
/** Onaylandı satırının tutarı: siparişi verilince tedarikçiye ödenecek, TL, KDV hariç (verilmiş siparişin satırıyla aynı kapsam: başkasına
 *  ödenen masraf girmez); hesaplanamazsa null. */
function kararPayiTL(r: PurchaseRequest, o: OrderInfo): number | null {
  const x = awardTotals(r)?.ev.all.find((y) => y.q.id === o.qid);
  if (!x) return null;
  return o.items.reduce((t, it) => t + (x.c.lines[it.id]?.line ?? 0) * x.c.unitTRY, 0) + (x.c.ship + x.c.other - x.c.third) * x.c.rate;
}
/** Yenisi beklenen iade: kalemin iade edilen miktarı, siparişte açık kalanı aşmaz. */
export interface IadeBekleyen { itemId: string; kalem: string; miktar: number; birim: string }
export function iadeBekleyenler(r: PurchaseRequest, o: Pick<OrderInfo, "qid" | "kapanis">): IadeBekleyen[] {
  if (o.kapanis) return [];
  return orderLines(r, o.qid).flatMap((l) => {
    const miktar = Math.min(l.iade ?? 0, (l.qty ?? 0) - (l.received ?? 0));
    return miktar > 0 ? [{ itemId: l.itemId, kalem: r.items.find((it) => it.id === l.itemId)?.name ?? "Kalem", miktar: Number(miktar.toFixed(4)), birim: l.unit ?? "" }] : [];
  });
}
/** Siparişin emri iptal edilen kalemleri. Verilmiş siparişte yalnız gelmemiş kalanı olan kalem sayılır; kalanı kapatılan, iptal edilen ve
 *  tamamı gelen siparişte yoktur. Onaylanmış, verilmemiş kararda bütün kalemleri sayılır. */
export interface SiparisEmirIptali {
  iptal: number; emirli: number; emirler: string[]; bekleyenler: BekleyenAlim[];
  /** Emri iptal edilmemiş, gelmemiş kalem de var: kalanı kapatmak onun malını da keser. */
  baskaBekleyen: boolean;
}
export function siparisEmirIptali(r: PurchaseRequest, o: OrderInfo): SiparisEmirIptali | null {
  const emri = new Map((r.iptalEmirler ?? []).map((x) => [x.kalemId, x.emirNo]));
  if (emri.size === 0 || !siparisAcikMi(o) || (o.logo?.iptalDurumu ?? null) !== null || (o.logo?.kapatmaDurumu ?? null) !== null) return null;
  const hatlar = orderLines(r, o.qid);
  const kalemler = hatlar.length > 0 ? hatlar.map((l) => l.itemId) : o.items.map((it) => it.id);
  const acik = hatlar.filter(eksikMi);
  const iptaller = (hatlar.length > 0 ? acik.map((l) => l.itemId) : kalemler).filter((id) => emri.has(id));
  if (iptaller.length === 0) return null;
  const termin = orderDue(o);
  return {
    iptal: iptaller.length, emirli: kalemler.filter((id) => emri.has(id) || (r.emirliKalemler ?? []).includes(id)).length,
    emirler: [...new Set(iptaller.map((id) => emri.get(id)!))],
    bekleyenler: acik.filter((l) => emri.has(l.itemId)).map((l) => ({
      no: o.orderNo || null, miktar: (l.qty ?? 0) - (l.received ?? 0), birim: l.unit ?? "", termin: iadeliBekleme(l.expectedDate || termin, l.iadeBekleme) || null,
    })),
    baskaBekleyen: acik.some((l) => !emri.has(l.itemId)),
  };
}
/** Malı artık beklenmeyen sipariş: tamamı gelmiş ya da kalanı kapatılmış. */
export const siparisBitti = (s: Pick<SiparisSatiri, "teslim" | "kapanis">): boolean => s.teslim !== "" || !!s.kapanis;
export function siparisListesi(bugun: string = todayStr()): SiparisSatiri[] {
  const satirlar = spendLines();
  return Object.values(S.requests).filter((r) => COMMITTED.includes(r.status) || onayliKarar(r)).flatMap((r) => awardOrders(r).map((o): SiparisSatiri => {
    const onaylandi = !COMMITTED.includes(r.status);
    const termin = onaylandi ? "" : orderDue(o);
    const kapanis = kapanisBilgisi(r, o);
    const teslim = kapanis === null ? o.deliveredDate : "";
    const acik = siparisAcikMi(o);
    const hatlar = (r.award?.lines ?? []).filter((l) => l.quoteId === o.qid);
    const geldi = (itemId: string) => teslim !== "" || hatlar.some((l) => l.itemId === itemId && l.qty !== undefined && (l.received ?? 0) >= l.qty);
    // Fiyat görmeyende teklif fiyatları gelmez; tek teklifli kararın kalemleri fiyattan değil sipariş satırlarından sayılır (sıfır uydurulmaz).
    const kalemler = o.items.length || !hatlar.length ? o.items : (r.items ?? []).filter((it) => hatlar.some((l) => l.itemId === it.id));
    const tekHat = kalemler.length === 1 ? hatlar.find((l) => l.itemId === kalemler[0]!.id) : undefined;
    const tutarlar = satirlar.filter((l) => l.reqId === r.id && l.quoteId === o.qid).map((l) => l.siparis);
    const beklenen = beklenenGun(termin, hatlar);
    const gecikme = acik && beklenen && beklenen < bugun ? dayDiff(beklenen, bugun) : null;
    return {
      onaylandi,
      anahtar: `${r.id}:${o.qid}`, talepId: r.id, talepNo: r.no, rfqNo: r.rfqNo ?? null, talepAdi: r.title, talepTarihi: tsDate(r.createdAt || undefined), cizimSayisi: r.cizimSayisi ?? 0, orderNo: o.orderNo, poNo: o.poNo, tedarikci: supName(o.q), supplierId: o.supplierId,
      tutar: onaylandi ? kararPayiTL(r, o) : tutarlar.length ? sum(tutarlar) : null, siparisTarihi: o.orderDate, termin, teslim, kalem: kalemler.length, gelenKalem: kalemler.filter((it) => geldi(it.id)).length,
      kalemAdlari: kalemler.map((it) => it.name).join(', '),
      tek: tekHat?.qty !== undefined ? { gelen: tekHat.received ?? (teslim ? null : 0), miktar: tekHat.qty, birim: tekHat.unit ?? "" } : null,
      fazlalar: o.excess, iadeler: iadeBekleyenler(r, o),
      gecikme, buHafta: acik && !!beklenen && beklenen >= bugun && dayDiff(bugun, beklenen) <= 6, logo: o.logo, kapanis,
      siparisId: o.siparisId, grup: o.grup, paraBirimi: o.q.currency, projeId: r.projeId ?? null, proje: r.proje ? { kod: r.proje.kod, ad: r.proje.ad } : null,
      sebep: r.sebep ?? null, fason: onaylandi ? null : S.siparisFasonlari?.get(`${r.id}:${o.qid}`) ?? null,
      teslimVar: teslim !== "" || hatlar.some((l) => (l.received ?? 0) !== 0 || (l.iade ?? 0) > 0),
      degerlendirme: onaylandi ? null : o.degerlendirme,
      iz: onaylandi ? null : S.siparisIzleri?.get(`${r.id}:${o.qid}`) ?? null,
      onaylar: r.siparisOnaylari?.find((x) => x.teklifId === o.qid)?.onaylar ?? [],
      onaysizTedarikci: onaylandi ? null : o.onaysizTedarikci,
      emirIptali: siparisEmirIptali(r, o),
    };
  }));
}
