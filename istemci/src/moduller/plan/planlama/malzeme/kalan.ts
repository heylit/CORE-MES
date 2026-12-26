import type { MalzemeKalaniCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { Siparis } from '../tipler.ts';
import type { Bitenler, PlanIslemi } from './kurallar.ts';

// 5195: işin malzeme ihtiyacı sunucunun verdiği kalandır (brüt ihtiyaç eksi işe verilen). Eksik, talep ve gün gün ihtiyaç aynı sayıdan çıkar.
export type KalanMalzeme = NonNullable<MalzemeKalaniCevabi['emirler']>;

export const VERILEN_OKUNAMADI = 'İşe verilen malzeme okunamadı; miktar fazla olabilir.';

const ESIK = 1e-9;

// Çok katmanlı emrin alt düğümü planda ayrı iştir: "0.1" -> "42-Y1" (motor/girdi.js dugumSipId).
const isKimligi = (emir: string, dugum: string | null): string => emir + (dugum ?? '0').split('.').slice(1).map((n) => `-Y${n}`).join('');

export interface KalanIsler {
  siparisler: Siparis[];
  // Malzeme satırları kalandan yazılan işler.
  isler: ReadonlySet<string>;
  // Kayıtlı planda hiç işlemi olmayan iş sayısı; malzemesi hesaba girmez.
  plansiz: number;
}

// Planda işlemi olmayan işin günü yoktur, malzemesi sayılmaz. Emri sunucuda olmayan iş (sayfada eklenen acil iş) kendi satırlarıyla kalır.
export function kalanIsler(siparisler: readonly Siparis[], kalan: KalanMalzeme, g: { islemler: readonly PlanIslemi[]; biten: Bitenler; simdi: number }): KalanIsler {
  const satirlar = new Map<string, KalanMalzeme[string]>();
  for (const [emir, l] of Object.entries(kalan)) {
    satirlar.set(emir, []);
    for (const x of l) {
      const id = isKimligi(emir, x.dugum);
      satirlar.set(id, [...(satirlar.get(id) ?? []), x]);
    }
  }
  const islemler = new Map<string, PlanIslemi[]>();
  for (const o of g.islemler) islemler.set(o.job, [...(islemler.get(o.job) ?? []), o]);
  const isler = new Set<string>();
  const sonuc: Siparis[] = [];
  let plansiz = 0;
  for (const s of siparisler) {
    const plandaki = islemler.get(s.id);
    if (plandaki === undefined) { plansiz += 1; continue; }
    // Alt düğümün hepsi verilmişse listede satırı yoktur; emri listedeyse ihtiyacı sıfırdır.
    const l = satirlar.get(s.id) ?? (satirlar.has(s.id.replace(/-Y.*$/, '')) ? [] : undefined);
    if (l === undefined) { sonuc.push(s); continue; }
    isler.add(s.id);
    const acik = plandaki.filter((o) => !o.done);
    const enErken = (l: readonly PlanIslemi[]): number => Math.max(g.simdi, Math.min(...l.map((o) => o.S)));
    const isGunu = acik.length === 0 ? g.simdi : enErken(acik);
    // Satır tüketildiği adımın başlangıcında gerekir. Biten ya da başlamış adımın verilmemiş malzemesi bugün gerekir.
    const adimGunu = (adim: string): number => {
      const id = `${s.id}.${adim}`;
      if (g.biten.adim.has(id)) return g.simdi;
      const kendi = acik.filter((o) => o.id === id || o.id?.startsWith(`${id}~`) === true);
      return kendi.length === 0 ? isGunu : enErken(kendi);
    };
    // Emrin op numarası rotanınkiyle aynı olmayabilir: malzemenin adımları iki tarafta sırayla eşlenir. Sayı tutmuyorsa (eski rotadan açılmış
    // emir) gün işin planda kalan ilk işlemidir; miktar yine kalandır.
    const gun = (x: KalanMalzeme[string][number]): number => {
      const emirde = l.filter((y) => y.kod === x.kod).sort((a, b) => a.opNo - b.opNo);
      const rotada = [...new Set((s.malzeme ?? []).filter((m) => m.kod === x.kod).map((m) => m.adim))];
      const adim = emirde.length === rotada.length ? rotada[emirde.indexOf(x)] : undefined;
      return adim === undefined ? isGunu : adimGunu(adim);
    };
    sonuc.push({ ...s, malzeme: l.filter((x) => x.kalan > ESIK).map((x) => ({ kod: x.kod, miktar: x.kalan / s.adet, gun: gun(x) })) });
  }
  return { siparisler: sonuc, isler, plansiz };
}
