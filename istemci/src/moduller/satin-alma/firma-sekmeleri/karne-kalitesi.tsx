import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Islem } from '#paylasilan/islemler.ts';
import type { OnayliListeCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Rozet } from '../../../ortak/arayuz/Rozet.tsx';
import type { FirmaKarneParcasi } from '../../musteri-tedarikci/disari.ts';
import { cagri, SURE } from '../talep/ortak.ts';
import { ONAYLI_LISTE_ANAHTARI } from '../tedarikciler/OnayliListe.tsx';
import { satirlar, SERTIFIKA_ESIGI_GUN, sertifikaMetni, TUM_FIRMALAR } from '../tedarikciler/onayli-liste.ts';

// 5579: karnede Kalite onayı ve sertifikalar, Onaylı liste'nin aynı kaydından; satın alma ekranını gören görür (ucun yetkisi).
const GORENLER: readonly Islem[] = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla', 'satin-alma.ayar'];
const bekleyen = (metin: string) => ({ onay: metin, sertifika: '—', onayMetni: null, sertifikaMetni: null });

export const useKarneKaliteBilgisi: FirmaKarneParcasi['useKalite'] = (islemler) => {
  const gorur = GORENLER.some((i) => islemler.includes(i));
  const q = useQuery<OnayliListeCevabi>({ queryKey: ONAYLI_LISTE_ANAHTARI, enabled: gorur, queryFn: () => cagri.get('/satin-alma-onayli-liste', SURE) });
  const harita = useMemo(() => new Map((q.data ? satirlar(q.data, TUM_FIRMALAR, tesisGunu(Date.now())) : []).map((s) => [s.firmaId, s])), [q.data]);
  if (!gorur) return null;
  if (q.data === undefined) return () => bekleyen(q.isError ? 'Kalite bilgisi alınamadı' : 'Yükleniyor');
  if (!q.data.kaliteBagli) return () => bekleyen('Kalite bilgisi alınamadı');
  return (firmaId) => {
    const s = harita.get(firmaId);
    const durum = s?.genel ?? { metin: 'Kalite kaydı yok', ton: 'pasif' as const };
    const bitis = s ? sertifikaMetni(s) : null, adlar = s?.sertifikalar.join(', ') || null;
    const metin = [adlar ?? (bitis === null ? null : 'Sertifika'), bitis].filter(Boolean).join(', ') || null;
    const yakin = s?.sertifikaGun != null && s.sertifikaGun <= SERTIFIKA_ESIGI_GUN;
    return {
      onay: <Rozet ton={durum.ton}>{durum.metin}</Rozet>, onayMetni: durum.metin, sertifikaMetni: metin,
      sertifika: metin === null ? 'Sertifika girilmemiş' : yakin ? <Rozet ton={s.sertifikaGun! < 0 ? 'hata' : 'uyari'}>{metin}</Rozet> : metin,
    };
  };
};
