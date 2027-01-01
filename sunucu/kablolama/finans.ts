import { alimDagilimiCozucusu, butceBirimCozucusu, butceOnayIsi, dolayliPersonelCozucusu, emilmeyenDogrudanCozucusu, firmaSevkiOzetiCozucusu, genelGiderOraniCozucusu, malzemeKartlariCozucusu, projeMasrafiCozucusu, satisSevkleriCozucusu, satisSiparisleriCozucusu, sevkIsiOzetiCozucusu, siparisOzetiCozucusu, stokCikisiCozucusu, yonetilenBirimCozucusu } from '../moduller/finans/disari.ts';
import type { MalzemeKarti } from '../moduller/finans/disari.ts';
import * as ik from '../moduller/ik/disari.ts';
import * as malzemeler from '../moduller/malzemeler/disari.ts';
import { projedeSayilanBelgeler } from '../moduller/proje-maliyet/disari.ts';
import { alimButceDagilimi, belgeGenelGiderOranlari, butceKaydiAl, malzemeBirimFiyatlari } from '../moduller/satin-alma/disari.ts';
import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import { siparisAyrintisi, siparisListesi, yerineGidenKalemler } from '../moduller/siparisler/disari.ts';
import * as rota from '../moduller/rota/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { siparisListesiSorgusu } from '#paylasilan/sozlesme/siparisler.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

const MALZEME_MALIYETI_KART_SINIRI = 2000;

