import { kalemVadeleri, teklifTermini, evaluate, itemCost, payText, supplierStats, terminTarihi, validity, vsLast, type EvalRow } from './calc.ts';
import type { PurchaseRequest, Quote } from './tipler.ts';
import { fmtDate, isNum, money, parseNum } from './util.ts';
import { teklifFirmasi } from './teklif-listesi.ts';

// 4418 D9: teklif toplama sayfasında tedarikçilerin teklif ayrıntıları yan yana. Hesaplar karar adımının hesabıdır (evaluate);
// burada yeni kural yoktur. Her satırda karşılaştırılabilir değerin en iyisi işaretlenir; tek teklifte ya da hepsi eşitse işaret yok.
export interface SartHucresi { metin: string; alt?: string; enIyi: boolean; uyari?: boolean }
export interface SartSatiri { anahtar: string; ad: string; aciklama?: string; hucreler: Record<string, SartHucresi | null> }

type Yon = 'az' | 'cok';
interface Tanim { anahtar: string; ad: string; aciklama?: string; fiyat: boolean; tamKalem?: boolean; hucre: (x: EvalRow, r: PurchaseRequest, bugun: string) => (SartHucresi & { deger?: number | null }) | null; yon?: Yon }

const yuzde = (n: number): string => `%${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(n)}`;
const isaretli = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${yuzde(Math.abs(n))}`;

/** Teklifin bütün kalemlerinin son alışa göre sapması (TL, net birim × miktar ağırlıklı); son alışı olan kalem yoksa null. */
export function sonAlisaGore(r: PurchaseRequest, x: EvalRow): { pct: number; kalem: number } | null {
  let simdi = 0, once = 0, kalem = 0;
  for (const it of r.items ?? []) {
    const u = itemCost(x, it), m = parseNum(it.qty);
    if (u === null || !isNum(m)) continue;
    const d = vsLast(r, it, u);
    if (!d) continue;
    simdi += u * m; once += d.last.unitTRY * m; kalem++;
  }
  return kalem && once > 0 ? { pct: ((simdi - once) / once) * 100, kalem } : null;
}

const TANIMLAR: readonly Tanim[] = [
  { anahtar: 'toplam', ad: 'Toplam', aciklama: 'teklif para biriminde, iskonto ve nakliye dahil', fiyat: true,
    hucre: (x) => ({ metin: money(x.c.total, x.q.currency), ...(x.q.currency !== 'TRY' ? { alt: `kur ${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 4 }).format(x.c.rate)}` } : {}), enIyi: false }) },
  // 4510 (Risk 2): toplam karşılaştırması yalnız bütün kalemleri fiyatlayan teklifler arasında; eksik teklif ucuz görünüp etiket almaz.
  { anahtar: 'toplam-tl', ad: 'TL karşılığı', aciklama: 'tüm kalemler, nakliye dahil, vade etkisi hariç', fiyat: true, yon: 'az', tamKalem: true,
    hucre: (x) => ({ metin: money(x.c.totalTRY, 'TRY', 0), deger: x.c.totalTRY, enIyi: false }) },
  { anahtar: 'net', ad: 'Net bugünkü maliyet', aciklama: 'vade ve avans etkisi dahil, TL', fiyat: true, yon: 'az', tamKalem: true,
    hucre: (x) => ({ metin: money(x.c.pvTRY, 'TRY', 0), deger: x.c.pvTRY, enIyi: false }) },
  { anahtar: 'son-alis', ad: 'Son alışa göre', aciklama: 'son alışı olan kalemlerde, TL', fiyat: true, yon: 'az',
    hucre: (x, r) => { const s = sonAlisaGore(r, x); return s ? { metin: isaretli(s.pct), alt: `${String(s.kalem)} kalemde`, deger: s.pct, enIyi: false, uyari: s.pct > 0 } : { metin: '–', deger: null, enIyi: false }; } },
  { anahtar: 'iskonto', ad: 'İskonto', fiyat: true, yon: 'cok',
    hucre: (x) => { const d = parseNum(x.q.discountPct) ?? 0; return { metin: d ? yuzde(d) : 'yok', deger: d, enIyi: false }; } },
  { anahtar: 'nakliye', ad: 'Nakliye ve masraf', fiyat: true, yon: 'az',
    hucre: (x) => {
      const ek = x.c.ship + x.c.other;
      if (x.q.deliveryIncluded && !x.c.other) return { metin: 'fiyata dahil', deger: 0, enIyi: false };
      return { metin: money(ek, x.q.currency), deger: ek * x.c.rate, enIyi: false };
    } },
  { anahtar: 'odeme', ad: 'Vade', aciklama: 'vade ve avans', fiyat: false, yon: 'cok',
    // Uzun vade ve az avans alıcı lehinedir: avanssız vade günü kadar puan, avans oranı kadar eksi.
    hucre: (x) => ({ metin: payText(x.q), deger: (kalemVadeleri(x.q).at(-1) ?? 0) * (1 - Math.min(100, parseNum(x.q.advancePct) ?? 0) / 100), enIyi: false }) },
  // 4451: teslim süresi ve tarihi ayrı satırdır; tarih bugün sipariş verilirse süreden çıkar, en iyi işareti süre satırındadır.
  { anahtar: 'termin', ad: 'Teslim süresi', fiyat: false, yon: 'az',
    hucre: (x) => { const g = teklifTermini(x.q); return { metin: isNum(g) ? `${String(g)} gün` : '–', deger: isNum(g) ? g : null, enIyi: false }; } },
  { anahtar: 'teslim-tarihi', ad: 'Teslim tarihi', aciklama: 'bugün sipariş verilirse', fiyat: false,
    hucre: (x, _r, bugun) => { const g = teklifTermini(x.q); const t = isNum(g) ? terminTarihi(bugun, g) : ''; return { metin: t ? fmtDate(t) : '–', enIyi: false }; } },
  { anahtar: 'teslim-sekli', ad: 'Teslim şekli', fiyat: false, hucre: (x) => ({ metin: x.q.deliveryTerm?.trim() || '–', enIyi: false }) },
  { anahtar: 'garanti', ad: 'Garanti', fiyat: false, yon: 'cok',
    hucre: (x) => { const g = parseNum(x.q.warrantyMonths); return { metin: isNum(g) && g > 0 ? `${String(g)} ay` : '–', deger: isNum(g) && g > 0 ? g : null, enIyi: false }; } },
  { anahtar: 'gecerlilik', ad: 'Teklif geçerliliği', fiyat: false,
    hucre: (x) => { const v = validity(x.q); return { metin: x.q.validUntil ? fmtDate(x.q.validUntil) : '–', ...(v !== null && v < 0 ? { alt: 'süresi doldu', uyari: true } : v !== null && v <= 5 ? { alt: `${String(v)} gün kaldı` } : {}), enIyi: false }; } },
  { anahtar: 'uygun', ad: 'Teknik şartlara uygun', fiyat: false, hucre: (x) => ({ metin: x.q.compliant ? 'Evet' : 'Hayır', ...(x.q.compliant ? {} : { uyari: true }), enIyi: false }) },
  { anahtar: 'gecmis', ad: 'Geçmiş teslimat', aciklama: 'zamanında teslim oranı', fiyat: false, yon: 'cok',
    hucre: (x) => {
      const st = supplierStats()[x.q.supplierId];
      return st && st.deliveries && st.onTimeRate !== null ? { metin: yuzde(st.onTimeRate), alt: `${String(st.deliveries)} teslimat`, deger: st.onTimeRate, enIyi: false } : { metin: 'kayıt yok', deger: null, enIyi: false };
    } },
  { anahtar: 'not', ad: 'Not', fiyat: false, hucre: (x) => ({ metin: x.q.note?.trim() || '–', enIyi: false }) },
];

const firmaninTeklifi = (r: PurchaseRequest) => (firmaId: string): Quote | null => (r.quotes ?? []).find((q) => q.source !== 'siparis' && teklifFirmasi(q) === firmaId) ?? null;
/** Satırlar tanım sırasıyla; fiyat görmeyende tutar satırları yoktur. Teklifi olmayan tedarikçinin hücresi null. Aynı firmanın iki teklifi
 *  iki sütunsa `teklifi`, sütun anahtarından teklifi bulur. */
export function teklifSartlari(r: PurchaseRequest, firmaIdleri: readonly string[], fiyatGorur: boolean, bugun: string, teklifi: (anahtar: string) => Quote | null = firmaninTeklifi(r)): SartSatiri[] {
  const ev = evaluate(r);
  const satirlar: Record<string, EvalRow | null> = {};
  for (const f of firmaIdleri) {
    const q = teklifi(f);
    satirlar[f] = q ? ev.all.find((x) => x.q.id === q.id) ?? null : null;
  }
  return TANIMLAR.filter((t) => fiyatGorur || !t.fiyat).map((t) => {
    const ham: Record<string, (SartHucresi & { deger?: number | null }) | null> = {};
    const kalemSayisi = (r.items ?? []).length;
    for (const f of firmaIdleri) {
      const x = satirlar[f], h = x ? t.hucre(x, r, bugun) : null;
      const eksik = t.tamKalem && x && h && x.c.covered < kalemSayisi;
      ham[f] = eksik ? { ...h, deger: null, alt: `${String(x.c.covered)}/${String(kalemSayisi)} kalem` } : h;
    }
    const degerler = Object.values(ham).flatMap((h) => (h && isNum(h.deger) ? [h.deger] : []));
    const enIyi = t.yon && degerler.length > 1 && new Set(degerler).size > 1 ? (t.yon === 'az' ? Math.min(...degerler) : Math.max(...degerler)) : null;
    const hucreler: Record<string, SartHucresi | null> = {};
    for (const [f, h] of Object.entries(ham)) {
      if (!h) { hucreler[f] = null; continue; }
      const { deger, ...gor } = h;
      hucreler[f] = { ...gor, enIyi: enIyi !== null && deger === enIyi };
    }
    return { anahtar: t.anahtar, ad: t.ad, ...(t.aciklama ? { aciklama: t.aciklama } : {}), hucreler };
  });
}
