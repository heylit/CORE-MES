import { QueryClient, type DefaultError, type DefaultedQueryObserverOptions, type Query, type QueryKey, type QueryObserverOptions } from '@tanstack/react-query';
import { ApiHatasi, OTURUM_BITTI } from '../../veri/api.ts';
import { ETKINLIK_OLAYLARI, ISTASYON_BOSTA_MS, sonDokunma } from '../../veri/bosta-cikis.ts';

// Widget'lar her sayfada açık durur; her kaynağın kendi zamanlayıcısı olursa bütün kullanıcılar sunucuya aynı anda çok istek atar.
// Bu yüzden widget içindeki sorgu kendi başına hiç çekmez (WidgetIstemcisi), tek zamanlayıcı sırası geleni birer birer getirir.
export const ARALIK_MS = 60_000;
export const SEYREK_ARALIK_MS = 300_000;
// Ekranın başında kimse yoksa istek de yoktur; dokununca kaldığı yerden sürer.
export const HAREKETSIZ_MS = 60 * 60_000;
// Başında bu kadar süre kimsenin olmadığı masaüstü penceresi kapanır: eski sayılar ortada kalmasın.
export const TERK_MS = ISTASYON_BOSTA_MS;
export const NABIZ_MS = 5_000;
// En seyrek kaynak bile iki tur kaçırdı: yenileme durmuştur, sayı güncel sanılmasın.
export const ESKI_MS = 2 * SEYREK_ARALIK_MS;

interface WidgetMeta extends Record<string, unknown> { widget: string; aralik: number; istenir: boolean; masaustu: boolean }
const metaOf = (o: { meta?: Record<string, unknown> }): WidgetMeta | null => (typeof o.meta?.['widget'] === 'string' ? o.meta as WidgetMeta : null);

// Ana istemcinin önbelleğini paylaşır: sayfada zaten okunan veri widget'ta istek açmadan görünür. Sorgu kapalı bildirilir; getirme
// kararı WidgetYenileyici'dedir. Süresiz taze sorgu (oturum) hiç yenilenmez.
export class WidgetIstemcisi extends QueryClient {
  readonly #kaynak: string;
  readonly #aralik: number;
  readonly #masaustu: boolean;
  constructor(ana: QueryClient, kaynak: string, aralik: number, masaustu = false) {
    super({ queryCache: ana.getQueryCache(), mutationCache: ana.getMutationCache(), defaultOptions: ana.getDefaultOptions() });
    this.#kaynak = kaynak;
    this.#aralik = aralik;
    this.#masaustu = masaustu;
  }

  override defaultQueryOptions<
    TQueryFnData = unknown, TError = DefaultError, TData = TQueryFnData, TQueryData = TQueryFnData, TQueryKey extends QueryKey = QueryKey, TPageParam = never,
  >(
    secenek: QueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>
      | DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
  ): DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey> {
    const o = super.defaultQueryOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>(secenek);
    // Gözlemci aynı seçenekleri ikinci kez geçirir; o zaman "istenir" kapalı okunurdu.
    if (metaOf(o) !== null) return o;
    const meta: WidgetMeta = { ...o.meta, widget: this.#kaynak, aralik: this.#aralik, masaustu: this.#masaustu, istenir: o.enabled !== false && o.staleTime !== Infinity };
    return { ...o, enabled: false, refetchInterval: false, meta };
  }
}

// Şu an ekrandaki widget'ların okuduğu sorgular.
export function widgetSorgulari(ana: QueryClient): { sorgu: Query; metalar: WidgetMeta[] }[] {
  return ana.getQueryCache().getAll().flatMap((sorgu) => {
    const metalar = sorgu.observers.flatMap((g) => { const m = metaOf(g.options); return m?.istenir === true ? [m] : []; });
    return metalar.length === 0 ? [] : [{ sorgu, metalar }];
  });
}

interface Secenekler {
  // Yetkisi az önce alınmış olabilir: oturum yeniden okunur, işlem listesi değişirse panel yeni listeyle kurulur.
  oturumuYenile: () => Promise<unknown>;
  // Açık masaüstü penceresi. Sekme gizliyken yalnız ondaki widget'lar yenilenir; tarayıcı gizli sekmenin zamanlayıcısını yavaşlattığından
  // nabız görünür kalan pencereden alınır.
  masaustu?: Window | null;
  terkEdildi?: () => void;
}

interface Aday { sorgu: Query; kaynaklar: readonly string[]; gecikme: number }

export class WidgetYenileyici {
  readonly #ana: QueryClient;
  readonly #oturumuYenile: () => Promise<unknown>;
  readonly #masaustu: Window | null;
  readonly #terkEdildi: (() => void) | undefined;
  readonly #reddedilen = new Set<string>();
  #calisiyor = false;
  #bitti = false;
  #sonHareket = Date.now();
  #bekle = 0;

