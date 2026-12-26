import { Suspense, type ComponentType, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DurumKutusu } from '../../../../../ortak/arayuz/index.ts';
import { gorunumAdresi, type EskiEkran as EskiAd, type PlanlamaEkranOzellikleri } from '../../gorunumler.ts';

// Yerine geçilen ekran `?eski=<ad>` ile, dönüş bağıyla açılır; sorguda bu sayfanın eski ekranı yoksa yeni sayfa çizilir.
export function EskiEkran<E extends EskiAd>({ sorgu, ekranlar, yeni, o, children }: {
  sorgu: string | null; ekranlar: Readonly<Record<E, ComponentType<PlanlamaEkranOzellikleri>>>; yeni: string; o: PlanlamaEkranOzellikleri; children: ReactNode;
}) {
  if (sorgu === null || !Object.hasOwn(ekranlar, sorgu)) return children;
  const ad = sorgu as E; const Ekran: ComponentType<PlanlamaEkranOzellikleri> = ekranlar[ad];
  return (
    <div className="tc-py-bolumlu" data-bolum={ad}>
      <p className="tc-yp-eski">Eski görünüm. <Link to={gorunumAdresi(ad)}>{yeni}</Link></p>
      <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><Ekran {...o} /></Suspense>
    </div>
  );
}
