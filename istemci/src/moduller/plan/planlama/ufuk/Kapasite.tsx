import { lazy, type ComponentType } from 'react';
import type { PlanlamaEkranOzellikleri, SayfaninBolumu } from '../gorunumler.ts';
import { BolumluSayfa } from '../ortak/BolumluSayfa.tsx';
import { Ufuk } from './Ufuk.tsx';
import { YillikPlan } from './YillikPlan.tsx';

// Kapasite (3038): ek mesai, fason, ufuk ve yıllık plan tek sayfadır; açılışta yük haritası (grup x hafta), hücreye basınca o haftanın
// işleri ve ek mesai / fason bölümüne geçiş. Bölümler eski sayfaların kendisidir, yalnız yerleri değişti; bölüm adresin sorgusundadır.
const EkMesaiPlani = lazy(async () => ({ default: (await import('../maliyet/index.tsx')).EkMesaiPlani as ComponentType<PlanlamaEkranOzellikleri> }));
const FasonPlani = lazy(async () => ({ default: (await import('../maliyet/index.tsx')).FasonPlani as ComponentType<PlanlamaEkranOzellikleri> }));

const BOLUM: Record<SayfaninBolumu<'kapasite'>, ComponentType<PlanlamaEkranOzellikleri>> = { ufuk: Ufuk, mesaiplan: EkMesaiPlani, fasonplan: FasonPlani, yillik: YillikPlan };

export function Kapasite(o: PlanlamaEkranOzellikleri) {
  return <BolumluSayfa sayfa="kapasite" etiket="Kapasite bölümleri" bolumler={BOLUM} o={o} sinif="tc-pyu-kapasite" />;
}
