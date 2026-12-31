import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Sistem Ayarları Yönetim grubunun sonunda durur (kullanıcı kararı); denetim ondan önce gelir.
export const DENETIM_SAYFALARI = [
  { yol: '/denetim', islem: 'sayfa.denetim', veya: ['sayfa.kalite-merkezi'], baslik: 'Denetim Kaydı', simge: 'eye', grup: 'Yönetim', sira: 5 },
] as const satisfies readonly SayfaTanimi[];

// Satır içeriği ayrıca `denetim.govde-oku` ister, ekran söyler. Kalite kayıtlarının listesi Kalite Merkezi'nindir (5364): sayfayı yalnız kalite
// yetkisiyle gören kişi yalnız o maddeyi görür, kök onu oraya götürür.
export const DENETIM_IKINCI_MENU = {
  kok: '/denetim',
  baslik: 'Denetim Kaydı',
  simge: 'eye',
  gruplar: [
    { maddeler: [
      { anahtar: 'kayitlar', baslik: 'Kayıtlar', yol: '/denetim', simge: 'list', islem: 'sayfa.denetim' },
      { anahtar: 'kalite-kayitlari', baslik: 'Kalite kayıtları', yol: '/denetim/kalite-kayitlari', simge: 'check', islem: 'sayfa.kalite-merkezi', okur: ['/kalite-merkezi/izler', '/kalite-merkezi/izler/suzgecler'] },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
