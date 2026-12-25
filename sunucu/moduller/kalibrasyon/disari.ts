// kayitAramaKaynaklari (1243): genel aramanın ölçü aleti kaynağı; okuma işlemini çekirdek denetler (paylasilan/kayit-aramasi.ts).
// takvimKayitlari (891): vadesi aralıktaki kullanımdaki aletler; yetki denetlemez, çağıran kalibrasyon.oku'yu denetler.
// uygunsuzKayitlar (4877): iptal edilmemiş uygunsuz sonuçlar ve her birinden önceki son ve sonraki ilk uygun gün; Kalite Merkezi etkilenen ölçümleri bulur.
export {
  aktifTurler as aletTurleri,
  aletKimlikleri,
  aletNoIleGetir,
  aletlerVeKayitlari,
  gecerliAletVarMi,
  olcumAletiGecerliMi,
  takvimKayitlari,
  uygunsuzKaydiKilitle,
  uygunsuzKayitlar,
} from './servis.ts';
export { kayitAramaKaynaklari } from './arama/servis.ts';
export type { AletKaydi, AletKimligi } from './servis.ts';
export type { UygunsuzKayit } from './sorgular.ts';
// 5047: listelerin açan ve düzenleyeni değişiklik defterinden; bağı kablolama kurar.
export { aletIziOkuyucusuKaydet, type AletIziOkuyucusu } from './servis.ts';
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
