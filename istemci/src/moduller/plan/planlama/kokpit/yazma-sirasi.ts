import type { DegerlendirmeCevabi, TaslakCevabi, TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import type { IyimserKatman } from './iyimser.ts';
import type { BirakmaYeri } from './istasyon-sirasi.ts';
import { komutunRotasi, type GorulenCalisma, type GorulenRota } from '../gorulen-rota.ts';

// 5518: taslağa giden bütün yazmaların tek sırası. Taşıma beklemeden yazılır; süren hesabın sonucu bu arada taslak değiştiyse atılır ve son
// hâl bir kez hesaplanır. İki şerit vardır: yazma (aynı anda tek istek) ve hesap (sunucu kişi başına tek hesap koşar). Zamanlayıcı dışarıdan
// verilir ki bekleme ve süre kuralları gerçek saat olmadan sınansın.

export interface SiraUcu {
  oku: () => Promise<TaslakCevabi>;
  // rota: komut verilirken ekranda görülen rota; sırada beklerken rota güncellenirse sunucu komutu reddeder.
  komut: (k: TaslakKomutu, surum: number | null, rota?: GorulenRota) => Promise<TaslakCevabi>;
  geriAl: (surum: number) => Promise<TaslakCevabi>;
  hesapla: (isler: readonly string[], surum: number) => Promise<{ is: string; cevap: DegerlendirmeCevabi }>;
  diz: (is: string, surum: number | null) => Promise<TaslakCevabi>;
  // Taslağın görünümünde dizilmeyi bekleyen işler; '*': bütün plan.
  bekleyen: (c: TaslakCevabi | null) => string[];
  // Taslak yokken ekranda duran ortak çalışma; taslağın okumasından eski olabilir (5557).
  ortak?: () => GorulenCalisma;
}
export interface Zamanlayici { simdi: () => number; sonra: (ms: number, f: () => void) => () => void }

// Ekranda saati gelmeden yeni yerinde çizilen taşıma. emirler: sırası değişen emirler (işlerinin saati "…" yazılır). kart: listede çerçevelenecek
// kartın anahtarı.
export interface Hareket { komut: TaslakKomutu; ad: string; yer?: BirakmaYeri; emirler?: readonly string[]; katman?: IyimserKatman | null; kart?: string }

// Elle sırayı kaldırmak aynı sıradan yazılır ama iş taşımaz.
export const tasimaMi = (h: Hareket): boolean => h.komut.tur !== 'istasyon-sira-kaldir';

export type SiraSonu =
  | { tur: 'tamam'; no: number; hareketler: readonly Hareket[] }
  | { tur: 'red'; no: number; ad: string; tasima: boolean; neden: string; dusen: number }
  | { tur: 'bilinmiyor'; no: number };

export interface SiraDurumu {
  cevap: TaslakCevabi | null;
  hata: string | null;
  yaziliyor: boolean;
  // Hesabın beklendiği ilk an; yeni taşıma süreyi baştan başlatmaz.
  hesapBasi: number | null;
  // Taşımalar taslakta ama saatleri hesaplanamadı; Yeniden hesapla ile bitirilir.
  hesapHatasi: string | null;
  // Taslağa daha yazılmamış değişiklik sayısı (okla bekletilen dahil).
  gonderilmemis: number;
  // Cevabı beklenen Geri al ve İleri sayısı: iş o ana kadar eski yerinde çizilidir, kişi bastığını şeritten görür.
  geriAliniyor: number;
  ileriAliniyor: number;
  // Saati daha hesaplanmamış taşımalar, yazılış sırasıyla.
  hareketler: readonly Hareket[];
  // Okla taşıma: son basıştan sonra tek komut olarak gidecek (birlikte seçili işlerde iş başına bir komut).
  bekletilen: readonly Hareket[];
  son: SiraSonu | null;
  ileriAdim: number;
}

type Yazma = { tur: 'komut'; k: TaslakKomutu; rota: GorulenRota | undefined; hareket: Hareket | null; yazilinca: ((r: TaslakCevabi) => void) | null; ne: string; ileriden?: true }
  | { tur: 'geri'; ileriye: boolean; ne: string }
  | { tur: 'ileri'; ne: string }
  // Gönderilmeden geri alınan taşımanın yeri: sunucuya gitmez, yalnız kendinden önceki ileri kayıtlarını düşürür.
  | { tur: 'dusen'; ne: string }
  | { tur: 'istek'; yap: (surum: number | null) => Promise<TaslakCevabi>; ne: string };
type Kalem = Yazma & { dizme: boolean; ileri: 'bosalt' | 'kalsin'; sira: number; coz: (tamam: boolean) => void };

export const OK_BEKLEME_MS = 800;
// Başka sekmede (ya da panelde) süren hesap bu kadar beklenir.
export const BASKA_HESAP_MS = 30_000;
const BASKA_HESAP_ARALIGI_MS = 1000;
export const HESAP_VERI_DEGISTI = 'veri bu arada değişti; Planla ile tekrar deneyin.';
export const SONUC_BILINMIYOR = 'Sonuç bilinmiyor; yeniden okuyun.';

const dizMi = (s: { komut: { tur: string } }): boolean => s.komut.tur === 'diz';
const satirlar = (c: TaslakCevabi | null) => c?.taslak?.satirlar ?? [];
// Sunucu komutu kendi biçimiyle saklar (fazla alan ekleyebilir); gönderilen her alan aynıysa aynı komuttur.
function icerir(a: unknown, b: unknown): boolean {
  if (Array.isArray(b)) return Array.isArray(a) && a.length === b.length && b.every((x, i) => icerir(a[i], x));
  if (typeof b === 'object' && b !== null) return typeof a === 'object' && a !== null && Object.entries(b).every(([k, v]) => v === undefined || icerir((a as Record<string, unknown>)[k], v));
  return a === b;
}

export class YazmaSirasi {
  private readonly u: SiraUcu;
  private readonly z: Zamanlayici;
  private readonly bildir: (ileti: string) => void;
  private readonly duy: (d: SiraDurumu) => void;
  private cevap: TaslakCevabi | null = null;
  private okumaHatasi: string | null = null;
  private kuyruk: Kalem[] = [];
  private yazilan: Kalem | null = null;
  private yaziliyor = false;
  // Yazılmış ama saati hesaplanmamış taşımalar; hesaplanınca sonucu yazılana kadar hesaplananlara geçer.
  private bekleyenler: Hareket[] = [];
  private hesaplananlar: Hareket[] = [];
  private bekletilen: { anahtar: string; l: readonly Hareket[]; rotalar: readonly (GorulenRota | undefined)[]; iptal: () => void } | null = null;
  private dizGerek = false;
  private elleIsler: string[] = [];
  private hesapSuruyor = false;
  private hesapBasi: number | null = null;
  private hesapHatasi: string | null = null;
  // Sıra no'su: sonradan yazılan değişiklik yalnız kendinden önceki ileri kayıtlarını düşürür.
  private ileri: { k: TaslakKomutu; rota: GorulenRota | undefined; h: Hareket | null; sira: number }[] = [];
  private sayac = 0;
  private son: SiraSonu | null = null;
  private no = 0;
  private durdu = false;
  private kapandi = false;
  private durulanlar: { coz: (tamam: boolean) => void; dizme: boolean }[] = [];

  constructor(u: SiraUcu, z: Zamanlayici, bildir: (ileti: string) => void, duy: (d: SiraDurumu) => void) { this.u = u; this.z = z; this.bildir = bildir; this.duy = duy; }

  durum(): SiraDurumu {
    const kuyrukta = [...(this.yazilan === null ? [] : [this.yazilan]), ...this.kuyruk];
    return {
      cevap: this.cevap, hata: this.okumaHatasi, yaziliyor: this.yaziliyor || this.kuyruk.length > 0,
      hesapBasi: this.hesapBasi, hesapHatasi: this.hesapHatasi, gonderilmemis: kuyrukta.filter((x) => x.tur === 'komut').length + (this.bekletilen?.l.length ?? 0),
      geriAliniyor: kuyrukta.filter((x) => x.tur === 'geri').length, ileriAliniyor: kuyrukta.filter((x) => x.tur === 'ileri' || (x.tur === 'komut' && x.ileriden === true)).length,
      hareketler: [...this.bekleyenler, ...kuyrukta.flatMap((x) => (x.tur === 'komut' && x.hareket !== null ? [x.hareket] : []))],
      bekletilen: this.bekletilen?.l ?? [], son: this.son, ileriAdim: this.ileriSayisi(),
    };
  }
  private yay(): void { this.duy(this.durum()); }
  surum(): number | null { return this.cevap?.taslak?.surum ?? null; }
  private bosMu(): boolean { return !this.yaziliyor && this.kuyruk.length === 0; }

  // Dışarıdan istenen okuma, bu arada başlayan yazmanın cevabını ezmez.
  async yenile(): Promise<void> { if (this.bosMu()) await this.oku(true); }
  private async oku(disaridan = false): Promise<boolean> {
    try {
      const c = await this.u.oku();
      if (disaridan && !this.bosMu()) return true;
      this.cevap = c; this.okumaHatasi = null; this.durdu = false;
      if (this.son?.tur === 'bilinmiyor') this.son = null;
      this.yay();
      return true;
    } catch (h) { this.okumaHatasi = hataIletisi(h, 'Değişiklikleriniz okunamadı.'); this.yay(); return false; }
  }
  sonKapat(): void { if (this.son?.tur === 'bilinmiyor') return; this.son = null; this.yay(); }
  // Sayfa kapandı: yazmalar biter, yeni hesap başlamaz.
  kapat(): void { this.bekletileniGonder(); this.kapandi = true; }
  ac(): void { this.kapandi = false; }

  // --- yazma ---
  private ekle(x: Yazma & Pick<Kalem, 'dizme' | 'ileri'>): Promise<boolean> {
    if (this.durdu) { this.bildir(SONUC_BILINMIYOR); return Promise.resolve(false); }
    return new Promise((coz) => { this.kuyruk.push({ ...x, coz, sira: ++this.sayac }); this.son = null; void this.yurut(); this.yay(); });
  }
  private rotaOf(k: TaslakKomutu): GorulenRota | undefined { return komutunRotasi(this.cevap?.taslak ? this.cevap.calisma as GorulenCalisma : this.u.ortak?.(), k); }
  yaz(k: TaslakKomutu, dizme = true, yazilinca: ((r: TaslakCevabi) => void) | null = null, hareket: Hareket | null = null): Promise<boolean> {
    this.bekletileniGonder();
    return this.ekle({ tur: 'komut', k, rota: this.rotaOf(k), hareket, yazilinca, ne: 'Değişiklik yazılamadı', dizme, ileri: 'bosalt' });
  }
  istek(yap: (surum: number | null) => Promise<TaslakCevabi>, ne: string, dizme: boolean, ileri: Kalem['ileri'] = 'bosalt'): Promise<boolean> {
    this.bekletileniGonder();
    return this.ekle({ tur: 'istek', yap, ne, dizme, ileri });
  }
  // Aynı işin art arda ok basışları tek komuttur; l boşsa iş ilk yerine döndü, yazılacak bir şey kalmadı. basili: tuş hâlâ tutuluyorsa beklenir.
  beklet(anahtar: string, l: readonly Hareket[], basili: () => boolean = () => false): void {
    if (this.durdu) { this.bildir(SONUC_BILINMIYOR); return; }
    if (this.bekletilen !== null) { if (this.bekletilen.anahtar === anahtar) { this.bekletilen.iptal(); this.bekletilen = null; } else this.bekletileniGonder(); }
    if (l.length > 0) { this.son = null; this.bekletilen = { anahtar, l, rotalar: l.map((h) => this.rotaOf(h.komut)), iptal: this.bekletmeKur(basili) }; }
    this.yay();
  }
  private bekletmeKur(basili: () => boolean): () => void {
    return this.z.sonra(OK_BEKLEME_MS, () => {
      if (this.bekletilen === null) return;
      if (basili()) this.bekletilen.iptal = this.bekletmeKur(basili); else this.bekletileniGonder();
    });
  }
  bekletileniGonder(): void {
    const b = this.bekletilen;
    if (b === null) return;
    b.iptal(); this.bekletilen = null;
    for (const [i, h] of b.l.entries()) void this.ekle({ tur: 'komut', k: h.komut, rota: b.rotalar[i], hareket: h, yazilinca: null, ne: 'Değişiklik yazılamadı', dizme: true, ileri: 'bosalt' });
  }

  // Kişinin Geri'si: gönderilmemiş taşıma varsa o düşer, yoksa taslağın son değişikliği sırası gelince alınır.
  geriAl(dizme = true, ileriye = true): Promise<boolean> {
    if (ileriye && this.bekletilen !== null) {
      const { l, rotalar, iptal } = this.bekletilen;
      iptal(); this.bekletilen = null; void this.ekle({ tur: 'dusen', ne: '', dizme: false, ileri: 'bosalt' });
      this.ileri = [...this.ileri, ...l.map((h, i) => ({ k: h.komut, rota: rotalar[i], h })).reverse().map((x) => ({ ...x, sira: ++this.sayac }))]; this.yay();
      return Promise.resolve(true);
    }
    const i = this.kuyruk.findLastIndex((x) => x.tur !== 'dusen'), sonuncu = this.kuyruk[i];
    if (ileriye && (sonuncu?.tur === 'komut' || sonuncu?.tur === 'ileri')) {
      this.kuyruk.splice(i, 1, ...(sonuncu.tur === 'komut' ? [{ tur: 'dusen' as const, ne: '', dizme: false, ileri: 'bosalt' as const, sira: sonuncu.sira, coz: () => undefined }] : []));
      if (sonuncu.tur === 'komut') this.ileri = [...this.ileri, { k: sonuncu.k, rota: sonuncu.rota, h: sonuncu.hareket, sira: ++this.sayac }];
      sonuncu.coz(false); this.yay();
      return Promise.resolve(true);
    }
    this.bekletileniGonder();
    return this.ekle({ tur: 'geri', ileriye, ne: 'Geri alınamadı', dizme, ileri: 'kalsin' });
  }
  // Sıradakiler bitince ileri alınabilecek değişiklik sayısı.
  private ileriSayisi(): number {
    let l = this.ileri.map((x) => x.sira);
    for (const x of [...(this.yazilan === null ? [] : [this.yazilan]), ...this.kuyruk]) {
      if (x.tur === 'geri' && x.ileriye) l = [...l, x.sira].sort((a, b) => a - b);
      else if (x.tur === 'ileri' || (x.tur === 'komut' && x.ileriden)) { const son = l.findLast((y) => y < x.sira); l = l.filter((y) => y !== son); }
      else if (x.ileri === 'bosalt') l = l.filter((y) => y > x.sira);
    }
    return l.length;
  }
  ileriAl(): Promise<boolean> {
    this.bekletileniGonder();
    if (this.ileriSayisi() === 0) return Promise.resolve(false);
    return this.ekle({ tur: 'ileri', ne: 'Değişiklik yazılamadı', dizme: true, ileri: 'kalsin' });
  }

  private async yurut(): Promise<void> {
    if (this.yaziliyor) return;
    this.yaziliyor = true;
    for (let x = this.kuyruk.shift(); x !== undefined; x = this.kuyruk.shift()) {
      this.yazilan = x; this.yay();
      // İleri'nin komutu sırası gelince okunur: önündeki Geri al ya da yeni taşıma listeyi değiştirebilir.
      const i = x.tur === 'ileri' ? this.ileri.findLast((y) => y.sira < x.sira) : undefined;
      if (i !== undefined) this.yazilan = { tur: 'komut', k: i.k, rota: i.rota, hareket: i.h, yazilinca: null, ne: x.ne, ileriden: true, dizme: x.dizme, ileri: x.ileri, sira: x.sira, coz: x.coz };
      const tamam = (x.tur !== 'ileri' || i !== undefined) && await this.birini(this.yazilan);
      this.yazilan = null;
      if (!tamam) { x.coz(false); continue; }
      if (x.ileri === 'bosalt') this.ileri = this.ileri.filter((y) => y.sira > x.sira); else if (i !== undefined) this.ileri = this.ileri.filter((y) => y !== i);
      if (x.dizme) { this.dizGerek = true; this.durulanlar.push({ coz: x.coz, dizme: false }); } else x.coz(true);
    }
    this.yaziliyor = false;
    this.hesapla();
    this.yay();
  }
  private async birini(x: Kalem): Promise<boolean> {
    const once = this.cevap;
    try {
      if (x.tur === 'komut') {
        const r = await this.u.komut(x.k, this.surum(), x.rota);
        this.yazildi(x, r);
      } else if (x.tur === 'istek') { this.cevap = await x.yap(this.surum()); this.bekleyenler = []; this.hesaplananlar = []; } else if (x.tur === 'geri') await this.sonuGeriAl(x.ileriye, x.sira);
      return true;
    } catch (h) {
      // Cevabı kaybolan komut yazılmış olabilir: önce taslak okunur. Son satır bu komutsa yazılmıştır, ikinci kez gönderilmez.
      const okundu = await this.oku();
      if (okundu && x.tur === 'komut' && this.surum() !== (once?.taslak?.surum ?? null) && icerir(satirlar(this.cevap).at(-1)?.komut, x.k)) { this.yazildi(x, this.cevap!); return true; }
      const neden = hataIletisi(h, 'sunucuya ulaşılamadı'), dusen = this.kuyruk;
      this.kuyruk = [];
      for (const d of dusen) d.coz(false);
      if (!okundu) { this.durdu = true; this.bekleyenler = []; this.hesaplananlar = []; this.durul(true); this.son = { tur: 'bilinmiyor', no: ++this.no }; if (x.tur !== 'komut' || x.hareket === null) this.bildir(`${x.ne}: ${neden}`); return false; }
      if (x.tur === 'komut' && x.hareket !== null) this.son = { tur: 'red', no: ++this.no, ad: x.hareket.ad, tasima: tasimaMi(x.hareket), neden, dusen: dusen.filter((d) => d.tur === 'komut').length };
      else this.bildir(`${x.ne}: ${neden}`);
      return false;
    }
  }
  private yazildi(x: Kalem & { tur: 'komut' }, r: TaslakCevabi): void {
    this.cevap = r;
    if (x.hareket !== null) this.bekleyenler.push(x.hareket);
    x.yazilinca?.(r);
  }
  // Son değişiklik ve ardından gelen dizmeler birlikte alınır.
  private async sonuGeriAl(ileriye: boolean, sira: number): Promise<void> {
    for (;;) {
      const s = satirlar(this.cevap).at(-1);
      if (s === undefined) return;
      const rota = dizMi(s) ? undefined : this.rotaOf(s.komut as TaslakKomutu);
      this.cevap = await this.u.geriAl(this.surum()!);
      if (dizMi(s)) continue;
      const k = s.komut as TaslakKomutu, dusur = (l: Hareket[]): Hareket[] => (icerir(k, l.at(-1)?.komut) ? l.slice(0, -1) : l);
      if (this.bekleyenler.length > 0) this.bekleyenler = dusur(this.bekleyenler); else this.hesaplananlar = dusur(this.hesaplananlar);
      // Kalkan satırın anahtarı eski rotanındır; bugünkü rotayla yeniden yazılsa başka operasyona giderdi.
      this.ileri = ileriye && s.kalkti !== true ? [...this.ileri, { k, rota, h: null, sira }].sort((a, b) => a.sira - b.sira) : this.ileri.filter((y) => y.sira > sira);
      return;
    }
  }

  // --- hesap ---
  diz(isler: readonly string[] = []): Promise<boolean> {
    this.bekletileniGonder();
    if (this.surum() === null && this.bosMu()) return Promise.resolve(true);
    return new Promise((coz) => { this.elleIsler = [...this.elleIsler, ...isler]; this.dizGerek = true; this.durulanlar.push({ coz, dizme: true }); this.son = null; this.hesapla(); this.yay(); });
  }
  private durul(dizildi: boolean): void {
    const l = this.durulanlar;
    this.durulanlar = []; this.dizGerek = false; this.elleIsler = []; this.hesapBasi = null;
    // Komut yazıldıysa hesap düşse de yazılmıştır; yalnız dizmeyi isteyen başarısız sayılır.
    for (const x of l) x.coz(dizildi || !x.dizme);
  }
  private hesapla(): void {
    if (!this.dizGerek || this.hesapSuruyor || !this.bosMu()) return;
    const isler = [...new Set([...this.u.bekleyen(this.cevap), ...this.elleIsler])];
    if (this.kapandi || this.surum() === null || isler.length === 0) { this.bitti(); return; }
    this.hesapSuruyor = true; this.hesapHatasi = null; this.hesapBasi ??= this.z.simdi();
    void this.hesapYap(isler.includes('*') ? ['*'] : isler).finally(() => { this.hesapSuruyor = false; this.hesapla(); this.yay(); });
  }
  private bitti(): void {
    const h = [...this.hesaplananlar, ...this.bekleyenler];
    this.bekleyenler = []; this.hesaplananlar = []; this.hesapHatasi = null;
    // Reddin nedeni, ondan önceki taşımaların hesabı bitince silinmez.
    if (h.length > 0 && this.son?.tur !== 'red') this.son = { tur: 'tamam', no: ++this.no, hareketler: h };
    this.durul(true);
  }
  private dustu(neden: string): void {
    this.hesapHatasi = neden;
    if (this.bekleyenler.length === 0) this.bildir(`Planlanamadı: ${neden}`);
    this.durul(false);
  }
  private async hesapYap(isler: readonly string[]): Promise<void> {
    const surum = this.surum()!, bayat = (): boolean => !this.bosMu() || this.surum() !== surum;
    let d: Awaited<ReturnType<SiraUcu['hesapla']>>;
    try { d = await this.bekleyerek(() => this.u.hesapla(isler, surum), bayat); } catch (h) {
      if (bayat()) return;
      // Taslak başka sekmede değiştiyse son hâli okunup bir kez daha hesaplanır.
      if (h instanceof ApiHatasi && h.durum === 409 && (await this.oku()) && this.surum() !== surum) return;
      if (bayat()) return;
      this.dustu(hataIletisi(h, 'sunucuya ulaşılamadı'));
      return;
    }
    if (bayat()) return;
    if (d.cevap.sonuc.tur !== 'plan-uygula') { this.dustu(HESAP_VERI_DEGISTI); return; }
    this.yaziliyor = true; this.yay();
    let dusus: string | null = null, yazildi = true;
    try { this.cevap = await this.u.diz(d.is, surum); } catch (h) {
      // Cevap kaybolduysa dizme yazılmış olabilir; taslak başka yerden değiştiyse son hâli yeniden hesaplanır.
      const degisti = (await this.oku()) && this.surum() !== surum;
      yazildi = degisti && dizMi(satirlar(this.cevap).at(-1) ?? { komut: { tur: '' } });
      if (!degisti) dusus = hataIletisi(h, 'sunucuya ulaşılamadı');
    }
    this.yaziliyor = false;
    if (yazildi) { this.hesaplananlar.push(...this.bekleyenler); this.bekleyenler = []; }
    if (this.kuyruk.length > 0) { void this.yurut(); return; }
    if (yazildi) this.bitti(); else if (dusus !== null) this.dustu(dusus);
  }
  private async bekleyerek<T>(f: () => Promise<T>, vazgec: () => boolean): Promise<T> {
    const son = this.z.simdi() + BASKA_HESAP_MS;
    for (;;) {
      try { return await f(); } catch (h) {
        if (!(h instanceof ApiHatasi && h.durum === 429) || vazgec() || this.z.simdi() >= son) throw h;
        await new Promise<void>((t) => { this.z.sonra(BASKA_HESAP_ARALIGI_MS, t); });
      }
    }
  }
}
