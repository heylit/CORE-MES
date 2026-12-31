import { Link } from 'react-router-dom';

// Boş formun adresi ya uygulamanın bir sayfasıdır ya da sunucunun çizdiği PDF'tir; PDF yeni sekmede açılır.
export function BosFormBagi({ adres, sinif }: { adres: string; sinif?: string }) {
  return adres.startsWith('/api/')
    ? <a className={sinif} href={adres} target="_blank" rel="noopener" onClick={(e) => { e.stopPropagation(); }}>Boş form</a>
    : <Link className={sinif} to={adres} onClick={(e) => { e.stopPropagation(); }}>Boş form</Link>;
}
