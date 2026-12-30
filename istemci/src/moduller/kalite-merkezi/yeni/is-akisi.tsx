import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dugme, OnayPenceresi, Rozet, useBildirim } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { SatirdanGit } from './karar-etiketi.tsx';

// Biten işin sonucu; `ek` sonuçtan sonra yapılabilecek iştir (etiket bas, telafi emri aç) ve başka sayfadadır, `dugme` aynı yerde yapılır.
// `surer`: işin kalanı var (bir kısmına karar verildi); sıradaki iş, aynı işin kalanıdır.
export interface Bitis { ileti: string; ton?: 'tamam' | 'uyari'; ek?: { metin: string; simge: SimgeAdi; yol: string }; dugme?: ReactNode; surer?: boolean }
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

// Aynı yerde yeni açılan düğme ilk an kapalıdır.
export function useIlkAnKilidi(kilitle = true): boolean {
  const [kilitli, kilitliYaz] = useState(kilitle);
  useEffect(() => {
    if (!kilitli) return undefined;
    const sure = setTimeout(() => { kilitliYaz(false); }, ACILIS_KILIDI_MS);
    return () => { clearTimeout(sure); };
  }, []);
  return kilitli;
}

export function AkisSaglayici({ son, children }: { son: Bitis | null; children: ReactNode }) {
  const kilitli = useIlkAnKilidi(son !== null);
  return <Baglam.Provider value={{ son, kilitli }}>{children}</Baglam.Provider>;
}

export function BitisSatiri({ b, yazildi = false }: { b: Bitis; yazildi?: boolean }) {
  const gezin = useNavigate();
  const hedef = useRef('');
  const cikis = useKapatmaSorusu(yazildi, () => { void gezin(hedef.current); });
  const git = (yol: string) => { hedef.current = yol; cikis.kapat(); };
  return (
    <>
      <div className="tc-km1-son" role="status">
        <Rozet ton={b.ton ?? 'tamam'}>Bitti</Rozet><span>{b.ileti}</span>
        {b.ek && <Dugme simge={b.ek.simge} onClick={() => { git(b.ek!.yol); }}>{b.ek.metin}</Dugme>}
        <SatirdanGit.Provider value={git}>{b.dugme}</SatirdanGit.Provider>
      </div>
      {cikis.soru}
    </>
  );
}
// Sıradaki işi olmayan pencere (kayıt formu, Onaylar) sonucu bildirimle söyler; `ek` bildirimin düğmesi olur.
export function useBitisiBildir(): (b: Bitis) => void {
  const { bildir } = useBildirim();
  const gezin = useNavigate();
  return ({ ton, ileti, ek }) => { bildir(ton ?? 'tamam', ileti, ek && { eylem: { etiket: ek.metin, yap: () => { void gezin(ek.yol); } } }); };
}
// Bildirim sıradaki işin karar düğmesini örterdi; önceki işin sonucu bu yüzden panelin içinde yazar.
// Satırdaki düğme başka sayfaya götürür; açık işte yazılan varsa önce sorulur.
export function SonIs({ yazildi }: { yazildi: boolean }) {
  const { son } = useContext(Baglam);
  return son && <BitisSatiri b={son} yazildi={yazildi} />;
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
