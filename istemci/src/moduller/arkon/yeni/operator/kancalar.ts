import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { api } from '../../../../ortak/veri/api.ts';
import { merkezKontrolIstegi, merkezUyarilari, type MerkezDosyasi } from '../../../../ortak/cizim/cekirdek/cizim-merkezi.ts';
import type { TerminalOeeCevabi } from '#paylasilan/sozlesme/rapor.ts';
import type { SikNedenlerCevabi, TerminalVardiyaCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kayitIlgili, seyrelt } from '../../../../../../arkon/web/src/data/log-tepki.ts';
import type { DurumOlayi, SayimKaydi } from '../cekirdek/oee.ts';
import { anlikVardiya, type AnlikVardiya } from '../cekirdek/vardiya.ts';
import { ArkonDarAlanKaynagi, useArkon } from '../veri/baglam.ts';

// Operatör ekranının veri kancaları (operator-parcalar.ts useShiftLog, cizim-merkezi.ts useMerkezUyarilari, baslat.ts useFit).

type YerliSayim = SayimKaydi & { at: number; orderNo?: string | null; pkgId?: string | null };
export interface VardiyaKaydi { ev: DurumOlayi[]; cn: YerliSayim[]; sh: AnlikVardiya; ok: boolean }

// Bu vardiyanın durum ve sayım kayıtları: kayıt eklenince çeyrek saniye içinde, yoksa yarım dakikada bir tazelenir.
// Durum kayıtları yedi gün geriden okunur: vardiya başındaki durumu vardiyadan önceki son kayıt söyler.
export function useVardiyaKaydi(istasyon: string, kapali: boolean): VardiyaKaydi {
  const { depo, ayarlar } = useArkon();
  const { vardiyalar, tatiller } = ayarlar;
  const [d, dYaz] = useState<VardiyaKaydi>(() => ({ ev: [], cn: [], sh: anlikVardiya(Date.now(), vardiyalar, tatiller), ok: false }));
  const oku = useCallback(async () => {
    if (kapali) return;
    const sh = anlikVardiya(Date.now(), vardiyalar, tatiller);
    try {
      const [ev, cn] = await Promise.all([
        depo.Log.query('events', { machine: istasyon, from: sh.s - 7 * 864e5, to: sh.e }),
        depo.Log.query('counts', { machine: istasyon, from: sh.s, to: sh.e }),
      ]);
      dYaz({ ev: ev as unknown as DurumOlayi[], cn: cn as unknown as YerliSayim[], sh, ok: true });
    } catch { /* okunamadı: önceki okuma kalır */ }
  }, [depo, istasyon, kapali, vardiyalar, tatiller]);
  useEffect(() => {
    void oku();
    const s = seyrelt(() => { void oku(); }, 250);
    const birak = depo.Log.on((k, r) => { if (kayitIlgili(k, r, ['events', 'counts'], istasyon)) s.tetikle(); });
    const t = setInterval(() => { void oku(); }, 30000);
    return () => { birak(); s.birak(); clearInterval(t); };
  }, [oku, depo, istasyon]);
  return d;
}

// Vardiyanın sunucudaki sayıları: `hatali` okunamadıysa ya da daha okunmadıysa null; `is` okunmadıysa undefined, adım kayıtta başlamadıysa null.
// Vardiya kaydı her tazelendiğinde (`tazele`) yeniden okunur. Geç gelen eski cevap yenisini ezmez.
export interface TerminalVardiyasi { hatali: number | null; is: TerminalVardiyaCevabi['is'] | undefined; oku: () => void }
export function useTerminalVardiyasi(istasyon: string, baslangic: number | null, isEmriId: number | null, tazele: unknown): TerminalVardiyasi {
  const yer = `${istasyon}|${String(baslangic)}`;
  const isYeri = `${yer}|${String(isEmriId)}`;
  const [hatali, hataliYaz] = useState<{ yer: string; adet: number | null }>({ yer: '', adet: null });
  const [is, isYaz] = useState<{ yer: string; bas: TerminalVardiyaCevabi['is'] } | null>(null);
  const sira = useRef(0);
  const oku = useCallback(() => {
    const no = ++sira.current;
    // İstasyon seçilmemiş terminalde sorulacak vardiya yoktur.
    if (istasyon === '' || baslangic === null) return;
    api.get<TerminalVardiyaCevabi>(`/uretim-emirleri/terminal-vardiyasi?istasyon=${encodeURIComponent(istasyon)}&baslangic=${encodeURIComponent(new Date(baslangic).toISOString())}${isEmriId === null ? '' : `&isEmriId=${String(isEmriId)}`}`)
      .then((c) => {
        if (no !== sira.current) return;
        hataliYaz({ yer, adet: c.hatali });
        isYaz({ yer: isYeri, bas: c.is });
      }, () => { if (no === sira.current) hataliYaz({ yer, adet: null }); });
  }, [istasyon, baslangic, isEmriId, yer, isYeri]);
  useEffect(() => { oku(); }, [oku, tazele]);
  useEffect(() => () => { sira.current++; }, []);
  return { hatali: hatali.yer === yer ? hatali.adet : null, is: is?.yer === isYeri ? is.bas : undefined, oku };
}

