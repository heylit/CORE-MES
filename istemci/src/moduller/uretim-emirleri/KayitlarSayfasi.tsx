import { useSearchParams } from 'react-router-dom';
import { Kart } from '../../ortak/arayuz/index.ts';
import { UretimAkisi } from './UretimAkisi.tsx';

// 5425: Üretim Emirleri'nin Kayıtlar sayfası; bütün emirlerin hareketleri. `ara` bağlantıdan gelen ilk aramadır.
export function KayitlarSayfasi() {
  const [adres] = useSearchParams();
  return <Kart><UretimAkisi ara={(adres.get('ara') ?? '').trim()} /></Kart>;
}
