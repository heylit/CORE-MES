import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { IstasyonAcikIsleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { OnayPenceresi, Rozet } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

interface Istasyon { id: number; kod: string }
interface Bekleyen { istasyonlar: readonly Istasyon[]; isler: IstasyonAcikIsleriCevabi | null; uygula: () => void }

// Pasife almadan önce istasyondaki açık işlere bakılır. İş yoksa soru sorulmaz; okunamazsa sessiz geçilmez, kişi bilerek onaylar.
export function useKapatmaOnayi(): { iste: (istasyonlar: readonly Istasyon[], uygula: () => void) => void; bakiliyor: boolean; pencere: ReactNode } {
  const istemci = useQueryClient();
  const [bekleyen, bekleyenYaz] = useState<Bekleyen | null>(null);
  const [bakiliyor, bakiliyorYaz] = useState(false);

  const iste = (istasyonlar: readonly Istasyon[], uygula: () => void) => {
    const idler = istasyonlar.map((i) => i.id).join(',');
    bakiliyorYaz(true);
    void istemci.fetchQuery({
      queryKey: anahtarlar.acikIsler(idler), queryFn: () => api.get<IstasyonAcikIsleriCevabi>(`/istasyonlar/acik-isler?idler=${idler}`), staleTime: 0, retry: false,
    }).catch(() => null).then((isler) => {
      bakiliyorYaz(false);
      if (isler?.toplam === 0) uygula(); else bekleyenYaz({ istasyonlar, isler, uygula });
    });
  };

  const tek = bekleyen?.istasyonlar.length === 1 ? bekleyen.istasyonlar[0]! : null;
  const kodlar = new Map(bekleyen?.istasyonlar.map((i) => [i.id, i.kod]));
  const isler = bekleyen?.isler ?? null;
  const pencere = bekleyen === null ? null : (
    <OnayPenceresi
      acik
      baslik={tek ? `${tek.kod} pasife alınsın mı?` : `${bekleyen.istasyonlar.length} istasyon pasife alınsın mı?`}
      onayMetni="Pasife al"
      tehlikeli
      vazgec={() => bekleyenYaz(null)}
      onayla={() => { bekleyenYaz(null); bekleyen.uygula(); }}
    >
      {isler === null ? <p>Açık işler okunamadı. İstasyonda iş olup olmadığını Plan sayfasından denetleyin.</p> : (
        <>
          <p><strong>{isler.toplam} açık iş var.</strong> İşler silinmez; plan bu istasyona yer vermez, başka istasyona taşınmaları gerekir.</p>
          <ul className="tc-ist-acik-isler" aria-label="Açık işler">
            {isler.isler.map((x) => (
              <li key={`${x.istasyonId}:${x.emirNo}:${String(x.opNo)}`}>
                {tek === null && <span className="tc-ist-ipucu">{kodlar.get(x.istasyonId)}</span>}
                <span className="tc-ist-mono">{x.emirNo}</span>
                <span className="tc-ist-acik-is-ad">{x.opNo === null ? 'Tek adım' : `OP ${x.opNo} ${x.ad ?? ''}`}</span>
                {x.suruyor && <Rozet ton="uyari">Sürüyor</Rozet>}
              </li>
            ))}
          </ul>
          {isler.toplam > isler.isler.length && <p className="tc-ist-ipucu">İlk {isler.isler.length} iş gösteriliyor.</p>}
        </>
      )}
    </OnayPenceresi>
  );
  return { iste, bakiliyor, pencere };
}
