import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GondermeKurallariCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { KAYIT_REDDI_OLAYI } from '../../../../../../arkon/web/src/data/gonderim-hatasi.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { GondermeEtkileri } from './kurallar.ts';

// 4471: gönderirken eksik bilgi satırlarının etkisi (Üretim kuralları). Okunamazsa boş döner: ekran kurulum değeriyle (Uyarır) hesaplar,
// son söz sunucunun yayın kapısınındır; ayar Durdurur ise sunucu iletisi madde adlarıyla gelir. Sunucu bir kaydı reddedince ayar eskimiş
// olabilir: yeniden okunur, sonraki gönderim yeni kararla hesaplanır (T17).
export const GONDERME_KURALLARI_ANAHTARI = ['arkon', 'gonderme-kurallari'] as const;
const BOS: GondermeEtkileri = {};
export function useGondermeEtkileri(): GondermeEtkileri {
  const istemci = useQueryClient();
  const s = useQuery({
    queryKey: GONDERME_KURALLARI_ANAHTARI, queryFn: () => api.get<GondermeKurallariCevabi>('/arkon/gonderme-kurallari'), staleTime: 60_000,
  });
  useEffect(() => {
    const f = () => { void istemci.invalidateQueries({ queryKey: GONDERME_KURALLARI_ANAHTARI }); };
    window.addEventListener(KAYIT_REDDI_OLAYI, f);
    return () => { window.removeEventListener(KAYIT_REDDI_OLAYI, f); };
  }, [istemci]);
  return s.data?.etkiler ?? BOS;
}
