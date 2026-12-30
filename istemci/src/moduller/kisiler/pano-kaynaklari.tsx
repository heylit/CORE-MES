import { useQuery } from '@tanstack/react-query';
import type { EksikBilgiOzetiCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import type { IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import { useKaynakBildir } from '../../ortak/arayuz/pano-baglami.ts';
import type { AnaSayfaKaynagi } from '../../ortak/rota/ana-sayfa.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// Rol panosu kaynağı (kart 1585, 4594 D6). Kartla aynı özet ucu ve sorgu anahtarı; kişi listesi taşınmaz.
const useOzet = () => useQuery({ queryKey: anahtarlar.eksikBilgi, queryFn: () => api.get<EksikBilgiOzetiCevabi>('/kisiler/eksik-bilgi-ozeti') });
const sayi = (n: number): string => n.toLocaleString('tr-TR');

export function eksikBilgiKalemi(o: EksikBilgiOzetiCevabi): IsKalemi[] {
  if (o.eksik === 0) return [];
  return [{ anahtar: 'eksik-bilgi', baslik: `${sayi(o.eksik)} personelin bilgisi eksik`, ayrinti: `${sayi(o.sicilsiz)} sicil no, ${sayi(o.gorevsiz)} görev boş`,
    aciliyet: 'hafta', sonTarih: null, yol: '/personel', eylem: 'Tamamla', neden: null, adet: o.eksik }];
}

function EksikBilgi() {
  const o = useOzet();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : eksikBilgiKalemi(o.data));
  return null;
}

// Eksiği yalnız kişi yazabilen tamamlar (kartla aynı).
export const anaSayfaKaynaklari: AnaSayfaKaynagi[] = [
  { anahtar: 'kisiler-eksik-is', tur: 'is', baslik: 'Personel', simge: 'user', sira: 40, islem: 'kisiler.yaz', yolunda: 'Eksik bilgili personel yok', gerek: ['kisiler.oku'], masaustu: 'evet', kaynak: EksikBilgi },
];
