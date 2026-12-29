// Modülün sorgu girişi: sorgular alana göre sorgular/<alan>/sorgular.ts dosyalarındadır (SQL yalnız sorgular.ts adlı dosyada durur).
// Servis, disari.ts ve öteki modül dosyaları yalnız bu dosyayı ithal eder; alt dosyalar birbirini ithal edebilir, bu dosyayı ithal etmez.
// Ad listesi tutulmaz: her alan bütünüyle açılır, yeni sorgu bu dosyaya dokunmaz (5155).
export * from './sorgular/acilis/sorgular.ts';
export * from './sorgular/artan/sorgular.ts';
export * from './sorgular/bakilacak-isler/sorgular.ts';
export * from './sorgular/bakiye/sorgular.ts';
export * from './sorgular/baslangic/sorgular.ts';
export * from './sorgular/depo/sorgular.ts';
export * from './sorgular/devreye-alma/sorgular.ts';
export * from './sorgular/elle-payi/sorgular.ts';
export * from './sorgular/emir/sorgular.ts';
export * from './sorgular/fason-devri/sorgular.ts';
export * from './sorgular/fason-gkk/sorgular.ts';
export * from './sorgular/fason-hammadde/sorgular.ts';
export * from './sorgular/fason-kotu/sorgular.ts';
export * from './sorgular/gece-karsilastirma/sorgular.ts';
export * from './sorgular/hatali-farki/sorgular.ts';
export * from './sorgular/iade/sorgular.ts';
export * from './sorgular/kabul/sorgular.ts';
export * from './sorgular/karar-izi/sorgular.ts';
export * from './sorgular/kontrol/sorgular.ts';
export * from './sorgular/lot-reddi/sorgular.ts';
export * from './sorgular/lot-sayaclari/sorgular.ts';
export * from './sorgular/malzeme-fisi/sorgular.ts';
export * from './sorgular/malzeme/sorgular.ts';
export * from './sorgular/olcum-ayirmasi/sorgular.ts';
export * from './sorgular/parti-izi/sorgular.ts';
export * from './sorgular/refakat/sorgular.ts';
export * from './sorgular/sayim/sorgular.ts';
export * from './sorgular/seri/sorgular.ts';
export * from './sorgular/smartes-devri/sorgular.ts';
export * from './sorgular/takim/sorgular.ts';
export * from './sorgular/teslim/sorgular.ts';
export * from './sorgular/toplama/sorgular.ts';
export * from './sorgular/uretim-etiketi/sorgular.ts';
export * from './sorgular/uretim-lotu/sorgular.ts';
export * from './sorgular/uretim/sorgular.ts';
