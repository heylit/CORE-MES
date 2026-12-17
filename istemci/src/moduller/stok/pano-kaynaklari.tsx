import { useQuery } from '@tanstack/react-query';
import type { Islem } from '#paylasilan/islemler.ts';
import type { IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import type { StokOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { useKaynakBildir } from '../../ortak/arayuz/pano-baglami.ts';
import type { AnaSayfaKaynagi } from '../../ortak/rota/ana-sayfa.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// Rol panosu kaynakları (kart 1585, 4594 D2). Pano kartlarıyla aynı özet ucu ve sorgu anahtarı; yetkisiz sayı uçta null gelir.
const useOzet = () => useQuery({ queryKey: [...anahtarlar.hepsi, 'ozet'], queryFn: () => api.get<StokOzetiCevabi>('/stok/ozet') });
const sayi = (n: number): string => n.toLocaleString('tr-TR');

// Stoku okuyan işlemler; kartlar ve kaynak aynı kümeyi kullanır.
export const STOK_OKUYAN: readonly Islem[] = ['stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.geri-al', 'stok.toplama'];

export function eksikEmirKalemi(o: StokOzetiCevabi): IsKalemi[] {
  if (o.eksikEmir === null || o.eksikEmir === 0) return [];
  return [{
    anahtar: 'eksik-emir', baslik: `${sayi(o.eksikEmir)} emrin malzemesi stokta yetmiyor`, ayrinti: 'Kalan sarf stoktan fazla, açık emir',
    aciliyet: 'bugun', sonTarih: null, yol: '/uretim-emirleri', eylem: 'Emirlere bak', neden: 'Malzeme gelmezse emir başlayamaz.',
  }];
}

function EksikEmir() {
  const o = useOzet();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : eksikEmirKalemi(o.data));
  return null;
}

export const anaSayfaKaynaklari: AnaSayfaKaynagi[] = [
  { anahtar: 'stok-eksik-emir-is', tur: 'is', baslik: 'Malzeme', simge: 'box', sira: 210, islem: 'sayfa.stok', veya: STOK_OKUYAN, yolunda: 'Malzemesi eksik emir yok', kaynak: EksikEmir },
];
