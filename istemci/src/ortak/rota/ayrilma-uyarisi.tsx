import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { createPath, UNSAFE_NavigationContext, useLocation, type To } from 'react-router-dom';
import { OnayPenceresi } from '../arayuz/OnayPenceresi.tsx';

// Kaydedilmemiş işi olan ekranlar; korumanın kendisi kabukta tektir, ekran yalnız adını bildirir.
const kirliler = new Map<object, string>();
export const kirliAdlar = (): string[] => [...new Set(kirliler.values())];

// Ekranda yazılıp kaydedilmeyen bir şey varken tarayıcının Geri ve İleri düğmesi, telefonun geri hareketi, sayfanın yenilenmesi ve
// kapanması önce sorar. `ad` soruda görünür. Kayıttan hemen sonraki dönüş sorulmasın diye bildirim çizimle birlikte işlenir.
export function useAyrilmaUyarisi(ad: string, kirli: boolean): void {
  useLayoutEffect(() => {
    if (!kirli) return undefined;
    const kimlik = {};
    kirliler.set(kimlik, ad);
    return () => { kirliler.delete(kimlik); };
  }, [ad, kirli]);
}

// `cikis`: kişi başka sayfaya değil, oturumdan çıkıyor.
export function AyrilmaSorusu({ adlar, cikis = false, gec, kal }: { adlar: readonly string[] | null; cikis?: boolean; gec: () => void; kal: () => void }) {
  return (
    <OnayPenceresi
      acik={adlar !== null} baslik="Kaydedilmemiş değişiklik var" onayMetni={cikis ? 'Kaydetmeden çık' : 'Kaydetmeden geç'} vazgecMetni="Burada kal" tehlikeli
      onayla={gec} vazgec={kal}
    >
      <p>Kaydedilmedi: {adlar?.join(', ')}. {cikis ? 'Çıkarsanız' : 'Geçerseniz'} yazdıklarınız silinir.</p>
    </OnayPenceresi>
  );
}

// Yönlendiricinin geçmişteki her adıma yazdığı sıra. Uygulamanın yazmadığı adımda (sayfa içi bağlantı) yoktur.
function adimSirasi(): number | null {
  const sira = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof sira === 'number' ? sira : null;
}

type Gezinme = ComponentProps<typeof UNSAFE_NavigationContext.Provider>['value'];
const SayfaGezinmesiBaglami = createContext<Gezinme | null>(null);
const CikisBaglami = createContext<(cik: () => void) => void>((cik) => { cik(); });

// Oturumdan çıkış adres değiştirmeden sayfayı kaldırır; kabuk onu buradan geçirir.
export const useSorarakCik = (): (cik: () => void) => void => useContext(CikisBaglami);

// Kabuğun içindeki sayfa alanı sormadan gider: ekran kaydettikten sonra kendi gidişini yapar ve yarım iş hâlâ duyurulu olabilir.
export function SayfaGezinmesi({ children }: { children: ReactNode }) {
  const sayfanin = useContext(SayfaGezinmesiBaglami);
  return sayfanin === null ? children : <UNSAFE_NavigationContext.Provider value={sayfanin}>{children}</UNSAFE_NavigationContext.Provider>;
}

const ayniAdres = (hedef: To): boolean => {
  const { pathname, search, hash } = window.location;
  return (typeof hedef === 'string' ? hedef : createPath(hedef)) === `${pathname}${search}${hash}`;
};

// Geri art arda basılırsa ikinci adım geri alma sürerken gelir; yer bu süre sonunda bir kez daha düzeltilir.
const OTURMA_MS = 100;

