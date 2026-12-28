import { yururluktekiParcaRevizyonlari } from '../moduller/degisiklik-yonetimi/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import { bayatSatinAlmaTerminiYansit, canliPlan, canliPlanIhtiyaclari } from '../moduller/plan/disari.ts';
import { emirIhtiyaciCozucusu, giristeBekleyenCozucusu, fasonCikisCozucusu, fasonKabulCozucusu, satisSiparisiKalemCozucusu, alimDinle, terminDinle as satinAlmaTerminDinle, gkkKarariCozucusu, gkkDurumuCozucusu, kaliteDurumuCozucusu, degerlendirmeDurumuCozucusu, onayliListeCozucusu, parcaRevizyonuCozucusu as siparisParcaRevizyonuCozucusu, isEmriSartnamesiCozucusu, fasonKonumuCozucusu, fasonDonenKartCozucusu, fasonGidisiCozucusu, planIhtiyaciCozucusu, planlananGidisCozucusu, emirKartKullanimiCozucusu, stokMiktariCozucusu, stokYokCozucusu, tuketimSerisiCozucusu, siparisLogoIzCozucusu, logodaKalanSatirOkuyucuKaydet } from '../moduller/satin-alma/disari.ts';
import { logoGidenIzleri, siparisinLogodaKalanSatiri } from '../moduller/logo/disari.ts';
import { emirIhtiyaclari } from '../moduller/recete-rota/disari.ts';
import { isEmriSartnameleri } from '../moduller/rota/disari.ts';
import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import { satinAlinacakKalemler } from '../moduller/siparisler/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `satin-alma` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function satinAlmaBaglari(): Bag[] {
  return [
    bag('parça revizyonu -> sipariş satırı', siparisParcaRevizyonuCozucusu, yururluktekiParcaRevizyonlari),
    bag('iş emrine sabitlenen şartnameler -> tedarikçi belgesi', isEmriSartnamesiCozucusu, isEmriSartnameleri),
    bag('stok yok istekleri -> satın alma', stokYokCozucusu, stok.stokYokIstekleri),
    bag('sipariş "Satın al" kalemleri -> satın alma ön talebi', satisSiparisiKalemCozucusu, satinAlinacakKalemler),
    bag('satın alma termini -> plan bayat işareti', satinAlmaTerminDinle, bayatSatinAlmaTerminiYansit),
    bag('stok değer grupları -> satın alma kg stok değeri', stokMiktariCozucusu, stok.degerGrubuToplamlari),
    bag('stok tüketim serisi -> satın alma analizi', tuketimSerisiCozucusu, stok.tuketimSerisi),
    // 3437-3b-3b: alternatifli sipariş emrin bileşenini ikame etmeden önce emirde istenen karttan sarf ve ayırma olmadığını sorar.
    bag('stok emir kart kullanımı -> satın alma alternatif ikamesi', emirKartKullanimiCozucusu, async (db: Db, emirId: number, malzemeNo: number) => ({
      netSarf: await stok.emirdeKullanilan(db, emirId, malzemeNo),
      rezerve: (await stok.emrinRezerveleri(db, emirId)).get(malzemeNo) ?? '0',
    })),
    bag('alım -> sevkiyat', alimDinle, sevkiyat.alimYansit),
    bag('kalite onay durumu -> satın alma siparişi', kaliteDurumuCozucusu, kaliteMerkezi.tedarikciOnayDurumlari),
    bag('tedarikçi değerlendirme durumu -> satın alma sipariş reddi', degerlendirmeDurumuCozucusu, async (db: Db, firmaIdler: readonly number[]) =>
      new Map([...(await kaliteMerkezi.tedarikciDegerlendirmeDurumlari(db, firmaIdler))].map(([id, d]) => [id, d.durum]))),
    bag('GKK kararı -> satın alma teslim kalitesi', gkkKarariCozucusu, kaliteMerkezi.girisOzetleri),
    bag('GKK bekleyen -> satın alma teslim kalitesi', gkkDurumuCozucusu, kaliteMerkezi.girisDurumlari),
    bag('kalite onaylı liste -> satın alma onaylı liste ve teklif rehberi', onayliListeCozucusu, kaliteMerkezi.onayliListe),
    bag('canlı plan -> dış operasyonlarda planlanan gidiş', planlananGidisCozucusu, canliPlan),
    bag('canlı planın malzeme eksiği -> satın alma ön talebi ve termin takibi', planIhtiyaciCozucusu, canliPlanIhtiyaclari),
    bag('emirlerin malzeme ihtiyacı -> talepte emir önerisi', emirIhtiyaciCozucusu, emirIhtiyaclari),
    bag('girişte karar bekleyen mal -> talepte emir önerisi', giristeBekleyenCozucusu, async (db: Db) =>
      new Map((await stok.girisKontroluSatirlari(db, null)).map((x) => [x.malKabulSatirId, Number(x.bekleyen)]))),
    bag('stok fason kutusu -> dış operasyondan mal kabul', fasonKonumuCozucusu, stok.firmaFasonKonumlari),
    bag('fason gidişinin depo çıkışı -> satın alma siparişinin fason sekmesi', fasonCikisCozucusu, sevkiyat.fasonGidisCikislari),
    bag('fason dönüşünün mal kabulü -> satın alma siparişinin fason sekmesi', fasonKabulCozucusu, stok.fasonDonusBelgeleri),
    bag('fason adımından dönen kart -> satın alma fason ön talebi', fasonDonenKartCozucusu, stok.fasonDonenKartlari),
    // 4658 D2 (Risk 2): parçası fasona gitmiş siparişin düzenlemesi durur; gidiş adedi üretim emrinin fason hesabıdır (fasonGonderimleri).
    bag('fason gidişi -> satın alma sipariş düzenlemesi', fasonGidisiCozucusu, async (db: Db, isEmriIdleri: readonly number[]) => {
      const ozetler = await uretimEmirleri.isEmriOzetleri(db, isEmriIdleri);
      const gonderim = await uretimEmirleri.fasonGonderimleri(db, [...ozetler].map(([isEmriId, o]) => ({ isEmriId, uretimEmriId: o.uretimEmriId, adet: 0 })));
      return new Set([...gonderim].filter(([, g]) => g.gonderilen > 0).map(([id]) => id));
    }),
    // 4217 D2b (Risk 7): gönderimi başlamış sipariş gruplanmaz, giden izi olan grup ayrılmaz.
    bag('Logo giden izi -> satın alma sipariş grubu', siparisLogoIzCozucusu, logoGidenIzleri),
    // 4763: Logo'da satırı kalan siparişin emri "EKSİK BELGE" basılır ve tedarikçiye gönderilmez.
    bag('Logo\'da kalan satır -> satın alma sipariş emri', logodaKalanSatirOkuyucuKaydet, siparisinLogodaKalanSatiri && ((db: Db, siparisId: number) => siparisinLogodaKalanSatiri(db, 'satin-alma-siparisi', siparisId))),
  ];
}
