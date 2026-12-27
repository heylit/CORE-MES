import { Navigate, useLocation } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { Degerlendirme } from './Degerlendirme.tsx';
import { Firmalar } from './Firmalar.tsx';

// 5360: eski üç liste adresi (yer imi, bağlantı) tek sayfaya kendi süzgeciyle düşer; öteki parametreler korunur, geri tuşu eski adrese dönmez.
const eskiListe = (tur: 'musteri' | 'tedarikci' | 'fason') => function EskiListe() {
  const p = new URLSearchParams(useLocation().search);
  p.set('tur', tur);
  return <Navigate to={`/musteri-tedarikci?${p.toString()}`} replace />;
};

export const rotalar: ModulRotasi[] = [
  { yol: '/musteri-tedarikci', ekran: Firmalar },
  { yol: '/musteri-tedarikci/musteriler', ekran: eskiListe('musteri') },
  { yol: '/musteri-tedarikci/tedarikciler', ekran: eskiListe('tedarikci') },
  { yol: '/musteri-tedarikci/fason', ekran: eskiListe('fason') },
  // 2456-4 b: tedarikçi değerlendirme matrisi; firma ana kaydından ayrı sayfa.
  { yol: '/musteri-tedarikci/degerlendirme', ekran: Degerlendirme },
];
