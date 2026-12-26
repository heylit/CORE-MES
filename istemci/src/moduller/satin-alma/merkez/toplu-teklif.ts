import { kaydedilecekKur, kurIstenir, KUR_ILETISI, quoteCalc } from "./calc.ts";
import { DELIVERY } from "./constants.ts";
import type { Currency, PriceTier, PurchaseRequest, Quote, Settings } from "./tipler.ts";
import { addDays, clone, isNum, norm, todayStr, uid } from "./util.ts";
import { kayitsizMi, teklifFirmasi } from "./teklif-listesi.ts";

// 4442: bütün tedarikçilerin teklifleri tek seferde girilir (sütun = tedarikçi, satır = kalem fiyatı ve ticari şartlar).
// Talep sayfasındaki eski toplu tablo (ui.ts bulk*) ve teklif tablosunun giriş kipi aynı sütunu, aynı denetimi ve aynı kaydı kullanır.
export interface TopluSutun {
  qid: string | null; supplierId: string; newName: string; currency: Currency; fxRate: number | null; date: string; validUntil: string;
  discountPct: number; payDays: number; advancePct: number; leadDays: number | null; warrantyMonths: number | null; deliveryTerm: string;
  deliveryIncluded: boolean; shipping: number; otherCost: number; thirdPartyCost: number | null; compliant: boolean; note: string; prices: Record<string, number>;
  tiers?: Record<string, PriceTier[]>; minQty?: Record<string, number | null>;
  /** 3404: PDF tekliften okunduysa PDF; kayıtta teklifin eki olur. */
  pdf?: { ozet: string; ad: string };
}
/** Sütunun ticari şart alanları; sayı alanında eksi olmaz, yüzde 0-100 arasıdır (sunucu da reddeder). */
export const SAYI_ALANLARI = ["fxRate", "discountPct", "payDays", "advancePct", "leadDays", "warrantyMonths", "shipping", "otherCost", "thirdPartyCost"] as const;
export type SayiAlani = (typeof SAYI_ALANLARI)[number];
const YUZDE_ALANLARI: readonly SayiAlani[] = ["discountPct", "advancePct"];

/** Teklif tablosunun giriş kipinde "Teklif geneli" satırları: alan, satır adı, giriş türü (eski toplu tablonun sırası). */
export type GirisTuru = "para" | "sayi" | "gun" | "metin" | "evet" | "tarih" | "teslim";
export type GirisAlani = "currency" | "date" | "validUntil" | "deliveryTerm" | "deliveryIncluded" | "compliant" | "note" | SayiAlani;
export const GIRIS_ALANLARI: readonly (readonly [GirisAlani, string, GirisTuru])[] = [
  ["currency", "Para birimi", "para"], ["fxRate", "Teklif günü kuru", "sayi"], ["discountPct", "İskonto %", "sayi"],
  ["payDays", "Vade (gün)", "gun"], ["advancePct", "Avans %", "sayi"], ["leadDays", "Termin (gün)", "gun"],
  ["deliveryTerm", "Teslim şekli", "teslim"], ["deliveryIncluded", "Nakliye fiyata dahil", "evet"], ["shipping", "Nakliye bedeli", "sayi"],
  ["otherCost", "Tedarikçiye ödenen masraf", "sayi"], ["thirdPartyCost", "Başkasına ödenen masraf", "sayi"], ["warrantyMonths", "Garanti (ay)", "gun"], ["date", "Teklif tarihi", "tarih"],
  ["validUntil", "Geçerlilik", "tarih"], ["compliant", "Teknik şartlara uygun", "evet"], ["note", "Not", "metin"],
];
/** Kutusu boş bırakılınca 0 değil boş kalan sayı alanları. */
export const BOS_KALAN_ALANLAR: readonly string[] = ["leadDays", "warrantyMonths", "fxRate", "thirdPartyCost"];
/** Başkasına ödenen masrafın kaydı. Kutu boşsa 0'dır (yok); yalnız kime ödendiği bilinmeyen eski kayıtta, tedarikçi kutusuna da
 *  dokunulmadıysa boş kalır: açıp kaydetmek eski tekliften tek kuruş oynatmaz. */
