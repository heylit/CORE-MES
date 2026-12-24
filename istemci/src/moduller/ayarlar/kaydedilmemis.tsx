import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { UNSAFE_NavigationContext, type To } from 'react-router-dom';
import { OnayPenceresi } from '../../ortak/arayuz/index.ts';

interface Koruma {
  yaz: (kimlik: string, ad: string | null) => void;
  ayril: (git: () => void) => void;
}

const KorumaBaglami = createContext<Koruma | null>(null);

// Kutu, yazılanı kaydedilene kadar burada adıyla duyurur; koruması olmayan yerde (tek başına çizilen kart) etkisizdir.
export function useKaydedilmemis(ad: string, kirli: boolean): void {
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

// Yazılıp kaydedilmeyen değer sessizce kaybolmaz: sekme, menü, bağlantı ve uygulamanın Geri düğmesi önce sorar, sayfanın yenilenmesi ve
// kapanması tarayıcının kendi sorusuna düşer. BrowserRouter'da geçiş engeli (useBlocker) yoktur; gezgin sarmalanır.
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
    const { push, replace, go } = navigator;
    const kalir = (hedef: To) => {
      const yol = hedefYolu(hedef);
      return !adreseBagli && (yol === undefined || yol === '' || yol === window.location.pathname);
    };
    const sarili = {
      push: (...a: Parameters<typeof push>) => { if (kalir(a[0])) push(...a); else ayril(() => { push(...a); }); },
      replace: (...a: Parameters<typeof replace>) => { if (kalir(a[0])) replace(...a); else ayril(() => { replace(...a); }); },
      go: (adim: number) => { ayril(() => { go(adim); }); },
    };
    Object.assign(navigator, sarili);
    const sor = (olay: BeforeUnloadEvent) => { if (kirliler.current.size > 0) olay.preventDefault(); };
    window.addEventListener('beforeunload', sor);
    return () => {
      Object.assign(navigator, { push, replace, go });
      window.removeEventListener('beforeunload', sor);
    };
  }, [navigator, ayril, adreseBagli]);

  return (
    <KorumaBaglami.Provider value={koruma}>
      {children}
      <OnayPenceresi
        acik={bekleyen !== null} baslik="Kaydedilmemiş değişiklik var" onayMetni="Kaydetmeden geç" vazgecMetni="Burada kal" tehlikeli
        onayla={() => { bekleyen?.git(); bekleyenYaz(null); }}
        vazgec={() => { bekleyenYaz(null); }}
      >
        <p>Kaydedilmedi: {bekleyen?.adlar.join(', ')}. Geçerseniz yazdığınız silinir, eski değer kalır.</p>
      </OnayPenceresi>
    </KorumaBaglami.Provider>
  );
}
