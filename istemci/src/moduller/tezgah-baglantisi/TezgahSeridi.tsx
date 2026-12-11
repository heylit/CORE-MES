import { useQuery } from '@tanstack/react-query';
import type { MakineSeridiCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { api } from '../../ortak/veri/api.ts';

// 4399: Üretim Terminali'nin üretim bölümünde, Şimdi satırının altında tezgâhın canlı bilgisi (tek satır). Terminalin düzeni değişmez:
// makine tezgâhla eşlenmemişse ya da tezgâhın durumu henüz bilinmiyorsa şerit hiç çizilmez. Değerler yalnız okunur.
export const SERIT_YENILEME_MS = 5000;

export function TezgahSeridi({ makineKodu }: { makineKodu: string | null }) {
  const q = useQuery({
    queryKey: ['tezgah-seridi', makineKodu],
    queryFn: () => api.get<MakineSeridiCevabi>(`/tezgah-baglantisi/makine-seridi/${encodeURIComponent(makineKodu ?? '')}`),
    enabled: makineKodu !== null && makineKodu !== '',
    refetchInterval: SERIT_YENILEME_MS,
    retry: false,
  });
  const s = q.data;
  if (!s || !s.esli || s.durum === null) return null;
  return <section className="tc-tezgah-seridi" data-durum={s.durum} aria-label="Tezgâh" />;
}
