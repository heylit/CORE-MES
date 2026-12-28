import type { Is } from './tipler.ts';
import { devamBilgisi } from './kurallar.ts';

// Gelen parçanın işinde ana emrin numarası öndedir; kaydın yazıldığı kendi numarası yanında küçük durur.
export function IsNo({ is }: { is: Pick<Is, 'no' | 'pkg'> }) {
  const d = devamBilgisi(is.pkg);
  return d === null ? <>{is.no}</> : <>{d.anaEmirNo} <small>{is.no}</small></>;
}
