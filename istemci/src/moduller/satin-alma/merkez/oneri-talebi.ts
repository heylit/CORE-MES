/**
 * 4920: onay bekleyen siparişin ya da sipariş değişikliğinin uygulanmış hâli. Onaylar tablosu ve onay penceresi tutarı, birim fiyatı ve
 * karşılaştırmayı kararın değil, onaylanacak önerinin sayılarından hesaplar. Yalnız gösterim içindir; kaydedilmez.
 */
import type { PurchaseRequest, Quote } from "./tipler.ts";
import { S } from "./store.ts";
import { kapsam, varsayimTalebi } from "./siparis-satirlari.ts";

export interface OneriHali {
  once: PurchaseRequest; sonra: PurchaseRequest;
  /** Önerinin kapsadığı kalem → `sonra` içindeki kalem kimlikleri (kalem firmalara bölündüyse birden çok). */
  kalemler: Map<string, string[]>;
}

// Sipariş satırının tutarı miktar x birim fiyattır: teklifin kademesi ve en az miktarı siparişte girilen fiyatın yerine geçmez.
function siparisFiyatli(q: Quote, fiyatlar: Record<string, number>): Quote {
  const tiers = { ...q.tiers }, minQty = { ...q.minQty };
  for (const id of Object.keys(fiyatlar)) { delete tiers[id]; delete minQty[id]; }
  return { ...q, prices: { ...q.prices, ...fiyatlar }, tiers, minQty };
}

export function oneriHali(r: PurchaseRequest): OneriHali | null {
  const o = r.siparisOnerisi;
  if (!o || !r.award) return null;
  return o.tur === "siparis-degistir" ? degisiklikHali(r) : siparisHali(r);
}

function siparisHali(r: PurchaseRequest): OneriHali | null {
  const o = r.siparisOnerisi!;
  if (o.paylar.length === 0) return null;
  const kalemler = new Map<string, string[]>();
  const pays = o.paylar.map((p) => {
    const onceki = kalemler.get(p.itemId) ?? [];
    const id = onceki.length === 0 ? p.itemId : `${p.itemId}#${String(onceki.length)}`;
    kalemler.set(p.itemId, [...onceki, id]);
    return { id, itemId: p.itemId, quoteId: p.quoteId, qty: p.qty, price: p.price, exp: p.exp, note: p.note };
  });
  const heads = o.basliklar.map((h) => ({
    quoteId: h.quoteId, poNo: h.poNo, orderDate: h.orderDate, teslimYeri: h.teslimYeri, tedarikciAdresi: h.tedarikciAdresi, tedarikciNotu: h.tedarikciNotu, icNot: h.icNot,
    ...(h.yeniFirmaId === null ? {} : { yeni: { supplierId: h.yeniFirmaId, name: S.suppliers[h.yeniFirmaId]?.name ?? o.yeniFirmalar.join(", "), currency: h.currency ?? "TRY" as const, payDays: 0 } }),
  }));
  const v = varsayimTalebi(r, { version: r.version, pays, heads, gerekce: "" });
  const quotes = v.quotes.map((q) => {
    const k = o.basliklar.find((h) => h.quoteId === q.id)?.kosul;
    const kosullu = k == null ? q : { ...q, discountPct: Number(k.iskontoYuzdesi), shipping: Number(k.nakliye), deliveryIncluded: k.nakliyeDahil, payDays: k.vadeGun, advancePct: Number(k.avansYuzdesi) };
    return siparisFiyatli(kosullu, Object.fromEntries(pays.filter((p) => p.quoteId === q.id).map((p) => [p.id, p.price])));
  });
  // Kimlik ve sürüm ayrı: hesap belleği (calc memo) önerinin hâlini talebin kendisiyle karıştırmaz.
  return { once: r, sonra: { ...v, quotes, id: `${r.id}~oneri`, updatedAt: r.updatedAt ?? 0 }, kalemler };
}

function degisiklikHali(r: PurchaseRequest): OneriHali | null {
  const d = r.siparisOnerisi!.degisiklik;
  const satirlar = (r.award!.lines ?? []).filter((l) => l.quoteId === d?.teklifId);
  if (!d || satirlar.length === 0) return null;
  const oge = (kalemId: string, alan: "miktar" | "birim" | "birimFiyat" | "iptal") => d.ozet.find((x) => x.kalemId === kalemId && x.alan === alan);
  const kur = (yeni: boolean): PurchaseRequest => {
    const miktarlar = new Map<string, number | null>(), fiyatlar: Record<string, number> = {};
    const teklif = r.quotes.find((q) => q.id === d.teklifId);
    for (const l of satirlar) {
      const iptal = oge(l.itemId, "iptal"), miktar = oge(l.itemId, "miktar"), fiyat = oge(l.itemId, "birimFiyat");
      const eski = l.qty ?? r.items.find((it) => it.id === l.itemId)?.qty ?? null;
      miktarlar.set(l.itemId, !yeni ? eski : iptal ? Number(iptal.sonra ?? 0) : miktar?.sonra == null ? eski : Number(miktar.sonra));
      const p = yeni && fiyat?.sonra != null ? Number(fiyat.sonra) : teklif?.prices[l.itemId];
      if (p !== undefined) fiyatlar[l.itemId] = p;
    }
    return {
      ...r, id: `${r.id}~${yeni ? "oneri" : "siparis"}`,
      items: r.items.map((it) => (miktarlar.has(it.id) ? { ...it, qty: miktarlar.get(it.id) ?? null, unit: (yeni ? oge(it.id, "birim")?.sonra : null) ?? it.unit } : it)),
      quotes: r.quotes.map((q) => (q.id === d.teklifId ? siparisFiyatli(q, fiyatlar) : q)),
      award: { ...r.award!, mode: "split", quoteId: null, splits: { ...Object.fromEntries(kapsam(r)), ...Object.fromEntries(satirlar.map((l) => [l.itemId, d.teklifId])) } },
    };
  };
  return { once: kur(false), sonra: kur(true), kalemler: new Map(satirlar.map((l) => [l.itemId, [l.itemId]])) };
}
