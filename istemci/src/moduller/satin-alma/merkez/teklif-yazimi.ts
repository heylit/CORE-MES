import { degerHatasi, kayitHatasi, tekliftenSutun, topluBos, type TopluSutun } from './toplu-teklif.ts';
import { kayitsizMi } from './teklif-listesi.ts';
import type { LineTerms, PurchaseRequest, Quote, RequestItem, Settings } from './tipler.ts';
import { numIn, parseNum } from './util.ts';

// Teklifin yazım hâli. Kalem formu, koşullar penceresi ve toplu giriş aynı taslağı yazar, aynı denetimden geçer, aynı yoldan kaydeder.
/** Kutulardaki metin. Koşul kutusu kalemin yalnız kendi değerini gösterir; boş kutu "teklifin geneli gibi" demektir, 0 gün vade peşindir. */
export interface KalemYazimi { fiyat: string; lead: string; pay: string; term: string; isk: string; min: string }
export type KalemAlani = keyof KalemYazimi;
export const KALEM_ALANLARI: readonly KalemAlani[] = ['fiyat', 'lead', 'pay', 'term', 'isk', 'min'];
export const BOS_KALEM: Readonly<KalemYazimi> = { fiyat: '', lead: '', pay: '', term: '', isk: '', min: '' };
export const ALAN_ADI: Readonly<Record<KalemAlani, string>> = { fiyat: 'Birim fiyat', lead: 'Termin (gün)', pay: 'Vade (gün)', term: 'Teslimat türü', isk: 'İskonto %', min: 'En az miktar' };
const EN_COK_GUN = 3650;

type Genel = Pick<Quote, 'leadDays' | 'payDays' | 'deliveryTerm'>;
export interface GecerliKosul { lead: number | null; pay: number; term: string; disc: number }
/** Kalemin geçerli koşulu: kendi değeri, yoksa teklifin geneli. */
export function gecerliKosul(q: Genel & { lineTerms?: Record<string, LineTerms> }, kalemId: string): GecerliKosul {
  const k = q.lineTerms?.[kalemId];
  return { lead: k?.lead ?? q.leadDays, pay: k?.pay ?? (q.payDays || 0), term: k?.term ?? q.deliveryTerm ?? '', disc: k?.disc ?? 0 };
}
export function kalemYazimi(q: (Genel & Pick<Quote, 'prices' | 'lineTerms' | 'minQty'>) | null | undefined, kalemId: string): KalemYazimi {
  if (!q || q.prices[kalemId] === undefined) return BOS_KALEM;
  const k = q.lineTerms?.[kalemId], kendi = <T,>(d: T | null | undefined, genel: T | null): T | null => (d === null || d === undefined || d === genel ? null : d);
  return {
    fiyat: numIn(q.prices[kalemId]), lead: numIn(kendi(k?.lead, q.leadDays)), pay: numIn(kendi(k?.pay, q.payDays || 0)), term: kendi(k?.term, q.deliveryTerm) ?? '',
    isk: numIn(k?.disc || null), min: numIn(q.minQty?.[kalemId] ?? null),
  };
}
/** Kutuda yazılanın neden alınmadığı; alınabiliyorsa null. */
export function alanHatasi(alan: KalemAlani, metin: string): string | null {
  if (alan === 'term' || metin.trim() === '') return null;
  const n = parseNum(metin);
  if (n === null) return 'Sayı yazın.';
  if (n < 0) return alan === 'lead' ? 'Termin teklif tarihinden önce olamaz.' : 'Değer eksi olamaz.';
  if ((alan === 'lead' || alan === 'pay') && (!Number.isInteger(n) || n > EN_COK_GUN)) return `Gün 0 ile ${String(EN_COK_GUN)} arasında tam sayıdır.`;
  if (alan === 'isk' && n > 100) return 'İskonto 100’ü aşamaz.';
  return alan === 'min' && n === 0 ? 'En az miktar sıfırdan büyük olur.' : null;
}

/** Teklifin taslağı: kayıtlı teklif ya da firmanın boş teklifi. Kayıtsız tedarikçi adıyla tutulur. */
export const teklifTaslagi = (q: Quote | null, firmaId: string, kayitsizAdi: string, set: Settings): TopluSutun =>
  q ? tekliftenSutun(q, set) : kayitsizMi(firmaId) ? { ...topluBos(set, '__new'), newName: kayitsizAdi.trim() } : topluBos(set, firmaId);

const genelle = (c: TopluSutun, y: KalemYazimi): Genel => ({ leadDays: parseNum(y.lead) ?? c.leadDays, payDays: parseNum(y.pay) ?? c.payDays, deliveryTerm: y.term || c.deliveryTerm });
const satirKosulu = (g: Genel, y: KalemYazimi): LineTerms => {
  const lead = parseNum(y.lead), pay = parseNum(y.pay);
  return { disc: parseNum(y.isk) || null, lead: lead === g.leadDays ? null : lead, pay: pay === (g.payDays || 0) ? null : pay, term: y.term && y.term !== g.deliveryTerm ? y.term : null };
};
/**
 * Yazılan kalemler taslağa işlenir; yazılmayan kalem ve teklifin geneli olduğu gibi kalır. Tek istisna fiyatı hiç olmayan tekliftir: ilk
 * yazılan kalemin koşulu genel değer olur, sonraki kalemler onu miras alır (`genelAyri`: genel koşul kendi kutusunda yazıldıysa olmaz).
 * Fiyatı silinen kalemin basamağı, alternatifi ve koşulu da düşer.
 */
