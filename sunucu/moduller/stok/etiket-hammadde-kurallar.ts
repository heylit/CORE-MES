// 5702: etikette yazan ham madde lotları. Yanlış numara boş numaradan kötüdür: emin olunmayan hâlde tek numara çıkmaz.
import type { KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { binde } from './kurallar/ortak.ts';

// Ham maddenin işte sayıldığı yerler; kalite alanına ya da depoya dönen artık işte değildir.
export const URETIM_YERLERI = ['istasyon', 'ara_alan', 'uretim_cikisi', 'yolda', 'sevkiyat', 'fason'] as const satisfies readonly KonumTuru[];
export const uretimYeriMi = (konumTur: string | null): boolean => (URETIM_YERLERI as readonly string[]).includes(konumTur ?? '');

interface VerisHareketi { emirId: number | null; partiId: number; hedefPartiId: number; miktar: string; uretimden: boolean; uretime: boolean }
export interface VerilenLot { emirId: number; partiId: number; miktar: bigint }
// İşe verilip depoya dönmemiş ham lotlar, emir ve lot başına net. Emirsiz dönüş lotu elinde tutan tek işindir; lot birden çok işteyse ancak hepsi
// dönmüşse düşülür. Başka işin istasyonundan bu işin adıyla gelen lot da verilmiştir; kimden eksildiği kesin olmadığı için verende de kalır.
// Lot başka işte de varken işin kendi istasyonları arasındaki taşıması ayırt edilemez, o da veriş sayılır: fazla yazar, eksik yazmaz.
// Net eksi de döner: bölünen iş üst emrin aldığını kendi adına geri verebilir, toplamı çağıran alır.
export function uretimdeKalanlar(hareketler: readonly VerisHareketi[]): VerilenLot[] {
  const bakiye = new Map<number, Map<number, bigint>>();
  const ekle = (partiId: number, emirId: number, m: bigint): void => {
    const b = bakiye.get(partiId) ?? new Map<number, bigint>();
    bakiye.set(partiId, b.set(emirId, (b.get(emirId) ?? 0n) + m));
  };
  for (const h of hareketler) {
    const m = binde(h.miktar);
    let sahip = h.emirId;
    if (sahip === null) {
      const elinde = [...bakiye.get(h.partiId) ?? []].filter(([, x]) => x > 0n);
      if (h.uretimden && elinde.length > 1 && elinde.reduce((t, [, x]) => t + x, 0n) <= m) for (const [e, x] of elinde) { ekle(h.partiId, e, -x); if (h.uretime) ekle(h.hedefPartiId, e, x); }
      if (!h.uretimden || elinde.length !== 1) continue;
      sahip = elinde[0]![0];
    }
    if (h.uretimden && h.uretime && h.partiId === h.hedefPartiId) {
      const elinde = bakiye.get(h.partiId)?.get(sahip) ?? 0n;
      const baskasinda = [...bakiye.get(h.partiId) ?? []].some(([e, x]) => e !== sahip && x > 0n);
      const gelen = elinde > 0n && !baskasinda ? m - elinde : m;
      if (gelen > 0n) ekle(h.partiId, sahip, gelen);
      continue;
    }
    if (h.uretimden) ekle(h.partiId, sahip, -m);
    if (h.uretime) ekle(h.hedefPartiId, sahip, m);
  }
  return [...bakiye].flatMap(([partiId, b]) => [...b].filter(([, miktar]) => miktar !== 0n).map(([emirId, miktar]) => ({ emirId, partiId, miktar })));
}

// Ham malzemenin duran miktarı işlerin payına bölünür. Bölünen işin ailesi tek iştir: üstün aldığını kolu işler ya da geri verir, artısı ve
// eksisi birlikte toplanır. Ailelerin payından fazla duran miktarın işi yazılı değildir (kalaniIssiz).
export function islenmemisinIsleri(net: readonly Pick<VerilenLot, 'emirId' | 'miktar'>[], aile: readonly { sorulan: number; id: number }[], bakiye: bigint): { isler: number[]; kalaniIssiz: boolean } {
  const bas = new Map<number, number>();
  const kok = (e: number): number => { const u = bas.get(e) ?? e; return u === e ? e : kok(u); };
  for (const a of aile) bas.set(kok(a.sorulan), kok(a.id));
  const toplam = new Map<number, bigint>();
  for (const n of net) toplam.set(kok(n.emirId), (toplam.get(kok(n.emirId)) ?? 0n) + n.miktar);
  const paylar = [...toplam.values()].filter((m) => m > 0n).reduce((t, m) => t + m, 0n);
  return { isler: net.filter((n) => n.miktar > 0n && toplam.get(kok(n.emirId))! > 0n).map((n) => n.emirId), kalaniIssiz: bakiye > paylar };
}

export interface HammaddeLotu {
  partiId: number; malzemeId: number; lotNo: string; malKabulSatirId: number | null; gkkyeGirdi: boolean | null;
  siparisSatirId: number | null; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null;
}
// lotlar: parçanın ham maddesinin alış lotları, her biri bir kez. lotsuz: bir kısmının lotu bilinmiyor. altParcali: parça kendi ürettiğimiz alt
// parçalardan yapılır, numara onların etiketindedir. isiBilinmiyor: işlenmiş parçanın işi yazılı değil, işine verilen başka lotlar okunamaz.
// uretimEmriId: parçanın işi, yazılı değilse lotununki. urun: parça o işin ürünüdür, ham maddesi başka malzemedir.
export interface EtiketHammaddesi { lotlar: HammaddeLotu[]; lotsuz: boolean; altParcali: boolean; isiBilinmiyor: boolean; uretimEmriId: number | null; urun: boolean }
// tek: numara kesindir. cok: birden çok lot, bir kısmı lotsuz ya da işi bilinmiyor. yok: hiçbir lot bulunamadı.
export type HammaddeHali = 'tek' | 'cok' | 'yok' | 'alt_parca';
export const hammaddeHali = (h: EtiketHammaddesi): HammaddeHali =>
  h.altParcali ? 'alt_parca' : h.lotlar.length === 0 ? 'yok' : h.lotlar.length > 1 || h.lotsuz || h.isiBilinmiyor ? 'cok' : 'tek';