// Vardiyanın oranları sunucudandır: terminal günlüğü kalite reddini, elle ve SmartES'ten gelen üretimi taşımaz. Yalnız oranı gösteren
// ekran açıkken okunur. İlk cevap gelene kadar undefined, okunamadıysa null; geç gelen eski cevap yenisini ezmez.
export function useTerminalOeesi(istasyon: string, vardiya: { s: number; e: number } | null, acik: boolean, tazele: unknown): TerminalOeeCevabi | null | undefined {
  const bas = vardiya?.s ?? null, bit = vardiya?.e ?? null;
  const yer = `${istasyon}|${String(bas)}|${String(bit)}`;
  const [d, dYaz] = useState<{ yer: string; c: TerminalOeeCevabi | null }>({ yer: '', c: null });
  useEffect(() => {
    if (!acik || istasyon === '' || bas === null || bit === null) return undefined;
    let bitti = false;
    api.get<TerminalOeeCevabi>(`/oee/terminal?istasyon=${encodeURIComponent(istasyon)}&baslangic=${encodeURIComponent(new Date(bas).toISOString())}&bitis=${encodeURIComponent(new Date(bit).toISOString())}`)
      .then((c) => { if (!bitti) dYaz({ yer, c }); }, () => { if (!bitti) dYaz({ yer, c: null }); });
    return () => { bitti = true; };
  }, [istasyon, bas, bit, acik, yer, tazele]);
  return d.yer === yer ? d.c : undefined;
}

const SIK_NEDEN_YENILEME_MS = 30 * 60000;

// İstasyonda sık seçilen nedenler. Okunana kadar ve okuma hatasında null: pencereler beklemeden bütün nedenleri gösterir.
export function useSikNedenler(istasyon: string, sorulur: boolean): SikNedenlerCevabi | null {
  const [d, dYaz] = useState<{ istasyon: string; c: SikNedenlerCevabi } | null>(null);
  useEffect(() => {
    if (!sorulur || istasyon === '') return undefined;
    let bitti = false;
    const oku = () => {
      api.get<SikNedenlerCevabi>(`/uretim-emirleri/sik-nedenler?istasyon=${encodeURIComponent(istasyon)}`)
        .then((c) => { if (!bitti) dYaz({ istasyon, c }); }, () => { if (!bitti) dYaz(null); });
    };
    oku();
    const t = setInterval(oku, SIK_NEDEN_YENILEME_MS);
    return () => { bitti = true; clearInterval(t); };
  }, [istasyon, sorulur]);
  return d?.istasyon === istasyon ? d.c : null;
}

const MERKEZ_YENILEME_MS = 60000;

// Paketteki merkez dosyalarının durumu (belge no -> eskilik). Yalnız TMI'ye bağlıyken sorulur; hata sessizdir, rozet çıkmaz.
export function useMerkezUyarilari(dosyalar: readonly MerkezDosyasi[] | null | undefined): Record<number, string> {
  const { depo } = useArkon();
  const [uyari, uyariYaz] = useState<Record<number, string>>({});
  const istek = depo.status().mode === 'server' ? merkezKontrolIstegi(dosyalar || []) : [];
  const imza = istek.map((x) => `${x.belgeId}:${x.ozet}`).join(',');
  useEffect(() => {
    if (!imza) { uyariYaz({}); return; }
    let canli = true;
    const sor = () => depo.Server.merkezKontrol(imza.split(',').map((c) => { const [b, o] = c.split(':'); return { belgeId: Number(b), ozet: o ?? '' }; }))
      .then((d) => { if (canli) uyariYaz(merkezUyarilari(d)); }, () => { if (canli) uyariYaz({}); });
    void sor();
    const t = setInterval(() => { void sor(); }, MERKEZ_YENILEME_MS);
    return () => { canli = false; clearInterval(t); };
  }, [imza, depo]);
  return uyari;
}

