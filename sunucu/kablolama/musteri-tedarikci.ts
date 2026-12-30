import { firmaPasifEngeli as finansFirmaPasifEngeli } from '../moduller/finans/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import * as logo from '../moduller/logo/disari.ts';
import { kategoriAgaci } from '../moduller/malzemeler/disari.ts';
import { firmaDegistiDinle, firmaOzeti, firmaPasifEngeliKaydet, kategoriAgaciCozucusuKaydet, logoCariAynasiKaydet, logoCariCrmKaydet, logoCariCozuculeriKaydet, logoCrmCozucusuKaydet, lotAdediCozucusuKaydet } from '../moduller/musteri-tedarikci/disari.ts';
import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';
import { type Zincir, musteriMi, firmaBilgisi, esitle } from './ortak.ts';

// 2118: cari okuması uçta transaction dışında koşar (köprü 60 sn bekleyebilir); logonun ayar okuması aynı bağlantıyı kullanır.
const cariAra = (db: Db, kisiId: number, metin: string) => logo.logodaCariAra({ tx: (f) => f(db) }, kisiId, metin);
const cariOku = (db: Db, kod: string) => logo.logodanCariOku({ tx: (f) => f(db) }, kod);
const crmKodlariOku = (db: Db, kod: string) => logo.logodanCrmKodlari({ tx: (f) => f(db) }, kod);
async function firmaZinciri(db: Db, id: number): Promise<Zincir | null> {
  const f = await firmaOzeti(db, id);
  return f === null || !musteriMi(f.tur) ? null : { tur: 'firma', firma: firmaBilgisi(f) };
}
const firmaEsitle = esitle(firmaZinciri);

// `musteri-tedarikci` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function musteriTedarikciBaglari(): Bag[] {
  return [
    bag('logo cari okuması -> müşteri-tedarikçi', (ara: typeof cariAra) => logoCariCozuculeriKaydet({ ara, oku: cariOku }),
      [logo.logodaCariAra, logo.logodanCariOku].every((f) => typeof f === 'function') ? cariAra : undefined),
    bag('logo cari aynası -> müşteri-tedarikçi Logo geçişi', logoCariAynasiKaydet, logo.logodakiCariAynasi),
    bag('logo cari CRM durumu -> müşteri-tedarikçi firma araması', logoCariCrmKaydet, logo.logodakiCariCrm),
    // 4466: firma sınıflandırmasının kategori listesi Malzemeler'in ağacıdır.
    bag('malzemeler kategori ağacı -> müşteri-tedarikçi sınıflandırma', kategoriAgaciCozucusuKaydet, kategoriAgaci),
    bag('finans pasif engeli -> müşteri-tedarikçi Logo geçişi geri al', firmaPasifEngeliKaydet, finansFirmaPasifEngeli),
    bag('logo CRM bağları -> müşteri-tedarikçi CRM seçimi', logoCrmCozucusuKaydet, typeof logo.logodanCrmKodlari === 'function' ? crmKodlariOku : undefined),
    bag('kalite giriş kontrolü adetleri -> tedarikçi karnesinin hatalı parça oranı', lotAdediCozucusuKaydet, kaliteMerkezi.girisLotAdetleri),
    // 2133-1 b ve 2133-4 a: firma ya da fabrika ayarı kaydedilince sevkiyat noktası açılır ya da eşitlenir.
    bag('firma değişti -> sevkiyat noktası', firmaDegistiDinle, sevkiyat.firmaDegistiYansit),
    // 2067 (3288-2): kayıt yazılınca klasörü aynı işlemde açılır ya da adı eşitlenir; klasör açılamazsa kayıt sürer (KK-8).
    bag('firma değişti -> bekleyen Logo belgeleri (4763)', firmaDegistiDinle, logo.firmaHazir && ((db: Db, o: { firmaId: number }) => logo.firmaHazir(db, o.firmaId))),
    bag('firma değişti -> ortak dosyalar müşteri klasörü', firmaDegistiDinle, (db: Db, o: { firmaId: number; kisiId: number }) => firmaEsitle(db, o.kisiId, o.firmaId)),
  ];
}
