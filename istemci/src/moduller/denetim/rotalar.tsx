import { Navigate } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { DenetimKaydi } from './DenetimKaydi.tsx';

// 5364: sayfayı yalnız "Kalite kayıtları" maddesiyle gören kişide kök (ve `?kayitlar=`, `?modul=` taşıyan bağ) o maddeyi açar; göremediği
// defterin uçlarına istek atmaz, attığı her istek Güvenlik Merkezi'ne ret yazardı.
function DenetimKoku() {
  const { data: kullanici } = useOturum();
  if (!kullanici) return null;
  return kullanici.islemler.includes('sayfa.denetim') ? <DenetimKaydi /> : <Navigate replace to="/denetim/kalite-kayitlari" />;
}

export const rotalar: ModulRotasi[] = [{ yol: '/denetim', ekran: DenetimKoku }];