export function kalemleriYaz(c: TopluSutun, items: readonly Pick<RequestItem, 'id'>[], yazilan: Readonly<Record<string, KalemYazimi>>, genelAyri = false): TopluSutun {
  const n: TopluSutun = { ...c, prices: { ...c.prices }, lineTerms: { ...c.lineTerms }, ...(c.tiers ? { tiers: { ...c.tiers } } : {}), ...(c.minQty ? { minQty: { ...c.minQty } } : {}), ...(c.alternatives ? { alternatives: { ...c.alternatives } } : {}) };
  const ilk = !genelAyri && Object.keys(c.prices).length === 0 ? items.map((it) => yazilan[it.id]).find((y) => y !== undefined && parseNum(y.fiyat) !== null) : undefined;
  if (ilk) Object.assign(n, genelle(n, ilk));
  for (const it of items) {
    const y = yazilan[it.id];
    if (!y) continue;
    const fiyat = parseNum(y.fiyat);
    if (fiyat === null) {
      delete n.prices[it.id]; delete n.lineTerms![it.id]; delete n.tiers?.[it.id]; delete n.minQty?.[it.id]; delete n.alternatives?.[it.id];
      continue;
    }
    // Kutu yuvarlanmış gösterebilir: dokunulmayan sayı kutudan değil kayıttan sürer.
    const eski = kalemYazimi(c, it.id);
    if (y.fiyat !== eski.fiyat) n.prices[it.id] = fiyat;
    n.lineTerms![it.id] = { ...satirKosulu(n, y), ...(y.isk === eski.isk ? { disc: c.lineTerms?.[it.id]?.disc ?? null } : {}) };
    const min = y.min === eski.min ? c.minQty?.[it.id] ?? null : parseNum(y.min);
    if (min !== null || n.minQty?.[it.id] !== undefined) n.minQty = { ...n.minQty, [it.id]: min };
  }
  return n;
}
/** Kalemin termini, vadesi ve teslimat türü teklifin geneli olur; öteki kalemlerin kendi değerleri kalkar. Satır iskontosu kalemindir, değişmez. */
export function hepsineUygula(c: TopluSutun, y: KalemYazimi): TopluSutun {
  return { ...c, ...genelle(c, y), lineTerms: Object.fromEntries(Object.entries(c.lineTerms ?? {}).map(([id, k]) => [id, { ...k, lead: null, pay: null, term: null }])) };
}
/** İki hâl arasında geçerli termini, vadesi ya da teslimat türü değişen fiyatlı kalemler. */
export function kosuluDegisenler(once: TopluSutun, sonra: TopluSutun): string[] {
  return Object.keys(sonra.prices).filter((id) => {
    if (once.prices[id] === undefined) return false;
    const a = gecerliKosul(once, id), b = gecerliKosul(sonra, id);
    return a.lead !== b.lead || a.pay !== b.pay || a.term !== b.term;
  });
}
/** Genel değer değişse de kendi değerinde kalan fiyatlı kalemler. */
export const kendiKosulundaKalan = (c: TopluSutun, alan: 'lead' | 'pay' | 'term'): number =>
  Object.keys(c.prices).filter((id) => { const d = c.lineTerms?.[id]?.[alan]; return d !== null && d !== undefined; }).length;

/** 4508: firmadan istenmeyen kaleme fiyat yazılmaz (sunucu da reddeder). */
export function istenmedi(r: Pick<PurchaseRequest, 'rfqs'>, firmaId: string, kalemId: string): boolean {
  const l = r.rfqs?.find((x) => x.supplierId === firmaId)?.items;
  return !!l && !l.includes(kalemId);
}
/** Kaydı durduran neden; form tek teklif yazdığı için sütun numarası yazılmaz. */
export function taslakHatasi(cols: readonly TopluSutun[], set: Settings, ad: (sutun: number) => string = () => ''): string | null {
  const fiyatsiz = cols.findIndex((c) => c.qid !== null && Object.keys(c.prices).length === 0);
  if (fiyatsiz >= 0) return `${ad(fiyatsiz)}${ad(fiyatsiz) ? ': t' : 'T'}eklifin son fiyatı silinemez; teklifi kaldırmak için tedarikçinin menüsünü kullanın.`;
  const h = degerHatasi(cols) ?? kayitHatasi(cols, set);
  if (!h) return null;
  const mesaj = h.mesaj.replace(/^\d+\. sütun(da|:) /, '');
  const duz = mesaj.charAt(0).toLocaleUpperCase('tr') + mesaj.slice(1);
  return h.sutun >= 0 && ad(h.sutun) ? `${ad(h.sutun)}: ${duz}` : duz;
}
