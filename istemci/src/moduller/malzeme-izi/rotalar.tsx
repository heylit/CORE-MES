import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';

// Malzeme 360'ın içeriği malzeme kartının Stok ve ihtiyaç sekmesindedir; eski yer imleri çalışır, geçmişe adım yazmaz. Adresteki numarayı
// kartın kimliğine katalog çevirir; numara bilinmiyorsa bunu o söyler.
function KartaYonlen() {
  const { id = '' } = useParams();
  return <Navigate replace to={`/malzemeler?${new URLSearchParams({ no: id, sekme: 'stok' }).toString()}`} />;
}
function KatalogaYonlen() {
  const ara = useSearchParams()[0].get('ara') ?? '';
  return <Navigate replace to={`/malzemeler${ara ? `?${new URLSearchParams({ ara }).toString()}` : ''}`} />;
}

export const rotalar: ModulRotasi[] = [
  { yol: '/malzeme-izi', ekran: KatalogaYonlen },
  { yol: '/malzeme-izi/:id', ekran: KartaYonlen },
];
