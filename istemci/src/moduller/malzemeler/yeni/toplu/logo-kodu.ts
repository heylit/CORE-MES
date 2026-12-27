import { useQuery } from '@tanstack/react-query';
import type { LogoKodKontrolCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { MALZEMELER_YENI } from '../veri.ts';
import { sadeKod, type LogodakiKod } from './kurallar.ts';

// Tabloya yazılan ERP kodları tek istekte sorulur; kod değişince yalnız yeni liste sorulur, eski cevap o sürede ekranda kalır.
// `bakilamadi`: cevap gelmedi ya da Logo'dan son okuma eski; bulunan kodlar yine gösterilir.
export function useLogoKodlari(kodlar: readonly string[]): { logoda: ReadonlyMap<string, LogodakiKod>; bakilamadi: boolean } {
  const liste = [...new Set(kodlar.map(sadeKod))].filter((k) => k !== '').sort();
  const q = useQuery({
    queryKey: [...MALZEMELER_YENI, 'logo-kod-kontrol', liste], enabled: liste.length > 0, staleTime: 300_000, placeholderData: (onceki) => onceki,
    queryFn: () => api.post<LogoKodKontrolCevabi>('/malzeme-logo-kartlari/kod-kontrol', { kodlar: liste }),
  });
  return {
    logoda: new Map((liste.length > 0 ? q.data?.kartlar ?? [] : []).map((k) => [k.istenen, { kod: k.kod, ad: k.ad }])),
    bakilamadi: liste.length > 0 && (q.isError || q.data?.bakildi === false),
  };
}
