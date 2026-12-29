import type { Db } from '#cekirdek/db.ts';
import { binde } from '../kurallar.ts';
import { kararinHareketiMi } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { statuler } from './uretim.ts';

// 5399: uygunsuzluğun kendi ayırdığı parça ve lotta kalan. Salt okur.

// parca: adımdan geçmiş parçanın adı; işlenmemişte null.
export interface UygunsuzlukAyirmasi { hareketId: number; partiId: number; uretimEmriId: number | null; parca: string | null; miktar: bigint }
export interface LottaKalan { partiId: number; parca: string | null; miktar: bigint; yolda: bigint }

const parcaAdlari = async (db: Db, satirlar: readonly { statuId: number | null }[]): Promise<(statuId: number | null) => string | null> => {
  if (satirlar.every((s) => s.statuId === null)) return () => null;
  const adlar = new Map((await statuler(db)).statuler.map((s) => [s.id, s.ad]));
  return (statuId) => (statuId === null ? null : adlar.get(statuId) ?? 'işlenmiş');
};

// Kapanışta bırakılanın miktarı eksidir. Parça sonradan kullanılsa, reddedilse ya da lot değiştirse de ilk lotunda ayrılmış sayılır.
export async function uygunsuzlukAyirmalari(db: Db, hareketIdler: readonly number[]): Promise<UygunsuzlukAyirmasi[]> {
  if (hareketIdler.length === 0) return [];
  const satirlar = (await sorgular.kirmiziyaCevirenler(db, hareketIdler)).filter((h) => !kararinHareketiMi(h.aciklama));
  const adi = await parcaAdlari(db, satirlar);
  return satirlar.map((h) => ({ hareketId: h.id, partiId: h.partiId, uretimEmriId: h.uretimEmriId, parca: adi(h.statuId), miktar: h.ayiran ? binde(h.miktar) : -binde(h.miktar) }));
}

// Kırmızı olmayan parça; yoldaki teslime ayrılan ayrıca.
export async function lotlardaKalan(db: Db, partiIdler: readonly number[]): Promise<LottaKalan[]> {
  if (partiIdler.length === 0) return [];
  const satirlar = await sorgular.partilerinRedOlmayani(db, partiIdler);
  const adi = await parcaAdlari(db, satirlar);
  return satirlar.map((s) => ({ partiId: s.partiId, parca: adi(s.statuId), miktar: binde(s.miktar) - binde(s.yolda), yolda: binde(s.yolda) }));
}
