import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kokNedenParetosu, otifOzeti, otifSatiri, type OtifSatirSonucu } from '#paylasilan/otif.ts';
import { GECIKME_NEDENLERI, type GecikmeNedeni } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import type { KokNedenYazCevabi, KokNedenYazGovdesi, TeslimPerformansiCevabi, TeslimPerformansiSorgusu } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { performansAnahtariCoz, teslimBirimleri } from './kurallar.ts';
import { kokNedenSil, kokNedenYaz, kokNedenleriOku, performansBirimiBul, performansKalemleri } from './sorgular.ts';

// 4324 a (D1): müşteri siparişi teslim performansı. Fiili sevk depo çıkışıdır (sevkiyat); ürün çıkışı emrin satırına ve takvim satırına,
// sipariş kalemi çıkışı kendi satırına bağlanır. Sevkiyat ve üretim emirleri siparişleri ithal eder; okuma çözücüyle gelir (kablolama.ts).
export interface TeslimSevki { satirId: number; takvimId: number | null; adet: string; gun: string }
export type TeslimSevkiCozucusu = (db: Db, satirIdleri: readonly number[]) => Promise<TeslimSevki[]>;

let cozucu: TeslimSevkiCozucusu | null = null;
export function teslimSevkiCozucusuKaydet(c: TeslimSevkiCozucusu | null): void { cozucu = c; }
// 4895: adedin alt sınırı aynı depo çıkışlarından okunur.
export async function teslimSevkleriniOku(db: Db, satirIdleri: readonly number[]): Promise<TeslimSevki[]> {
  if (cozucu === null) throw new Error('Siparişin depo çıkışları için sevk çözücüsü kayıtlı değil (kablolama.ts).');
  return cozucu(db, satirIdleri);
}


export async function teslimPerformansi(db: Db, q: TeslimPerformansiSorgusu, simdi: number = Date.now()): Promise<TeslimPerformansiCevabi> {
  if (cozucu === null) throw new Error('Teslim performansı için sevk çözücüsü kayıtlı değil (kablolama.ts).');
  const rapor = q.rapor ?? tesisGunu(simdi);
  const kalemler = await performansKalemleri(db, { baslangic: q.baslangic, bitis: q.bitis, firmaId: q.firmaId ?? null });
  const sevkler = await cozucu(db, kalemler.map((k) => k.id));
  const firmalar = await firmaAdlari(db, kalemler.map((k) => k.firmaId));
  const kartlar = await malzemeOzetleri(db, kalemler.map((k) => k.malzemeNo));
  const kokler = new Map((await kokNedenleriOku(db, kalemler.map((k) => k.siparisId))).map((x) => [`${String(x.siparisId)}:${String(x.kalemSira)}:${String(x.takvimSira)}`, x]));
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
        const kok = kokler.get(`${String(k.siparisId)}:${String(k.sira)}:${String(b.takvimSira ?? 0)}`);
        return {
          anahtar: b.takvimId === null ? `kalem:${String(k.id)}` : `takvim:${String(b.takvimId)}`, belgeId: k.siparisId, belgeNo: k.siparisNo, kalemSira: k.sira,
          takvimSira: b.takvimSira, firma: { id: k.firmaId, ad: firmalar.get(k.firmaId) ?? null },
          malzeme: { no: k.malzemeNo, kod: kart?.kod ?? null, ad: kart?.ad ?? null }, miktar: b.miktar, termin: b.termin,
          fiiliGun: s.fiiliGun, teslimEdilen: s.teslimEdilen, sapmaGun: s.sapmaGun, otd: s.otd, inFull: s.inFull, otif: s.otif, suruyor: s.suruyor,
          kokNeden: kok === undefined ? null : { kod: kok.kod as GecikmeNedeni, aciklama: kok.aciklama, terminDegisti: kok.termin !== b.termin },
        };
      });
  });
  return { rapor, satirlar, ozet: otifOzeti(sonuclar), pareto: kokNedenParetosu(satirlar, GECIKME_NEDENLERI) };
}

// 4324 D4: kök neden yazma ve kaldırma (siparisler.yaz). Satır ölçülen siparişin birimi olmalı (taslak, iptal, silinmiş: 404); termin
// o anki ölçü terminidir (kopya), termini olmayan birim yazılamaz (ölçülmez).
export async function kokNedenYazIsle(db: Db, kullanici: Kullanici, g: KokNedenYazGovdesi): Promise<KokNedenYazCevabi> {
  const a = performansAnahtariCoz(g.anahtar);
  const birim = a === null ? null : await performansBirimiBul(db, a.tur, a.id);
  if (birim === null || birim.termin === null) throw bulunamadi('Teslim satırı bulunamadı ya da ölçülmüyor.');
  if (g.kod === null) {
    await kokNedenSil(db, birim);
    return { kokNeden: null };
  }
  const aciklama = g.aciklama ?? null;
  await kokNedenYaz(db, { ...birim, termin: birim.termin }, g.kod, aciklama, kullanici.id);
  return { kokNeden: { kod: g.kod, aciklama, terminDegisti: false } };
}
