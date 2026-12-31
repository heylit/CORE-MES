import { Navigate, useSearchParams } from 'react-router-dom';
import { gorunumYolu, type EkranOzellikleri } from '../yeni/sekmeler.ts';
import { ResimVeModeller } from './index.tsx';

// Stüdyo bir parçanındır: adreste ya da geçişte parça yoksa parça Parçalar'dan seçilir.
export function ResimVeModellerSayfasi(p: EkranOzellikleri) {
  const [adres] = useSearchParams();
  const parcaVar = Number(adres.get('parca')) > 0 || typeof p.gecis?.on?.['malzemeNo'] === 'number';
  return parcaVar ? <ResimVeModeller {...p} /> : <Navigate to={gorunumYolu('parcalar')} replace />;
}
