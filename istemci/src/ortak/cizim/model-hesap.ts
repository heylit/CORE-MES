import { AKStep, type OcctSonucu, type StepModeli, type StepResmi } from './cekirdek.ts';

// 4214 (KOK-NEDEN Dilim 3): ağdan görünüm verisi ve teknik resim. Büyük modelde saniyeler sürer; tarayıcıda çalışan (model.calisan.ts)
// içinde koşar, çalışan yoksa (test ortamı, eski tarayıcı) aynı fonksiyon ana iş parçacığında koşar. Çıktı iki yolda da aynıdır.

export interface Gorunum3B { meshes: { p: Float32Array; n: Float32Array | null; i: Uint32Array }[]; ep: Float32Array; bbox: { mn: number[]; mx: number[] }; diag: number }
export interface ResimSecenegi { name: string; hidden: boolean; fa?: number; dims: boolean }
export interface HesapIstegi { r: OcctSonucu; isStl: boolean; resim: ResimSecenegi | null }
export interface HesapSonucu { fa: number; V: Gorunum3B; D: StepResmi | null }

// 3B görünüm için sıkı veri: tipli diziler (önbelleğe ve pakete doğrudan yazılır).
function sikistir(r: OcctSonucu, M: StepModeli): Gorunum3B {
  const meshes = r.meshes.map((m) => ({
    p: Float32Array.from(m.attributes.position.array), n: m.attributes.normal ? Float32Array.from(m.attributes.normal.array) : null, i: Uint32Array.from(m.index.array),
  }));
  const ep = new Float32Array(M.feature.length * 6);
  M.feature.forEach((e, i) => { for (let k = 0; k < 3; k++) { ep[6 * i + k] = M.pos[3 * e.a + k]!; ep[6 * i + 3 + k] = M.pos[3 * e.b + k]!; } });
  return { meshes, ep, bbox: { mn: Array.from(M.bbox.mn), mx: Array.from(M.bbox.mx) }, diag: M.diag };
}

// ara: model kuruldu, resim başlıyor (ilerleme adımı).
export function modelHesapla(g: HesapIstegi, ara: () => void = () => undefined): HesapSonucu {
  const M = AKStep.buildModel(g.r, { regionGrow: g.isStl });
  ara();
  let D: StepResmi | null = null, fa: number;
  if (g.resim) { D = AKStep.makeDrawing(M, g.resim); fa = 'XYZ'.indexOf(D.info.frontAxis); } else fa = AKStep.frontAxis(M);
  return { fa, V: sikistir(g.r, M), D };
}

// Sonucun büyük tipli dizileri kopyalanmadan aktarılır.
export function aktarilacaklar(s: HesapSonucu): ArrayBuffer[] {
  const l = [s.V.ep.buffer, ...s.V.meshes.flatMap((m) => [m.p.buffer, m.i.buffer, ...(m.n ? [m.n.buffer] : [])])];
  return [...new Set(l)].filter((b): b is ArrayBuffer => b instanceof ArrayBuffer);
}
