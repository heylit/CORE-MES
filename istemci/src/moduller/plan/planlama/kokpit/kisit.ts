import { kesintiAdi } from '../motor/cizelge/kurallar.ts';
import { ikincilKaynaklari, ikincilSecimi, kaynakIstekleri, type Derleme, type IkincilKaynak } from '../motor/kurallar.ts';
import { adimKimligi, fasonMu, ilkBosluk, tasimaSaati, type KokpitEmri, type KokpitIsi, type KokpitModeli } from './kurallar.ts';

// 4236 K3: sürüklenen işin her tezgâh satırı için kısıt nedeni. Aday olmayan tezgâh "bu adımı yapmaz"dır (rotada aday değil). Aday tezgâhta
// ilk boş yer (önceki adım bittikten sonra, ilkBosluk ile) ve uyarı: o aralıkta sert ikincil kaynak (aparat, özel takım) başka işlerde dolu
// ya da tezgâhı çalıştıran kişi tanımlı değil. Uyarı taşımayı durdurmaz: sunucu önizlemesi aparat ve kişiyi saymaz, plan yeniden çözülünce
// motor işi kaydırabilir. Kişi kapasitesi (gün, vardiya, devamsızlık) motorundur; burada yalnız hiç kimse yoksa uyarılır.
export type KisitTuru = 'degil' | 'uygun' | 'uyari';
export type KisitUyarisi =
  // tezgah ve job: kaynağı o saatte tutan ilk iş; kesinti: kaynak o saatte bakımda (iş yoksa).
  | { tur: 'kaynak'; kaynak: string; takim: boolean; tezgah: string | null; job: string | null; kesinti: string | null }
  | { tur: 'operator' };
export interface TezgahKisiti { tur: KisitTuru; ilkBos: number | null; enErken: boolean; uyari: KisitUyarisi | null }

const E = 1e-9;

interface Kullanim { a: number; b: number; n: number; m: string; job: string }

// Sert kaynağın verilen aralıktaki en yüksek doluluğu bu iş eklenince adedi (kesinti düşülmüş) aşıyor mu; aşıyorsa o andaki ilk iş ve kesinti.
function kaynakTasar(k: IkincilKaynak, ister: number, a: number, b: number, l: readonly Kullanim[]): { is: Kullanim | null; kesinti: string | null } | null {
  const ic = l.filter((u) => u.a < b - E && u.b > a + E);
  const anlar = [a, ...ic.map((u) => u.a), ...k.kesintiler.map((x) => x.bas)].filter((t) => t >= a - E && t < b - E);
  for (const t of anlar) {
    const dolu = ic.filter((u) => u.a <= t + E && u.b > t + E).reduce((s, u) => s + u.n, 0);
    const ks = k.kesintiler.filter((x) => x.bas <= t + E && x.bit > t + E), kesik = ks.reduce((s, x) => s + x.adet, 0);
    if (dolu + ister > Math.max(0, k.adet - kesik) + E) return { is: ic.find((u) => u.a <= t + E && u.b > t + E) ?? null, kesinti: ks[0] ? kesintiAdi(ks[0].neden) : null };
  }
  return null;
}

