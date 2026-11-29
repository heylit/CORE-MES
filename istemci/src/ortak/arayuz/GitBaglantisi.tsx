import { Link } from 'react-router-dom';
import { Simge } from './Simge.tsx';
import './git-baglantisi.css';

// Bir bölümden kaydın sahibi ekrana giden tek eylem ("Stok Merkezi'nde aç"): bağlantı olduğu görünür (renk, simge, üzerinde alt çizgi)
// ve dokunma hedefi tam yüksekliktedir (3839, Arayüz).
export function GitBaglantisi({ to, children }: { to: string; children: string }) {
  return (
    <Link className="tc-git" to={to}>
      <span>{children}</span>
      <Simge ad="next" boyut="k" />
    </Link>
  );
}
