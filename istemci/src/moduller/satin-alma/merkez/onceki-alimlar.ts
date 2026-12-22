import type { PurchaseRequest } from "./tipler.ts";
import { matOf, matStats, type PriceEntry } from "./calc.ts";
import { S } from "./store.ts";
import { parseNum } from "./util.ts";

// Talebin kalemleri daha önce kimden, kaça alındı: talebin sayfasındaki "Önceki alımlar" sekmesi ve talep edenin kalem tablosu aynı
// hesabı okur. Alış yoksa alan null'dır; toplam yalnız alışı bilinen kalemlerden oluşur, hiçbiri bilinmiyorsa null.
export interface OncekiKalem {
  id: string; ad: string; malzemeId: string | null; miktar: number | null; birim: string;
  /** Bu talebin kendi alışı sayılmaz. */
  sonAlis: PriceEntry | null; ortalama: number | null; teklifKaydi: number; tahmini: number | null;
}
export interface OncekiFirma { id: string; ad: string; secilme: number }
export interface OncekiNot { talepId: string; no: string; baslik: string; metin: string }
export interface OncekiAlimlar { kalemler: OncekiKalem[]; tahminiToplam: number | null; firmalar: OncekiFirma[]; notlar: OncekiNot[] }

const EN_COK_NOT = 4;

export function oncekiAlimlar(r: PurchaseRequest): OncekiAlimlar {
  const firmalar = new Map<string, OncekiFirma>();
  const malzemeler = new Set<string>();
  const kalemler = (r.items ?? []).map((it): OncekiKalem => {
    const malzemeId = matOf(it) || null;
    const st = malzemeId ? matStats(malzemeId) : null;
    const sonAlis = st?.buys.filter((e) => e.reqId !== r.id).at(-1) ?? null;
    const miktar = parseNum(it.qty);
    // Aynı malzeme iki kalemde olabilir; firmanın seçilme sayısı malzeme başına bir kez, bu talebin kendi teklifi hiç sayılmaz.
    if (st && malzemeId && !malzemeler.has(malzemeId)) {
      malzemeler.add(malzemeId);
      for (const e of st.h) {
        if (e.reqId !== r.id) firmalar.set(e.supplierId, { id: e.supplierId, ad: e.supplier, secilme: (firmalar.get(e.supplierId)?.secilme ?? 0) + (e.won ? 1 : 0) });
      }
    }
    return {
      id: it.id, ad: it.name, malzemeId, miktar, birim: it.unit, sonAlis, ortalama: st?.avgTRY ?? null, teklifKaydi: st?.quotes ?? 0,
      tahmini: sonAlis && miktar !== null ? sonAlis.unitTRY * miktar : null,
    };
  });
  const bilinen = kalemler.flatMap((k) => (k.tahmini === null ? [] : [k.tahmini]));
  const notlar = Object.values(S.requests)
    .filter((o) => o.id !== r.id && !!o.award?.lessons && (o.items ?? []).some((x) => { const m = matOf(x); return !!m && malzemeler.has(m); }))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, EN_COK_NOT)
    .map((o): OncekiNot => ({ talepId: o.id, no: o.no, baslik: o.title, metin: o.award?.lessons ?? "" }));
  return {
    kalemler, tahminiToplam: bilinen.length ? bilinen.reduce((a, b) => a + b, 0) : null,
    firmalar: [...firmalar.values()].sort((a, b) => b.secilme - a.secilme), notlar,
  };
}
