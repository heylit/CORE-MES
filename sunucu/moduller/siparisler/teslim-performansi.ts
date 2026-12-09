import type { Db } from '#cekirdek/db.ts';
import { otifOzeti, otifSatiri, type OtifSatirSonucu } from '#paylasilan/otif.ts';
import type { TeslimPerformansiCevabi, TeslimPerformansiSorgusu } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { teslimBirimleri } from './kurallar.ts';
import { performansKalemleri } from './sorgular.ts';

// 4324 a (D1): müşteri siparişi teslim performansı. Fiili sevk depo çıkışıdır (sevkiyat); ürün çıkışı emrin satırına ve takvim satırına,
// sipariş kalemi çıkışı kendi satırına bağlanır. Sevkiyat ve üretim emirleri siparişleri ithal eder; okuma çözücüyle gelir (kablolama.ts).
export interface TeslimSevki { satirId: number; takvimId: number | null; adet: string; gun: string }
export type TeslimSevkiCozucusu = (db: Db, satirIdleri: readonly number[]) => Promise<TeslimSevki[]>;

let cozucu: TeslimSevkiCozucusu | null = null;
export function teslimSevkiCozucusuKaydet(c: TeslimSevkiCozucusu | null): void { cozucu = c; }


export async function teslimPerformansi(db: Db, q: TeslimPerformansiSorgusu, simdi: number = Date.now()): Promise<TeslimPerformansiCevabi> {
  if (cozucu === null) throw new Error('Teslim performansı için sevk çözücüsü kayıtlı değil (kablolama.ts).');
  const rapor = q.rapor ?? tesisGunu(simdi);
  const kalemler = await performansKalemleri(db, { baslangic: q.baslangic, bitis: q.bitis, firmaId: q.firmaId ?? null });
  const sevkler = await cozucu(db, kalemler.map((k) => k.id));
  const firmalar = await firmaAdlari(db, kalemler.map((k) => k.firmaId));
  const kartlar = await malzemeOzetleri(db, kalemler.map((k) => k.malzemeNo));
  // Kural 2: erken sınır sistem ayarıdır; boş (varsayılan) = sınır yok.
  const ayar = { rapor, erkenSinirGun: await sistemAyariOku(db, 'siparisler.teslim-erken-sinir-gun') };
  const sonuclar: OtifSatirSonucu[] = [];
  const satirlar = kalemler.flatMap((k) => {
    const kart = kartlar.get(k.malzemeNo);
    return teslimBirimleri(k, sevkler.filter((x) => x.satirId === k.id))
      .filter((b) => b.termin !== null && b.termin >= q.baslangic && b.termin <= q.bitis)
      .sort((a, b) => (a.takvimSira ?? 0) - (b.takvimSira ?? 0))
      .map((b) => {
        const s = otifSatiri(b, ayar);
        sonuclar.push(s);
        return {
          anahtar: b.takvimId === null ? `kalem:${String(k.id)}` : `takvim:${String(b.takvimId)}`, belgeId: k.siparisId, belgeNo: k.siparisNo, kalemSira: k.sira,
          takvimSira: b.takvimSira, firma: { id: k.firmaId, ad: firmalar.get(k.firmaId) ?? null },
          malzeme: { no: k.malzemeNo, kod: kart?.kod ?? null, ad: kart?.ad ?? null }, miktar: b.miktar, termin: b.termin,
          fiiliGun: s.fiiliGun, teslimEdilen: s.teslimEdilen, sapmaGun: s.sapmaGun, otd: s.otd, inFull: s.inFull, otif: s.otif,
        };
      });
  });
  return { rapor, satirlar, ozet: otifOzeti(sonuclar) };
}
