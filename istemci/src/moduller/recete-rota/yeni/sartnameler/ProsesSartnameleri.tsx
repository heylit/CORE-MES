import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { yetkiHesapla } from '../yetki.ts';
import { SartnameTalimat } from './SartnameTalimat.tsx';
import './sartnameler.css';

// Şartname ve talimatlar Proses menüsündedir (4099): kütüphaneler ve verisi rota modülünündür, sayfa yalnız Proses'in ikinci menüsünde açılır.
// Okuma rota okuma yetkisiyle, yazma düğmeleri rota.sartname-yaz, rota.sartname-yayinla ve rota.talimat-yaz ile gelir.
export function ProsesSartnameleri() {
  const izin = useYetki();
  if (!izin.hazir) return <DurumKutusu durum="yukleniyor" />;
  const yetki = yetkiHesapla(izin);
  if (!yetki.oku) return <DurumKutusu durum="bos" mesaj="Şartname ve talimatlar için yetkiniz yok." />;
  return <SartnameTalimat yetki={yetki} />;
}
