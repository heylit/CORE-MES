import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Dugme, Pencere, type TabloAraci } from '../../../ortak/arayuz/index.ts';
import { Isaretler } from './kutuphane/index.tsx';
import { TerimListesi } from './terimler/index.tsx';
import type { KmVerisi } from './veri.ts';
import type { KmYetkisi } from './yetki.ts';

type Ogeler = NonNullable<TabloAraci<unknown>['secenekler']>;
const Baglam = createContext<Ogeler>([]);
// Her listenin "…" menüsündeki ortak maddeler: terimler, resim işaretleri, büyük yazı.
export const useKmMenusu = (): Ogeler => useContext(Baglam);

interface Ozellikler { veri: KmVerisi; yetki: KmYetkisi; atolye: boolean; atolyeDegistir: () => void; children: ReactNode }
export function KmMenusuSaglayici({ veri, yetki, atolye, atolyeDegistir, children }: Ozellikler) {
  const [acik, acikYaz] = useState<'terimler' | 'isaretler' | null>(null);
  const ogeler = useMemo((): Ogeler => [
    { anahtar: 'terimler', baslik: 'Kalite terimleri', simge: 'book', sec: () => { acikYaz('terimler'); } },
    { anahtar: 'isaretler', baslik: 'Resim işaretleri ve bayraklar', simge: 'target', sec: () => { acikYaz('isaretler'); } },
    { anahtar: 'atolye', baslik: atolye ? 'Büyük yazıyı kapat' : 'Büyük yazı ve düğme', simge: 'tool', sec: atolyeDegistir },
  // atolyeDegistir her çizimde yenidir; değişeni atolye'dir.
  ], [atolye]);
  const kapat = () => { acikYaz(null); };
  return (
    <Baglam.Provider value={ogeler}>
      {children}
      {acik !== null && (
        <Pencere acik tur={acik === 'isaretler' ? 'yan' : 'orta'} yaziSorusu={false} baslik={acik === 'terimler' ? 'Kalite terimleri' : 'Resim işaretleri ve bayraklar'} kapat={kapat} alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
          {acik === 'terimler' ? <TerimListesi veri={veri} yetki={yetki} /> : <Isaretler veri={veri} yetki={yetki} />}
        </Pencere>
      )}
    </Baglam.Provider>
  );
}
