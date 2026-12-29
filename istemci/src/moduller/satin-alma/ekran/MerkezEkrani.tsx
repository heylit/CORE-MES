import { useSyncExternalStore } from 'react';
import { DurumKutusu, Dugme } from '../../../ortak/arayuz/index.ts';
import { siparisListesi } from '../merkez/calc.ts';
import { AYRINTI, go } from '../merkez/ui.ts';
import { todayStr } from '../merkez/util.ts';
import { getRole } from '../merkez/roles.ts';
import { S, V, teklifToplamaMi } from '../merkez/store.ts';
import { TeklifToplama } from './TeklifToplama.tsx';
import { merkezAbone, merkezSurumu, ortakEkranMi } from '../merkez/views.ts';
import { KimlikSeridi } from './KimlikSeridi.tsx';
import { OnaySayfasi } from './OnaySayfasi.tsx';
import { Malzemeler } from './Malzemeler.tsx';
import { Siparisler } from './Siparisler.tsx';
import { SiparisSayfasi, donusEtiketi } from './SiparisSayfasi.tsx';
import { TumOnaylar } from '../onay/TumOnaylar.tsx';
import { Teklifler } from './Teklifler.tsx';
import { SiparisVerPenceresi } from './SiparisVerPenceresi.tsx';
import { SiparisDuzenlePenceresi } from './SiparisDuzenlePenceresi.tsx';
import { Tedarikciler } from './Tedarikciler.tsx';
import './ekran.css';

// Siparişler (2430), siparişin sayfası (4453), Malzemeler ve Tedarikçiler (3906 b) ortak parçalarla çizilir (2412-2, 2420 a). 4417: iş kutusu ve
// merkezin Talepler listesi kalktı (Talepler tek tablosu talep/ altında); o sayfalarda burada çizim yoktur. Veri ve işlemler merkezindir:
// ekran merkezin her çiziminde yeniden okur, düğmeler merkezin işlemlerini çağırır. Adımların içeriği merkezin gövdesinde kalır.
export function MerkezEkrani() {
  useSyncExternalStore(merkezAbone, merkezSurumu);
  if (!S.ready) return null;
  // 4467: sipariş penceresi hangi sayfada açılırsa açılsın sayfanın üstündedir.
  return <><MerkezSayfasi /><SiparisVerPenceresi /><SiparisDuzenlePenceresi /></>;
}
function MerkezSayfasi() {
  // Kararı olmayan talepte onaylayanın gövdesini merkez yazar; buradan yalnız kimlik şeridi çizilir (3442-3).
  const onayTalebi = getRole() === 'approver' && V.page === 'request' && V.id ? S.requests[V.id] : undefined;
  if (onayTalebi) return <><KimlikSeridi r={onayTalebi} adim="Onay" baslik=".sa-onay-kimlik, .sa-onay-sayfasi > .tc-sbaslik" />{ortakEkranMi() && <OnaySayfasi key={onayTalebi.id} r={onayTalebi} />}</>;
  if (!ortakEkranMi()) return null;
  if (V.page === 'approvals') return <TumOnaylar />;
  if (V.page === 'request' && teklifToplamaMi()) return <TeklifToplama />;
  if (V.page === 'request') return <AcikSiparis />;
  if (V.page === 'rfqs') return <Teklifler />;
  if (V.page === 'orders') return <Siparisler />;
  if (V.page === 'materials') return <Malzemeler />;
  if (V.page === 'suppliers') return <Tedarikciler />;
  return null;
}
// 4681: merkezin talep sayfası yoktur; açık kayıt siparişin sayfasıdır. Siparişsiz talep aşamasının sayfasına yönlenir (bagla.ts); o ana
// kadar yükleniyor yazar.
function AcikSiparis() {
  const r = V.id ? S.requests[V.id] : undefined;
  const s = r && V.siparis ? siparisListesi(todayStr()).find((x) => x.anahtar === `${r.id}:${V.siparis ?? ''}`) : undefined;
  if (r && s) return <SiparisSayfasi r={r} s={s} />;
  if (r) return <DurumKutusu durum="yukleniyor" />;
  return (
    <div className="sa-ekran">
      <Dugme tur="ikincil" simge="chev-left" onClick={() => { go(AYRINTI.donus); }} data-sa-geri="">{donusEtiketi()}</Dugme>
      <DurumKutusu durum="bos" mesaj="Talep bulunamadı; silinmiş olabilir." />
    </div>
  );
}
