import { useCallback, useState, type ReactNode } from 'react';
import type { KayitUyarisi } from '#paylasilan/sozlesme/finans.ts';
import { OnayPenceresi } from '../../../../ortak/arayuz/index.ts';
import { UyariBaglami } from '../veri.ts';

interface Soru { uyarilar: readonly KayitUyarisi[]; cevapla: (devam: boolean) => void }

// Sunucunun uyarısı kaydı durdurur, kişi karar verir: bütün uyarılar tek pencerede sorulur.
export function UyariSaglayici({ children }: { children: ReactNode }) {
  const [soru, soruYaz] = useState<Soru | null>(null);
  const sor = useCallback((uyarilar: readonly KayitUyarisi[]) => new Promise<boolean>((cevapla) => { soruYaz({ uyarilar, cevapla }); }), []);
  const cevapla = (devam: boolean) => { soruYaz(null); soru?.cevapla(devam); };
  return (
    <UyariBaglami.Provider value={sor}>
      {children}
      {soru && (
        <OnayPenceresi acik baslik="Kaydetmeden önce kontrol edin" onayMetni="Yine de kaydet" vazgecMetni="Geri dön" onayla={() => { cevapla(true); }} vazgec={() => { cevapla(false); }}>
          <div className="tc-fo-iste">
            {soru.uyarilar.map((u) => <p key={u.anahtar}>{u.ileti}</p>)}
          </div>
        </OnayPenceresi>
      )}
    </UyariBaglami.Provider>
  );
}
