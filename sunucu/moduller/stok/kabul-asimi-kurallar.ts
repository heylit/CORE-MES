import { olcekle, olcekliMetin } from '#paylasilan/ondalik.ts';
import type { AsimOnayi, KabulAsimi } from '#paylasilan/sozlesme/stok.ts';

// 4820: mal kabul siparişi aşarsa ya da aynı kalem belgede kopya görünürse kaydetmeden önce sorulur (kullanıcı kararı, a). Teslim aşımı
// yine reddedilmez: onaylanan kabul olduğu gibi yazılır.
const BASAMAK = 4;
export interface KabulTeslimi {
  siparisSatirId: number; siparisNo: string | null; kalemAdi: string; birim: string;
  // Sipariş birimindeki sipariş miktarı ve teslime yazılan miktar.
  siparis: string; miktar: string;
  // Depocunun saydığı stok miktarı; kopya bununla ve lotla aranır.
  sayilan: string; lot: string;
  // Teslim karttaki dönüşümle hesaplandı (tartılıp yazılmadı): yuvarlama payı yalnız burada vardır.
  cevrildi: boolean;
}
// Düzeltmede eski belgeden geri alınan teslim ve onun satırları; kişinin daha önce gördüğü aşım ve kopya yeniden sorulmaz.
export interface DuzeltilenKabul {
  geriAlinan: readonly { siparisSatirId: number; miktar: string }[];
  satirlar: readonly { siparisSatirId: number | null; sayilanMiktar: string }[];
}

const metin = (x: string | null | undefined): string => (x ?? '').trim().toUpperCase().replace(/İ/g, 'I');
export const lotAnahtari = (p: { tedarikciPartiNo?: string | null | undefined; dokumNo?: string | null | undefined } | null | undefined): string => `${metin(p?.tedarikciPartiNo)}|${metin(p?.dokumNo)}`;

// Karttan çevrilen miktar ve sipariş ayrı ayrı yuvarlanır (10 x 3,3333 kg, sipariş 33,33 kg); bir stok biriminin yüzde birinden küçük fark
// gelen parçadan değil yuvarlamadandır.
const yuvarlamaPayi = (t: KabulTeslimi): bigint => {
  const sayilan = olcekle(t.sayilan, 3);
  return !t.cevrildi || sayilan <= 0n ? 0n : (olcekle(t.miktar, BASAMAK) * 10n) / sayilan;
};
const enCokAyni = (anahtarlar: readonly string[]): number => {
  const m = new Map<string, number>();
  for (const a of anahtarlar) m.set(a, (m.get(a) ?? 0) + 1);
  return Math.max(0, ...m.values());
};

// `netTeslim`: satırlar yazıldıktan sonra sipariş satırının net teslimi (sipariş biriminde).
export function kabulAsimlari(teslimler: readonly KabulTeslimi[], netTeslim: ReadonlyMap<number, string>, duzeltilen?: DuzeltilenKabul): KabulAsimi[] {
  const gruplar = new Map<number, KabulTeslimi[]>();
  for (const t of teslimler) gruplar.set(t.siparisSatirId, [...(gruplar.get(t.siparisSatirId) ?? []), t]);
  return [...gruplar].flatMap(([id, l]) => {
    const ilk = l[0]!;
    const simdiki = l.reduce((n, t) => n + olcekle(t.miktar, BASAMAK), 0n);
    const onceki = olcekle(netTeslim.get(id) ?? '0', BASAMAK) - simdiki;
    const siparis = olcekle(ilk.siparis, BASAMAK);
    const geriAlinan = (duzeltilen?.geriAlinan ?? []).filter((g) => g.siparisSatirId === id).reduce((n, g) => n + olcekle(g.miktar, BASAMAK), 0n);
    const eskiFazla = onceki + geriAlinan - siparis;
    const fazla = onceki + simdiki - siparis;
    const pay = l.reduce((n, t) => { const p = yuvarlamaPayi(t); return p > n ? p : n; }, 0n);
    const asti = fazla - (eskiFazla > 0n ? eskiFazla : 0n) > pay;
    const ayni = enCokAyni(l.map((t) => `${t.lot}|${String(olcekle(t.sayilan, 3))}`));
    const eskiAyni = enCokAyni((duzeltilen?.satirlar ?? []).filter((s) => s.siparisSatirId === id).map((s) => String(olcekle(s.sayilanMiktar, 3))));
    const tekrar = ayni > 1 && ayni > eskiAyni;
    if (!asti && !tekrar) return [];
    const yaz = (n: bigint): string => olcekliMetin(n, BASAMAK);
    return [{ siparisSatirId: id, siparisNo: ilk.siparisNo, kalemAdi: ilk.kalemAdi, birim: ilk.birim, siparis: yaz(siparis), onceki: yaz(onceki), simdiki: yaz(simdiki), fazla: asti ? yaz(fazla) : null, tekrar }];
  });
}

// Onay kişinin gördüğü sayıya bağlıdır: araya başka kabul girip fazla büyüdüyse ya da yeni kalem aştıysa yeniden sorulur.
export const asimOnaylandi = (asimlar: readonly KabulAsimi[], onay: readonly AsimOnayi[]): boolean => asimlar.every((a) => onay.some((o) =>
  Number(o.siparisSatirId) === a.siparisSatirId
  && (a.fazla === null || (o.fazla !== null && olcekle(a.fazla, BASAMAK) <= olcekle(o.fazla, BASAMAK)))
  && (!a.tekrar || o.tekrar)));

export const sadeMiktar = (x: string): string => (x.includes('.') ? x.replace(/0+$/, '').replace(/\.$/, '') : x).replace('.', ',');
export function kabulAsimiIletisi(asimlar: readonly KabulAsimi[]): string {
  const l = asimlar.map((a) => `${[a.siparisNo, a.kalemAdi].filter(Boolean).join(' ')}: ${a.fazla === null ? '' : `sipariş ${sadeMiktar(a.siparis)}, daha önce alınan ${sadeMiktar(a.onceki)}, bu belgede ${sadeMiktar(a.simdiki)}, fazla ${sadeMiktar(a.fazla)} ${a.birim}`}${a.fazla !== null && a.tekrar ? '; ' : ''}${a.tekrar ? 'aynı lot ve miktarla birden çok satırda' : ''}`);
  return `Mal kabul onay bekliyor. ${l.join('. ')}. Doğruysa onaylayarak kaydedin.`;
}
