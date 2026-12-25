import { useCallback } from 'react';
import { eskiSurumMu } from '#paylasilan/hata.ts';
import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { adSoyad } from '../bicim.ts';
import type { Personel } from '../tipler.ts';
import { useIkKomutu, type IzinKarari } from '../veri.ts';
import { kararIletisi } from './IzinOnayi.tsx';

// Onay sırası gelenin kararını yazar ve sonucu söyler: Onaylar, İzinler ve Bugün aynı yoldan karar verir.
export function useIzinKarari(): { karar: (id: string, personel: Personel | null, durum: IzinKarari) => Promise<void>; calisiyor: boolean } {
  const komut = useIkKomutu();
  const { bildir } = useBildirim();
  const { izinKarar, calisiyor } = komut;
  const karar = useCallback(async (id: string, personel: Personel | null, durum: IzinKarari) => {
    try {
      bildir('tamam', kararIletisi(adSoyad(personel), await izinKarar(id, durum)));
    } catch (h) {
      // Eski sürüm iletisini veri katmanı verir.
      if (!(h instanceof ApiHatasi && eskiSurumMu(h.govde))) bildir('hata', hataIletisi(h, 'İzin kararı kaydedilemedi.'));
    }
  }, [bildir, izinKarar]);
  return { karar, calisiyor };
}
