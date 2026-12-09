// Gerçek uygulamadan ön izleme (4252): adım dosyasının biçimi, doğrulaması ve tıklama haritası. Saf; tarayıcı ve dosya yok.

export const OLCULER = [
  { ad: '1280x1000', width: 1280, height: 1000, yazi: false, cihaz: null },
  { ad: '1280x800', width: 1280, height: 800, yazi: false, cihaz: 'masaustu' },
  { ad: '768', width: 768, height: 1024, yazi: false, cihaz: null },
  { ad: '360', width: 360, height: 780, yazi: false, cihaz: 'telefon' },
  { ad: '360-130', width: 360, height: 780, yazi: true, cihaz: null },
] as const;

export type OlcuAdi = (typeof OLCULER)[number]['ad'];
// Tıklanır görüntü iki cihazda alınır; öbür üç ölçü yalnız resimdir.
export type Cihaz = 'masaustu' | 'telefon';

export interface Tikla { rol: string; ad: string; tam?: boolean; sira?: number; icinde?: string }

export interface Adim {
  ad: string;
  ipucu?: string;
  tikla?: Tikla;
  // Telefonda (360, 360 %130) aynı öğe başka biçimdedir (tablo kart olur): verilirse orada bu tıklanır.
  tiklaTelefon?: Tikla;
  // İkinci bağımsız değişken ölçünün adı; telefonda başka yol izlenecekse eylem ona bakar.
  eylem?: (sayfa: unknown, olcu: string) => Promise<void>;
  // Eylem bir tıklamayla başlıyorsa, görüntüde o öğenin adı: haritada bu adıma o tıklamayla geçilir.
  tik?: string;
  olculer?: readonly string[];
  bekleMs?: number;
}

export interface Akis { yol: string; adimlar: readonly Adim[] }

export interface Sahte { yol: string; yontem?: string; json: unknown; durum?: number }

export interface AdimDosyasi {
  baslik: string;
  hesap?: string;
  sahte?: readonly Sahte[];
  akislar: readonly Akis[];
}

const OLCU_ADLARI: readonly string[] = OLCULER.map((o) => o.ad);
const AD = /^[a-z0-9][a-z0-9-]*$/;

const nesneMi = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

// Dosya yazarın elinden gelir; hatalar tek listede döner, ilk hatada durulmaz.
export function adimDosyasiniDogrula(x: unknown): string[] {
  const h: string[] = [];
  if (!nesneMi(x)) return ['adım dosyası "export default { baslik, akislar }" vermeli'];
  if (typeof x['baslik'] !== 'string' || x['baslik'].trim() === '') h.push('baslik yok');
  if (x['hesap'] !== undefined && typeof x['hesap'] !== 'string') h.push('hesap metin olmalı');
  const sahte = x['sahte'];
  if (sahte !== undefined) {
    if (!Array.isArray(sahte)) h.push('sahte bir liste olmalı');
    else for (const [i, s] of sahte.entries()) {
      if (!nesneMi(s) || typeof s['yol'] !== 'string' || !('json' in s)) h.push(`sahte ${String(i + 1)}: { yol, json } olmalı`);
    }
  }
  const akislar = x['akislar'];
  if (!Array.isArray(akislar) || akislar.length === 0) return [...h, 'akislar boş'];
  const adlar = new Set<string>();
  for (const [i, a] of akislar.entries()) {
    const yer = `akış ${String(i + 1)}`;
    if (!nesneMi(a)) { h.push(`${yer}: nesne değil`); continue; }
    if (typeof a['yol'] !== 'string' || !a['yol'].startsWith('/')) h.push(`${yer}: yol "/" ile başlamalı`);
    const adimlar = a['adimlar'];
    if (!Array.isArray(adimlar) || adimlar.length === 0) { h.push(`${yer}: adimlar boş`); continue; }
    for (const [j, d] of adimlar.entries()) {
      const ay = `${yer} adım ${String(j + 1)}`;
      if (!nesneMi(d)) { h.push(`${ay}: nesne değil`); continue; }
      const ad = d['ad'];
      if (typeof ad !== 'string' || !AD.test(ad)) { h.push(`${ay}: ad küçük harf, rakam ve "-" olmalı`); continue; }
      if (adlar.has(ad)) h.push(`${ay}: "${ad}" adı ikinci kez kullanılmış`);
      adlar.add(ad);
      if (d['tikla'] !== undefined && d['eylem'] !== undefined) h.push(`${ay} (${ad}): tikla ve eylem birlikte olmaz`);
      if (j === 0 && (d['tikla'] !== undefined || d['eylem'] !== undefined)) h.push(`${ay} (${ad}): akışın ilk adımı sayfanın açılış görüntüsüdür; tıklama ikinci adımdan başlar`);
      for (const anahtar of ['tikla', 'tiklaTelefon']) {
        const t = d[anahtar];
        if (t !== undefined && (!nesneMi(t) || typeof t['rol'] !== 'string' || typeof t['ad'] !== 'string')) h.push(`${ay} (${ad}): ${anahtar} { rol, ad } olmalı`);
      }
      if (d['tiklaTelefon'] !== undefined && d['tikla'] === undefined) h.push(`${ay} (${ad}): tiklaTelefon yalnız tikla ile birlikte`);
      if (d['eylem'] !== undefined && typeof d['eylem'] !== 'function') h.push(`${ay} (${ad}): eylem bir işlev olmalı`);
      const o = d['olculer'];
      if (o !== undefined && (!Array.isArray(o) || o.some((v) => !OLCU_ADLARI.includes(String(v))))) h.push(`${ay} (${ad}): olculer yalnız ${OLCU_ADLARI.join(', ')}`);
    }
  }
  return h;
}

export const telefonMu = (olcu: string): boolean => olcu.startsWith('360');

export const adimOlcudeMi = (adim: Pick<Adim, 'olculer'>, olcu: string): boolean => adim.olculer === undefined || adim.olculer.includes(olcu);

// Görüntüdeki tıklanan öğenin adı; görüntü sayfası (gorunum.ts BAGLANTI) aynı kuralla adlandırır, harita eşitlikle eşleşir.
export const tikAdi = (ariaEtiketi: string | null, metin: string | null): string => (ariaEtiketi ?? metin ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);

export interface Gecis { tik: string; hedef: string }
export type Harita = Record<Cihaz, Record<string, Gecis[]>>;

export const bosHarita = (): Harita => ({ masaustu: {}, telefon: {} });

// Aynı görüntüden aynı adla ikinci geçiş eklenmez: ilk kaydedilen kazanır.
export function gecisEkle(h: Harita, cihaz: Cihaz, onceki: string, tik: string, hedef: string): void {
  if (tik === '') return;
  const liste = (h[cihaz][onceki] ??= []);
  if (!liste.some((g) => g.tik === tik)) liste.push({ tik, hedef });
}

export const kaynakIsareti = (main: string, diffSha: string): string => `gercek ${main} ${diffSha}`;
export const KAYNAK_DESENI = /^gercek ([0-9a-f]{40}) ([0-9a-f]{64})$/;
