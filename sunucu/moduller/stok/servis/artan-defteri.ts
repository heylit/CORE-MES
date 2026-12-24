import type { Db } from '#cekirdek/db.ts';
import { kapananAileler } from '../../uretim-emirleri/disari.ts';
import { artanPaylari, type ArtanDevri, type ArtanHareketi, type ArtanPayi } from '../artan-kurallar.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi, emirleriyle } from './kol-emri.ts';

// 4985: bitmiş işlerden artan işlenmiş parça, satır satır (kurallar: artanPaylari). Lotu bir emrin olan satır burada yoktur: o parça lotun emrinindir.
type Yer = Omit<sorgular.ArtanYeri, 'statuId' | 'kaliteDurumu'> & { statuId: number | null; kaliteDurumu?: sorgular.ArtanYeri['kaliteDurumu'] };
export type ArtanDefteri = (x: Yer) => readonly ArtanPayi[];
const satirNo = (x: Yer): string => [x.malzemeId, x.statuId, x.konumId, x.partiId, x.kaliteDurumu ?? 'serbest'].join(':');
const urunVeHal = (satir: string): string => satir.split(':', 2).join(':');

export async function artanDefteri(db: Db, malzemeler: readonly number[]): Promise<ArtanDefteri> {
  const ham = malzemeler.length === 0 ? [] : await sorgular.artanHareketleri(db, [...new Set(malzemeler)]);
  const emirler = [...new Set(ham.flatMap((h) => [h.uretimEmriId ?? [], h.yeniEmirId ?? []].flat()))];
  if (emirler.length === 0) return () => [];
  // Emre katılmış kolun parçası katıldığı emrindir.
  const ana = new Map((await emirleriyle(db, emirler.map((e) => ({ asil: e, uretimEmriId: e })))).map((x) => [x.asil, x.uretimEmriId]));
  const kapananlar = await kapananAileler(db, [...ana.values()]);
  if (kapananlar.length === 0) return () => [];
  const { ustleri } = await emirAilesi(db, [...new Set(ana.values())]);
  const hareketler = ham.map((h): ArtanHareketi | ArtanDevri => {
    const [kaynak, hedef] = [h.kaynak, h.hedef].map((u) => (u === null ? null : satirNo({ malzemeId: h.malzemeId, ...u })));
    const emirId = h.uretimEmriId === null ? null : ana.get(h.uretimEmriId)!;
    return h.yeniEmirId === null ? { emirId, kaynak: kaynak!, hedef: hedef!, miktar: binde(h.miktar), eksi: h.eksi } : { satir: kaynak!, eskiEmirId: emirId!, yeniEmirId: ana.get(h.yeniEmirId)!, miktar: binde(h.miktar) };
  });
  const paylar = artanPaylari(hareketler, kapananlar, urunVeHal, ustleri);
  return (x) => (x.statuId === null ? [] : paylar.get(satirNo(x)) ?? []);
}
