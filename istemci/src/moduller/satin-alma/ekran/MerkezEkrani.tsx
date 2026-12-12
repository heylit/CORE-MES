import { useSyncExternalStore } from 'react';
import { getRole } from '../merkez/roles.ts';
import { S, V, teklifToplamaMi } from '../merkez/store.ts';
import { TeklifToplama } from './TeklifToplama.tsx';
import { merkezAbone, merkezSurumu, ortakEkranMi } from '../merkez/views.ts';
import { IsKutusu } from './IsKutusu.tsx';
import { KimlikSeridi } from './KimlikSeridi.tsx';
import { Malzemeler } from './Malzemeler.tsx';
import { Siparisler } from './Siparisler.tsx';
import { TalepAyrinti } from './TalepAyrinti.tsx';
import { Talepler } from './Talepler.tsx';
import { Teklifler } from './Teklifler.tsx';
import { Tedarikciler } from './Tedarikciler.tsx';
import './ekran.css';

// Satın almacının iş kutusu, Talepler, Siparişler (2430), Malzemeler ve Tedarikçiler (3906 b) ve talep ayrıntısı ortak parçalarla çizilir (2412-2, 2420 a). Veri ve işlemler merkezindir:
// ekran merkezin her çiziminde yeniden okur, düğmeler merkezin işlemlerini çağırır. Adımların içeriği merkezin gövdesinde kalır.
export function MerkezEkrani() {
  useSyncExternalStore(merkezAbone, merkezSurumu);
  if (!S.ready) return null;
  // 3442-3: onaylayanın talep ekranı merkezin gövdesindedir; yalnız kimlik şeridi buradan çizilir (#sa-ekran boş kalır).
  const onayTalebi = getRole() === 'approver' && V.page === 'request' && V.id ? S.requests[V.id] : undefined;
  if (onayTalebi) return <KimlikSeridi r={onayTalebi} adim="Onay" baslik=".sa-onay-kimlik" />;
  if (!ortakEkranMi()) return null;
  if (V.page === 'request' && teklifToplamaMi()) return <TeklifToplama />;
  if (V.page === 'request') return <TalepAyrinti />;
  if (V.page === 'requests') return <Talepler />;
  if (V.page === 'rfqs') return <Teklifler />;
  if (V.page === 'orders') return <Siparisler />;
  if (V.page === 'materials') return <Malzemeler />;
  if (V.page === 'suppliers') return <Tedarikciler />;
  return <IsKutusu />;
}
