import type { Db } from '#cekirdek/db.ts';
import { kategoriKalemi } from '#paylasilan/finans-motor/donustur.ts';
import type { ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { GecerliButce } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { gideriBol, type SatinAlmaPayi } from './kurallar.ts';
import { siparisliBelgeler, type SiparisliBelgeSatiri } from './sorgular.ts';

// Finans satın almayı ithal edemez; faturanın sipariş satırlarına dağılımı ve faturalanmamış sipariş tutarı kablolamadan gelir.
export interface AlimDagilimi {
  paylar: ReadonlyMap<number, SatinAlmaPayi & { kaynak: 'esleme' | 'kismi' | 'siparis' | 'dagitilamadi' }>;
  baglananlar: readonly { satirId: number; birimNo: number | null; kalem: ButceGiderKalemi | null; firmaId: number | null; siparisNo: string; termin: string | null; teslimBitti: boolean; tl: number | null; durum: 'acik' | 'faturasi_baglanmamis'; faturasiEksik: boolean; yaklasik: boolean }[];
  // Departmanı olmayan satın alma birimleri: alımları birimsiz görünür.
  eslenmemisBirim: number;
}
export type AlimDagilimiCozucusu = (db: Db, belgeler: readonly SiparisliBelgeSatiri[], bugun: string) => Promise<AlimDagilimi>;
let cozucu: AlimDagilimiCozucusu | null = null;
export const alimDagilimiCozucusuKaydet = (c: AlimDagilimiCozucusu | null): void => { cozucu = c; };
export async function alimDagilimi(db: Db, bugun: string): Promise<AlimDagilimi & { belgeler: SiparisliBelgeSatiri[] }> {
  const belgeler = await siparisliBelgeler(db);
  return { belgeler, ...(cozucu === null ? { paylar: new Map(), baglananlar: [], eslenmemisBirim: 0 } : await cozucu(db, belgeler, bugun)) };
}

// Bütçe ekranı belgenin tamamını tek kaleme yazar; siparişinin satırları başka kaleme gidiyorsa raporla aynı payları kullanır. Birim
// bilinçle taşınmaz: bu cevabı finansı okuyan herkes alır.
export async function kalemPaylari(db: Db, bugun: string): Promise<GecerliButce['kalemPaylari']> {
  const { belgeler, paylar } = await alimDagilimi(db, bugun);
  return belgeler.flatMap((b) => {
    const dagilim = paylar.get(b.belgeId);
    const kendi = b.kalem ?? kategoriKalemi(b.kategori);
    if (dagilim === undefined || kendi === null) return [];
    const toplam = new Map<ButceGiderKalemi | null, number>();
    for (const p of gideriBol({ ay: 1, tutar: b.kdvHaricTutar, kur: b.kur, iade: false, birimNo: null, kalem: kendi, dagilim })) toplam.set(p.kalem, (toplam.get(p.kalem) ?? 0) + p.kurus);
    if ([...toplam.keys()].every((k) => k === kendi)) return [];
    return [{ belgeId: b.belgeId, paylar: [...toplam].map(([kalem, kurus]) => ({ kalem, kurus })) }];
  });
}
