import type { Konum, Taslak, TaslakBolum } from './duzenleyici-durumu.ts';
import { bolumunu } from './duzenleyici-durumu.ts';
import { bolumeCevir, fabrikayaCevir } from './fabrika.ts';

// 4604 D5: is merkezi, istasyon, giris ve cikis alani karelerden secilir. Surukleme iki noktasinin dustugu kareleri
// kapsayan dikdortgen olur; ilk noktanin bolumu esastir, ikinci nokta o bolumun karelerine sinirlanir.

export type UretimAlaniTuru = 'ismerkezi' | 'istasyon' | 'giris' | 'cikis';
export const URETIM_ALANI_ADI: Record<UretimAlaniTuru, string> = {
  ismerkezi: 'İş merkezi alanı',
  istasyon: 'İstasyon alanı',
  giris: 'Giriş alanı',
  cikis: 'Çıkış alanı',
};

export interface KareAraligi {
  bolum: TaslakBolum | null;
  // Fabrika metresinde iki kose (bolum donuk degilse eksene paralel).
  a: Konum;
  b: Konum;
  // Alanin ortasi fabrika metresinde; olcu bolumun kendi ekseninde (alan bolume gore donussuzdur).
  merkez: Konum;
  genislik: number;
  derinlik: number;
  ad: string;
  sutun: number;
  satir: number;
}

interface Izgara { x: number; z: number; donus: number; genislik: number; derinlik: number; hucreBoyu: number; sutunlar: readonly string[]; satirlar: readonly string[] }

const sinirla = (n: number, enAz: number, enCok: number): number => Math.min(enCok, Math.max(enAz, n));

export function kareAraligi(t: Taslak, a: Konum, b: Konum, tekSalon?: { sutunlar: readonly string[]; satirlar: readonly string[] }): KareAraligi | null {
  const bolum = t.bolumler ? bolumunu(t, a) : null;
  const iz: Izgara | null = bolum
    ? bolum
    : !t.bolumler && tekSalon
      ? { x: 0, z: 0, donus: 0, genislik: t.salon.genislik, derinlik: t.salon.derinlik, hucreBoyu: t.salon.hucreBoyu, ...tekSalon }
      : null;
  if (!iz) return null;
  const H = iz.hucreBoyu;
  const ns = Math.max(1, Math.ceil(iz.genislik / H - 1e-6));
  const nr = Math.max(1, Math.ceil(iz.derinlik / H - 1e-6));
  const yerel = (p: Konum) => (bolum ? bolumeCevir(iz, p) : p);
  const pa = yerel(a);
  const pb = yerel(b);
  const s0 = sinirla(Math.floor(Math.min(pa.x, pb.x) / H), 0, ns - 1);
  const s1 = sinirla(Math.floor(Math.max(pa.x, pb.x) / H), 0, ns - 1);
  const r0 = sinirla(Math.floor(Math.min(pa.z, pb.z) / H), 0, nr - 1);
  const r1 = sinirla(Math.floor(Math.max(pa.z, pb.z) / H), 0, nr - 1);
  const kose = (s: number, r: number): Konum => {
    const p = { x: Math.min(iz.genislik, s * H), z: Math.min(iz.derinlik, r * H) };
    return bolum ? fabrikayaCevir(iz, p) : p;
  };
  const ad = (s: number, r: number) => `${iz.sutunlar[s] ?? String(s + 1)}${iz.satirlar[r] ?? String(r + 1)}`;
  const tek = s0 === s1 && r0 === r1;
  const x0 = s0 * H, x1 = Math.min(iz.genislik, (s1 + 1) * H);
  const z0 = r0 * H, z1 = Math.min(iz.derinlik, (r1 + 1) * H);
  const orta = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  return {
    bolum,
    a: kose(s0, r0),
    b: kose(s1 + 1, r1 + 1),
    merkez: bolum ? fabrikayaCevir(iz, orta) : orta,
    genislik: x1 - x0,
    derinlik: z1 - z0,
    ad: tek ? ad(s0, r0) : `${ad(s0, r0)}-${ad(s1, r1)}`,
    sutun: s1 - s0 + 1,
    satir: r1 - r0 + 1,
  };
}

// Kayitli alanin kareleri (panelde "C3-D4"); kare cizgisine oturmayan eski yer en yakin karelerle gosterilir.
export function alaninKareleri(t: Taslak, o: { x: number; z: number; genislik: number; derinlik: number }, tekSalon?: { sutunlar: readonly string[]; satirlar: readonly string[] }): string | null {
  const e = 0.01;
  const bolum = t.bolumler ? bolumunu(t, o) : null;
  const c = bolum ? bolumeCevir(bolum, o) : o;
  const f = (p: Konum) => (bolum ? fabrikayaCevir(bolum, p) : p);
  const a = f({ x: c.x - o.genislik / 2 + e, z: c.z - o.derinlik / 2 + e });
  const b = f({ x: c.x + o.genislik / 2 - e, z: c.z + o.derinlik / 2 - e });
  return kareAraligi(t, a, b, tekSalon)?.ad ?? null;
}

const icinde = (ic: { x: number; z: number; genislik: number; derinlik: number }, dis: { x: number; z: number; genislik: number; derinlik: number }): boolean =>
  ic.x - ic.genislik / 2 >= dis.x - dis.genislik / 2 - 1e-3 && ic.x + ic.genislik / 2 <= dis.x + dis.genislik / 2 + 1e-3
  && ic.z - ic.derinlik / 2 >= dis.z - dis.derinlik / 2 - 1e-3 && ic.z + ic.derinlik / 2 <= dis.z + dis.derinlik / 2 + 1e-3;

export { icinde as alanIcinde };
