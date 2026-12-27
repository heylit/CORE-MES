import * as ik from '../moduller/ik/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import * as musteriTedarikci from '../moduller/musteri-tedarikci/disari.ts';
import { departmanKaynagiKaydet, dofBagiKaydet, eksikKaynagiKaydet, kisiDepartmaniKaynagiKaydet, type DofBagi } from '../moduller/denetim-hazirlik/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// Denetim bulgusu tek DÖF açar (kullanıcı kararı 27.12); anahtarı ve metni denetim kurar, kayıt Kalite Merkezi'nindir.
const denetimDofu: DofBagi = {
  ac: async (db, kullanici, b) => kaliteMerkezi.dofAc(db, kullanici, {
    kaynak: 'denetim-hazirlik', kaynakAnahtari: b.anahtar, baslik: b.baslik, madde: b.madde, seviye: b.seviye, aciklama: b.gorulen, sorumlu: b.sorumlu, termin: b.termin,
  }),
  durumlar: async (db, anahtarlar) =>
    new Map([...await kaliteMerkezi.dofDurumlari(db, 'denetim-hazirlik', anahtarlar)].map(([a, d]) => [a, { kimlik: d.kimlik, no: d.no, kapali: d.durum === 'Kapalı' }])),
};

// `denetim-hazirlik` modülünün kancalarına bağlananlar: Eksikler listesinin ve soru listelerinin üst kattaki kaynakları.
export function denetimHazirlikBaglari(): Bag[] {
  return [
    bag('kalite açık DÖF -> denetim eksikleri', eksikKaynagiKaydet.dofler, kaliteMerkezi.acikDofler),
    bag('kalite karar bekleyen uygunsuzluk -> denetim eksikleri', eksikKaynagiKaydet.ncrler, kaliteMerkezi.kararBekleyenNcrler),
    bag('kalite tarihsiz açık kayıt -> denetim eksikleri', eksikKaynagiKaydet.tarihsizler, kaliteMerkezi.tarihsizAcikKayitlar),
    bag('tedarikçi değerlendirme durumu -> denetim eksikleri', eksikKaynagiKaydet.degerlendirmeler, kaliteMerkezi.tedarikciDegerlendirmeDurumlari),
    bag('firma listesi -> denetim eksikleri', eksikKaynagiKaydet.firmalar, musteriTedarikci.tumFirmalar),
    bag('ik departman listesi -> denetim soru listeleri', departmanKaynagiKaydet, ik.departmanListesi),
    bag('ik kişi departmanı -> iç denetçi kuralı', kisiDepartmaniKaynagiKaydet, ik.kisilerinDepartmanlari),
    bag('denetim bulgusu -> kalite DÖF açma', dofBagiKaydet.ac, denetimDofu.ac),
    bag('kalite DÖF durumu -> iç denetim bulgusu', dofBagiKaydet.durumlar, denetimDofu.durumlar),
  ];
}
