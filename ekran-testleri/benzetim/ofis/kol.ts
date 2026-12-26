import { kolBaglami } from '../senaryo.ts';
import type { SenaryoBaglami } from '../senaryo.ts';
import type { Hesap } from '../../hesaplar.ts';

const API = '/api';

export type Kayit = Record<string, unknown>;
type Deger = string | number | boolean | null;
export const kayit = (d: unknown): Kayit => (typeof d === 'object' && d !== null && !Array.isArray(d) ? (d as Kayit) : {});
export const dizi = (d: unknown, alan: string): Kayit[] => { const v = kayit(d)[alan]; return Array.isArray(v) ? v.map(kayit) : []; };

// yazildi: düşen adım kendi satırını yazdı, iş ayrıca yazılmaz.
export class Yarim extends Error {
  readonly yazildi: boolean;
  constructor(ileti: string, yazildi = false) { super(ileti); this.yazildi = yazildi; }
}

export function sayi(d: unknown, alan: string): number {
  const v = kayit(d)[alan];
  if (typeof v !== 'number') throw new Yarim(`cevapta ${alan} yok`);
  return v;
}

export const bul = (liste: readonly Kayit[], id: number, ne: string): Kayit => {
  const k = liste.find((x) => x['id'] === id);
  if (k === undefined) throw new Yarim(`${ne} ${String(id)} listede yok`);
  return k;
};

// Beklenen alanların gelen kayıttaki farkı; fark yoksa null.
export function farklar(beklenen: Readonly<Record<string, Deger>>, gelen: unknown): string | null {
  const g = kayit(gelen);
  const fark = Object.entries(beklenen).filter(([k, v]) => g[k] !== v).map(([k, v]) => `${k}: ${JSON.stringify(g[k])}, beklenen ${JSON.stringify(v)}`);
  return fark.length === 0 ? null : fark.join('; ');
}

// Adımı düşen iş burada durur: arkasındaki adımlar olmayan kaydı arayıp boş yere düşmez.
const kolKur = (b: SenaryoBaglami) => {
  const iste = async (rol: Hesap, ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<unknown> => {
    const c = await b.bekle(rol, ad, yontem, `${API}${yol}`, 200, govde);
    if (c === null) throw new Yarim(ad, true);
    return c;
  };
  return {
    b, iste,
    oku: (rol: Hesap, yol: string): Promise<unknown> => iste(rol, `oku ${yol.replace(/\d+/g, ':id')}`, 'GET', yol),
    // Kurala aykırı istek sunucuda durur ve nedenini söyler; "geçti" ancak beklenen iletiyle.
    red: async (rol: Hesap, ad: string, yol: string, govde: unknown, ileti: RegExp): Promise<void> => {
      const tamam = await b.adim(rol, ad, async () => {
        const c = await b.rol(rol).istek('POST', `${API}${yol}`, govde);
        const gelen = JSON.stringify(c.govde);
        const dogru = c.durum >= 400 && c.durum < 500 && ileti.test(gelen);
        return { yontem: 'POST', yol: `${API}${yol}`, beklenen: `ret: ${ileti.source}`, gelen: `${String(c.durum)} ${gelen.slice(0, 200)}`, ...(dogru ? {} : { sonuc: 'dustu' as const }) };
      });
      if (!tamam) throw new Yarim(ad, true);
    },
    // Aynı kayda aynı anda basan rollerden biri yazılır, ötekiler reddedilir.
    biri: async (rol: Hesap, ad: string, roller: readonly Hesap[], yol: string, govde: unknown, ileti: RegExp): Promise<void> => {
      const tamam = await b.adim(rol, ad, async () => {
        const c = await Promise.all(roller.map((r) => b.rol(r).istek('POST', `${API}${yol}`, govde)));
        const ret = c.filter((x) => x.durum !== 200);
        const dogru = ret.length === c.length - 1 && ret.every((x) => x.durum < 500 && ileti.test(JSON.stringify(x.govde)));
        return { yontem: 'POST', yol: `${API}${yol}`, beklenen: `bir 200, ötekiler ret: ${ileti.source}`, gelen: `${c.map((x) => String(x.durum)).join(', ')} ${JSON.stringify(ret[0]?.govde ?? null).slice(0, 200)}`, ...(dogru ? {} : { sonuc: 'dustu' as const }) };
      });
      if (!tamam) throw new Yarim(ad, true);
    },
    denk: async (rol: Hesap, ad: string, beklenen: Readonly<Record<string, Deger>>, gelen: unknown): Promise<void> => {
      const tamam = await b.adim(rol, ad, () => {
        const fark = farklar(beklenen, gelen);
        return Promise.resolve({ beklenen: JSON.stringify(beklenen), gelen: fark ?? 'aynı', ...(fark === null ? {} : { sonuc: 'dustu' as const }) });
      });
      if (!tamam) throw new Yarim(ad, true);
    },
  };
};
export type Kol = ReturnType<typeof kolKur>;

export async function kisiNo(k: Kol, rol: Hesap): Promise<number> {
  return sayi(kayit(await k.oku(rol, '/oturum'))['kullanici'], 'id');
}

// Yan yana işler: biri düşünce ötekiler sürer; son adım yalnız hepsi bitince yazılır.
export async function kollariKos(b: SenaryoBaglami, rol: Hesap, sonAdim: string, kollar: readonly (readonly [string, (k: Kol) => Promise<void>])[]): Promise<void> {
  const biten = await Promise.all(kollar.map(async ([ad, is]) => {
    try {
      await is(kolKur(kolBaglami(b, ad)));
      return true;
    } catch (h) {
      if (!(h instanceof Yarim)) throw h;
      if (!h.yazildi) await b.adim(rol, `${ad}: iş yarım kaldı`, () => Promise.resolve({ sonuc: 'dustu' as const, ileti: h.message }));
      return false;
    }
  }));
  if (biten.every(Boolean)) await b.adim(rol, sonAdim, () => Promise.resolve({ beklenen: String(kollar.length), gelen: String(biten.length) }));
}
