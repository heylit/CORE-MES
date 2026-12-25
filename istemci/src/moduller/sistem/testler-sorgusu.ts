import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { RobotSonucuCevabi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import type { DefterDenetimiCevabi, DefterFarki, DefterFarklariCevabi, HareketlerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';

// Sunucu denetime 30 sn ayırır; istek ondan önce kesilirse süren denetim yeniden istenirdi.
const DENETIM_ZAMAN_ASIMI_MS = 40_000;
const DENETIM = ['sistem', 'stok-denetimi'] as const;

export function useStokDenetimi(tazeleme?: number) {
  const gorur = useYetki().var('stok.eksi-onayla');
  return useQuery({ queryKey: DENETIM, queryFn: () => api.get<DefterFarklariCevabi>('/stok/defter-farklari'), enabled: gorur, retry: false, staleTime: 30_000, refetchInterval: tazeleme });
}

// Bitmeyen ya da reddedilen denetimde son sonuç ekranda kalır; başkasınınki sürüyorsa sonucu yeniden okunur.
export function useStokDenetle() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useKorumaliKomut<void, DefterDenetimiCevabi>({
    gonder: (_, deneme) => api.post('/stok/defter-farklari/denetle', undefined, deneme),
    tekrar: { tekrar: 1, zamanAsimiMs: DENETIM_ZAMAN_ASIMI_MS },
    onSuccess: ({ kostu, ...sonuc }) => {
      istemci.setQueryData<DefterFarklariCevabi>(DENETIM, sonuc);
      bildir('tamam', kostu ? 'Stok sayıları denetlendi.' : 'Beş dakika içinde denetlenmişti; o sonuç gösteriliyor.');
    },
    // Aynı sonuç Stok Merkezi'nde, bulunan fark Sorunlar'da da görünür.
    onSettled: () => Promise.all([DENETIM, ['stok'], ['sistem', 'sorunlar']].map((queryKey) => istemci.invalidateQueries({ queryKey }))),
  });
}

export const FARK_HAREKETI_EN_COK = 10;
export function useFarkHareketleri(f: Pick<DefterFarki, 'malzemeId' | 'konumId' | 'partiId'>) {
  const sorgu = new URLSearchParams({ malzemeId: String(f.malzemeId), konumId: String(f.konumId), sayfaBoyu: String(FARK_HAREKETI_EN_COK), ...(f.partiId === null ? {} : { partiId: String(f.partiId) }) }).toString();
  return useQuery({ queryKey: ['sistem', 'fark-hareketleri', sorgu] as const, queryFn: () => api.get<HareketlerCevabi>(`/stok/hareketler?${sorgu}`), retry: false, staleTime: 30_000 });
}

export function useRobotSonucu() {
  const gorur = useYetki().var('saglik.ayrinti-oku');
  // Sonuç kurulum paketiyle gelir; sunucu yeniden açılmadan değişmez.
  return useQuery({ queryKey: ['sistem', 'robot'] as const, queryFn: () => api.get<RobotSonucuCevabi>('/saglik/robot'), enabled: gorur, retry: false, staleTime: 300_000 });
}
