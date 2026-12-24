import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { HedefYuzdesiCevabi, HedefYuzdesiNedeni } from '#paylasilan/sozlesme/proje-maliyet.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4947 madde 25 a: planlama maliyeti görmez, yalnız hedefin harcanan yüzdesini görür. Maliyet sekmesini açanın ayrıca buna ihtiyacı yoktur.
export const HEDEF_YUZDESI_ISLEMI = 'projeler.maliyet-yuzdesi-oku';

// Boş yüzdenin nedeni, kimin tamamlayacağıyla; tutar ve kalem adı yazılmaz.
export const HEDEF_YUZDESI_NEDENI: Record<HedefYuzdesiNedeni, string> = {
  emir_yok: 'Üretim emri açılınca hesaplanır',
  kur_yok: 'Bütçenin para birimi için kur girilmemiş (Finans girer)',
  gizli: 'Bu ay gösterilmiyor',
  plan_eksik: 'Bütçe girilmemiş, planlanan maliyet de tam değil',
  hedef_yok: 'Hedef maliyet sıfır',
  gerceklesen_eksik: 'Harcananın bir bölümü henüz bilinmiyor (Finans tamamlar)',
};

export function useHedefYuzdesi(projeId: number, acik: boolean): UseQueryResult<HedefYuzdesiCevabi> {
  return useQuery({
    queryKey: anahtarlar.hedefYuzdesi(projeId),
    queryFn: () => api.get<HedefYuzdesiCevabi>(`/proje-maliyet/${String(projeId)}/hedef-yuzdesi`),
    enabled: acik,
  });
}