export const baskasininMasrafi = (eski: Pick<Quote, "otherCost" | "thirdPartyCost"> | undefined, tedarikciye: number, kutu: number | null): number | null =>
  kutu ?? (eski && !isNum(eski.thirdPartyCost) && (eski.otherCost || 0) === tedarikciye ? null : 0);
/** Girilen metin alana yazılır: boş sayı, boş olabilen alanda (kur, termin, garanti, başkasına ödenen masraf) boş, ötekinde 0; gün tam sayıdır. */
export function alanaYaz(c: TopluSutun, alan: GirisAlani, deger: string | boolean, sayi: (m: string) => number | null): void {
  const t = GIRIS_ALANLARI.find((x) => x[0] === alan)?.[2];
  const cc = c as unknown as Record<string, unknown>;
  if (t === "evet") { cc[alan] = deger === true; return; }
  const m = String(deger);
  if (t !== "sayi" && t !== "gun") { cc[alan] = m; return; }
  const v = sayi(m);
  cc[alan] = v === null ? (BOS_KALAN_ALANLAR.includes(alan) ? null : 0) : t === "gun" ? Math.round(v) : v;
}
export function topluBos(set: Settings, supplierId = ""): TopluSutun {
  return { qid: null, supplierId, newName: "", currency: "TRY", fxRate: null, date: todayStr(), validUntil: addDays(todayStr(), set.validityDays), discountPct: 0, payDays: 0, advancePct: 0, leadDays: null, warrantyMonths: null, deliveryTerm: DELIVERY[0] ?? "", deliveryIncluded: true, shipping: 0, otherCost: 0, thirdPartyCost: 0, compliant: true, note: "", prices: {} };
}
/** Kayıtlı teklifin sütunu (sipariş adımında doğan teklif dışarıda kalır; onu yalnız sipariş değiştirir). */
// Kayıtlı olmayan tedarikçinin teklifi (firmasız, adıyla) "__new" sütunu olarak açılır; ad sütunda kalır, kayıtta yeniden yazılır (4532).
export function tekliftenSutun(q: Quote, set: Settings): TopluSutun {
  const c = clone(q);
  const kayitsiz = !q.supplierId;
  return Object.assign(topluBos(set, q.supplierId), c, { qid: q.id, supplierId: kayitsiz ? "__new" : q.supplierId, newName: kayitsiz ? q.supplierName ?? "" : "", thirdPartyCost: q.thirdPartyCost ?? null, prices: { ...q.prices } });
}
/** Teklif tablosunun giriş kipi: verilen tedarikçi sırasıyla, teklifi olanın kayıtlı teklifi, olmayanın boş sütunu. Anahtar teklif tablosununkidir
 *  (kayıtsız tedarikçide "ad:<ad>"); teklifi olmayan kayıtsız tedarikçinin sütunu `kayitsizAdi` ile açılır. */
export function topluSutunlari(r: PurchaseRequest, firmaIdleri: readonly string[], set: Settings, kayitsizAdi = ""): TopluSutun[] {
  return firmaIdleri.map((id) => {
    const q = (r.quotes ?? []).find((x) => teklifFirmasi(x) === id && x.source !== "siparis");
    if (q) return tekliftenSutun(q, set);
    return kayitsizMi(id) ? { ...topluBos(set, "__new"), newName: kayitsizAdi.trim() } : topluBos(set, id);
  });
}

export const sutunTeklifi = (c: TopluSutun): Quote => ({ ...c, id: c.qid || "toplu", supplierName: c.newName, supplierId: c.supplierId === "__new" ? "" : c.supplierId });

