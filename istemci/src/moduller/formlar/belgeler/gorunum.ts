import type { YonetimBelgesiSatiri, YonetimSurumu } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import type { RozetTonu } from '../../../ortak/arayuz/index.ts';

type Gorunum = { ad: string; ton: RozetTonu };

export const SURUM_DURUMU: Record<YonetimSurumu['durum'], Gorunum> = {
  taslak: { ad: 'Taslak', ton: 'uyari' }, 'onay-bekliyor': { ad: 'Onay bekliyor', ton: 'bilgi' }, yayinda: { ad: 'Yürürlükte', ton: 'tamam' }, eski: { ad: 'Geçersiz', ton: 'pasif' },
};

export function belgeDurumu(b: YonetimBelgesiSatiri): Gorunum {
  if (b.durum === 'kaldirildi') return { ad: 'Kaldırıldı', ton: 'pasif' };
  if (b.durum === 'yayinda') return { ad: 'Yürürlükte', ton: 'tamam' };
  return b.acik?.durum === 'onay-bekliyor' ? SURUM_DURUMU['onay-bekliyor'] : SURUM_DURUMU.taslak;
}

// Yayındaki belgenin yanında bekleyen iş: yeni sürümün nerede olduğu. Hiç yayımlanmamış belgede bunu durum söyler.
export function acikNotu(b: YonetimBelgesiSatiri): string | null {
  if (b.acik === null) return null;
  const geri = b.acik.geriCevrildi && b.acik.durum === 'taslak' ? 'Geri çevrildi' : null;
  if (b.durum === 'taslak') return geri;
  const ad = b.acik.revNo === null ? 'Yeni sürüm' : `Rev ${b.acik.revNo}`;
  return geri === null ? `${ad} ${b.acik.durum === 'taslak' ? 'taslak' : 'onay bekliyor'}` : `${ad} geri çevrildi`;
}

export const surumAdi = (s: Pick<YonetimSurumu, 'revNo'>): string => (s.revNo === null ? 'Rev yok' : `Rev ${s.revNo}`);
