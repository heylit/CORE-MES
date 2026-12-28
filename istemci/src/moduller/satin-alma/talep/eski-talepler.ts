import { useMemo, useRef, useState } from 'react';
import { keepPreviousData, skipToken, useQuery } from '@tanstack/react-query';
import type { Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { HEPSI, SURE, anahtarlar, cagri } from './ortak.ts';

// Talepler en yeni 500 talebi okur. Eskileri kişi isteyince aynı uçtan sayfa sayfa okunur ve aynı listeye katılır: arama, süzgeç ve yetki
// daraltması yeni taleplerdekiyle aynı kalır.
export interface EskiTalepler {
  // Eskilerden listeye katılanlar; okuma bitince ya da yarıda kalınca bir kez değişir.
  talepler: readonly Talebim[];
  hal: 'yok' | 'okunmadi' | 'okunuyor' | 'eksik' | 'tamam';
  // En yeni talepler ve sunucudaki bütün talepler.
  yeni: number; toplam: number;
  // İlk okuma ya da yarıda kalan okumanın sürdürülmesi.
  oku: () => void;
}
interface Okunan { talepler: Talebim[]; kalanYer: string | undefined }

// Okunan eski talep sayısı. Yalnız ilerlemeyi yazan satır dinler: sayfa dinleseydi her sayfada bütün tablo yeniden çizilirdi.
const OKUNAN_SAYISI = ['satin-alma', 'eski-talep-okunan'];
export const useOkunanEski = (): number => useQuery<number>({ queryKey: OKUNAN_SAYISI, queryFn: skipToken }).data ?? 0;

const BOS: readonly Talebim[] = [];

export function useEskiTalepler(ilk: TaleplerimCevabi | undefined): EskiTalepler {
  const [istendi, istendiYaz] = useState(false);
  const surdur = useRef(false);
  const yer = ilk?.sonraki;
  // Taleplerin anahtarının altındadır: listeyi tazeleyen işlem (iptal, düzenleme) okunan eskileri de tazeler.
  const queryKey = [...anahtarlar.taleplerim(HEPSI), 'eski', yer ?? ''];
  const sorgu = useQuery<Okunan>({
    queryKey,
    queryFn: async ({ client, signal }) => {
      const onceki = surdur.current ? client.getQueryData<Okunan>(queryKey) : undefined;
      surdur.current = false;
      const talepler = [...onceki?.talepler ?? []];
      let sonra = onceki?.kalanYer ?? yer;
      while (sonra !== undefined) {
        client.setQueryData(OKUNAN_SAYISI, talepler.length);
        try {
          const cevap = await cagri.get('/satin-alma-taleplerim', { sorgu: { sinir: HEPSI, kapsam: 'hepsi', sonra }, sinyal: signal, ...SURE });
          talepler.push(...cevap.talepler);
          sonra = cevap.sonraki;
        } catch (hata) {
          if (signal.aborted) throw hata;
          // Okunan sayfalar atılmaz; kalan yer listenin eksik olduğunu söyler.
          break;
        }
      }
      return { talepler, kalanYer: sonra };
    },
    enabled: istendi && yer !== undefined,
    placeholderData: keepPreviousData,
  });

  const okunan = istendi && yer !== undefined ? sorgu.data : undefined;
  const yeniler = ilk?.talepler;
  // Okunurken açılan ya da silinen talep sınırı kaydırır; aynı talep iki kez yazılmaz.
  const talepler = useMemo(() => {
    if (okunan === undefined) return BOS;
    const gorulen = new Set((yeniler ?? []).map((t) => t.id));
    return okunan.talepler.filter((t) => { if (gorulen.has(t.id)) return false; gorulen.add(t.id); return true; });
  }, [okunan, yeniler]);
  const hal = yer === undefined ? 'yok' : !istendi ? 'okunmadi' : okunan === undefined ? 'okunuyor' : okunan.kalanYer === undefined ? 'tamam' : sorgu.isFetching ? 'okunuyor' : 'eksik';
  return {
    talepler, hal, yeni: yeniler?.length ?? 0, toplam: ilk?.toplam ?? 0,
    oku: () => { if (!istendi) istendiYaz(true); else { surdur.current = true; void sorgu.refetch(); } },
  };
}
