import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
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

export function AyrilmaSorusu({ adlar, gec, kal }: { adlar: readonly string[] | null; gec: () => void; kal: () => void }) {
  return (
    <OnayPenceresi
      acik={adlar !== null} baslik="Kaydedilmemiş değişiklik var" onayMetni="Kaydetmeden geç" vazgecMetni="Burada kal" tehlikeli
      onayla={gec} vazgec={kal}
    >
      <p>Kaydedilmedi: {adlar?.join(', ')}. Geçerseniz yazdıklarınız silinir.</p>
    </OnayPenceresi>
  );
}

// Yönlendiricinin geçmişteki her adıma yazdığı sıra. Uygulamanın yazmadığı adımda (sayfa içi bağlantı) yoktur.
function adimSirasi(): number | null {
  const sira = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof sira === 'number' ? sira : null;
}

// Geri art arda basılırsa ikinci adım geri alma sürerken gelir; yer bu süre sonunda bir kez daha düzeltilir.
const OTURMA_MS = 100;

// BrowserRouter'da geçiş engeli (useBlocker) yoktur ve tarayıcı adımı atmış olarak haber verir: olay yönlendiriciden önce tutulur, adım
// geri alınır, "Kaydetmeden geç" aynı adımı yeniden atar. Sırası bilinmeyen adım engellenmez, çünkü geri alınacağı yer bilinmez.
// Soru, geçmiş yerine oturunca açılır; cevap daha önce verilirse yeni adım yanlış yerden atılırdı.
export function AyrilmaKorumasi() {
  const konum = useLocation();
  const sira = useRef<number | null>(null);
  const geriAlinan = useRef<{ adim: number; adlar: string[] } | null>(null);
  const izinliSira = useRef<number | null>(null);
  const [bekleyen, bekleyenYaz] = useState<{ adim: number; adlar: string[] } | null>(null);

  useLayoutEffect(() => { sira.current = adimSirasi(); }, [konum]);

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
        bekleyenYaz(geriAlinan.current);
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
    <AyrilmaSorusu
      adlar={bekleyen?.adlar ?? null}
      gec={() => {
        if (bekleyen === null) return;
        bekleyenYaz(null);
        izinliSira.current = (sira.current ?? 0) + bekleyen.adim;
        window.history.go(bekleyen.adim);
      }}
      kal={() => { bekleyenYaz(null); }}
    />
  );
}
