import type { Db } from '#cekirdek/db.ts';
import type { MalzemeMaliyetSatiri } from '#paylasilan/sozlesme/finans.ts';
import { maliyetHepsi } from '../sorgular.ts';
import { malzemeMaliyetListesi, type KullanilanFiyatlar, type MalzemeKarti } from './kurallar.ts';

// Kartlar Malzemeler'den, rota bilgisi Rota'dan, kullanılan fiyat Satın Alma'dan gelir; hepsi finanstan üst kattadır (ADR 0006), çözücü kablolamada bağlanır.
// aktifler: aktif kartlar (sınırlı, kesildi); rotali: aktiflerden yürürlükte Standart rotası olanlar; digerleri: verilen
// maliyetli kimliklerden aktif listede olmayanların kartı (pasif ya da iptal). fiyatlar: rotasız ve maliyetsiz aktif kartların hesaplarda kullanılan fiyatı.
export type MalzemeKartlariCozucusu = (db: Db, maliyetliIdler: readonly number[]) => Promise<{
  aktifler: MalzemeKarti[]; kesildi: boolean; rotali: ReadonlySet<number>; digerleri: ReadonlyMap<number, MalzemeKarti>; fiyatlar: KullanilanFiyatlar;
}>;
let kartCozucusu: MalzemeKartlariCozucusu | null = null;
export const malzemeKartlariCozucusuKaydet = (c: MalzemeKartlariCozucusu | null): void => { kartCozucusu = c; };

// 4106 (a): Finans'ın malzeme birim maliyeti ekranı; maliyet finanstadır.
export async function malzemeMaliyetleri(db: Db): Promise<{ satirlar: MalzemeMaliyetSatiri[]; kesildi: boolean }> {
  if (kartCozucusu === null) throw new Error('Malzeme kartı çözücüsü bağlı değil (sunucu/kablolama/finans.ts).');
  const maliyetler = await maliyetHepsi(db, 'malzeme');
  const k = await kartCozucusu(db, maliyetler.map((m) => m.anahtar));
  return { satirlar: malzemeMaliyetListesi(k.aktifler, k.rotali, maliyetler, k.digerleri, k.fiyatlar), kesildi: k.kesildi };
}
