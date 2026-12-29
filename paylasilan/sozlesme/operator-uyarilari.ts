// 4672 (karar 21.12 madde 3 a): operatöre dönen bilgi uyarıları Arkon Ayarlar › Üretim'den açılıp kapanır. Zod'suzdur: ayar tanımı,
// sunucu (uyarıyı üreten yer) ve ekran aynı listeyi buradan alır. Kapalı uyarı metni üretilmez; davranış (eksiye düşme, istek açma,
// ret) değişmez ve Durdurur reddi her zaman görünür. Kendi kural satırı olan uyarılar (hazırlık, bekleme, emir beklemede, hedef aşımı,
// "Malzeme istasyonda yok" Uyarır iken eksiye düştü, ilk parça kararı beklerken bitirme, elle giriş engelleri) burada değil, kendi
// satırının etkisiyle görünür: Uyarır seçilen satırın uyarısı gizlenmez.
// Kurulum: yalnız bilgi veren kapalı; veri değiştiren ya da operatörün işini değiştiren açık.
export const OPERATOR_UYARILARI = [
  'girdi-teslim', 'girdi-stokta-yok', 'parca-teslim', 'rotada-girdi-yok', 'istasyonda-red', 'girenden-fazla', 'parca-baska-kart',
  'baslatma-malzeme-eksik', 'sira-disi-baslatma', 'eksi-bakiye', 'sayim-bekliyor', 'uygunsuz-malzeme', 'tezgah-okuma-yok',
] as const;
export type OperatorUyarisi = (typeof OPERATOR_UYARILARI)[number];
export const operatorUyariAyari = <U extends OperatorUyarisi>(u: U) => `uretim-emirleri.uyari-${u}` as const;
export type OperatorUyariAyari = ReturnType<typeof operatorUyariAyari<OperatorUyarisi>>;
export const OPERATOR_UYARISI_KURULUMU: Readonly<Record<OperatorUyarisi, boolean>> = {
  'girdi-teslim': false, 'girdi-stokta-yok': false, 'parca-teslim': false, 'rotada-girdi-yok': false, 'istasyonda-red': false,
  'girenden-fazla': false, 'parca-baska-kart': false, 'tezgah-okuma-yok': false,
  'baslatma-malzeme-eksik': true, 'sira-disi-baslatma': true, 'eksi-bakiye': true, 'sayim-bekliyor': true, 'uygunsuz-malzeme': true,
};
