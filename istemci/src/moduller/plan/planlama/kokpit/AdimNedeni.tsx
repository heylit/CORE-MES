import { useInRouterContext } from 'react-router-dom';
import { GitBaglantisi } from '../../../../ortak/arayuz/index.ts';
import { gecis, gecisAdresi } from '../../veri-sagligi/planlanamayan/kurallar.ts';
import { useAdimNedenleri } from './adim-nedenleri.ts';

// Yerleşmeyen adımın sunucudaki nedeni ve düzeltildiği sayfanın bağlantısı. Neden okunmadıysa hiçbir şey çizmez; sayfayı açamayan kişi yalnız
// cümleyi görür.
export function AdimNedeni({ id }: { id: string }) {
  const { nedenler, acabilir } = useAdimNedenleri();
  const yonlendirici = useInRouterContext();
  const n = nedenler.get(id);
  if (n === undefined) return null;
  const g = gecis(n.nedenKodu, n.hedef);
  return (
    <span className="tc-pyq-adim-nedeni" data-adim-nedeni={id}>
      <small>{n.neden}</small>
      {g !== null && yonlendirici && acabilir(g.islem) && <GitBaglantisi to={gecisAdresi(g, null)}>{g.baslik}</GitBaglantisi>}
    </span>
  );
}
