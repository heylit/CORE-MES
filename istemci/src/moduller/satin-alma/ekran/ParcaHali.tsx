import { parcaDurumuMetni, parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import { Rozet } from '../../../ortak/arayuz/index.ts';
import './parca-hali.css';

// 5455: hizmete giden parçanın statüsü (stoktaki ara stok rozetiyle aynı söz) ve durumu; kart adı bunu söylemez.
export function ParcaHali({ h, durumsuz = false }: { h: FasonParcaHali | undefined; durumsuz?: boolean }) {
  if (h === undefined) return null;
  const durum = durumsuz ? null : parcaDurumuMetni(h);
  return <span className="sa-parca-hali"><Rozet ton={h.gectigi.length === 0 && h.durum !== 'dondu' ? 'pasif' : 'bilgi'}>{parcaStatusuMetni(h)}</Rozet>{durum !== null && <small>{durum}</small>}</span>;
}
