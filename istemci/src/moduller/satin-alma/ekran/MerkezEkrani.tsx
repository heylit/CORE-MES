import { useSyncExternalStore } from 'react';
import { getRole } from '../merkez/roles.ts';
import { S, V, teklifToplamaMi } from '../merkez/store.ts';
import { TeklifToplama } from './TeklifToplama.tsx';
import { merkezAbone, merkezSurumu, ortakEkranMi } from '../merkez/views.ts';
import { KimlikSeridi } from './KimlikSeridi.tsx';
import { Malzemeler } from './Malzemeler.tsx';
import { Siparisler } from './Siparisler.tsx';
import { TalepAyrinti } from './TalepAyrinti.tsx';
import { TumOnaylar } from '../onay/TumOnaylar.tsx';
import { Teklifler } from './Teklifler.tsx';
import { SiparisVerPenceresi } from './SiparisVerPenceresi.tsx';
import { SiparisDuzenlePenceresi } from './SiparisDuzenlePenceresi.tsx';
import { Tedarikciler } from './Tedarikciler.tsx';
import './ekran.css';

// Siparişler (2430), Malzemeler ve Tedarikçiler (3906 b) ve talep ayrıntısı ortak parçalarla çizilir (2412-2, 2420 a). 4417: iş kutusu ve
// merkezin Talepler listesi kalktı (Talepler tek tablosu talep/ altında); o sayfalarda burada çizim yoktur. Veri ve işlemler merkezindir:
// ekran merkezin her çiziminde yeniden okur, düğmeler merkezin işlemlerini çağırır. Adımların içeriği merkezin gövdesinde kalır.
export function MerkezEkrani() {
  useSyncExternalStore(merkezAbone, merkezSurumu);
  if (!S.ready) return null;
  // 4467: sipariş penceresi hangi sayfada açılırsa açılsın sayfanın üstündedir.
  return <><MerkezSayfasi /><SiparisVerPenceresi /><SiparisDuzenlePenceresi /></>;
}
function MerkezSayfasi() {
  // 3442-3: onaylayanın talep ekranı merkezin gövdesindedir; yalnız kimlik şeridi buradan çizilir (#sa-ekran boş kalır).
  const onayTalebi = getRole() === 'approver' && V.page === 'request' && V.id ? S.requests[V.id] : undefined;
  if (onayTalebi) return <KimlikSeridi r={onayTalebi} adim="Onay" baslik=".sa-onay-kimlik" />;
  if (!ortakEkranMi()) return null;
  if (V.page === 'approvals') return <TumOnaylar />;
  if (V.page === 'request' && teklifToplamaMi()) return <TeklifToplama />;
  if (V.page === 'request') return <TalepAyrinti />;
  if (V.page === 'rfqs') return <Teklifler />;
  if (V.page === 'orders') return <Siparisler />;
  if (V.page === 'materials') return <Malzemeler />;
  if (V.page === 'suppliers') return <Tedarikciler />;
  return null;
}