/** Basamak listesinin kayıt öncesi denetimi (tek teklif formu ve toplu giriş aynı kuralı kullanır); liste değişmez. */
export function basamakHatasi(q: Pick<Quote, "prices" | "tiers" | "minQty">): { mesaj: string; kalemId: string; fiyat?: true } | null {
  for (const [k, list] of Object.entries(q.tiers ?? {})) {
    const dolu = list.filter(t => isNum(t.min) || isNum(t.price));
    if (dolu.some(t => !isNum(t.min) || !isNum(t.price) || t.min <= 0)) return { mesaj: "Her basamağa sıfırdan büyük eşik ve birim fiyat girin.", kalemId: k };
    const enAz = q.minQty?.[k];
    if (isNum(enAz) && dolu.some(t => t.min <= enAz)) return { mesaj: "Üst basamağın eşiği 1. basamaktan (en az miktar) büyük olur.", kalemId: k };
    if (new Set(dolu.map(t => t.min)).size !== dolu.length) return { mesaj: "Aynı eşik iki basamakta olamaz.", kalemId: k };
    if (dolu.length && !isNum(q.prices[k])) return { mesaj: "Basamak girilen kalemin birim fiyatını da girin.", kalemId: k, fiyat: true };
  }
  return null;
}
/** Kayda giden liste: boş satırsız, eşiğe göre sıralı. Ekrandaki liste değişmez; kutular sıra numarasıyla okunur. */
export const basamakTemiz = (tiers: NonNullable<Quote["tiers"]>): NonNullable<Quote["tiers"]> =>
  Object.fromEntries(Object.entries(tiers).map(([k, list]) => [k, list.filter(t => isNum(t.min) && isNum(t.price)).map(t => ({ ...t })).sort((a, b) => a.min - b.min)]));

/** Kaydı durduran ilk hata: hangi sütun, hangi alan (ekran odağı buna göre koyar). */
export interface TopluHata {
  mesaj: string; sutun: number;
  alan: "supplierId" | "newName" | "fiyat" | "fxRate" | "basamak" | "tarih" | SayiAlani;
  kalemId?: string;
}
/** Kaydedilecek sütunlar: fiyatı olan ya da kayıtlı teklifin sütunu. Boş sütun yok sayılır. */
export const kaydedilecekSutunlar = (cols: readonly TopluSutun[]): { c: TopluSutun; j: number }[] =>
  cols.map((c, j) => ({ c, j })).filter((x) => Object.keys(x.c.prices).length > 0 || x.c.qid !== null);

/** Değer denetimi: fiyat ve basamakta eksi yok; sayı alanında eksi yok, yüzde 0-100; termin tarihi teklif tarihinden önce olmaz (eksi gün). */
export function degerHatasi(cols: readonly TopluSutun[]): TopluHata | null {
  for (const [j, c] of cols.entries()) {
    for (const [k, v] of Object.entries(c.prices)) if (v < 0) return { mesaj: "Değer eksi olamaz.", sutun: j, alan: "fiyat", kalemId: k };
    for (const [k, list] of Object.entries(c.tiers ?? {})) if (list.some((t) => (isNum(t.min) && t.min < 0) || (isNum(t.price) && t.price < 0))) return { mesaj: "Değer eksi olamaz.", sutun: j, alan: "basamak", kalemId: k };
    if (isNum(c.leadDays) && c.leadDays < 0) return { mesaj: "Termin tarihi teklif tarihinden önce olamaz.", sutun: j, alan: "tarih" };
    for (const f of SAYI_ALANLARI) {
      const v = c[f];
      if (!isNum(v)) continue;
      if (v < 0) return { mesaj: "Değer eksi olamaz.", sutun: j, alan: f };
      if (YUZDE_ALANLARI.includes(f) && v > 100) return { mesaj: "Yüzde 0 ile 100 arasında olur.", sutun: j, alan: f };
    }
  }
  return null;
}
/** Kayıt denetimi (eski toplu tablonun kuralları aynen): tedarikçi seçili, kayıtsız tedarikçinin adı var, en az bir fiyat,
 *  döviz teklifinde kur, basamaklar düzgün, aynı tedarikçi iki sütunda yok. */
