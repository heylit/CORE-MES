import { Navigate, useLocation } from 'react-router-dom';

// Bu sorgular sevk planınındır: bildirimdeki, aramadaki ve kaydedilmiş `/sevkiyat?tarih=…` bağlantıları aynı günü ve işi açsın.
const PLAN_SORGULARI = ['tarih', 'gorunum', 'yeni', 'is', 'adim'];

// Sevkiyat menüden açılınca ilk sayfa Sevkiyat işleridir.
export function SevkiyatGirisi() {
  const { search } = useLocation(), sorgu = new URLSearchParams(search);
  return <Navigate to={`/sevkiyat/${PLAN_SORGULARI.some((s) => sorgu.has(s)) ? 'hafta' : 'tum-isler'}${search}`} replace />;
}
