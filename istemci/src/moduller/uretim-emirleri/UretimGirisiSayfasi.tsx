import { useSearchParams } from 'react-router-dom';
import { DurumKutusu, Kart, UretimGirisiYuvasi, uretimGirisiVarMi } from '../../ortak/arayuz/index.ts';

// 4770, 5655: operasyon toplamlarıyla girişin yapıldığı ve sorunları gösteren tablo kendi sayfasındadır (ekran stok modülünden, yuvayla).
export function UretimGirisiSayfasi() {
  const [adres] = useSearchParams();
  return <Kart>{uretimGirisiVarMi() ? <UretimGirisiYuvasi ara={(adres.get('ara') ?? '').trim()} /> : <DurumKutusu durum="bos" mesaj="Üretim girişi bu kurulumda yok." />}</Kart>;
}
