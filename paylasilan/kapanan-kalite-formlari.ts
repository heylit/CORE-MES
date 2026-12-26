// Bilgisi kayıttan dolan yerleşik formlar (4877): yeni kayıt açılmaz, eskileri okunur ve yarım kalan bitirilir. `yer` bilginin bugünkü yeridir.
export interface KapananForm { yer: string; yol: `/${string}`; islem: `sayfa.${string}` }

export const KAPANAN_KALITE_FORMLARI = {
  'KF-10': { yer: 'Değişiklik Yönetimi', yol: '/degisiklik-yonetimi/degisiklikler', islem: 'sayfa.degisiklik-yonetimi' },
  'KF-13': { yer: 'Uygunsuzluk kaydının kararı', yol: '/kalite-merkezi/uygunsuzluklar', islem: 'sayfa.kalite-merkezi' },
  'KF-19': { yer: 'Etiket Merkezi', yol: '/etiket-merkezi', islem: 'sayfa.etiket-merkezi' },
  'KF-20': { yer: 'İş emirleri, uygunluk belgesi', yol: '/kalite-merkezi/is-emirleri', islem: 'sayfa.kalite-merkezi' },
  'KF-21': { yer: 'Proses, kontrol planı', yol: '/proses/kontrol-plani', islem: 'sayfa.proses' },
} as const satisfies Record<string, KapananForm>;

export const kapananForm = (kod: unknown): KapananForm | null =>
  (typeof kod === 'string' && Object.hasOwn(KAPANAN_KALITE_FORMLARI, kod) ? KAPANAN_KALITE_FORMLARI[kod as keyof typeof KAPANAN_KALITE_FORMLARI] : null);
export const kapananFormMetni = (kod: string, f: KapananForm): string => `${kod} formundan yeni kayıt açılmaz; yerine: ${f.yer}.`;
