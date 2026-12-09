import { AKStep, type OcctSonucu, type StepResmi } from './cekirdek.ts';
import { bekle, occt } from './kitaplik.ts';
import { AG_SAPMASI, ayarImzasi, MODEL_ANAHTARLARI, type OkumaAyari } from './kurallar.ts';
import type { CizimOnbellegi } from './ortam.tsx';
import { modelHesapla, type Gorunum3B, type HesapIstegi, type HesapSonucu } from './model-hesap.ts';
import type { CalisanIletisi } from './model.calisan.ts';

// 3B model işleme (model-3b.ts): STEP, IGES, STL; görünüm verisi ve teknik resim. Önbellek kaydı eski ekranınkiyle aynı biçimdedir
// (aynı anahtar, aynı alanlar): iki ekran birbirinin hesabını kullanır.

export type { Gorunum3B } from './model-hesap.ts';
export interface ModelKaydi { kind: 'STEP' | 'IGES' | 'STL'; fa: number; V: Gorunum3B; D?: StepResmi }

export const MODEL_BELLEGI = new Map<string, ModelKaydi>();
const OZETLER = new WeakMap<Uint8Array, string>();

// Dosya içerik özeti (önbellek anahtarı): SHA-256, yoksa (düz http) FNV-1a.
export async function dosyaOzeti(u8: Uint8Array): Promise<string> {
  const var0 = OZETLER.get(u8); if (var0) return var0;
  let h: string;
  try {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', u8 as Uint8Array<ArrayBuffer>));
    h = Array.from(d.subarray(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    let a = 0x811c9dc5, c = 0x9dc5811c;
    for (let i = 0; i < u8.length; i++) { a = Math.imul(a ^ u8[i]!, 0x01000193); c = Math.imul(c ^ u8[u8.length - 1 - i]!, 0x01000193); }
    h = (a >>> 0).toString(16) + (c >>> 0).toString(16);
  }
  h += '-' + u8.length; OZETLER.set(u8, h); return h;
}

// 4214 (KOK-NEDEN Dilim 3): model ve resim hesabı çalışanda koşar; ekran kilitlenmez, ilerleme akar. Çalışan yoksa ya da açılamazsa
// (test ortamı, eski tarayıcı) aynı hesap ana iş parçacığında koşar. Çalışan bir kez hata verirse oturum boyunca ana iş parçacığı kullanılır.
let calisan: Worker | null = null;
let calisanYok = false;
let siradaki = 0;
const bekleyenler = new Map<number, { ara: () => void; bitti: (s: HesapSonucu | null, hata?: string) => void }>();

function calisaniAc(): Worker | null {
  if (calisanYok || typeof Worker === 'undefined') return null;
  if (calisan) return calisan;
  try {
    calisan = new Worker(new URL('./model.calisan.ts', import.meta.url), { type: 'module' });
  } catch {
    calisanYok = true;
    return null;
  }
  calisan.onmessage = (e: MessageEvent<CalisanIletisi>) => {
    const b = bekleyenler.get(e.data.id); if (!b) return;
    if (e.data.tur === 'ara') { b.ara(); return; }
    bekleyenler.delete(e.data.id);
    if (e.data.tur === 'sonuc') b.bitti(e.data.sonuc); else b.bitti(null, e.data.ileti);
  };
  // Çalışan yüklenemedi ya da çöktü: bekleyenler ana iş parçacığında yeniden hesaplanır (bitti(null) yolu).
  calisan.onerror = () => {
    calisanYok = true; calisan?.terminate(); calisan = null;
    const eski = [...bekleyenler.values()]; bekleyenler.clear();
    for (const b of eski) b.bitti(null);
  };
  return calisan;
}

export async function hesapla(g: HesapIstegi, ara: () => void): Promise<HesapSonucu> {
  const c = calisaniAc();
  if (c) {
    const id = ++siradaki;
    const s = await new Promise<{ s: HesapSonucu | null; hata?: string }>((coz) => {
      bekleyenler.set(id, { ara, bitti: (s, hata) => coz(hata === undefined ? { s } : { s, hata }) });
      c.postMessage({ id, g });
    });
    if (s.s) return s.s;
    // Hesabın kendi hatası (bozuk model) ana iş parçacığında da aynı hatayı verir: yeniden denenmez.
    if (s.hata !== undefined) throw new Error(s.hata);
  }
  return modelHesapla(g, ara);
}

const tamam = (r: ModelKaydi | null | undefined, gerek: 'draw' | '3d'): r is ModelKaydi => !!r && !!r.V && (gerek === '3d' || !!r.D);

export interface ModelSecenegi {
  need?: 'draw' | '3d'; derived?: Record<string, unknown> | null; cfg: OkumaAyari; fresh?: boolean;
  // Büyük ekran modeli hesaplatmaz (geometri çekirdeği ağırdır): yalnız hazır veri varsa gösterir.
  yalnizHazir?: boolean;
}
// Sıra: bellek, paketle gelen hazır veri, cihaz önbelleği, hesap. need '3d' iken resim çizilmez (yaklaşık yarı süre).
export async function modelIsle(depo: { Cache: CizimOnbellegi }, bytes: Uint8Array, name: string, adim: (i: number) => void,
  opt: ModelSecenegi & { yalnizHazir: true }): Promise<ModelKaydi | null>;
export async function modelIsle(depo: { Cache: CizimOnbellegi }, bytes: Uint8Array, name: string, adim: (i: number) => void, opt: ModelSecenegi): Promise<ModelKaydi>;
export async function modelIsle(depo: { Cache: CizimOnbellegi }, bytes: Uint8Array, name: string, adim: (i: number) => void, opt: ModelSecenegi): Promise<ModelKaydi | null> {
  const need = opt.need || 'draw', mc = opt.cfg, sig = ayarImzasi(mc, MODEL_ANAHTARLARI), h = await dosyaOzeti(bytes), key = 'model:' + h + sig;
  let rec: ModelKaydi | null | undefined = opt.fresh ? null : MODEL_BELLEGI.get(key);
  if (!tamam(rec, need) && !opt.fresh && opt.derived) { const d = opt.derived[h + sig] as ModelKaydi | undefined; if (tamam(d, need)) rec = d; }
  if (!tamam(rec, need) && !opt.fresh) { const c = await depo.Cache.get(key) as ModelKaydi | undefined; if (tamam(c, need)) rec = c; }
  if (tamam(rec, need)) { MODEL_BELLEGI.set(key, rec); return rec; }
  if (opt.yalnizHazir) return null;
  const low = name.toLowerCase(), isStl = /\.stl$/.test(low), isIges = /\.(igs|iges)$/.test(low);
  adim(0); await bekle(60);
  let r: OcctSonucu;
  if (isStl) r = AKStep.parseSTL(bytes);
  else {
    const o = await occt(); adim(1); await bekle();
    r = isIges ? await o.ReadIgesFile(bytes, null) : await o.ReadStepFile(bytes, {
      linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: AG_SAPMASI[mc.mesh] || 0.0012,
      angularDeflection: mc.mesh === 'fine' ? 0.15 : mc.mesh === 'coarse' ? 0.4 : 0.25,
    });
  }
  if (!r || !r.success || !r.meshes.length) throw new Error('Dosyada okunabilir katı model bulunamadı.');
  adim(2); await bekle();
  const resim = need === 'draw' ? { name, hidden: mc.hidden !== false, ...(mc.fa === 'auto' ? {} : { fa: { X: 0, Y: 1, Z: 2 }[mc.fa] }), dims: mc.autoDim !== false } : null;
  const { fa, V, D } = await hesapla({ r, isStl, resim }, () => adim(3));
  adim(4); await bekle(150);
  const yeni: ModelKaydi = { ...(rec || {}), kind: isStl ? 'STL' : isIges ? 'IGES' : 'STEP', fa, V, ...(D ? { D } : {}) };
  MODEL_BELLEGI.set(key, yeni); void depo.Cache.put(key, yeni);
  return yeni;
}
