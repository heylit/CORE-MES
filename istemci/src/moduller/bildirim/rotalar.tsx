import { Navigate, useLocation } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { YayinlarSayfasi } from './Bildirimler.tsx';
import { AcikTakipler } from './Kademe.tsx';
import { Merkez } from './merkez/Merkez.tsx';
import { BekleyenOnaylar, OnayGecmisi, OnayVekaletleri } from './Onaylar.tsx';

// Bildirim Merkezi (3405-4 a): bildirim, duyuru ve kademeli takip tek sayfada. Bildirim yönetimi ve E-posta ayarları da bu menüdedir;
// ekranları Sistem Ayarları modülündedir ve oradan bu adrese kaydedilir.
function EskiAdres({ yeni }: { yeni: string }) {
  const { search } = useLocation();
  return <Navigate to={`${yeni}${search}`} replace />;
}

// 4674: sayfayı yalnız "İmza yetkileri" maddesiyle gören rolde kök, göremediği Bekleyen onaylar yerine o maddeyi açar.
function OnaylarKoku() {
  const { data: kullanici } = useOturum();
  if (kullanici && !kullanici.islemler.includes('sayfa.onaylar')) return <Navigate replace to="/onaylar/imza-yetkileri" />;
  return <BekleyenOnaylar />;
}

export const rotalar: ModulRotasi[] = [
  { yol: '/bildirim-merkezi', ekran: Merkez },
  // 4875 a: geciken işler bekleyen işlerin ilk bölümüdür; eski adres o süzgece gider.
  { yol: '/bildirim-merkezi/gecikenlerim', ekran: () => <Navigate to="/bildirim-merkezi?goster=gecikti" replace /> },
  // 4455: Onaylar ve Vekaletler ayrı sayfadır; ekranları bildirim modülündedir (kaynak kişinin onay görevleri).
  { yol: '/onaylar', ekran: OnaylarKoku },
  { yol: '/onaylar/gecmis', ekran: OnayGecmisi },
  { yol: '/onaylar/vekaletler', ekran: OnayVekaletleri },
  // Arşiv Geçmiş sekmesindedir; eski adres oraya gider.
  { yol: '/bildirim-merkezi/arsiv', ekran: () => <Navigate to="/bildirim-merkezi?sekme=gecmis&goster=arsiv" replace /> },
  // Kişide yalnız telefon bildirimi anahtarı kalır, o da Profilim'dedir; eski Tercihlerim adresleri oraya gider.
  ...(['cihaz', 'tercihler'] as const).map((a) => ({ yol: `/bildirim-merkezi/${a}`, ekran: () => <Navigate to="/profil" replace /> })),
  { yol: '/bildirim-merkezi/hazirla', ekran: () => <Navigate to="/bildirim-merkezi/yayinlar?yeni=1" replace /> },
  { yol: '/bildirim-merkezi/yayinlar', ekran: YayinlarSayfasi },
  { yol: '/bildirim-merkezi/acik-takipler', ekran: AcikTakipler },
  // 3435-3 a: kademeli uyarı kaynakları Bildirim ve uyarı yönetiminde sekmedir.
  { yol: '/bildirim-merkezi/kademeli-uyari', ekran: () => <Navigate to="/bildirim-merkezi/yonetim?sekme=kademe" replace /> },
  // Eski adresler (yer imi, gönderilmiş bildirim bağlantısı) yeni yere gider.
  { yol: '/profil/bildirimler', ekran: () => <EskiAdres yeni="/bildirim-merkezi" /> },
  ...(['arsiv', 'hazirla', 'yayinlar'] as const).map((a) => ({ yol: `/profil/bildirimler/${a}`, ekran: () => <EskiAdres yeni={`/bildirim-merkezi/${a}`} /> })),
  { yol: '/profil/bildirimler/tercihler', ekran: () => <Navigate to="/profil" replace /> },
];