  constructor(ana: QueryClient, { oturumuYenile, masaustu = null, terkEdildi }: Secenekler) {
    this.#ana = ana;
    this.#oturumuYenile = oturumuYenile;
    this.#masaustu = masaustu;
    this.#terkEdildi = terkEdildi;
  }

  basla(): () => void {
    const tur = () => { void this.#tur(); };
    const hareket = () => { this.#sonHareket = Date.now(); };
    const gorunurluk = () => { if (!document.hidden) { hareket(); tur(); } };
    const oturumBitti = () => { this.#bekle = Date.now() + ARALIK_MS; };
    const nabiz = () => { if (this.#hareketsiz() >= TERK_MS) this.#terkEdildi?.(); else tur(); };
    const saat = this.#masaustu ?? window;
    const pencereler = this.#masaustu === null ? [window] : [window, this.#masaustu];
    const zaman = saat.setInterval(nabiz, NABIZ_MS);
    for (const p of pencereler) for (const olay of ETKINLIK_OLAYLARI) p.addEventListener(olay, hareket, { capture: true, passive: true });
    document.addEventListener('visibilitychange', gorunurluk);
    window.addEventListener(OTURUM_BITTI, oturumBitti);
    // Yeni eklenen widget bir sonraki nabzı beklemez.
    const aboneligiBirak = this.#ana.getQueryCache().subscribe((o) => { if (o.type === 'observerAdded' && metaOf(o.observer.options) !== null) queueMicrotask(tur); });
    tur();
    return () => {
      this.#bitti = true;
      saat.clearInterval(zaman);
      for (const p of pencereler) for (const olay of ETKINLIK_OLAYLARI) p.removeEventListener(olay, hareket, { capture: true });
      document.removeEventListener('visibilitychange', gorunurluk);
      window.removeEventListener(OTURUM_BITTI, oturumBitti);
      aboneligiBirak();
    };
  }

  // Kişi başka penceredeyse de başındadır.
  #hareketsiz(): number { return Date.now() - Math.max(this.#sonHareket, sonDokunma()); }

  #duruyor(): boolean {
    const simdi = Date.now();
    return this.#bitti || (document.hidden && this.#masaustu === null) || this.#hareketsiz() >= HAREKETSIZ_MS || simdi < this.#bekle;
  }

  // En çok geciken önce: yavaş bir uç ötekileri sürekli geride bırakmasın.
  #siradaki(): Aday | null {
    const simdi = Date.now();
    let secilen: Aday | null = null;
    for (const { sorgu, metalar: hepsi } of widgetSorgulari(this.#ana)) {
      const metalar = hepsi.filter((m) => !this.#reddedilen.has(m.widget) && (m.masaustu || !document.hidden));
      if (sorgu.state.fetchStatus !== 'idle' || metalar.length === 0) continue;
      const { dataUpdatedAt, errorUpdatedAt, isInvalidated, status } = sorgu.state;
      const aralik = Math.min(...metalar.map((m) => m.aralik));
      // Kişinin kendi kaydı veriyi eskittiyse aralık beklenmez; hata da veriyi eskimiş sayar, orada beklenir.
      const gecikme = isInvalidated && status !== 'error' ? Number.MAX_SAFE_INTEGER : simdi - Math.max(dataUpdatedAt, errorUpdatedAt) - aralik;
      if (gecikme >= 0 && (secilen === null || gecikme > secilen.gecikme)) secilen = { sorgu, gecikme, kaynaklar: metalar.map((m) => m.widget) };
    }
    return secilen;
  }

  async #tur(): Promise<void> {
    if (this.#calisiyor) return;
    this.#calisiyor = true;
    try {
      while (!this.#duruyor()) {
        const aday = this.#siradaki();
        if (aday === null) return;
        const gozlemci = aday.sorgu.observers.find((g) => metaOf(g.options)?.istenir === true);
        await gozlemci?.refetch({ cancelRefetch: false });
        const hata: unknown = aday.sorgu.state.status === 'error' ? aday.sorgu.state.error : null;
        if (hata === null) continue;
        if (!(hata instanceof ApiHatasi)) {
          // Sunucuya ulaşılamıyor: sıradakiler de düşecek, hepsi bir aralık bekler.
          this.#bekle = Date.now() + ARALIK_MS;
        } else if (hata.durum === 403) {
          for (const k of aday.kaynaklar) this.#reddedilen.add(k);
          await this.#oturumuYenile().catch(() => undefined);
          this.#bekle = Date.now() + ARALIK_MS;
        }
      }
    } finally {
      this.#calisiyor = false;
    }
  }
}