// `finans` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function finansBaglari(): Bag[] {
  return [
    bag('projede sayılan belgeler -> finans genel gider', projeMasrafiCozucusu, projedeSayilanBelgeler),
    bag('emirsiz stok çıkışı -> finans genel gider', stokCikisiCozucusu, stok.emirsizCikisTutari),
    // Siparişler bulunmayan siparişte 404 atar; finans bunu "yok" (null) olarak alır.
    bag('sipariş özeti -> finans satış faturası', siparisOzetiCozucusu, siparisAyrintisi && (async (db: Db, id: number) => {
      try {
        const s = await siparisAyrintisi(db, id);
        return { durum: s.durum, firmaId: s.firmaId };
      } catch (h) {
        if (h instanceof UygulamaHatasi && h.durum === 404) return null;
        throw h;
      }
    })),
    bag('sevk işi özeti -> finans satış faturası', sevkIsiOzetiCozucusu, sevkiyat.sevkIsiOzeti),
    bag('firmanın aldığı kalem özeti -> finans satış faturası', firmaSevkiOzetiCozucusu, sevkiyat.firmaSevkiOzeti),
    // 2642 b, 2646 a: siparişli faturanın genel gider oranı satın almanın satır yolundan (Mimar K1, çekme modeli).
    bag('fatura genel gider oranı -> finans genel gider önerisi', genelGiderOraniCozucusu, belgeGenelGiderOranlari),
    bag('sipariş sevkleri -> finans satış formu', satisSevkleriCozucusu, async (db: Db, siparisId: number) => {
      const sevkler = await sevkiyat.siparisinSevkleri(db, siparisId);
      const kartlar = await malzemeler.malzemeOzetleri(db, sevkler.flatMap((s) => (s.malzemeNo === null ? [] : [s.malzemeNo])));
      const yerine = await yerineGidenKalemler(db, (await siparisAyrintisi(db, siparisId)).satirlar.map((k) => k.id));
      return sevkler.map((s) => {
        const k = s.malzemeNo === null ? undefined : kartlar.get(s.malzemeNo);
        return { ...s, malzemeAd: k?.ad ?? null, birim: k?.birim ?? null, iadeYerine: yerine.get(s.kalemId) ?? null };
      });
    }),
    // Satış formu firmanın onaylı ve kapanmış son 200 siparişini gösterir (iki durum ayrı sorgulanır, birlikte tarihe dizilir).
    bag('satış siparişleri -> finans satış formu', satisSiparisleriCozucusu, siparisListesi && (async (db: Db, firmaId: number) => {
      const satirlar = [];
      for (const durum of ['onayli', 'kapandi'] as const) {
        const sorgu = siparisListesiSorgusu.parse({ firmaId, durum, sayfaBoyu: 200, sirala: 'siparisTarihi', yon: 'azalan' });
        for (const s of (await siparisListesi(db, sorgu)).satirlar) {
          if (s.durum === 'onayli' || s.durum === 'kapandi') satirlar.push({ id: s.id, no: s.no, durum: s.durum, siparisTarihi: s.siparisTarihi, musteriSiparisNo: s.musteriSiparisNo });
        }
      }
      return satirlar.sort((a, b) => (a.siparisTarihi < b.siparisTarihi ? 1 : a.siparisTarihi > b.siparisTarihi ? -1 : b.id - a.id)).slice(0, 200);
    })),
    // 2647 a, 2659: genel gider personel bileşenleri İK'dan; yalnız toplam, gerçek değerle (gizleme Finans'ta, 2652 a). Emilmeyen için
    // katılım üretim emirlerinden (İK onu ithal etmez).
    bag('İK dolaylı personel -> finans genel gider', dolayliPersonelCozucusu, typeof ik.dolayliPersonelToplamiYalnizHesapIcin === 'function'
      ? (db: Db, ay: string) => ik.dolayliPersonelToplamiYalnizHesapIcin(db, ay) : undefined),
    bag('İK emilmeyen doğrudan işçilik -> finans genel gider', emilmeyenDogrudanCozucusu,
      [ik.dogrudanEmilmeyenToplamiYalnizHesapIcin, uretimEmirleri.katilimSureleri].every((f) => typeof f === 'function')
        ? (db: Db, ay: string) => ik.dogrudanEmilmeyenToplamiYalnizHesapIcin(db, ay, uretimEmirleri.katilimSureleri) : undefined),
    bag('İK departmanları -> finans yıllık bütçe', butceBirimCozucusu, ik.departmanListesi),
    bag('İK departman yöneticisi -> finans bütçe raporunun kapsamı', yonetilenBirimCozucusu, ik.yonettigiDepartmanlar),
    bag('fatura ve açık siparişlerin birimi ve bütçe kalemi -> finans gerçekleşme raporu', alimDagilimiCozucusu, alimButceDagilimi),
    bag('yıl bütçesi onayı -> satın alma birim tutarlarının kaydı', butceOnayIsi, butceKaydiAl),
    // 4106 (a): Malzeme maliyetleri listesi Reçete ve Rota'nın malzeme sınırıyla (2000 aktif kart); rotalı kart listeden düşer.
    bag('malzeme kartları ve rotalı kartlar -> finans malzeme maliyetleri', malzemeKartlariCozucusu,
      [malzemeler.aktifMalzemelerSinirli, malzemeler.malzemeOzetleri, rota.yururluktekiRevizyonIdleri, malzemeBirimFiyatlari].every((f) => typeof f === 'function')
        ? async (db: Db, maliyetliIdler: readonly number[]) => {
          const kart = (k: { id: number; kod: string; ad: string | null; tur: string; birim: string | null; onayDurumu: string }): MalzemeKarti =>
            ({ anahtar: k.id, kod: k.kod, ad: k.ad, tur: k.tur, birim: k.birim, aktif: k.onayDurumu === 'aktif' });
          const { kartlar, kesildi } = await malzemeler.aktifMalzemelerSinirli(db, MALZEME_MALIYETI_KART_SINIRI);
          const aktifIdler = new Set(kartlar.map((k) => k.id));
          const rotali = new Set((await rota.yururluktekiRevizyonIdleri(db, [...aktifIdler])).keys());
          const digerleri = await malzemeler.malzemeOzetleri(db, maliyetliIdler.filter((a) => !aktifIdler.has(a)));
          const maliyetli = new Set(maliyetliIdler);
          const birimFiyatlar = await malzemeBirimFiyatlari(db, [...aktifIdler].filter((a) => !rotali.has(a) && !maliyetli.has(a)));
          const fiyatlar = new Map([...birimFiyatlar].flatMap(([id, f]) => (f.tryBirimFiyati === null || f.kaynak === null || f.kaynak === 'finans' || f.kaynak === 'musteri' ? []
            : [[id, { birimFiyat: f.tryBirimFiyati, kaynak: f.kaynak, alisGunu: f.alisGunu ?? null }] as const])));
          return { aktifler: kartlar.map(kart), kesildi, rotali, fiyatlar, digerleri: new Map([...digerleri].map(([id, k]) => [id, kart(k)])) };
        } : undefined),
  ];
}