// BrowserRouter'da geçiş engeli (useBlocker) yoktur ve tarayıcı adımı atmış olarak haber verir: olay yönlendiriciden önce tutulur, adım
// geri alınır, "Kaydetmeden geç" aynı adımı yeniden atar. Sırası bilinmeyen adım engellenmez, çünkü geri alınacağı yer bilinmez.
// Soru, geçmiş yerine oturunca açılır; cevap daha önce verilirse yeni adım yanlış yerden atılırdı.
// Sardığı kabuğun bağlantıları (menü, arama, bildirimler) da gitmeden önce aynı soruyu sorar.
export function AyrilmaKorumasi({ children }: { children?: ReactNode }) {
  const konum = useLocation();
  const sayfanin = useContext(UNSAFE_NavigationContext);
  const sira = useRef<number | null>(null);
  const geriAlinan = useRef<{ adim: number; adlar: string[] } | null>(null);
  const izinliSira = useRef<number | null>(null);
  const [bekleyen, bekleyenYaz] = useState<{ git: () => void; adlar: string[]; cikis?: boolean } | null>(null);

  const ayril = useCallback((git: () => void, cikis = false) => {
    if (kirliler.size === 0) git(); else bekleyenYaz({ git, adlar: kirliAdlar(), cikis });
  }, []);
  const cik = useCallback((is: () => void) => { ayril(is, true); }, [ayril]);
  // Asıl gidişler bir kez alınır: Ayarlar kendi sayfasında gezgini sarar, ikisi üst üste sormaz. Kalan üyeler (adres, geçmiş) asıl gezgindendir.
  const kabugun = useMemo<Gezinme>(() => {
    const { push, replace } = sayfanin.navigator;
    const navigator = Object.create(sayfanin.navigator) as typeof sayfanin.navigator;
    navigator.push = (...a) => { if (ayniAdres(a[0])) push(...a); else ayril(() => { push(...a); }); };
    navigator.replace = (...a) => { if (ayniAdres(a[0])) replace(...a); else ayril(() => { replace(...a); }); };
    return { ...sayfanin, navigator };
  }, [sayfanin, ayril]);

  useLayoutEffect(() => { sira.current = adimSirasi(); }, [konum]);
  // Uygulama kendisi başka sayfaya geçtiyse açık soru kapanır; sayfanın kendi adresine yazdığı süzgeç kapatmaz.
  useLayoutEffect(() => { bekleyenYaz(null); }, [konum.pathname]);

  useLayoutEffect(() => {
    let zaman: number | undefined;
    // Sıfır adım tarayıcıda sayfayı yeniler; yerine dönülmüşse adım atılmaz.
    const yerineDon = () => {
      const simdi = adimSirasi();
      if (simdi !== null && sira.current !== null && simdi !== sira.current) window.history.go(sira.current - simdi);
    };
    const adimAtildi = (olay: PopStateEvent) => {
      const yeni = adimSirasi();
      const adim = yeni === null || sira.current === null ? 0 : yeni - sira.current;
      if (geriAlinan.current !== null && adim === 0) {
        olay.stopImmediatePropagation();
        window.clearTimeout(zaman);
        const { adim: atilacak, adlar } = geriAlinan.current;
        bekleyenYaz({
          adlar,
          git: () => {
            izinliSira.current = (sira.current ?? 0) + atilacak;
            window.history.go(atilacak);
          },
        });
        geriAlinan.current = null;
        return;
      }
      // Uygulamanın kendi duyurduğu adım (kartla kişi değişimi, 1898 a) kişinin Geri'si değildir: önceki kişinin yarım işi durdurmaz.
      if (!olay.isTrusted || adim === 0 || kirliler.size === 0 || yeni === izinliSira.current) {
        izinliSira.current = null;
        geriAlinan.current = null;
        window.clearTimeout(zaman);
        // Açık soru, terk edilen sayfanındır; yeni sayfaya (ve yeni kişiye) kalmaz.
        bekleyenYaz(null);
        sira.current = yeni;
        return;
      }
      olay.stopImmediatePropagation();
      const suruyor = geriAlinan.current !== null;
      geriAlinan.current = { adim, adlar: kirliAdlar() };
      window.clearTimeout(zaman);
      if (suruyor) zaman = window.setTimeout(yerineDon, OTURMA_MS); else yerineDon();
    };
    window.addEventListener('popstate', adimAtildi, { capture: true });
    return () => {
      window.clearTimeout(zaman);
      window.removeEventListener('popstate', adimAtildi, { capture: true });
    };
  }, []);

  useEffect(() => {
    const sor = (olay: BeforeUnloadEvent) => { if (kirliler.size > 0) olay.preventDefault(); };
    window.addEventListener('beforeunload', sor);
    return () => { window.removeEventListener('beforeunload', sor); };
  }, []);

  return (
    <SayfaGezinmesiBaglami.Provider value={sayfanin}>
      <CikisBaglami.Provider value={cik}>
        <UNSAFE_NavigationContext.Provider value={kabugun}>{children}</UNSAFE_NavigationContext.Provider>
      </CikisBaglami.Provider>
      <AyrilmaSorusu
        adlar={bekleyen?.adlar ?? null} cikis={bekleyen?.cikis}
        gec={() => { bekleyenYaz(null); bekleyen?.git(); }}
        kal={() => { bekleyenYaz(null); }}
      />
    </SayfaGezinmesiBaglami.Provider>
  );
}
