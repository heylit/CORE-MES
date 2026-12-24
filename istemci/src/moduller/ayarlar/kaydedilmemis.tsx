import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { UNSAFE_NavigationContext, type To } from 'react-router-dom';
import { AyrilmaSorusu, useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';

interface Koruma {
  yaz: (kimlik: string, ad: string | null) => void;
  ayril: (git: () => void) => void;
}

const KorumaBaglami = createContext<Koruma | null>(null);

// Kutu, yazılanı kaydedilene kadar burada adıyla duyurur.
export function useKaydedilmemis(ad: string, kirli: boolean): void {
  useAyrilmaUyarisi(ad, kirli);
  const kimlik = useId();
  const yaz = useContext(KorumaBaglami)?.yaz;
  useEffect(() => {
    yaz?.(kimlik, kirli ? ad : null);
    return () => { yaz?.(kimlik, null); };
  }, [yaz, kimlik, ad, kirli]);
}

// Sekme değişimi kutuları kaldırır: seçim bu sarmalayıcıdan geçer.
export function useAyrilma(): (git: () => void) => void {
  const ayril = useContext(KorumaBaglami)?.ayril;
  return useCallback((git) => { if (ayril) ayril(git); else git(); }, [ayril]);
}

const hedefYolu = (hedef: To): string | undefined => (typeof hedef === 'string' ? hedef.split(/[?#]/)[0] : hedef.pathname);

// Yazılıp kaydedilmeyen değer sessizce kaybolmaz: sekme, menü ve bağlantı burada sorulur, tarayıcının Geri düğmesi, sayfanın yenilenmesi ve
// kapanması ortak korumanındır (ayrilma-uyarisi). BrowserRouter'da geçiş engeli (useBlocker) yoktur; gezgin sarmalanır.
// `adreseBagli`: sayfanın sekmesi adresteki sorgudan okunuyorsa aynı sayfadaki adres değişimi de kutuları kaldırır, o da sorulur.
export function KaydedilmemisKorumasi({ adreseBagli = false, children }: { adreseBagli?: boolean; children: ReactNode }) {
  const kirliler = useRef(new Map<string, string>());
  const [bekleyen, bekleyenYaz] = useState<{ git: () => void; adlar: string[] } | null>(null);
  const { navigator } = useContext(UNSAFE_NavigationContext);

  const ayril = useCallback((git: () => void) => {
    const adlar = [...new Set(kirliler.current.values())];
    if (adlar.length === 0) git(); else bekleyenYaz({ git, adlar });
  }, []);
  const koruma = useMemo<Koruma>(() => ({
    yaz: (kimlik, ad) => { if (ad === null) kirliler.current.delete(kimlik); else kirliler.current.set(kimlik, ad); },
    ayril,
  }), [ayril]);

  useEffect(() => {
    const { push, replace } = navigator;
    const kalir = (hedef: To) => {
      const yol = hedefYolu(hedef);
      return !adreseBagli && (yol === undefined || yol === '' || yol === window.location.pathname);
    };
    const sarili = {
      push: (...a: Parameters<typeof push>) => { if (kalir(a[0])) push(...a); else ayril(() => { push(...a); }); },
      replace: (...a: Parameters<typeof replace>) => { if (kalir(a[0])) replace(...a); else ayril(() => { replace(...a); }); },
    };
    Object.assign(navigator, sarili);
    return () => { Object.assign(navigator, { push, replace }); };
  }, [navigator, ayril, adreseBagli]);

  return (
    <KorumaBaglami.Provider value={koruma}>
      {children}
      <AyrilmaSorusu
        adlar={bekleyen?.adlar ?? null}
        gec={() => { bekleyen?.git(); bekleyenYaz(null); }}
        kal={() => { bekleyenYaz(null); }}
      />
    </KorumaBaglami.Provider>
  );
}
