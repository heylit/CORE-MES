import { useState } from 'react';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { basilmadiMetni, useDogrudanBasim } from '../../../etiket-merkezi/disari.ts';

// Hatalı partinin etiketi kayıttan basılır; yazıcının cevabı kararı geri almaz. Sonuç düğmenin yanında yazar: bildirim, sıradaki işin karar
// düğmesini örterdi. `bekliyor`: etiket yeni doğdu; bu cihazdan basılamıyorsa Basılacaklar'da durduğu söylenir.
export function EtiketDugmesi({ idler, metin, bekliyor = false }: { idler: readonly number[]; metin: string; bekliyor?: boolean }) {
  const basim = useDogrudanBasim('hatali-parca', { sessiz: true });
  const [durum, durumYaz] = useState<{ suruyor: boolean; ileti: string | null }>({ suruyor: false, ileti: null });
  if (basim.yazici === null) return bekliyor ? <span>{`Etiketler Basılacaklar'da (${basim.eksik === 'yetki' ? 'basma izni yok' : 'yazıcı seçili değil'})`}</span> : null;
  const bas = async () => {
    durumYaz({ suruyor: true, ileti: null });
    const s = await basim.gonder(idler);
    durumYaz({ suruyor: false, ileti: s.durum === 'gitti' ? 'Etiket basıldı' : basilmadiMetni('Etiket', s) });
  };
  return (
    <>
      <Dugme simge="printer" yukleniyor={durum.suruyor} onClick={() => { void bas(); }}>{metin}</Dugme>
      {durum.ileti !== null && <span role="status">{durum.ileti}</span>}
    </>
  );
}
