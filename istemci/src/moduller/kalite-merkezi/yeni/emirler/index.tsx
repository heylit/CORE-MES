import { useEffect, useState } from 'react';
import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { uretimEmriKimligi } from '../../studyo/kurallar.ts';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { EmirKaliteSayfasi } from './EmirKaliteSayfasi.tsx';
import { EmirListesi, useEmirListesiDurumu } from './EmirListesi.tsx';
import { Siparisler, SiparisSayfasi } from './Siparisler.tsx';
import './emirler.css';
import './emir-kalite.css';

// Uygulamanın ikinci menüsünde iş emri sayacı yoktur (navCounts).
export const IsEmirleriSayaci: KmSayaci = null;

type Yer = { tur: 'liste' } | { tur: 'emir'; id: number } | { tur: 'siparisler' } | { tur: 'siparis'; kimlik: string };
const LISTE: Yer = { tur: 'liste' };

// Üretim emirlerinin kalite planı, ölçümü ve lot kararı (5682). Üretimi olmayan siparişler ayrı listededir.
export function IsEmirleri({ veri, yetki, gecis, gecisTamam, git }: EkranOzellikleri) {
  const [yer, yerYaz] = useState<Yer>(LISTE);
  const liste = useEmirListesiDurumu();

  // Geçiş bir kez işlenir: başka görünümden gelen "aç" isteği sayfayı açar.
  useEffect(() => {
    if (!gecis) return;
    gecisTamam();
    if (!gecis.ac || gecis.ac === 'yeni') return;
    const id = uretimEmriKimligi(gecis.ac);
    yerYaz(id === null ? { tur: 'siparis', kimlik: gecis.ac } : { tur: 'emir', id });
  }, [gecis]);

  const siparisler = () => { yerYaz({ tur: 'siparisler' }); };
  if (yer.tur === 'emir') return <EmirKaliteSayfasi key={yer.id} uretimEmriId={yer.id} veri={veri} yetki={yetki} git={git} geri={() => { yerYaz(LISTE); }} />;
  if (yer.tur === 'siparis') {
    const emir = veri.emir.find((x) => x._id === yer.kimlik);
    if (emir) return <SiparisSayfasi veri={veri} yetki={yetki} emir={emir} git={git} geri={siparisler} />;
    if (veri.emirKaynagiHatasi) return <DurumKutusu durum="hata" mesaj={hataIletisi(veri.emirKaynagiHatasi, 'Sipariş alınamadı.')} />;
  }
  if (yer.tur !== 'liste') return <Siparisler veri={veri} geri={() => { yerYaz(LISTE); }} ac={(kimlik) => { yerYaz({ tur: 'siparis', kimlik }); }} />;
  return <EmirListesi liste={liste} ac={(id) => { yerYaz({ tur: 'emir', id }); }} siparisler={siparisler} />;
}
