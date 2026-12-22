import { fasonMu, kontrolAdimiMi } from './kurallar.ts';

// SmartES emrinin açılış öncesi ilerlemesinden (taban) türeyen kurallar: SmartES satırı olmayan adımın tabanı ve fason önünde bekleyen parça.
// Alım (smartes-tabani.ts) ve açılış devri onarımı (4679) aynı kuralı kullanır.

export interface SmartesTabani {
  isEmriId: number;
  taban: number;
  // Henüz yazılmadıysa true; yazılmış adımın tabanı yalnız ardılının devri için verilir.
  yaz: boolean;
  // Açılıştan önce SmartES'te bitmiş (açılıştan sonra üretim yok).
  bitmis: boolean;
  baslama: string;
  bitis: string;
}
export interface TabanAdimi {
  id: number; opNo: number; istasyonId: number | null; fasonFirmaId: number | null; fasonFirmasiz: boolean; kontrolDisi: boolean; tur: string; ekAciklama: string | null;
}

// Öncül, stok planıyla aynı: bir önceki adım, kontrol dışı işaretli adım atlanır (SmartES emri dal ve öncül listesi taşımaz: rota
// smartesEmriAc).
export const tabanOnculu = <T extends TabanAdimi>(adimlar: readonly T[], i: number): T | undefined => adimlar.slice(0, i).filter((x) => x.kontrolDisi !== true).at(-1);

// 4607 a: SmartES satırı olmayan adımın (CORE'da sayılır) tabanı türetilir: sonraki SmartES adımına geçen parça bu adımı geçmiştir,
// taban = bu çağrıdaki sonraki SmartES adımlarının en büyük tabanı. Sonrasında SmartES adımı hiç yoksa (son adımlar CORE) taban 0'dır
// (canlı sayımla ilerler, sayım yazılmaz) ama öncülün devri hesaplanır: açılıştan önce öncülü geçmiş parçalar CORE adımında tüketilir
// (Risk D2b notu 2); devir öncülün tabanı yazılırken bir kez yapılır. Yalnız geçmiş sayım ve devir içindir; adım bitmiş sayılmaz.
// Tabanı zaten yazılmış adıma ikinci kez yazılmaz (Risk D2b notu 1). bagsiz: SmartES satırı olmayan adım -> geçmiş sayımı var mı.
export function tabanlariTuret(adimlar: readonly TabanAdimi[], tabanlar: readonly SmartesTabani[], bagsiz: ReadonlyMap<number, boolean>): Map<number, SmartesTabani> {
  const taban = new Map(tabanlar.map((t) => [t.isEmriId, t]));
  for (const [i, a] of adimlar.entries()) {
    const gecmisVar = bagsiz.get(a.id);
    if (taban.has(a.id) || gecmisVar === undefined) continue;
    const sonra = adimlar.slice(i + 1);
    if (sonra.every((x) => bagsiz.has(x.id))) {
      const onc = tabanOnculu(adimlar, i);
      const oncYaz = onc !== undefined && taban.get(onc.id)?.yaz === true;
      taban.set(a.id, { isEmriId: a.id, taban: 0, yaz: oncYaz, bitmis: false, baslama: '', bitis: '' });
      continue;
    }
    const sonrakiler = sonra.flatMap((x) => { const t = tabanlar.find((y) => y.isEmriId === x.id); return t === undefined ? [] : [t]; });
    if (sonrakiler.length === 0) continue;
    const enBuyuk = Math.max(...sonrakiler.map((t) => t.taban));
    taban.set(a.id, { isEmriId: a.id, taban: enBuyuk, yaz: !gecmisVar && sonrakiler.some((t) => t.yaz), bitmis: false, baslama: '', bitis: '' });
  }
  return taban;
}

// 4679: fason önünde bekleyen parça. Öncülünü açılıştan önce geçip fason sonrasında henüz sayılmamış adet (öncülün tabanı eksi fasonun
// tabanı) başka hiçbir adımın devrine girmez: ardılın tabanı fasonunkine eşittir. fark null: tabanlardan biri bilinmiyor, hesaplanamaz.
// yaziliyor: devir bu çağrıda kurulur; öncülün (o bilinmiyorsa fason sonrasının) tabanı şimdi yazılıyor. Sonraki çağrıda yinelenmez.
export interface FasonOnu<T> { adim: T; oncul: T; onculTabani: number | null; fasonTabani: number | null; fark: number | null; yaziliyor: boolean }
export function fasonOnuFarki<T extends TabanAdimi>(adimlar: readonly T[], i: number, taban: ReadonlyMap<number, SmartesTabani>): FasonOnu<T> | null {
  const adim = adimlar[i];
  const oncul = tabanOnculu(adimlar, i);
  if (adim === undefined || oncul === undefined || !fasonMu(adim) || kontrolAdimiMi(adim)) return null;
  const o = taban.get(oncul.id);
  const f = taban.get(adim.id);
  return {
    adim, oncul, onculTabani: o?.taban ?? null, fasonTabani: f?.taban ?? null, fark: o === undefined || f === undefined ? null : o.taban - f.taban,
    yaziliyor: (o ?? f)?.yaz === true,
  };
}

// Fason adımın SmartES satırı yoktur; kurulamayan devrin eksiği ardıldaki (yoksa öncüldeki) bağlı adımda görünür.
export function devirsizGosterimi(adimlar: readonly TabanAdimi[], i: number, tabanlar: readonly SmartesTabani[]): number | null {
  const bagli = new Set(tabanlar.filter((t) => t.yaz).map((t) => t.isEmriId));
  return [...adimlar.slice(i), ...adimlar.slice(0, i).reverse()].find((x) => bagli.has(x.id))?.id ?? null;
}
