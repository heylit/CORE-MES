import { lazy, type ComponentType } from 'react';
import type { PlanlamaEkranOzellikleri, SayfaninBolumu } from './gorunumler.ts';
import { BolumluSayfa } from './ortak/BolumluSayfa.tsx';

// Sekmeli planlama sayfaları (4246; Kapasite 3038 ile aynı kalıp). Sekmeler eski sayfaların kendisidir, yalnız yerleri değişti; her sekme
// kendi parçasından açılışta yüklenir (PARCA-SOZLESMESI.md bileşen adları).
type Bilesen = ComponentType<PlanlamaEkranOzellikleri>;
const yukle = <M extends Record<string, unknown>>(al: () => Promise<M>, ad: keyof M & string) => lazy(async () => ({ default: (await al())[ad] as Bilesen }));

const MALIYET: Record<SayfaninBolumu<'maliyetler'>, Bilesen> = {
  maliyet: yukle(() => import('./maliyet/index.tsx'), 'Maliyetler'),
  giderler: yukle(() => import('./maliyet/index.tsx'), 'GenelGider'),
};

export function MaliyetSayfasi(o: PlanlamaEkranOzellikleri) {
  return <BolumluSayfa sayfa="maliyetler" etiket="Maliyet bölümleri" bolumler={MALIYET} o={o} />;
}
