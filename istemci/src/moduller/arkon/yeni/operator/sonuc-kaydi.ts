import type { ArkonDeposu } from '../veri/depo.ts';
import { useEffect, useRef } from 'react';
import { sonucBelgesi } from './kurallar.ts';
import type { Is, OlcuIzi } from './tipler.ts';
import { SAGLAM_BEKLIYOR } from './operator-ortak.ts';

interface SonucKaydiGirdisi {
  depo: ArkonDeposu;
  pv: boolean;
  istasyonTableti: () => boolean;
  o: Is;
}

// İşin sonuç belgesi: gecikmeli yazım, sekme kapanırken boşaltma ve ekrandaki değişikliğin kayda geçmesi.
export function useSonucKaydi({
  depo, pv, istasyonTableti, o,
}: SonucKaydiGirdisi) {
  /* sonuç kaydı: işin tabletteki son durumu paket başına yazılır; ilk görülen hali (açılış, yenileme) yazılmaz */
  // Bekleyen kayıt ekrandan çıkınca hemen gider: sonradan açılan önizleme sayfası onu reddetmesin, kayıt da kaybolmasın.
  const bekleyenKayit = useRef(new Map<string, { t: ReturnType<typeof setTimeout>; yap: () => void }>());
  const saveT = useRef((anahtar: string, yap: () => void, ms: number) => {
    const b = bekleyenKayit.current;
    const once = b.get(anahtar);
    if (once) clearTimeout(once.t);
    b.set(anahtar, { t: setTimeout(() => { b.delete(anahtar); yap(); }, ms), yap });
  });
  // 3894: sekme kapanırken ya da arka plana geçerken de gider; bekleyen kayıt sayfayla birlikte kaybolmasın.
  useEffect(() => {
    const bosalt = () => {
      const b = bekleyenKayit.current;
      for (const x of b.values()) { clearTimeout(x.t); x.yap(); }
      b.clear();
    };
    const gizlenince = () => { if (document.visibilityState === 'hidden') bosalt(); };
    window.addEventListener('pagehide', bosalt);
    document.addEventListener('visibilitychange', gizlenince);
    return () => { window.removeEventListener('pagehide', bosalt); document.removeEventListener('visibilitychange', gizlenince); bosalt(); };
  }, []);
  const yazilanSonuc = useRef(new Set<string>());
  const kayitIzi = useRef(new Map<string, string>());
  const izOf = (x: Is) => JSON.stringify([x.state, !!x.hazirlikDurdu, x.good, x.scrap, x.acks || {}, x.toolsAt || {}, x.sr || {}, x.kart ?? null]);
  // İz, ölçümle aynı anda yazılabilir ve ikisi de kendi sonuç belgesini kurar; izler burada durur ki sonraki yazım öncekini düşürmesin.
  const olcuIzleri = useRef(new Map<string, Record<string, OlcuIzi>>());
  const saveResult = (x: Is | undefined, ping?: string) => {
    if (pv || !x || !x.pkg || !istasyonTableti()) return;
    kayitIzi.current.set(x.pkg.id, izOf(x));
    const pkg = x.pkg;
    const izli: Is = { ...x, olcuIzleri: { ...x.olcuIzleri, ...olcuIzleri.current.get(pkg.id) } };
    saveT.current(pkg.id, () => {
      yazilanSonuc.current.add(pkg.id);
      void depo.DB.put('results', sonucBelgesi(izli)).then(() => depo.Bus.send({ type: ping || 'progress', id: pkg.id, no: x.no }))
        .finally(() => { yazilanSonuc.current.delete(pkg.id); });
    }, ping ? 50 : 1500);
  };
  // Bekleyen sonuç yazımını hemen gönderir ve bitmesini bekler; sunucu yanıt vermezse 5 saniyede bırakır.
  const sonucuBosalt = async (id: string): Promise<void> => {
    const b = bekleyenKayit.current.get(id);
    if (b) { clearTimeout(b.t); bekleyenKayit.current.delete(id); b.yap(); }
    for (let i = 0; i < 100 && yazilanSonuc.current.has(id); i++) await new Promise((r) => { setTimeout(r, 50); });
  };
  // Az önce girilen sağlam ekran durumundan bir sonraki çizimde kayda geçer; kuyruktan da çıkana kadar beklenir.
  const topluSaglamGitsin = async (id: string): Promise<void> => {
    await new Promise((r) => { setTimeout(r, 0); });
    await sonucuBosalt(id);
    for (let i = 0; i < 100 && depo.status().pending > 0; i++) await new Promise((r) => { setTimeout(r, 50); });
    if (depo.status().pending > 0) throw SAGLAM_BEKLIYOR;
  };
  const sonucYazRef = useRef(saveResult);
  sonucYazRef.current = saveResult;
  useEffect(() => {
    if (!o.pkg) return;
    const iz = izOf(o);
    const onceki = kayitIzi.current.get(o.pkg.id);
    if (onceki === undefined) { kayitIzi.current.set(o.pkg.id, iz); return; }
    if (onceki !== iz) saveResult(o);
  }, [o.good, o.scrap, o.state, o.acks, o.toolsAt, o.sr, o.kart, o.pkg]);
  return {
    bekleyenKayit, yazilanSonuc, kayitIzi, izOf, olcuIzleri, saveResult, sonucuBosalt, topluSaglamGitsin, sonucYazRef,
  };
}
