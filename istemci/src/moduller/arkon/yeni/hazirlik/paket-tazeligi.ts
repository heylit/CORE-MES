import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { URETIM_EMIRLERI_ONBELLEGI } from '../../../uretim-emirleri/disari.ts';
import { IS_TAKIBI } from '../takip/veri.ts';
import { URETIM_PANOSU } from '../uretim-panosu/veri.ts';

// İşin terminale gidip gitmediğini gösteren ekranlar (Üretim tablosu, iş panosu, Hazırlık listesi, Adım durumu). Paket iletisi gönderen
// sekmeye dönmez: gönderme ve geri çekmeden sonra eskitilmezse işi yeni gönderen kişi listeye dönünce hâlâ "Gönder" düğmesini görür.
export function usePaketEkranlariniTazele(): () => void {
  const onbellek = useQueryClient();
  return useCallback(() => {
    for (const queryKey of [URETIM_PANOSU, IS_TAKIBI, URETIM_EMIRLERI_ONBELLEGI]) void onbellek.invalidateQueries({ queryKey });
  }, [onbellek]);
}
