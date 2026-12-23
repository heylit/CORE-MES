import type { Browser, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { EskimisSenaryo, SayiHatasi, YENILENME_SURESI, cihazAc, sayiyiBekle } from './ekran.ts';
import { HazirlikHatasi } from './istemci.ts';
import { KontrolTerminali, Terminal } from './terminal.ts';
import type { Cihaz } from './ekran.ts';
import type { Istasyon, Kurulum, Tesis } from './hazirlik.ts';
import type { KosuKaydi } from '../kayit.ts';
import type { Sonuc } from '../sozlesme.ts';
import type { Hesap } from '../../hesaplar.ts';

export const HAZIRLIK_ADIMI = 'hazırlık';

export interface TiklamaSenaryosu {
  ad: string;
  baslik: string;
  // Kaç ayrı tesis (torna, freze, son kontrol) ister.
  tesis: number;
  // Koşulacak adımlar, sırasıyla. Yarıda kalan senaryonun kalan adımları adıyla "denenmedi" yazılır.
  adimlar: readonly string[];
  kos(s: Sahne): Promise<void>;
}

export interface Karar { sonuc: Sonuc; beklenen: string | null; gelen: string | null; ileti: string }

// Yalnız yanlış sayı ya da uygulamanın reddi "düştü"dür. Bulunamayan düğme, kurulamayan hazırlık ve beklenmeyen hata "denenmedi"dir:
// koşu yeşil olmaz ama uygulamada hata bulundu da denmez (T23, T24).
export function hatayiYorumla(h: unknown): Karar {
  const metin = (h instanceof Error ? h.message : String(h)).slice(0, 600);
  if (h instanceof SayiHatasi) return { sonuc: 'dustu', beklenen: h.beklenen, gelen: h.gelen, ileti: metin };
  if (h instanceof EskimisSenaryo) return { sonuc: 'denenmedi', beklenen: null, gelen: null, ileti: `senaryo eskimiş: ${metin}` };
  if (h instanceof HazirlikHatasi) return { sonuc: 'denenmedi', beklenen: null, gelen: null, ileti: `hazırlık kurulamadı: ${metin}` };
  return { sonuc: 'denenmedi', beklenen: null, gelen: null, ileti: `senaryo koşamadı: ${metin}` };
}

class Durdu extends Error {}

export class Sahne {
  readonly k: Kurulum;
  readonly tesisler: readonly Tesis[];
  readonly playwright: PlaywrightWorkerArgs['playwright'];
  private readonly senaryo: TiklamaSenaryosu;
  private readonly kayit: KosuKaydi;
  private readonly tarayici: Browser;
  private readonly cihazlar: { ad: string; hesap: Hesap; cihaz: Cihaz }[] = [];
  private siradaki = 0;
  denenmedi = 0;
  private sonHesap: Hesap = 'ornek.planlama';

  constructor(a: { senaryo: TiklamaSenaryosu; kayit: KosuKaydi; tarayici: Browser; playwright: PlaywrightWorkerArgs['playwright']; kurulum: Kurulum; tesisler: readonly Tesis[] }) {
    this.senaryo = a.senaryo;
    this.kayit = a.kayit;
    this.tarayici = a.tarayici;
    this.playwright = a.playwright;
    this.k = a.kurulum;
    this.tesisler = a.tesisler;
  }

  get tesis(): Tesis {
    const t = this.tesisler[0];
    if (t === undefined) throw new HazirlikHatasi('tesis yok');
    return t;
  }

  async cihaz(hesap: Hesap, secenek: Parameters<typeof cihazAc>[2] = {}): Promise<Cihaz> {
    const cihaz = await cihazAc(this.tarayici, hesap, secenek);
    this.cihazlar.push({ ad: `${String(this.cihazlar.length + 1)}-${hesap.replace('ornek.', '')}`, hesap, cihaz });
    this.sonHesap = hesap;
    // Tıklanan uçlar da kapsama tablosuna girer.
    cihaz.sayfa.on('response', (c) => { const { pathname } = new URL(c.url()); if (pathname.startsWith('/api/')) this.kayit.istek(c.request().method(), pathname, c.status()); });
    return cihaz;
  }

  async terminal(hesap: Hesap, istasyon: Istasyon, secenek: Parameters<typeof cihazAc>[2] = {}): Promise<Terminal> {
    return this.terminalAc((await this.cihaz(hesap, { ...secenek, istasyon: istasyon.kod })).sayfa);
  }

  async terminalAc(sayfa: Page): Promise<Terminal> {
    const t = new Terminal(sayfa);
    await t.ac();
    return t;
  }

  async kontrol(istasyon: Istasyon): Promise<KontrolTerminali> {
    const t = new KontrolTerminali((await this.cihaz('ornek.kalite', { istasyon: istasyon.kod })).sayfa);
    await t.ac();
    return t;
  }

  async adim(ad: string, is: () => Promise<void>): Promise<void> {
    const beklenen = [HAZIRLIK_ADIMI, ...this.senaryo.adimlar][this.siradaki];
    if (beklenen !== ad) throw new Error(`Adım sırası bozuk: beklenen "${String(beklenen)}", gelen "${ad}"`);
    const bas = Date.now();
    try {
      await is();
    } catch (h) {
      this.satirYaz(ad, hatayiYorumla(h), Date.now() - bas, await this.resimler(ad));
      this.siradaki += 1;
      throw new Durdu();
    }
    this.satirYaz(ad, { sonuc: 'gecti', beklenen: null, gelen: null, ileti: '' }, Date.now() - bas, []);
    this.siradaki += 1;
  }

  // Ekrandaki sayı kendi yenilenmesiyle beklenene varmalıdır; varmazsa beklenen ve gelen yazılır.
  async esit<T>(ne: string, beklenen: T, oku: () => Promise<T>, sure = YENILENME_SURESI): Promise<void> {
    await sayiyiBekle(ne, beklenen, oku, sure);
  }

  // Ekranda beklenmeyen hata, sunucuda 5xx yok ("Her senaryonun sonunda bakılan beş şey", 5).
  hataYok(): void {
    const hepsi = this.cihazlar.flatMap((c) => c.cihaz.hatalar.map((h) => `${c.ad}: ${h}`));
    if (hepsi.length > 0) throw new SayiHatasi('Ekran hatası ve sunucuda 5xx', '0', `${String(hepsi.length)}: ${hepsi.slice(0, 5).join('; ')}`);
  }

  async kos(): Promise<void> {
    try {
      await this.senaryo.kos(this);
      const eksik = this.kalanlar();
      if (eksik.length > 0) throw new Error(`Senaryo bitti ama şu adımlar koşmadı: ${eksik.join('; ')}`);
    } catch (h) {
      if (!(h instanceof Durdu)) this.satirYaz('senaryo', hatayiYorumla(h), 0, await this.resimler('senaryo'));
    } finally {
      await this.kapat('önceki adım tamamlanmadı');
    }
  }

  async kapat(neden: string): Promise<void> {
    for (const ad of this.kalanlar()) this.satirYaz(ad, { sonuc: 'denenmedi', beklenen: null, gelen: null, ileti: neden }, 0, []);
    this.siradaki = this.senaryo.adimlar.length + 1;
    await Promise.all(this.cihazlar.splice(0).map((c) => c.cihaz.baglam.close().catch(() => undefined)));
  }

  private kalanlar(): string[] { return [HAZIRLIK_ADIMI, ...this.senaryo.adimlar].slice(this.siradaki); }

  private satirYaz(adim: string, k: Karar, sureMs: number, ek: string[]): void {
    this.kayit.adim({
      gun: 1, rol: this.sonHesap, senaryo: this.senaryo.ad, adim, tur: 'ekran', sonuc: k.sonuc, sureMs, yontem: null, yol: null,
      beklenen: k.beklenen, gelen: k.gelen, ileti: k.ileti === '' ? null : k.ileti, ek,
    });
    if (k.sonuc === 'denenmedi') this.denenmedi += 1;
    if (k.sonuc !== 'gecti') console.log(`${this.senaryo.ad} · ${adim} · ${k.sonuc}${k.beklenen === null ? '' : ` · beklenen ${k.beklenen}, gelen ${String(k.gelen)}`} · ${k.ileti}`);
  }

  private async resimler(ad: string): Promise<string[]> {
    const ekler: string[] = [];
    for (const c of this.cihazlar) {
      try {
        ekler.push(this.kayit.ek(`${this.senaryo.ad.replace('Ö', 'O')}-${ad.slice(0, 40)}-${c.ad}.png`, await c.cihaz.sayfa.screenshot({ timeout: 5_000 })));
      } catch { /* kapanmış sayfa: sonuç satırı yine yazılır */ }
    }
    return ekler;
  }
}
