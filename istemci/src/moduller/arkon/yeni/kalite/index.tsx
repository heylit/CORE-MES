import { useEffect, useState } from 'react';
import type { SampleRequest } from '../../../../../../arkon/shared/model.ts';
import { useArkon } from '../veri/baglam.ts';
import { bekleyenNumuneSayisi } from './kurallar.ts';
import './kalite.css';

// A4: Kalite onayları, Bakım ve Raporlar sekmedir (merkez/Merkezler.tsx sayfa dosyalarını doğrudan yükler; her biri kalite.css'i kendisi alır).

// Öteki parçaların kullandığı bileşenler (PARCA-SOZLESMESI.md): A1 ve A5 ölçü aleti, numune penceresi ve SPC'yi kullanır.
export { AletSecimi, NumunePenceresi, OlcuAletleri, olcumAletiBul, useOlcumAletleri, type NumuneIstegi } from './OlcuAletleri.tsx';
export { SpcGorunumu, SpcGrafigi } from './SpcGorunumu.tsx';
export { acikNumuneMi, bekleyenNumuneSayisi, olcumKaydi } from './kurallar.ts';

// Sekme rozeti (eski NavRail nWait): kalitede bekleyen ya da ölçülen numune sayısı; numune ve sonuç iletisinde ve 20 saniyede bir
// yeniden okunur. A0 sekmesi bunu çağırır.
export function useBekleyenNumune(): number {
  const { depo } = useArkon();
  const [n, nYaz] = useState(0);
  useEffect(() => {
    const oku = () => { depo.DB.all('requests').then((l) => nYaz(bekleyenNumuneSayisi(l as SampleRequest[])), () => { /* eski ekranla aynı: sayı korunur */ }); };
    oku();
    const kapat = depo.Bus.on((m) => { if (/sample|result/.test(m.type)) setTimeout(oku, 300); });
    const t = setInterval(oku, 20000);
    return () => { kapat(); clearInterval(t); };
  }, [depo]);
  return n;
}
