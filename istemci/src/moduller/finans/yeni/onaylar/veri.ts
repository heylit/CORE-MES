import type { OnayTalebi } from '#paylasilan/sozlesme/finans.ts';
import { api } from '../../../../ortak/veri/api.ts';

// Onay talepleri finans önbelleğinin altındadır: her finans yazmasından sonra (useFinansKomutu) birlikte yenilenir.
export const ONAYLAR_ANAHTARI = ['finans', 'onaylar'] as const;
export const onayTalepleriOku = (): Promise<{ talepler: OnayTalebi[] }> => api.get<{ talepler: OnayTalebi[] }>('/finans/onay-talepleri');
