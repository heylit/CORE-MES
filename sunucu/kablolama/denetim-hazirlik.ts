import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import * as musteriTedarikci from '../moduller/musteri-tedarikci/disari.ts';
import { eksikKaynagiKaydet } from '../moduller/denetim-hazirlik/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `denetim-hazirlik` modülünün kancalarına bağlananlar: Eksikler listesinin üst kattaki kaynakları.
export function denetimHazirlikBaglari(): Bag[] {
  return [
    bag('kalite açık DÖF -> denetim eksikleri', eksikKaynagiKaydet.dofler, kaliteMerkezi.acikDofler),
    bag('kalite karar bekleyen uygunsuzluk -> denetim eksikleri', eksikKaynagiKaydet.ncrler, kaliteMerkezi.kararBekleyenNcrler),
    bag('kalite tarihsiz açık kayıt -> denetim eksikleri', eksikKaynagiKaydet.tarihsizler, kaliteMerkezi.tarihsizAcikKayitlar),
    bag('tedarikçi değerlendirme durumu -> denetim eksikleri', eksikKaynagiKaydet.degerlendirmeler, kaliteMerkezi.tedarikciDegerlendirmeDurumlari),
    bag('firma listesi -> denetim eksikleri', eksikKaynagiKaydet.firmalar, musteriTedarikci.tumFirmalar),
  ];
}
