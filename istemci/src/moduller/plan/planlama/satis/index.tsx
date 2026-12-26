import { useSearchParams } from 'react-router-dom';
import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { SatisSiparisleri } from './SatisSiparisleri.tsx';

export function SatisSiparisleriSayfasi(o: PlanlamaEkranOzellikleri) {
  const [sorgu] = useSearchParams();
  if (!o.yetki.maliyetOku && sorgu.get('bakis') === 'maliyet') return <DurumKutusu durum="hata" mesaj="Bu sayfayı görme yetkiniz yok." />;
  return <SatisSiparisleri {...o} />;
}
