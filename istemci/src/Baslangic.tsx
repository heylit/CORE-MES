import { useCallback, useRef } from 'react';
import { DurumKutusu } from './ortak/arayuz/index.ts';
import { hataIletisi } from './ortak/veri/api.ts';
import { useBostaCikis } from './ortak/veri/bosta-cikis.ts';
import { useCikis, useOturum } from './ortak/veri/oturum.ts';
import { useOturumDuyurulari } from './ortak/veri/pencereler.ts';
import { Giris } from './moduller/oturum/Giris.tsx';
import { BaslangicPenceresi } from './moduller/profil/BaslangicPenceresi.tsx';

// Küçük başlangıç penceresi (5645): üstte duran widget onu açan sayfayla birlikte kapandığından, CORE MES kapanınca da kalsın diye
// onu bu pencere taşır. Oturum kuralları programın kendisiyle aynıdır.
export function Baslangic() {
  const oturum = useOturum();
  const cikis = useCikis();
  const istasyonda = oturum.data?.cihazProfili === 'istasyon';
  useBostaCikis(istasyonda, () => { cikis.mutate(); });
  // Yalnız buradan giren kişiye pencereler kendiliğinden açılır; başka pencereden giren kişi "Aç"a kendisi basar.
  const buradanGirildi = useRef(false);
  useOturumDuyurulari(() => { buradanGirildi.current = false; });
  const acilisiAl = useCallback(() => {
    const vardi = buradanGirildi.current;
    buradanGirildi.current = false;
    return vardi;
  }, []);

  if (oturum.isPending) return <div className="tc-acilis"><DurumKutusu durum="yukleniyor" /></div>;
  if (oturum.isError && oturum.data === undefined) {
    return <div className="tc-acilis"><DurumKutusu durum="hata" mesaj={hataIletisi(oturum.error, 'Sunucuya ulaşılamadı')} yenile={() => { void oturum.refetch(); }} /></div>;
  }
  const kullanici = oturum.data;
  if (kullanici === null) return <Giris kucuk girildi={() => { buradanGirildi.current = true; }} />;
  return <BaslangicPenceresi key={kullanici.id} kullanici={kullanici} acilisiAl={acilisiAl} cikis={cikis} />;
}
