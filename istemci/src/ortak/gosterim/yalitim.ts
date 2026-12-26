import { TEMA_ANAHTARI } from '../veri/tema.ts';
import { OrnekRet, type OrnekIstegi } from './ornek.ts';

// Gösterim çerçevesi aynı kökendendir: önlem alınmazsa çalışan uygulamanın deposunu, kanallarını ve sunucusunu paylaşır. Uygulama
// kodu yüklenmeden önce hepsi bellek karşılığıyla değişir. Ağ ayrıca belgenin kendi ilkesiyle kapalıdır (gosterim.html,
// connect-src 'none'): burada unutulan bir yol da dışarı çıkamaz.

const GECIKME_MS = 60;
export type Cevaplayan = (istek: OrnekIstegi) => unknown;
// Tarayıcı testi bu kayıtla örnek cevapları ve gönderilen gövdeleri sunucunun şemalarıyla karşılaştırır.
export interface GosterimKaydi { yontem: string; yol: string; govde: unknown; cevap: unknown; ret?: true }
declare global { interface Window { tmiGosterimKayitlari?: GosterimKaydi[] } }

function bellekDeposu(ilk: Readonly<Record<string, string>>): Storage {
  const m = new Map(Object.entries(ilk));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => { m.clear(); },
  };
}

export interface Yalitim { cevaplayaniKur(c: Cevaplayan, depo?: Readonly<Record<string, string>>): void }

export function yalit(pencere: Window & typeof globalThis): Yalitim {
  // Kişinin teması okunur, geri yazılmaz: gösterim aynı renklerle açılır.
  let tema: string | null = null;
  try { tema = pencere.localStorage.getItem(TEMA_ANAHTARI); } catch { /* depo kapalı: varsayılan tema */ }
  const yerel = bellekDeposu(tema === null ? {} : { [TEMA_ANAHTARI]: tema });
  const degistir = (sahip: object, ad: string, value: unknown) => { Object.defineProperty(sahip, ad, { configurable: true, writable: true, value }); };
  degistir(pencere, 'localStorage', yerel);
  degistir(pencere, 'sessionStorage', bellekDeposu({}));
  degistir(pencere, 'indexedDB', undefined);
  degistir(pencere, 'BroadcastChannel', undefined);
  degistir(pencere, 'EventSource', undefined);
  degistir(pencere, 'XMLHttpRequest', undefined);
  degistir(pencere.navigator, 'serviceWorker', undefined);
  degistir(pencere.navigator, 'sendBeacon', () => true);
  degistir(pencere, 'open', () => null);
  degistir(pencere, 'print', () => undefined);
  // Odak oynatıcının düğmelerinde kalır; örnek ekranın pencereleri onu çekip almasın.
  degistir(pencere.HTMLElement.prototype, 'focus', () => undefined);
  // Asıl uygulamanın depo değişikliği örnek ekrana ulaşmaz.
  pencere.addEventListener('storage', (o) => { o.stopImmediatePropagation(); }, true);

  let cevapla: Cevaplayan = () => undefined;
  const kayitlar: GosterimKaydi[] = [];
  pencere.tmiGosterimKayitlari = kayitlar;
  const jsonCevap = (govde: unknown, durum: number) => new pencere.Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
  degistir(pencere, 'fetch', async (girdi: RequestInfo | URL, secenek?: RequestInit) => {
    const adres = new URL(typeof girdi === 'string' ? girdi : girdi instanceof URL ? girdi.href : girdi.url, pencere.location.href);
    const yontem = (secenek?.method ?? 'GET').toUpperCase();
    const yol = decodeURIComponent(adres.pathname).replace(/^\/api(?=\/)/, '');
    await new Promise((bitti) => { setTimeout(bitti, GECIKME_MS); });
    if (secenek?.signal?.aborted === true) throw new DOMException('İstek iptal edildi', 'AbortError');
    let govde: unknown = null;
    try { govde = typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : null; } catch { /* gövde JSON değil: boş sayılır */ }
    const sonuc = cevapla({ yontem, yol, arama: adres.searchParams, govde });
    if (sonuc instanceof OrnekRet) {
      kayitlar.push({ yontem, yol, govde, cevap: sonuc.govde, ret: true });
      return jsonCevap(sonuc.govde, sonuc.durum);
    }
    kayitlar.push({ yontem, yol, govde, cevap: sonuc });
    return sonuc === undefined ? jsonCevap({ kod: 'BULUNAMADI', mesaj: 'Bu bilgi örnekte yok.' }, 404) : jsonCevap(sonuc, 200);
  });
  return {
    cevaplayaniKur(c, depo = {}) {
      for (const [k, v] of Object.entries(depo)) yerel.setItem(k, v);
      cevapla = c;
    },
  };
}
