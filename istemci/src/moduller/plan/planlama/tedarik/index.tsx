import { lazy, type ComponentType } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { EskiEkranOf, PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { EskiEkran } from '../ortak/sayfa/EskiEkran.tsx';
import { MalzemeVeFason } from './MalzemeVeFason.tsx';

// Fasoncu katsayıları ve varsayılan fason süresi yeni ayarlar sayfası gelene dek Terminler ekranındadır.
const ESKI: Record<EskiEkranOf<'malzeme'>, ComponentType<PlanlamaEkranOzellikleri>> = {
  malzplan: lazy(async () => ({ default: (await import('../malzeme/index.tsx')).MalzemePlani })),
  terminler: lazy(async () => ({ default: (await import('../siparis/index.tsx')).Terminler })),
  fasonplan: lazy(async () => ({ default: (await import('../maliyet/index.tsx')).FasonPlani })),
};

export function MalzemeVeFasonSayfasi(o: PlanlamaEkranOzellikleri) {
  const [sorgu] = useSearchParams();
  return <EskiEkran sorgu={sorgu.get('eski')} ekranlar={ESKI} yeni="Yeni Malzeme ve fason sayfasına dön" o={o}><MalzemeVeFason {...o} /></EskiEkran>;
}
