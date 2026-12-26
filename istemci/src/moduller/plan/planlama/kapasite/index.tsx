import { lazy, type ComponentType } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { EskiEkranOf, PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { EskiEkran } from '../ortak/sayfa/EskiEkran.tsx';
import { Kapasite } from './Kapasite.tsx';

const ESKI: Record<EskiEkranOf<'kapasite'>, ComponentType<PlanlamaEkranOzellikleri>> = {
  ufuk: lazy(async () => ({ default: (await import('../ufuk/index.tsx')).Ufuk as ComponentType<PlanlamaEkranOzellikleri> })),
  mesaiplan: lazy(async () => ({ default: (await import('../maliyet/index.tsx')).EkMesaiPlani })),
  yillik: lazy(async () => ({ default: (await import('../ufuk/index.tsx')).YillikPlan })),
};

export function KapasiteSayfasi(o: PlanlamaEkranOzellikleri) {
  const [sorgu] = useSearchParams();
  return <EskiEkran sorgu={sorgu.get('eski')} ekranlar={ESKI} yeni="Yeni Kapasite sayfasına dön" o={o}><Kapasite {...o} /></EskiEkran>;
}
