import type { Db } from '#cekirdek/db.ts';
import { otifOzeti, otifSatiri, type OtifSatirSonucu } from '#paylasilan/otif.ts';
import type { TeslimPerformansiCevabi, TeslimPerformansiSorgusu } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { performansSatirlari } from './sorgular.ts';

// 4324 a (D2): tedarikçi teslim performansı, müşteri tarafıyla aynı kural (paylasilan/otif.ts). Fiili gün mal kabul günüdür (satın alma
// teslim kaydı, tesis günü); eksi kayıt (düzeltme, iade) net teslimi düşürür, fiili günü taşımaz.

export async function teslimPerformansi(db: Db, q: TeslimPerformansiSorgusu, simdi: number = Date.now()): Promise<TeslimPerformansiCevabi> {
  const rapor = q.rapor ?? tesisGunu(simdi);
  const satirlar = await performansSatirlari(db, { baslangic: q.baslangic, bitis: q.bitis, firmaId: q.firmaId ?? null });
  const firmalar = await firmaAdlari(db, satirlar.flatMap((s) => (s.firmaId === null ? [] : [s.firmaId])));
  const kartlar = await malzemeOzetleri(db, satirlar.flatMap((s) => (s.malzemeNo === null ? [] : [s.malzemeNo])));
  // Kural 2: erken sınır sistem ayarıdır; boş (varsayılan) = sınır yok.
  const ayar = { rapor, erkenSinirGun: await sistemAyariOku(db, 'satin-alma.teslim-erken-sinir-gun') };
  const sonuclar: OtifSatirSonucu[] = [];
  const cikti = satirlar.map((s) => {
    const teslimler = s.teslimler.map((x) => ({ gun: tesisGunu(Date.parse(x.zaman)), adet: x.miktar }));
    const r = otifSatiri({ miktar: s.miktar, termin: s.termin, teslimler }, ayar);
    sonuclar.push(r);
    const kart = s.malzemeNo === null ? undefined : kartlar.get(s.malzemeNo);
    return {
      anahtar: `satir:${String(s.id)}`, belgeId: s.talepId, belgeNo: s.siparisNo, kalemSira: s.kalemSira, takvimSira: null,
      firma: { id: s.firmaId, ad: (s.firmaId === null ? undefined : firmalar.get(s.firmaId)) ?? s.tedarikciAdi },
      malzeme: { no: s.malzemeNo, kod: kart?.kod ?? null, ad: kart?.ad ?? s.kalemAdi },
      miktar: s.miktar.includes('.') ? s.miktar.replace(/\.?0+$/, '') : s.miktar, termin: s.termin, fiiliGun: r.fiiliGun, teslimEdilen: r.teslimEdilen, sapmaGun: r.sapmaGun,
      otd: r.otd, inFull: r.inFull, otif: r.otif,
    };
  });
  return { rapor, satirlar: cikti, ozet: otifOzeti(sonuclar) };
}