// Dar ekran telefon ve dik tutulan tablettir (4870): dört sekmeli tek sütun. Yalnız genişliğe bakılır; tablette klavye açılınca yükseklik
// değişir, düzen değişmesin.
// Kök sayfa alanını ölçer (eskide iframe kendi genişliğini görürdü); kökün dışında, ölçüm yokken pencereye bakılır.
const darMi = (): boolean => window.innerWidth < 900;
export function useDarEkran(): boolean {
  const alan = useContext(ArkonDarAlanKaynagi);
  const [dar, darYaz] = useState(darMi);
  useEffect(() => {
    if (alan !== null) return undefined;
    const f = () => darYaz(darMi());
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, [alan]);
  return alan ?? dar;
}

// Yan tutulan telefon: stillerdeki sorgunun aynısı (is-ekrani.css, is-akisi.css). Tuşlar sağ sütundadır ve orada ileti için boy yoktur.
const YATIK_TELEFON = '(max-height: 480px) and (min-width: 560px)';
const yatikSorgusu = (): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(YATIK_TELEFON) : null);
const yatikAboneligi = (degisti: () => void): (() => void) => {
  const m = yatikSorgusu();
  m?.addEventListener('change', degisti);
  return () => { m?.removeEventListener('change', degisti); };
};
export const useYatikTelefon = (): boolean => useSyncExternalStore(yatikAboneligi, () => yatikSorgusu()?.matches ?? false);

// Sağdaki panel İşim'i tuşları kaydırtmadan ancak bu genişlikte daraltır; altında bugünkü pencere kullanılır. Ölçü yazı boyuna göredir: büyük
// yazıda aynı ekrana daha az sığar.
const YAN_PANEL_EN_AZ = 1180, YAN_PANEL_BOY = 725;
const yanSigarMi = (): boolean => {
  const yazi = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
  return window.innerWidth / yazi >= YAN_PANEL_EN_AZ && window.innerHeight / yazi >= YAN_PANEL_BOY;
};
export function useYanPanelSigar(): boolean {
  const alan = useContext(ArkonDarAlanKaynagi);
  const [sigar, yaz] = useState(yanSigarMi);
  useEffect(() => {
    const f = () => yaz(yanSigarMi());
    f();
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  return alan === null && sigar;
}

// Öğenin piksel genişliği: çizim yazısı ekran genişledikçe büyümesin diye çizim alanı ölçüye göre kurulur.
export function useGenislik<T extends HTMLElement>(yedek: number): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [en, enYaz] = useState(yedek);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const olc = () => { const w = el.clientWidth; if (w > 0) enYaz(w); };
    olc();
    if (typeof ResizeObserver === 'undefined') return;
    const g = new ResizeObserver(olc);
    g.observe(el);
    return () => g.disconnect();
  }, []);
  return [ref, en];
}

// Telefonda alttaki tuş alanı içeriğin üstünde durur; boyu yazı boyu ve satır sayısıyla değişir, içerik onun üstünde bitsin diye payı ölçülür.
export function useAltPayi(): (alt: HTMLDivElement | null) => void {
  const gozcu = useRef<ResizeObserver | null>(null);
  return useCallback((alt: HTMLDivElement | null) => {
    gozcu.current?.disconnect();
    gozcu.current = null;
    const kok = alt?.closest<HTMLElement>('.tc-ay1-dar');
    if (!alt || !kok || typeof ResizeObserver === 'undefined') return;
    const uygula = () => {
      const pay = Math.max(0, kok.getBoundingClientRect().bottom - alt.getBoundingClientRect().top);
      kok.style.setProperty('--tc-ay1-alt-pay', `${String(Math.round(pay))}px`);
    };
    uygula();
    gozcu.current = new ResizeObserver(uygula);
    gozcu.current.observe(alt);
    gozcu.current.observe(kok);
  }, []);
}
