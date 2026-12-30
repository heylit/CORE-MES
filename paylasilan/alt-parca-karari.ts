// 5666: siparişten açılan emirde alt parça kararı. Sunucu açılışta, onay penceresi seçim değişince aynı kuralı çalıştırır; saf, kayıt okumaz.
// Kural: serbest stok gerekenin tamamını karşılıyorsa "stok", değilse gerekenin tamamı bu emirde üretilir (kısmi stok bölünmez). Kişinin
// seçimi varsayılandan önce gelir. "stok" olan parçanın altına bakılmaz. Aynı parça ağacın birkaç yerindeyse gerekenler toplanır, karar tektir.
export type AltParcaSecimi = 'uret' | 'stok';
export interface AltParcaDugumu {
  // null: parçanın yazılmış ama yürürlüğe girmemiş rotası var; emre giremez.
  dugum: string | null;
  ustDugum: string;
  katman: number;
  malzemeNo: number;
  // Üründen 1 adet için bu yerde gereken miktar (fire dahil).
  oran: number;
  // Emre girmesine engel; stoktan karşılanırsa önemsizdir.
  engel: string | null;
}
export interface AltParcaKarari {
  malzemeNo: number;
  katman: number;
  // Üstündeki parça üretilmediği için gerekmeyen parçada 0.
  gereken: number;
  serbest: number;
  varsayilan: AltParcaSecimi;
  secim: AltParcaSecimi;
  // Bu emirde üretilmeyip stoktan beklenecek ama yetmeyen miktar.
  eksik: number;
  // Seçim "uret" ama başka bir parça emre giremediği için emir tek katmanlı açılıyor; bu parça üretilmez.
  uretilmez: boolean;
  engel: string | null;
}
export interface KalemKarari {
  parcalar: AltParcaKarari[];
  cokKatmanli: boolean;
  stoktanDugumler: string[];
  // Dolu ise kalemin emri tek katmanlı açılır; alt parçaların hepsi stoktan beklenir.
  engeller: { malzemeNo: number; engel: string }[];
}

// Miktarlar binde birle hesaplanır; emrin satırı gibi önce dört ondalığa, toplam yukarı yuvarlanır (stok ihtiyacToplami ile aynı).
const onBinde = (n: number): number => Math.round(Number((n * 10_000).toFixed(3)));
const bindeyeYukari = (n: number): number => Math.ceil(n / 10);
const binde = (n: number): number => Math.round(n * 1000);

// serbest: malzemenin serbest miktarı; kararla düşer (aynı siparişin kalemleri sırayla paylaşır). Eksiye inebilir: yetmediği hâlde "stok"
// denen parçayı sonraki kalem bekleyemez.
export function kalemAltParcaKarari(
  dugumler: readonly AltParcaDugumu[], adet: number, serbest: Map<number, number>, secimler: ReadonlyMap<number, AltParcaSecimi>,
): KalemKarari {
  const katmani = new Map<number, number>();
  for (const d of dugumler) katmani.set(d.malzemeNo, Math.max(katmani.get(d.malzemeNo) ?? 0, d.katman));
  // Parçayı tüketen her parça ondan önce karara bağlanır: tüketenin en derin katmanı parçanınkinden küçüktür.
  const sira = [...katmani].sort(([a, ka], [b, kb]) => ka - kb || a - b).map(([m]) => m);
  const uretilen = new Set(['0']);
  const parcalar: AltParcaKarari[] = [];
  const stoktanDugumler: string[] = [];
  const engeller: KalemKarari['engeller'] = [];
  const dusen = new Map<number, number>();
  for (const malzemeNo of sira) {
    const yerler = dugumler.filter((d) => d.malzemeNo === malzemeNo);
    const gerekli = yerler.filter((d) => uretilen.has(d.ustDugum));
    const gereken = bindeyeYukari(gerekli.reduce((t, d) => t + onBinde(d.oran * adet), 0));
    const eldeki = binde(serbest.get(malzemeNo) ?? 0);
    const varsayilan: AltParcaSecimi = eldeki >= gereken ? 'stok' : 'uret';
    const secim = secimler.get(malzemeNo) ?? varsayilan;
    const engel = yerler.find((d) => d.engel !== null)?.engel ?? null;
    parcalar.push({
      malzemeNo, katman: Math.min(...(gerekli.length > 0 ? gerekli : yerler).map((d) => d.katman)), gereken: gereken / 1000, serbest: Math.max(0, eldeki) / 1000, varsayilan, secim,
      eksik: secim === 'stok' ? Math.max(0, gereken - Math.max(0, eldeki)) / 1000 : 0, uretilmez: false, engel,
    });
    if (gereken === 0) continue;
    if (secim === 'stok') {
      stoktanDugumler.push(...gerekli.flatMap((d) => d.dugum ?? []));
      dusen.set(malzemeNo, gereken);
    } else {
      const g = gerekli.find((d) => d.engel !== null)?.engel;
      if (g != null) engeller.push({ malzemeNo, engel: g });
      for (const d of gerekli) if (d.dugum !== null) uretilen.add(d.dugum);
    }
  }
  if (engeller.length > 0) {
    // Emir tek katmanlı açılacak: yalnız ürünün kendi adımlarındaki parçalar stoktan beklenir.
    dusen.clear();
    for (const p of parcalar) {
      const n = bindeyeYukari(dugumler.filter((d) => d.ustDugum === '0' && d.malzemeNo === p.malzemeNo).reduce((t, d) => t + onBinde(d.oran * adet), 0));
      if (n > 0) dusen.set(p.malzemeNo, n);
      p.eksik = Math.max(0, n - binde(p.serbest)) / 1000;
      p.uretilmez = p.secim === 'uret' && p.gereken > 0;
    }
  }
  for (const [m, n] of dusen) serbest.set(m, (binde(serbest.get(m) ?? 0) - n) / 1000);
  const cokKatmanli = engeller.length === 0 && uretilen.size > 1;
  return { parcalar, cokKatmanli, stoktanDugumler: cokKatmanli ? stoktanDugumler : [], engeller };
}
