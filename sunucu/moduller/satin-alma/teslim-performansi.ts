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
import { performansAnahtariCoz } from './kurallar.ts';
import { kokNedenSil, kokNedenYaz, kokNedenleriOku, performansSatiriBul, performansSatirlari } from './sorgular.ts';

// 4324 a (D2): tedarikçi teslim performansı, müşteri tarafıyla aynı kural (paylasilan/otif.ts). Fiili gün mal kabul günüdür (satın alma
// teslim kaydı, tesis günü); eksi kayıt (düzeltme, iade) net teslimi düşürür, fiili günü taşımaz.

export async function teslimPerformansi(db: Db, q: TeslimPerformansiSorgusu, simdi: number = Date.now()): Promise<TeslimPerformansiCevabi> {
  const rapor = q.rapor ?? tesisGunu(simdi);
  const satirlar = await performansSatirlari(db, { baslangic: q.baslangic, bitis: q.bitis, firmaId: q.firmaId ?? null });
  const firmalar = await firmaAdlari(db, satirlar.flatMap((s) => (s.firmaId === null ? [] : [s.firmaId])));
  const kokler = new Map((await kokNedenleriOku(db, satirlar.map((s) => s.id))).map((x) => [x.satirId, x]));
  const kartlar = await malzemeOzetleri(db, satirlar.flatMap((s) => (s.malzemeNo === null ? [] : [s.malzemeNo])));
  // Kural 2: erken sınır sistem ayarıdır; boş (varsayılan) = sınır yok.
  const ayar = { rapor, erkenSinirGun: await sistemAyariOku(db, 'satin-alma.teslim-erken-sinir-gun') };
  const sonuclar: OtifSatirSonucu[] = [];
  const cikti = satirlar.map((s) => {
    const teslimler = s.teslimler.map((x) => ({ gun: tesisGunu(Date.parse(x.zaman)), adet: x.miktar }));
    const r = otifSatiri({ miktar: s.miktar, termin: s.termin, teslimler }, ayar);
    sonuclar.push(r);
    const kart = s.malzemeNo === null ? undefined : kartlar.get(s.malzemeNo);
    const kok = kokler.get(s.id);
    return {
      anahtar: `satir:${String(s.id)}`, belgeId: s.talepId, belgeNo: s.siparisNo, kalemSira: s.kalemSira, takvimSira: null,
      firma: { id: s.firmaId, ad: (s.firmaId === null ? undefined : firmalar.get(s.firmaId)) ?? s.tedarikciAdi },
      malzeme: { no: s.malzemeNo, kod: kart?.kod ?? null, ad: kart?.ad ?? s.kalemAdi },
      miktar: s.miktar.includes('.') ? s.miktar.replace(/\.?0+$/, '') : s.miktar, termin: s.termin, fiiliGun: r.fiiliGun, teslimEdilen: r.teslimEdilen, sapmaGun: r.sapmaGun,
      otd: r.otd, inFull: r.inFull, otif: r.otif, suruyor: r.suruyor,
      kokNeden: kok === undefined ? null : { kod: kok.kod as GecikmeNedeni, aciklama: kok.aciklama, terminDegisti: kok.termin !== s.termin },
    };
  });
  return { rapor, satirlar: cikti, ozet: otifOzeti(sonuclar), pareto: kokNedenParetosu(cikti, GECIKME_NEDENLERI) };
}

// 4324 D4: kök neden yazma ve kaldırma (satin-alma.yaz). Satır ölçülen siparişin satırı olmalı (404); termin o anki ölçü termininin kopyası.
export async function kokNedenYazIsle(db: Db, kullanici: Kullanici, g: KokNedenYazGovdesi): Promise<KokNedenYazCevabi> {
  const id = performansAnahtariCoz(g.anahtar);
  const satir = id === null ? null : await performansSatiriBul(db, id);
  if (satir === null || satir.termin === null) throw bulunamadi('Teslim satırı bulunamadı ya da ölçülmüyor.');
  if (g.kod === null) {
    await kokNedenSil(db, satir);
    return { kokNeden: null };
  }
  const aciklama = g.aciklama ?? null;
  await kokNedenYaz(db, { ...satir, termin: satir.termin }, g.kod, aciklama, kullanici.id);
  return { kokNeden: { kod: g.kod, aciklama, terminDegisti: false } };
}
