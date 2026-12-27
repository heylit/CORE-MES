// Ay sonu kapanışının on maddesi: ekranın sırası ve adı, sunucunun eksik saydığı liste ve iletisi buradan okunur.
export const KAPANIS_MADDELERI = ['banka', 'kasa', 'cari', 'fatura', 'cek', 'stok', 'bordro', 'kdv', 'butce', 'danisman'] as const;
export type FinansKapanisMaddesi = (typeof KAPANIS_MADDELERI)[number];
export const KAPANIS_MADDE_ADI: Record<FinansKapanisMaddesi, string> = {
  banka: 'Banka mutabakatı', kasa: 'Kasa sayımı', cari: 'Cari hesap mutabakatı', fatura: 'Eksik fatura kontrolü', cek: 'Çek ve senet portföy kontrolü',
  stok: 'Stok sayımı veya kontrolü', bordro: 'Bordro ve SGK', kdv: 'KDV ön kontrolü', butce: 'Bütçe karşılaştırması', danisman: 'Danışman bulgularının gözden geçirilmesi',
};
