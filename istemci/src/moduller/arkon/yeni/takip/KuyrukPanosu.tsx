import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import { acilanIstasyon } from '../cekirdek/gecici-istasyon.ts';
import { useArkon } from '../veri/baglam.ts';
import { IsPanosu } from './IsPanosu.tsx';
import { useIsTakibi } from './veri.ts';

// Operatörün iş panosu: durum sütunları, terminalin çözdüğü cihaz istasyonuyla. İş merkezi çipi yoktur; cihazda kalmış iş merkezi seçimi
// panosunu görünmeden süzmesin.
export function KuyrukPanosu() {
  const { ayarlar, kisi, yetkiVar } = useArkon();
  const v = useIsTakibi(acilanIstasyon(ayarlar.tesis, kisi, yetkiVar('prod.station')) || null);
  if (v.data !== undefined) return <IsPanosu veri={v.data} />;
  return v.isError ? <DurumKutusu durum="hata" hata={v.error} mesaj="İşler okunamadı." yenile={() => void v.refetch()} /> : <DurumKutusu durum="yukleniyor" />;
}
