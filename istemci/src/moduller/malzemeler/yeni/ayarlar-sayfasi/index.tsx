import { useSearchParams } from 'react-router-dom';
import { Sekmeler, type Sekme } from '../../../../ortak/arayuz/index.ts';
import { LogoGonderimi } from '../../LogoGonderimi.tsx';
import { Arsiv } from '../arsiv/index.tsx';
import { GenelAyarlarBolumu, MalzemeAyarlari } from '../ayarlar/index.tsx';
import { Kilavuz } from '../kilavuz/index.tsx';
import type { EkranOzellikleri } from '../sekmeler.ts';

// 4520 a: katalogun bütün ayar ve yardım sayfaları tek Ayarlar sayfasında; kısım adreste (`?kisim=`). Listeler kendi sol listesini ve
// `?bolum=` adresini korur; iki sol liste iç içe olmasın diye kısımlar üstte sekmedir.
export type AyarKismi = 'listeler' | 'genel' | 'logo' | 'silinen' | 'kilavuz';
export const AYAR_KISIMLARI: readonly Sekme<AyarKismi>[] = [
  { anahtar: 'listeler', baslik: 'Listeler', simge: 'grid' },
  { anahtar: 'genel', baslik: 'Onay, kod ve QR', simge: 'gear' },
  { anahtar: 'logo', baslik: 'Logo gönderimi', simge: 'upload' },
  { anahtar: 'silinen', baslik: 'Silinen kartlar', simge: 'trash' },
  { anahtar: 'kilavuz', baslik: 'Kılavuz', simge: 'eye' },
];

export function AyarlarSayfasi(o: EkranOzellikleri) {
  const [adres, adresYaz] = useSearchParams();
  const istenen = adres.get('kisim');
  const kisim = AYAR_KISIMLARI.find((k) => k.anahtar === istenen)?.anahtar ?? 'listeler';
  const sec = (k: AyarKismi) => { adresYaz(k === 'listeler' ? {} : { kisim: k }, { replace: true }); };
  return (
    <div className="tc-mas">
      <Sekmeler etiket="Ayarlar" sekmeler={AYAR_KISIMLARI} secili={kisim} sec={sec} />
      <div className="tc-mas-govde">
        {kisim === 'listeler' && <MalzemeAyarlari {...o} />}
        {kisim === 'genel' && <GenelAyarlarBolumu {...o} />}
        {kisim === 'logo' && <LogoGonderimi />}
        {kisim === 'silinen' && <Arsiv {...o} />}
        {kisim === 'kilavuz' && <Kilavuz {...o} />}
      </div>
    </div>
  );
}
