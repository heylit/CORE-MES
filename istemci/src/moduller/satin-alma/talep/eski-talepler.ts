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
// `ilkSayfa`: okuma başlarken en yeni taleplerdi.
interface Okunan { talepler: Talebim[]; kalanYer: string | undefined; ilkSayfa: readonly Talebim[] }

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
      return { talepler, kalanYer: sonra, ilkSayfa: ilk?.talepler ?? BOS };
    },
    enabled: istendi && yer !== undefined,
    placeholderData: keepPreviousData,
  });

  const okunan = istendi && yer !== undefined ? sorgu.data : undefined;
  const oncekiOkuma = sorgu.isPlaceholderData;
  const yeniler = ilk?.talepler;
  // Açılan ya da silinen talep sınırı kaydırır. Eskiler yeniden okunana kadar ilk sayfadan kayan talep önceki hâliyle durur (açık sayfası
  // kapanmasın); aynı talep iki kez yazılmaz.
  const talepler = useMemo(() => {
    if (okunan === undefined) return BOS;
    const gorulen = new Set((yeniler ?? []).map((t) => t.id));
    // İlk sayfanın sonundan eski olan kaymıştır; ondan yeni olup ilk sayfada bulunmayan silinmiştir.
    const son = yeniler?.at(-1);
    const kayanlar = !oncekiOkuma || son === undefined ? BOS
      : okunan.ilkSayfa.filter((t) => t.olusturma < son.olusturma || (t.olusturma === son.olusturma && t.no < son.no));
    return [...kayanlar, ...okunan.talepler].filter((t) => { if (gorulen.has(t.id)) return false; gorulen.add(t.id); return true; });
  }, [okunan, oncekiOkuma, yeniler]);
  // Yeniden okurken de "okunuyor": eldeki eskiler o sırada önceki hâlleridir.
  const hal = yer === undefined ? 'yok' : !istendi ? 'okunmadi' : okunan === undefined || sorgu.isFetching ? 'okunuyor' : okunan.kalanYer === undefined ? 'tamam' : 'eksik';
  return {
    talepler, hal, yeni: yeniler?.length ?? 0, toplam: ilk?.toplam ?? 0,
    oku: () => { if (!istendi) istendiYaz(true); else { surdur.current = true; void sorgu.refetch(); } },
  };
}
