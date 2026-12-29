import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { UNSAFE_NavigationContext, type To } from 'react-router-dom';
import { AyrilmaSorusu, useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';

interface Koruma {
  yaz: (kimlik: string, ad: string | null) => void;
  // `adlar` verilmezse sayfadaki bütün yazılanlar sorulur.
  ayril: (git: () => void, adlar?: readonly string[]) => void;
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

// Sayfanın yalnız bir parçasını kaldıran basış (konuyu ya da "Gelişmiş"i kapatmak, bağlı ayarları gizleyen anahtar) yalnız o parçada
// yazılanı sorar; başka konuda yazılan yerinde kaldığı için sorulmaz. Parça `kapsa` ile sarılır.
export function useKirliKapsam(): { ayril: (git: () => void) => void; kapsa: (icerik: ReactNode) => ReactNode } {
  const ust = useContext(KorumaBaglami);
  const kirliler = useRef(new Map<string, string>());
  const ustRef = useRef(ust);
  ustRef.current = ust;
  const koruma = useMemo<Koruma>(() => ({
    yaz: (kimlik, ad) => { if (ad === null) kirliler.current.delete(kimlik); else kirliler.current.set(kimlik, ad); ustRef.current?.yaz(kimlik, ad); },
    ayril: (git, adlar) => { if (ustRef.current) ustRef.current.ayril(git, adlar); else git(); },
  }), []);
  const ayril = useCallback((git: () => void) => { koruma.ayril(git, [...kirliler.current.values()]); }, [koruma]);
  const kapsa = useCallback((icerik: ReactNode) => <KorumaBaglami.Provider value={koruma}>{icerik}</KorumaBaglami.Provider>, [koruma]);
  return { ayril, kapsa };
}

// Panelin içindeki ekran yazılanı kendisi duyuruyor mu (Numara kuralları, Mesai): duyuruyorsa panel onun yerine duyurmaz.
export function usePanelDuyurusu(): { kendiDuyuruyor: () => boolean; kapsa: (icerik: ReactNode) => ReactNode } {
  const ust = useContext(KorumaBaglami);
  const duyurdu = useRef(false);
  const koruma = useMemo<Koruma | null>(() => ust && {
    yaz: (kimlik, ad) => { duyurdu.current = true; ust.yaz(kimlik, ad); },
    ayril: ust.ayril,
  }, [ust]);
  const kendiDuyuruyor = useCallback(() => duyurdu.current, []);
  const kapsa = useCallback((icerik: ReactNode) => <KorumaBaglami.Provider value={koruma}>{icerik}</KorumaBaglami.Provider>, [koruma]);
  return { kendiDuyuruyor, kapsa };
}

const hedefYolu = (hedef: To): string | undefined => (typeof hedef === 'string' ? hedef.split(/[?#]/)[0] : hedef.pathname);

// Yazılıp kaydedilmeyen değer sessizce kaybolmaz: sekme, menü ve bağlantı burada sorulur, tarayıcının Geri düğmesi, sayfanın yenilenmesi ve
// kapanması ortak korumanındır (ayrilma-uyarisi). BrowserRouter'da geçiş engeli (useBlocker) yoktur; gezgin sarmalanır.
// `adreseBagli`: sayfanın sekmesi adresteki sorgudan okunuyorsa aynı sayfadaki adres değişimi de kutuları kaldırır, o da sorulur.
// İşlev verilirse sayfa hangi adresin kutuları kaldıracağını kendisi söyler (Sistem Ayarları: bölüm değişince).
export function KaydedilmemisKorumasi({ adreseBagli = false, children }: { adreseBagli?: boolean | ((hedef: To) => boolean); children: ReactNode }) {
  const kirliler = useRef(new Map<string, string>());
  const [bekleyen, bekleyenYaz] = useState<{ git: () => void; adlar: string[] } | null>(null);
  const { navigator } = useContext(UNSAFE_NavigationContext);

  // Kişi "Kaydetmeden geç" dediyse o gidişin içindeki adres değişimi ikinci kez sorulmaz.
  const izinli = useRef(false);
  const ayril = useCallback((git: () => void, adlar: readonly string[] = [...kirliler.current.values()]) => {
    if (adlar.length === 0 || izinli.current) git(); else bekleyenYaz({ git, adlar: [...new Set(adlar)] });
  }, []);
  const gec = () => {
    izinli.current = true;
    try { bekleyen?.git(); } finally { izinli.current = false; }
    bekleyenYaz(null);
  };
  const koruma = useMemo<Koruma>(() => ({
    yaz: (kimlik, ad) => { if (ad === null) kirliler.current.delete(kimlik); else kirliler.current.set(kimlik, ad); },
    ayril,
  }), [ayril]);

  const bagli = useRef(adreseBagli);
  bagli.current = adreseBagli;

  useEffect(() => {
    const { push, replace } = navigator;
    const kalir = (hedef: To) => {
      const yol = hedefYolu(hedef);
      if (yol !== undefined && yol !== '' && yol !== window.location.pathname) return false;
      return typeof bagli.current === 'function' ? !bagli.current(hedef) : !bagli.current;
    };
    const sarili = {
      push: (...a: Parameters<typeof push>) => { if (kalir(a[0])) push(...a); else ayril(() => { push(...a); }); },
      replace: (...a: Parameters<typeof replace>) => { if (kalir(a[0])) replace(...a); else ayril(() => { replace(...a); }); },
    };
    Object.assign(navigator, sarili);
    return () => { Object.assign(navigator, { push, replace }); };
  }, [navigator, ayril]);

  return (
    <KorumaBaglami.Provider value={koruma}>
      {children}
      <AyrilmaSorusu
        adlar={bekleyen?.adlar ?? null}
        gec={gec}
        kal={() => { bekleyenYaz(null); }}
      />
    </KorumaBaglami.Provider>
  );
}