export function kayitHatasi(cols: readonly TopluSutun[], set: Settings): TopluHata | null {
  const used = kaydedilecekSutunlar(cols);
  if (!used.length) return { mesaj: "Kaydedilecek fiyat yok.", sutun: -1, alan: "fiyat" };
  for (const { c, j } of used) {
    if (!c.supplierId) return { mesaj: `${j + 1}. sütunda tedarikçi seçin.`, sutun: j, alan: "supplierId" };
    if (c.supplierId === "__new" && !c.newName.trim()) return { mesaj: `${j + 1}. sütunda yeni tedarikçinin adını yazın.`, sutun: j, alan: "newName" };
    if (!Object.keys(c.prices).length) return { mesaj: `${j + 1}. sütunda en az bir birim fiyat girin.`, sutun: j, alan: "fiyat" };
    if (kurIstenir(c.currency, c.fxRate, set, c.date || todayStr())) return { mesaj: KUR_ILETISI, sutun: j, alan: "fxRate" };
    const bh = basamakHatasi(c);
    if (bh) return { mesaj: `${j + 1}. sütun: ${bh.mesaj}`, sutun: j, alan: bh.fiyat ? "fiyat" : "basamak", kalemId: bh.kalemId };
  }
  const ids = used.map((x) => (x.c.supplierId === "__new" ? "new:" + norm(x.c.newName) : x.c.supplierId));
  const dup = ids.findIndex((v, i) => ids.indexOf(v) !== i);
  if (dup >= 0) return { mesaj: "Aynı tedarikçi iki sütunda seçilmiş; birini değiştirin.", sutun: used[dup]!.j, alan: "supplierId" };
  return null;
}

const SART_ALANLARI = ["supplierId", "date", "validUntil", "currency", "discountPct", "shipping", "otherCost", "thirdPartyCost", "deliveryTerm", "deliveryIncluded", "leadDays", "payDays", "advancePct", "warrantyMonths", "compliant", "note"] as const;
const esit = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Sütunun taşıdığı alanlarda kayıtlı tekliften fark var mı (kur, kaydedilecek kurla karşılaştırılır; TL teklifte 1 ile boş aynıdır). */
function teklifDegisti(old: Quote, q: Quote, set: Settings): boolean {
  if (SART_ALANLARI.some((f) => !esit(old[f], q[f]))) return true;
  if (!esit(kaydedilecekKur(old.currency, old.fxRate, set, old.date || todayStr()), q.fxRate)) return true;
  if (!esit(old.prices, q.prices)) return true;
  return q.tiers !== undefined && !esit(basamakTemiz(old.tiers ?? {}), q.tiers);
}
export interface TopluKayit { talep: PurchaseRequest; eklenen: number; guncellenen: number; pdfEkleri: { qid: string; pdf: { ozet: string; ad: string } }[]; gunluk: string }
/** Sütunlardan talebin yeni hâli. Kayıtlı teklif güncellenir (toplam değişince revizyon artar, ilk toplam korunur), yeni teklif eklenir;
 *  sütunda olmayan alanlar (ödeme yöntemi, alternatif, en az miktar) eski teklifte kalır. Denetim `kayitHatasi`ndadır. */
