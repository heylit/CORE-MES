import { KuyrukPanosu } from '../takip/KuyrukPanosu.tsx';
import { TekTahta } from '../takip/TekTahta.tsx';
import { SayfaCercevesi } from './ortak.tsx';

// İş panosu (5559): işlerin durumu ve istasyon sırası tek tahtadadır. Yalnız Kuyruk yetkisi olan (operatör) durum sütunlarını kendi
// işleriyle görür (4705), sırayı değiştiremez.
export function IsPanosuSayfasi() {
  return (
    <SayfaCercevesi simge="layers" baslik="İş panosu" renk="hazard">
      <TekTahta />
    </SayfaCercevesi>
  );
}
export function KuyrukSayfasi() {
  return (
    <SayfaCercevesi simge="layers" baslik="İş panosu" renk="hazard">
      <KuyrukPanosu />
    </SayfaCercevesi>
  );
}
