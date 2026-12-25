import { Suspense, lazy, type ComponentType } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import { eskiSiparisEkraniMi, gorunumAdresi, type EskiSiparisEkrani, type PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { SatisSiparisleri } from './SatisSiparisleri.tsx';

// Yerine geçilen ekranlar `?eski=<ad>` ile açılır; yeni sayfada karşılığı olmayan araçları (parti taraması, örtüşme, uzatma haritası) orada durur.
const ESKI: Record<EskiSiparisEkrani, ComponentType<PlanlamaEkranOzellikleri>> = {
  ysiparis: lazy(async () => ({ default: (await import('../siparis/index.tsx')).Siparisler })),
  sevkiyat: lazy(async () => ({ default: (await import('../sevkiyat/index.tsx')).Sevkiyat })),
  denge: lazy(async () => ({ default: (await import('../siparis/index.tsx')).TerminVeKar })),
};

export function SatisSiparisleriSayfasi(o: PlanlamaEkranOzellikleri) {
  const [sorgu] = useSearchParams(); const eski = sorgu.get('eski');
  if (!o.yetki.maliyetOku && (eski === 'denge' || sorgu.get('bakis') === 'maliyet')) return <DurumKutusu durum="hata" mesaj="Bu sayfayı görme yetkiniz yok." />;
  if (!eskiSiparisEkraniMi(eski)) return <SatisSiparisleri {...o} />;
  const Ekran = ESKI[eski];
  return (
    <div className="tc-py-bolumlu" data-bolum={eski}>
      <p className="tc-yps-eski">Eski görünüm. <Link to={gorunumAdresi(eski)}>Yeni Satış siparişleri sayfasına dön</Link></p>
      <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><Ekran {...o} /></Suspense>
    </div>
  );
}
