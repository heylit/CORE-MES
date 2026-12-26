import { siparisMaliyeti, type MaliyetBaglami, type SiparisMaliyeti } from '../maliyet/kurallar.ts';
import type { Siparis } from '../tipler.ts';
import type { EmirKaydi, SatisKaydi } from './kurallar.ts';

// Satış siparişinin maliyeti ve kârı: açık iş emirlerinin plandan çıkan maliyeti toplanır. Biten emir ve iş emri olmayan kalem içinde
// değildir. Eksik bilgi varken kısmi toplam yazılmaz: eksik kalem sıfır sayılsa iş olduğundan kârlı görünürdü.
export interface Kalemler { mal: number; talas: number; isl: number; ayar: number; gg: number; mes: number; fas: number }
export interface MaliyetKaydi {
  // Plana alınmamış ya da planda yeri olmayan emir var: maliyeti bilinmez.
  planDisi: boolean;
  // Hesaba giren (açık) iş emri sayısı.
  emir: number;
  // Maliyeti bilinmeyen kalemlerin adı; doluysa maliyet null'dır.
  eksik: string[];
  maliyet: number | null; kalem: Kalemler | null;
  tutar: number | null; gec: number | null; fin: number; bek: number;
  // Satış − maliyet − gecikme bedeli − ödeme vadesinin finansmanı − bekleme.
  kar: number | null;
  // Genel gider oranı gizli ay: maliyet genel gidersizdir, kâr yazılmaz.
  gizli: boolean;
  // Genel gider oranı girilmemiş: maliyet ve kâr genel gider hariçtir, öyle yazılır.
  ggYok: boolean;
}

// Bütün adımları biten parçanın planda işi yoktur ama maliyeti siparişindir; biten adımları plandaki işle aynı formülle sayılır.
function parcaMaliyeti(b: MaliyetBaglami, s: Siparis): SiparisMaliyeti | null {
  const x = siparisMaliyeti(b, s);
  if (x !== null) return x;
  const biten = b.biten.filter((r) => r.job === s.id);
  return biten.length === 0 ? null : siparisMaliyeti({ ...b, ops: biten, biten: [] }, s);
}

// ana: müşteriye satılan emirler; besleyen: onların parçası olan ayrı emirler (maliyeti girer; satış tutarı ve termini yoktur).
export function maliyetTopla(b: MaliyetBaglami, ana: readonly EmirKaydi[], besleyen: readonly EmirKaydi[]): MaliyetKaydi {
  const siparis = new Map(b.c.D.siparisler.map((s) => [s.id, s]));
  const acik = (l: readonly EmirKaydi[]): EmirKaydi[] => l.filter((e) => e.hal !== 'bitti');
  const anaAcik = acik(ana); const hepsi = [...anaAcik, ...acik(besleyen)];
  const planDisi = hepsi.some((e) => e.hal === 'disi' || e.hal === 'yersiz');
  const k: Kalemler = { mal: 0, talas: 0, isl: 0, ayar: 0, gg: 0, mes: 0, fas: 0 };
  const eksik = new Set<string>(); let top = 0, fin = 0, bek = 0, gec: number | null = 0, tutar: number | null = 0, gizli = false, ggYok = false;
  for (const e of hepsi) {
    const satilan = anaAcik.includes(e);
    if (satilan) {
      const g = siparis.get(e.id)?.gelir ?? null;
      tutar = g === null || tutar === null ? null : tutar + g;
    }
    for (const id of planDisi ? [] : e.isler) {
      const s = siparis.get(id); const x = s === undefined ? null : parcaMaliyeti(b, s);
      if (x === null) { eksik.add('biten parçanın maliyeti'); continue; }
      x.eksik.forEach((y) => eksik.add(y)); ggYok ||= x.gg === null;
      k.mal += x.mal ?? 0; k.talas += x.talas; k.isl += x.isl; k.ayar += x.ayar; k.gg += x.gg ?? 0; k.mes += x.mes ?? 0; k.fas += x.fas;
      top += x.top; bek += x.bek?.tl ?? 0; gizli ||= x.ggGizli;
      if (!satilan || id !== e.id) continue;
      fin += x.fin ?? 0;
      // Gecikme bedeli satış tutarından çıkar; fiyatı bilinmeyen geç emirde taban değer gerçek bedel gibi okunurdu.
      gec = gec === null || (x.gec > 0 && x.tutar === null) ? null : gec + x.gec;
    }
  }
  if (anaAcik.length === 0) tutar = null;
  const bilinmez = planDisi || hepsi.length === 0 || eksik.size > 0; const maliyet = bilinmez ? null : top;
  if (planDisi || hepsi.length === 0) gec = null;
  return {
    planDisi, emir: hepsi.length, eksik: [...eksik], maliyet, kalem: bilinmez ? null : k, tutar, gec, fin, bek, gizli, ggYok,
    kar: gizli || maliyet === null || tutar === null || gec === null ? null : tutar - maliyet - gec - fin - bek,
  };
}
const SAAT_EKI = ' saat maliyeti';
// Bilinmeyen kalemler tek cümlede; tezgâhlar kimliğiyle değil ekrandaki adıyla, tek başlık altında.
export function eksikYazisi(eksik: readonly string[], yer: (m: string) => string): string | null {
  const tezgah = eksik.filter((x) => x.endsWith(SAAT_EKI)).map((x) => yer(x.slice(0, -SAAT_EKI.length)));
  const l = [...eksik.filter((x) => !x.endsWith(SAAT_EKI)), ...(tezgah.length === 0 ? [] : [`saat maliyeti (${tezgah.join(', ')})`])];
  return l.length === 0 ? null : `Girilmemiş: ${l.join('; ')}.`;
}
export const satisMaliyeti = (b: MaliyetBaglami, x: SatisKaydi): MaliyetKaydi => maliyetTopla(b, x.emirler, x.besleyen);

// Siparişsiz ya da yalnız besleyeni kalan kayıtta satış fiyatı beklenmez: "Fiyat eksik" değil "—" yazar.
export interface Yazi { yazi: string; not: string | null; eksik: boolean }
const TAM = (yazi: string, not: string | null = null): Yazi => ({ yazi, not, eksik: false });
export const GIDERSIZ = 'genel gider hariç';
const EKSIK = (yazi: string): Yazi => ({ yazi, not: null, eksik: true });
export function satisYazilari(x: SatisKaydi, m: MaliyetKaydi, fiyatGorur: boolean, tl: (n: number) => string): Record<'maliyet' | 'gec' | 'tutar' | 'kar', Yazi> {
  const maliyet = m.emir === 0 ? EKSIK('Açık iş yok') : m.planDisi ? EKSIK('Plan dışı iş var')
    : m.maliyet === null ? EKSIK('Maliyet eksik') : TAM(tl(m.maliyet), m.gizli || m.ggYok ? GIDERSIZ : null);
  const tutar = m.tutar !== null ? TAM(tl(m.tutar)) : x.siparissiz || x.emirler.length === 0 || m.emir === 0 ? EKSIK('—') : fiyatGorur ? EKSIK('Fiyat eksik') : EKSIK('Fiyat görme yetkiniz yok');
  return { maliyet, tutar, gec: m.gec === null ? EKSIK('—') : m.gec === 0 ? TAM('yok') : TAM(tl(m.gec)), kar: m.kar !== null ? TAM(tl(m.kar), m.ggYok ? GIDERSIZ : null) : m.gizli && m.maliyet !== null ? EKSIK('gizli') : EKSIK('—') };
}