export function tezgahKisitlari(m: KokpitModeli, cx: Derleme | null, e: KokpitEmri | undefined, x: KokpitIsi, tezgahlar: readonly string[]): Map<string, TezgahKisiti> {
  const y = new Map<string, TezgahKisiti>();
  const adimId = adimKimligi(x);
  const k = e ? e.adimlar.findIndex((a) => a.id === adimId) : -1;
  const adaylar = new Set(k >= 0 ? e!.adimlar[k]!.adaylar : []);
  const onceki = k < 0 ? m.simdi : e!.adimlar.slice(0, k).reduce((t, a) => Math.max(t, m.isler[a.id]?.C ?? t), m.simdi);
  const sure = x.C - x.S;
  const D = cx?.g.D;
  const K = D ? ikincilKaynaklari(D).filter((z) => !z.izle) : [];
  const istekler = D ? kaynakIstekleri(D, adimId) : [];
  const grup = (t: string): string | undefined => cx?.M[t]?.grup;
  // Kaynak kullanımları (bu işin kendisi ve payları dışında), yalnız kaynak isteyen iş varsa kurulur.
  const kullanim = new Map<string, Kullanim[]>();
  if (D && istekler.length > 0 && K.length > 0) {
    for (const z of Object.values(m.isler)) {
      if (z.fason || z.bitti === true || adimKimligi(z) === adimId || !(z.C > z.S)) continue;
      for (const [kay, n] of ikincilSecimi(K, kaynakIstekleri(D, adimKimligi(z)), grup(z.m))) {
        const l = kullanim.get(kay.id) ?? [];
        l.push({ a: z.S, b: z.C, n, m: z.m, job: z.job });
        kullanim.set(kay.id, l);
      }
    }
  }
  const personel = D?.personel ?? [];
  const calistiran = (t: string): boolean => {
    const g = grup(t);
    return personel.some((p) => {
      const mk = Array.isArray(p['makineler']) ? (p['makineler'] as unknown[]).map(String) : [];
      return mk.includes(t) || (g !== undefined && (p.gruplar ?? []).includes(g));
    });
  };
  for (const t of tezgahlar) {
    if (fasonMu(t)) continue;
    if (!adaylar.has(t)) { y.set(t, { tur: 'degil', ilkBos: null, enErken: false, uyari: null }); continue; }
    const b = tasimaSaati(ilkBosluk(m, t, sure, onceki, x.id), m.simdi);
    let uyari: KisitUyarisi | null = null;
    for (const [kay, n] of D ? ikincilSecimi(K, istekler, grup(t)) : []) {
      const u = kaynakTasar(kay, n, b, b + sure, kullanim.get(kay.id) ?? []);
      if (u) { uyari = { tur: 'kaynak', kaynak: kay.kod, takim: kay.tur === 'ozel_takim', tezgah: u.is?.m ?? null, job: u.is?.job ?? null, kesinti: u.is ? null : u.kesinti }; break; }
    }
    // Tezgâh kişisiz çalışıyorsa (opOran 0) ya da çalışmada kişi tanımlı değilse uyarılmaz (motor da kişiyi saymaz).
    const kisili = Number(D?.tezgahlar.find((z) => z.id === t)?.opOran ?? 1) > 0;
    if (uyari === null && personel.length > 0 && kisili && !calistiran(t)) uyari = { tur: 'operator' };
    y.set(t, { tur: uyari ? 'uyari' : 'uygun', ilkBos: b, enErken: false, uyari });
  }
  let en: TezgahKisiti | null = null;
  for (const v of y.values()) if (v.ilkBos !== null && (en === null || v.ilkBos < en.ilkBos! - E)) en = v;
  if (en && [...y.values()].filter((v) => v.ilkBos !== null).length > 1) en.enErken = true;
  return y;
}

// Taşınacak yerler: uyarısız yerler önce, kendi aralarında sıra korunur (sort kararlıdır).
export function uyarisizlarOnce<T extends { tezgah: string }>(l: readonly T[], uyari: ReadonlyMap<string, unknown>): T[] {
  return [...l].sort((a, b) => Number(uyari.has(a.tezgah)) - Number(uyari.has(b.tezgah)));
}

export interface KisitYazisi { kisa: string; dar: string; uzun: string; uyariCumlesi: string | null }
// kisa: satırdaki etiket (tezgâh başı en az 280px); dar: daha dar başta (yalnız saat, uyarı en çok 6 harflik tek sözcük; gün uzun yazıda); uzun: ipucu ve alt satır;
// uyariCumlesi: yalnız uyarı cümlesi (taşınacak yerler listesi, yerin saati orada yazılı).
export function kisitYazisi(k: TezgahKisiti, zaman: (t: number) => string, tz: (id: string) => string, emirNo: (job: string) => string): KisitYazisi {
  if (k.tur === 'degil') return { kisa: 'bu adımı yapmaz', dar: 'bu adımı yapmaz', uzun: 'Bu adımı yapmaz: rotada bu tezgâh aday değil.', uyariCumlesi: null };
  const saat = zaman(k.ilkBos!).slice(6);
  const kaynakAdi = k.uyari?.tur === 'kaynak' ? (k.uyari.takim ? 'özel takım' : 'aparat') : '';
  const ek = k.uyari === null ? (k.enErken ? 'en erken' : '') : k.uyari.tur === 'kaynak' ? `${kaynakAdi} ${k.uyari.tezgah === null ? 'kullanılamaz' : 'başka işte'}` : 'operatör yok';
  const darEk = k.uyari === null ? (k.enErken ? 'en erken' : '') : k.uyari.tur === 'kaynak' ? (k.uyari.takim ? 'takım' : 'aparat') : 'kişi';
  const neden = k.uyari === null ? ''
    : k.uyari.tur === 'kaynak' ? ` ${kaynakAdi.charAt(0).toLocaleUpperCase('tr')}${kaynakAdi.slice(1)} ${k.uyari.kaynak} o saatte ${k.uyari.tezgah !== null && k.uyari.job !== null ? `başka işte (${tz(k.uyari.tezgah)}, ${emirNo(k.uyari.job)})` : `kullanılamaz (${k.uyari.kesinti ?? 'kesinti'})`}; plan yeniden çözülünce iş kayabilir.`
      : ' Bu tezgâhı çalıştıran kişi tanımlı değil (Kişiler); plan yeniden çözülünce iş kayabilir.';
  return {
    kisa: `ilk boş ${saat}${ek ? ` · ${ek}` : ''}`,
    dar: `${saat.slice(-5)}${darEk ? ` · ${darEk}` : ''}`,
    uzun: `İlk boş yer ${saat}${k.enErken ? ' (en erken)' : ''}.${neden}`,
    uyariCumlesi: neden ? neden.trim() : null,
  };
}
