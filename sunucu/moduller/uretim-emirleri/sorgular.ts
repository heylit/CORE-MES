// Modülün sorgu girişi: sorgular alana göre sorgular/<alan>/sorgular.ts dosyalarındadır (SQL yalnız sorgular.ts adlı dosyada durur).
// Servis, disari.ts ve öteki modül dosyaları yalnız bu dosyayı ithal eder; alt dosyalar birbirini ithal edebilir, bu dosyayı ithal etmez.
// Ad listesi tutulmaz: her alan bütünüyle açılır, yeni sorgu bu dosyaya dokunmaz (5155).
export * from './sorgular/adim-durumu/sorgular.ts';
export * from './sorgular/adim/sorgular.ts';
export * from './sorgular/akis/sorgular.ts';
export * from './sorgular/bekletme/sorgular.ts';
export * from './sorgular/emir/sorgular.ts';
export * from './sorgular/gecis/sorgular.ts';
export * from './sorgular/hazirlik-durusu/sorgular.ts';
export * from './sorgular/hazirlik-maddesi/sorgular.ts';
export * from './sorgular/hazirlik-sablonu/sorgular.ts';
export * from './sorgular/ikame/sorgular.ts';
export * from './sorgular/is-emri/sorgular.ts';
export * from './sorgular/kapanis/sorgular.ts';
export * from './sorgular/kartsiz-izin/sorgular.ts';
export * from './sorgular/kontrol-lotu/sorgular.ts';
export * from './sorgular/kullanim/sorgular.ts';
export * from './sorgular/kural-gecisi/sorgular.ts';
export * from './sorgular/lot/sorgular.ts';
export * from './sorgular/muayene-onayi/sorgular.ts';
export * from './sorgular/olcum-ayirmasi/sorgular.ts';
export * from './sorgular/pay-durusu/sorgular.ts';
export * from './sorgular/siparis-acilisi/sorgular.ts';
export * from './sorgular/smartes-devralma/sorgular.ts';
export * from './sorgular/smartes-kopma/sorgular.ts';
export * from './sorgular/sureler/sorgular.ts';
export * from './sorgular/telafi/sorgular.ts';
export * from './sorgular/ust-emir/sorgular.ts';
export { simdi as kartsizIzinAni } from './sorgular/kartsiz-izin/sorgular.ts';
// İki alan bu adı ayrı anlamda taşır; dışarıya emir alanınınki açılır.
export type { CalismaSahibi } from './sorgular/emir/sorgular.ts';
