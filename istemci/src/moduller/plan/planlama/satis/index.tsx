import { lazy, type ComponentType } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import { type EskiEkranOf, type PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { EskiEkran } from '../ortak/sayfa/EskiEkran.tsx';
import { SatisSiparisleri } from './SatisSiparisleri.tsx';

// Yerine geçilen ekranlar `?eski=<ad>` ile açılır; yeni sayfada karşılığı olmayan araçları (parti taraması, örtüşme, uzatma haritası) orada durur.
const ESKI: Record<EskiEkranOf<'siparisler'>, ComponentType<PlanlamaEkranOzellikleri>> = {
  ysiparis: lazy(async () => ({ default: (await import('../siparis/index.tsx')).Siparisler })),
  sevkiyat: lazy(async () => ({ default: (await import('../sevkiyat/index.tsx')).Sevkiyat })),
  denge: lazy(async () => ({ default: (await import('../siparis/index.tsx')).TerminVeKar })),
};

export function SatisSiparisleriSayfasi(o: PlanlamaEkranOzellikleri) {
  const [sorgu] = useSearchParams(); const eski = sorgu.get('eski');
  if (!o.yetki.maliyetOku && (eski === 'denge' || sorgu.get('bakis') === 'maliyet')) return <DurumKutusu durum="hata" mesaj="Bu sayfayı görme yetkiniz yok." />;
  return <EskiEkran sorgu={eski} ekranlar={ESKI} yeni="Yeni Satış siparişleri sayfasına dön" o={o}><SatisSiparisleri {...o} /></EskiEkran>;
}
