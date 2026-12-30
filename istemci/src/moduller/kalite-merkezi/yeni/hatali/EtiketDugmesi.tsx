import { useState } from 'react';
import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { basilmadiMetni, useDogrudanBasim } from '../../../etiket-merkezi/disari.ts';

// Hatalı parçanın bugünkü etiketi formdan basılır. Sonuç düğmenin yanında yazar: bildirim, formun düğmelerini örterdi.
export function EtiketDugmesi({ etiket }: { etiket: KararEtiketi }) {
  const basim = useDogrudanBasim(etiket.tur, { sessiz: true });
  const [durum, durumYaz] = useState<{ suruyor: boolean; ileti: string | null }>({ suruyor: false, ileti: null });
  if (basim.yazici === null) return null;
  const bas = async () => {
    durumYaz({ suruyor: true, ileti: null });
    const s = await basim.gonder([etiket.id]);
    durumYaz({ suruyor: false, ileti: s.durum === 'gitti' ? 'Etiket basıldı' : basilmadiMetni('Etiket', s) });
  };
  return (
    <>
      <Dugme simge="printer" yukleniyor={durum.suruyor} onClick={() => { void bas(); }}>Etiketi bas</Dugme>
      {durum.ileti !== null && <span role="status">{durum.ileti}</span>}
    </>
  );
}
