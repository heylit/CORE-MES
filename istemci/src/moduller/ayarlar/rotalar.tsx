import { Navigate } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { BildirimYonetimi } from './BildirimYonetimi.tsx';
import { LogoAyarlariSayfasi, LogoHazirlikSayfasi, SmartesAyarlariSayfasi, SmartesHazirlikSayfasi } from './MerkezBolumleri.tsx';
import { SistemAyarlari } from './SistemAyarlari.tsx';

export const rotalar: ModulRotasi[] = [
  { yol: '/ayarlar', ekran: SistemAyarlari },
  // Yetki ekranları Sistem Ayarları'nın Yetki ve güvenlik bölümündedir; eski adresleri oraya gider.
  { yol: '/ayarlar/yetkiler', ekran: () => <Navigate to="/ayarlar?bolum=yetki&konu=roller" replace /> },
  { yol: '/ayarlar/sayfa-yetkileri', ekran: () => <Navigate to="/ayarlar?bolum=yetki&konu=kisiler" replace /> },
  // Bildirim yönetimi ve E-posta Bildirim Merkezi > Ayarlar'dadır (3405-4 a); ekranlar bu modülündür. Eski adres oraya gider.
  { yol: '/bildirim-merkezi/yonetim', ekran: BildirimYonetimi },
  // 3456: E-posta, Bildirim ayarlarının sekmesidir; eski adres oraya gider.
  { yol: '/bildirim-merkezi/eposta', ekran: () => <Navigate to="/bildirim-merkezi/yonetim?sekme=eposta" replace /> },
  { yol: '/ayarlar/bildirim-yonetimi', ekran: () => <Navigate to="/bildirim-merkezi/yonetim" replace /> },
  // 3737 a: Logo ve SmartES sayfasının Hazırlık ve Tüm ayarlar maddeleri; ekran bu modülün, menü o sayfanındır.
  { yol: '/logo/hazirlik', ekran: LogoHazirlikSayfasi },
  { yol: '/logo/ayarlar', ekran: LogoAyarlariSayfasi },
  { yol: '/smartes/hazirlik', ekran: SmartesHazirlikSayfasi },
  { yol: '/smartes/ayarlar', ekran: SmartesAyarlariSayfasi },
];
