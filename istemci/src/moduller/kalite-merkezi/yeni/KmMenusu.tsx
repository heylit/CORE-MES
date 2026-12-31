import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  // Açık pencere adrestedir: kalkan Terimler ve Teknik kütüphane sayfalarının adresi doğrudan onu açar.
  const [adres, adresYaz] = useSearchParams();
  const istenen = adres.get('pencere'), acik = istenen === 'terimler' || istenen === 'isaretler' ? istenen : null;
  const acikYaz = (x: 'terimler' | 'isaretler' | null) => {
    adresYaz((p) => { const y = new URLSearchParams(p); if (x === null) y.delete('pencere'); else y.set('pencere', x); return y; }, { replace: true });
  };
  const ogeler = useMemo((): Ogeler => [
    { anahtar: 'terimler', baslik: 'Kalite terimleri', simge: 'book', sec: () => { acikYaz('terimler'); } },
    { anahtar: 'isaretler', baslik: 'Resim işaretleri ve bayraklar', simge: 'target', sec: () => { acikYaz('isaretler'); } },
    { anahtar: 'atolye', baslik: atolye ? 'Büyük yazıyı kapat' : 'Büyük yazı ve düğme', simge: 'tool', sec: atolyeDegistir },
  // İşlevler her çizimde yenidir; adresi değiştiren acikYaz güncel adresi kullanmalıdır.
  ], [atolye, adres]);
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
