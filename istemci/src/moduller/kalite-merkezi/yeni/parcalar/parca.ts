import { parcaAnahtari, type ParcaOzeti } from '../kurallar.ts';
import type { PpapDosyaOzeti } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { BelgeKaydi } from '../tipler.ts';
import type { KmVerisi } from '../veri.ts';

// Parça kartının kimliği parça numarasından türer (uygulamadaki gibi): aynı numara aynı kartı günceller. Kimlik saklandığı için
// eşleme anahtarındaki harf katlamasını almaz: Türkçe büyük harf kalır, yoksa var olan kartın ve eklerinin kimliği değişirdi.
export const parcaKimligi = (parcaNo: string): string => `p-${parcaNo.trim().toLocaleUpperCase('tr').replace(/[^A-Za-z0-9_\-.]/g, '_').slice(0, 120)}`;

export const bagParcaNo = (b: BelgeKaydi): string => b.bagli?.parcaNo ?? '';

// Belgeler sekmesi: parçanın kendi belgeleri ve parça numarasıyla kayıtlara eklenmiş belgeler.
export function parcaBelgeleri(veri: KmVerisi, p: ParcaOzeti): { kendi: BelgeKaydi[]; kayitlarda: BelgeKaydi[] } {
  const kimlikler = new Set([parcaKimligi(p.no), ...p.kartlar]);
  const kendiMi = (b: BelgeKaydi) => b.bagli?.col === 'parca' && kimlikler.has(b.bagli.id);
  const ilgili = veri.belge.filter((b) => b.bagli && (parcaAnahtari(bagParcaNo(b)) === p.k || kendiMi(b)));
  return { kendi: ilgili.filter(kendiMi), kayitlarda: ilgili.filter((b) => !kendiMi(b)) };
}

export const balonSayisi = (p: ParcaOzeti): number => p.cizim.reduce((a, d) => a + (d.balonlar ?? []).length, 0);

export const PARCA_SUZGEC_ADI = { tumu: 'Tümü', olcu: 'Ölçüsü yok', ppap: 'PPAP açık', ncr: 'Açık uygunsuzluk' } as const;
export type ParcaSuzgeci = keyof typeof PARCA_SUZGEC_ADI;
export const PARCA_SUZGECLERI = Object.keys(PARCA_SUZGEC_ADI) as ParcaSuzgeci[];
export const parcaSuzgeciOku = (d: string | null): ParcaSuzgeci => PARCA_SUZGECLERI.find((s) => s === d) ?? 'tumu';
export const ppapAcikMi = (d: Pick<PpapDosyaOzeti, 'pswDurumu'>): boolean => d.pswDurumu !== 'onaylandi' && d.pswDurumu !== 'ret';
export const parcaUyar = (p: { olcu: number | null; ppap: Pick<PpapDosyaOzeti, 'pswDurumu'> | null; acikOlay: number }, s: ParcaSuzgeci): boolean =>
  s === 'tumu' || (s === 'olcu' ? p.olcu === 0 : s === 'ppap' ? p.ppap !== null && ppapAcikMi(p.ppap) : p.acikOlay > 0);
export const sinifKritikMi = (sinif: string): boolean => sinif.toLocaleLowerCase('tr').includes('kritik');

// Parçanın dosyaları yeniden eskiye; listede açık olan yeğlenir. Malzeme kartına bağlanmamış parça numarasıyla bulunur.
export const parcaninDosyalari = <D extends Pick<PpapDosyaOzeti, 'id' | 'malzemeNo' | 'parcaKodu'>>(l: readonly D[], p: Pick<ParcaOzeti, 'k' | 'meta'>): D[] =>
  l.filter((d) => (p.meta?.malzemeNo === undefined ? d.parcaKodu !== null && parcaAnahtari(d.parcaKodu) === p.k : d.malzemeNo === p.meta.malzemeNo)).sort((a, b) => b.id - a.id);

// Önce yürürlükteki revizyon, onda en çok ölçülü resim.
export const etkinResimler = (l: readonly KmResim[]): KmResim[] =>
  l.filter((r) => r.aktif).sort((a, b) => Number(a.eski ?? false) - Number(b.eski ?? false) || b.balonlar.length - a.balonlar.length || b.id - a.id);
export const guncelRevizyon = (l: readonly KmResim[]): string => etkinResimler(l).find((r) => r.eski !== true && r.tur === 'resim' && r.revizyon)?.revizyon ?? '';

export const PARCA_SEKMELERI = { olcu: 'Ölçüler ve resim', muayene: 'Muayeneler', ncr: 'Uygunsuzluk', ppap: 'PPAP', analiz: 'Ölçüm analizi', belge: 'Belgeler' } as const;
export type ParcaSekmesi = keyof typeof PARCA_SEKMELERI;
export const parcaSekmesiOku = (d: string | null): ParcaSekmesi => (Object.keys(PARCA_SEKMELERI) as ParcaSekmesi[]).find((s) => s === d) ?? 'olcu';
