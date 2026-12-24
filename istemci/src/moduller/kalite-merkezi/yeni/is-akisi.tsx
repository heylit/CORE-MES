import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { OnayPenceresi, Rozet } from '../../../ortak/arayuz/index.ts';

// Biten işin sonucu; `ek` sonuçtan sonra yapılabilecek iştir (etiket bas, telafi emri aç).
export interface Bitis { ileti: string; ton?: 'tamam' | 'uyari'; ek?: ReactNode }
// Kalite işleri'nden açılan panel işi bitirince sıradaki açılır. `bitti` sıradaki belli olana kadar bekletir; düğme o sırada kapalı kalır.
export interface PanelAkisi { kapat: () => void; bitti: (b: Bitis) => Promise<void> }

// İlk işin düğmesine basan ikinci dokunuş, aynı yerde açılan sıradaki işin düğmesine düşmesin.
export const ACILIS_KILIDI_MS = 800;
const Baglam = createContext<{ son: Bitis | null; kilitli: boolean }>({ son: null, kilitli: false });
export const useAcilisKilidi = (): boolean => useContext(Baglam).kilitli;

// Aynı anda gelen iki dokunuş, düğme kapanmadan ikisi de basılmış sayılır; ikincisi yeni istek kimliğiyle ikinci karar isteği olurdu.
export function useTekYazim(): { al: () => boolean; birak: () => void } {
  const suruyor = useRef(false);
  return { al: () => { if (suruyor.current) return false; suruyor.current = true; return true; }, birak: () => { suruyor.current = false; } };
}

export function AkisSaglayici({ son, children }: { son: Bitis | null; children: ReactNode }) {
  const [kilitli, kilitliYaz] = useState(son !== null);
  useEffect(() => {
    if (!kilitli) return undefined;
    const sure = setTimeout(() => { kilitliYaz(false); }, ACILIS_KILIDI_MS);
    return () => { clearTimeout(sure); };
  }, []);
  return <Baglam.Provider value={{ son, kilitli }}>{children}</Baglam.Provider>;
}

export const BitisSatiri = ({ b }: { b: Bitis }) => (
  <div className="tc-km1-son" role="status"><Rozet ton={b.ton ?? 'tamam'}>Bitti</Rozet><span>{b.ileti}</span>{b.ek}</div>
);
// Bildirim sıradaki işin karar düğmesini örterdi; önceki işin sonucu bu yüzden panelin içinde yazar.
export function SonIs() {
  const { son } = useContext(Baglam);
  return son && <BitisSatiri b={son} />;
}

// Yazılmış ama kaydedilmemiş değer pencere kapanırken sorulmadan silinmez.
export function useKapatmaSorusu(yazildi: boolean, kapat: () => void): { kapat: () => void; soru: ReactNode } {
  const [acik, acikYaz] = useState(false);
  return {
    kapat: () => { if (yazildi) acikYaz(true); else kapat(); },
    soru: (
      <OnayPenceresi acik={acik} baslik="Karar yazılmadı" onayMetni="Kaydetmeden kapat" vazgecMetni="Geri dön" tehlikeli onayla={kapat} vazgec={() => { acikYaz(false); }}>
        <p>Girdikleriniz kaydedilmedi; kapatırsanız silinir.</p>
      </OnayPenceresi>
    ),
  };
}
