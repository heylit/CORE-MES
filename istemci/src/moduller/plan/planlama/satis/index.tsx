import { Suspense, lazy, type ComponentType } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import { eskiSiparisEkraniMi, type EskiSiparisEkrani, type PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { SatisSiparisleri } from './SatisSiparisleri.tsx';

// Yerine geçilen iki ekran `?eski=<ad>` ile açılır; yeni sayfada karşılığı olmayan araçları (bölme taraması, gecikme değerlendirmesi) orada durur.
const ESKI: Record<EskiSiparisEkrani, ComponentType<PlanlamaEkranOzellikleri>> = {
  ysiparis: lazy(async () => ({ default: (await import('../siparis/index.tsx')).Siparisler })),
  sevkiyat: lazy(async () => ({ default: (await import('../sevkiyat/index.tsx')).Sevkiyat })),
};

export function SatisSiparisleriSayfasi(o: PlanlamaEkranOzellikleri) {
  const [sorgu] = useSearchParams(); const eski = sorgu.get('eski');
  if (!eskiSiparisEkraniMi(eski)) return <SatisSiparisleri {...o} />;
  const Ekran = ESKI[eski];
  return (
    <div className="tc-py-bolumlu" data-bolum={eski}>
      <p className="tc-yps-eski">Eski görünüm. <Link to="/plan/siparisler">Yeni Satış siparişleri sayfasına dön</Link></p>
      <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><Ekran {...o} /></Suspense>
    </div>
  );
}
