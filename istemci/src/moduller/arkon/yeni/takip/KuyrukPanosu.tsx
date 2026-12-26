import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import { acilanIstasyon } from '../cekirdek/gecici-istasyon.ts';
import { istasyonBul } from '../cekirdek/tesis.ts';
import { IsMerkeziSuzgeci, useTesisSecimi } from '../pano/ortak.tsx';
import { useArkon } from '../veri/baglam.ts';
import { IsPanosu } from './IsPanosu.tsx';
import type { Kapsam } from './kurallar.ts';
import { useIsTakibi } from './veri.ts';

// Üretim > İş panosu: panonun verisi, terminalin çözdüğü cihaz istasyonuyla. merkezli: iş merkezi çipi de süzer (planlamacı); operatörde
// çip yoktur, cihazda kalmış iş merkezi seçimi panosunu görünmeden süzmesin.
export function KuyrukPanosu({ ilkKapsam, merkezli = false }: { ilkKapsam?: Kapsam; merkezli?: boolean }) {
  const { ayarlar, kisi, yetkiVar } = useArkon();
  const { tesis } = ayarlar;
  const [wc, wcYaz, ortakTesis] = useTesisSecimi('planWc');
  const v = useIsTakibi(acilanIstasyon(tesis, kisi, yetkiVar('prod.station')) || null);
  const icerik = v.data !== undefined
    ? <IsPanosu veri={v.data} ilkKapsam={ilkKapsam} suz={!merkezli || wc === '' ? undefined : (s) => istasyonBul(tesis, s.istasyon).wc === wc} />
    : v.isError ? <DurumKutusu durum="hata" hata={v.error} mesaj="İşler okunamadı." yenile={() => void v.refetch()} /> : <DurumKutusu durum="yukleniyor" />;
  return <>{!merkezli || ortakTesis ? null : <IsMerkeziSuzgeci deger={wc} degistir={wcYaz} />}{icerik}</>;
}