export function topluKayit(r: PurchaseRequest, cols: readonly TopluSutun[], set: Settings, tedarikciler: Readonly<Record<string, { name: string }>>, firmaAdi: (id: string) => string): TopluKayit {
  const n = clone(r); n.quotes = n.quotes ?? [];
  let eklenen = 0, guncellenen = 0;
  const pdfEkleri: TopluKayit["pdfEkleri"] = [];
  for (const { c } of kaydedilecekSutunlar(cols)) {
    let supId = c.supplierId;
    if (supId === "__new") {
      const nm = c.newName.trim();
      // TMI: tedarikçi burada açılmaz (firma finansta açılır, S1); kayıtsız tedarikçinin teklifi adıyla kaydedilir.
      supId = Object.entries(tedarikciler).find(([, s]) => norm(s.name) === norm(nm))?.[0] ?? "";
    }
    const q: Quote = {
      id: c.qid || uid(), supplierId: supId, supplierName: firmaAdi(supId) || c.newName.trim(), date: c.date || todayStr(), validUntil: c.validUntil || "",
      currency: c.currency, fxRate: kaydedilecekKur(c.currency, c.fxRate, set, c.date || todayStr()),
      prices: { ...c.prices }, discountPct: c.discountPct || 0, shipping: c.shipping || 0, otherCost: c.otherCost || 0,
      thirdPartyCost: baskasininMasrafi(n.quotes.find((x) => x.id === c.qid), c.otherCost || 0, c.thirdPartyCost),
      deliveryTerm: c.deliveryTerm || "", deliveryIncluded: !!c.deliveryIncluded, leadDays: c.leadDays, payDays: c.payDays || 0, advancePct: c.advancePct || 0,
      warrantyMonths: c.warrantyMonths, compliant: c.compliant !== false, note: c.note || "",
      ...(c.tiers ? { tiers: basamakTemiz(c.tiers) } : {}),
    };
    if (c.pdf) pdfEkleri.push({ qid: q.id, pdf: c.pdf });
    const total = quoteCalc(n, q, set).total;
    const i = n.quotes.findIndex((x) => x.id === q.id);
    if (i < 0) { q.firstTotal = total; q.createdAt = Date.now(); n.quotes.push(q); eklenen++; continue; }
    const old = n.quotes[i]!;
    // Dokunulmayan teklif yazılmaz: tablo bütün tedarikçileri taşır, yalnız değişen teklif güncellenir.
    if (!teklifDegisti(old, q, set)) continue;
    const oldTotal = quoteCalc(n, old, set).total;
    q.firstTotal = isNum(old.firstTotal) ? old.firstTotal : oldTotal; q.createdAt = old.createdAt; q.revisions = old.revisions || 0;
    if (Math.abs(oldTotal - total) > 0.005) q.revisions = (q.revisions ?? 0) + 1;
    guncellenen++;
    n.quotes[i] = Object.assign({}, old, q);
  }
  if (n.status === "draft") n.status = "rfq";
  if (n.status === "rfq" && n.quotes.length >= set.minQuotes) n.status = "eval";
  return { talep: n, eklenen, guncellenen, pdfEkleri, gunluk: `Toplu teklif girişi: ${eklenen} yeni${guncellenen ? `, ${guncellenen} güncellendi` : ""}` };
}

/** Excel'den blok yapıştırma: satırlar kalem, sütunlar tedarikçi; başlangıç hücresinden sağa ve aşağı. Taşan sütun yok sayılır
 *  (`sutunEkle` verilirse yeni sütun açılır). Dönen sayı yazılan fiyat sayısıdır; tek değerde 0 döner, normal yapıştırma sürer. */
export function fiyatYapistir(cols: TopluSutun[], kalemIdleri: readonly string[], kalemId: string, sutun: number, metin: string, sayi: (m: string) => number | null, sutunEkle?: () => TopluSutun): number {
  if (!/[\t\n]/.test(metin.trim())) return 0;
  const bas = kalemIdleri.indexOf(kalemId);
  if (bas < 0) return 0;
  const satirlar = metin.replace(/\r/g, "").split("\n").filter((l, i, a) => l.length || i < a.length - 1);
  let n = 0;
  satirlar.forEach((satir, i) => {
    const k = kalemIdleri[bas + i]; if (!k) return;
    satir.split("\t").forEach((hucre, s) => {
      const j = sutun + s;
      while (sutunEkle && cols.length <= j) cols.push(sutunEkle());
      const c = cols[j]; if (!c) return;
      const v = sayi(hucre); if (v === null) return;
      c.prices[k] = v; n++;
    });
  });
  return n;
}
