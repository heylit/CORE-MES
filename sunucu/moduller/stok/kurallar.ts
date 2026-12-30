// Stok iş kurallarının girişi: konu dosyalarını bütünüyle açar. Kural konusunun dosyasına yazılır, bu dosyaya değil. Yalnız kuralların kendi
// aralarında kullandığı küçük yardımcılar kurallar/yardimci.ts'tedir ve buradan açılmaz.
export * from './kurallar/ortak.ts';
export * from './kurallar/depo.ts';
export * from './kurallar/geri-alma.ts';
export * from './kurallar/eksi-kalite.ts';
export * from './kurallar/kabul-kalite.ts';
export * from './kurallar/yeniden-giris.ts';
export * from './kurallar/deger.ts';
export * from './kurallar/harita.ts';
export * from './kurallar/teslim.ts';
export * from './kurallar/sayim-ve-istasyon.ts';
export * from './kurallar/adim-plani.ts';
export * from './kurallar/refakat.ts';
export * from './kurallar/rota-yeri.ts';
export * from './kurallar/fason.ts';
export * from './kurallar/fason-malzemesi.ts';
export * from './kurallar/depo-isleri.ts';
export * from './kurallar/emir-isleri.ts';
export * from './kurallar/dis-firmalar.ts';
export * from './kurallar/musteri-partisi.ts';
export * from './kurallar/akis-duzelt.ts';

// Süre ölçümü için dokunuldu; bu dal birleşmez.
