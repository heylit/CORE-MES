import { isTanimi } from '#cekirdek/zamanlayici.ts';
import { TARAMA_ARALIGI_SN } from './kurallar.ts';
import { taramaYap } from './servis.ts';

// Tarama uçsuzdur (ön paket Durum A): zamanlayıcı her dakika koşar, uç denetimi ona uygulanmaz; izi tarama defteri ve durum
// satırıdır. Kilidi alamayan tur hiçbir şey yazmadan döner. Engel listeleri ve mesai dışı durumu süreç belleğindedir: ilk tur
// açılışta hemen koşar ki yeniden başlatmadan sonra bir dakika boşluk kalmasın (4119-13 Risk N2).
export const isler = [
  isTanimi({
    ad: 'guvenlik-taramasi',
    aralikMs: TARAMA_ARALIGI_SN * 1000,
    ilkGecikmeMs: 0,
    calis: async (db) => {
      await taramaYap(db);
    },
  }),
];
