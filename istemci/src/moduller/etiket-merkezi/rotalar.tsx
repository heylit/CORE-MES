import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { Navigate, useLocation } from 'react-router-dom';
import { EskiBasAdresi, SablonKatalogu, YaziciDenemesi } from './EtiketMerkezi.tsx';
import { EtiketTablosu } from './EtiketTablosu.tsx';
import { OtomatikBaskilar } from './Otomatik.tsx';
import { Pano } from './Pano.tsx';
import { Yazicilar } from './Yazicilar.tsx';

// Diğer modüllerin düğmeleri `/etiket-merkezi?tur=…&id=…` adresine gelir; seçimli adres Etiket bas'a taşınır, seçimsiz kök Pano'dur (2992 a).
// 4603: Etiket bas, Basılacaklar ve Baskı geçmişi tek tablodur; eski adresler seçimiyle oraya taşınır.
const Tasi = ({ durum }: { durum?: string }) => {
  const a = new URLSearchParams(useLocation().search);
  if (durum) a.set('durum', durum);
  return <Navigate replace to={`/etiket-merkezi/etiketler?${a.toString()}`} />;
};
const Kok = () => <EskiBasAdresi pano={() => <Pano />} />;

export const rotalar: ModulRotasi[] = [
  { yol: '/etiket-merkezi', ekran: Kok },
  { yol: '/etiket-merkezi/bas', ekran: () => <Tasi /> },
  { yol: '/etiket-merkezi/etiketler', ekran: EtiketTablosu },
  { yol: '/etiket-merkezi/otomatik', ekran: OtomatikBaskilar },
  { yol: '/etiket-merkezi/sablonlar', ekran: SablonKatalogu },
  { yol: '/etiket-merkezi/deneme', ekran: YaziciDenemesi },
  { yol: '/etiket-merkezi/yazicilar', ekran: Yazicilar },
  { yol: '/etiket-merkezi/baskilar', ekran: () => <Tasi durum="basildi" /> },
];
