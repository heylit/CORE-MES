import { lazy, type ComponentType } from 'react';
import type { PlanlamaEkranOzellikleri, SayfaninBolumu } from './gorunumler.ts';
import { BolumluSayfa } from './ortak/BolumluSayfa.tsx';

// Sekmeli planlama sayfaları (4246; Kapasite 3038 ile aynı kalıp). Sekmeler eski sayfaların kendisidir, yalnız yerleri değişti; her sekme
// kendi parçasından açılışta yüklenir (PARCA-SOZLESMESI.md bileşen adları).
type Bilesen = ComponentType<PlanlamaEkranOzellikleri>;
const yukle = <M extends Record<string, unknown>>(al: () => Promise<M>, ad: keyof M & string) => lazy(async () => ({ default: (await al())[ad] as Bilesen }));

const SIPARISLER: Record<SayfaninBolumu<'siparisler'>, Bilesen> = {
  ysiparis: yukle(() => import('./siparis/index.tsx'), 'Siparisler'),
  sevkiyat: yukle(() => import('./sevkiyat/index.tsx'), 'Sevkiyat'),
};
const MALZEME: Record<SayfaninBolumu<'malzeme'>, Bilesen> = {
  malzplan: yukle(() => import('./malzeme/index.tsx'), 'MalzemePlani'),
  terminler: yukle(() => import('./siparis/index.tsx'), 'Terminler'),
};
const MALIYET: Record<SayfaninBolumu<'maliyetler'>, Bilesen> = {
  maliyet: yukle(() => import('./maliyet/index.tsx'), 'Maliyetler'),
  giderler: yukle(() => import('./maliyet/index.tsx'), 'GenelGider'),
  denge: yukle(() => import('./siparis/index.tsx'), 'TerminVeKar'),
};

export function SiparislerSayfasi(o: PlanlamaEkranOzellikleri) {
  return <BolumluSayfa sayfa="siparisler" etiket="Siparişler bölümleri" bolumler={SIPARISLER} o={o} />;
}
export function MalzemeSayfasi(o: PlanlamaEkranOzellikleri) {
  return <BolumluSayfa sayfa="malzeme" etiket="Malzeme bölümleri" bolumler={MALZEME} o={o} />;
}
export function MaliyetSayfasi(o: PlanlamaEkranOzellikleri) {
  return <BolumluSayfa sayfa="maliyetler" etiket="Maliyet bölümleri" bolumler={MALIYET} o={o} />;
}
