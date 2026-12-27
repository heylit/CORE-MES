import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmHataliKurulu } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import { DurumKutusu, Dugme, Pencere } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, api } from '../../../../ortak/veri/api.ts';
import '../bugun/bugun.css';
import { AkisSaglayici, useBitisiBildir } from '../is-akisi.tsx';
import { KURULLAR_ANAHTARI, KurulPaneli } from './KurulPaneli.tsx';

// Kalite Merkezi sayfası olmayan imzacı (satın alma, CAD/CAM) kurulu Onaylar'dan açar.
export function OnaydanKurul({ id, kapat }: { id: number; kapat: () => void }) {
  const bildir = useBitisiBildir();
  const istemci = useQueryClient();
  const k = useQuery({ queryKey: [...KURULLAR_ANAHTARI, 'tek', id], queryFn: () => api.get<KmHataliKurulu>(`/kalite-merkezi/kurullar/${String(id)}`) });
  if (!k.data) {
    // Kurul kapanınca ya da imza başka kişiye geçince kayıt bu kişiye kapanır.
    const kapandi = k.error instanceof ApiHatasi && (k.error.durum === 404 || k.error.durum === 403);
    return (
      <Pencere acik tur="yan" baslik="Kurul imzası" kapat={kapat} alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
        <div className="tc-km1-panel">
          {k.isPending ? <DurumKutusu durum="yukleniyor" /> : kapandi ? <DurumKutusu durum="bos" mesaj="Bu kurulda sizden beklenen imza kalmadı." />
            : <DurumKutusu durum="hata" hata={k.error} yenile={() => { void k.refetch(); }} />}
        </div>
      </Pencere>
    );
  }
  return (
    <AkisSaglayici son={null}>
      <KurulPaneli
        kurul={k.data} kapat={kapat}
        bitti={(b) => { bildir(b); void istemci.invalidateQueries({ queryKey: ['bildirim'] }); kapat(); return Promise.resolve(); }}
      />
    </AkisSaglayici>
  );
}
