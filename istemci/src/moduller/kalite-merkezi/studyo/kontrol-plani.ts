import type {
  KmKontrolAsamasi, KmKontrolTablosuGovdesi, KmNumuneKurali, KmNumunePlani, KmPfmeaKaynagi, KmPfmeaZinciri, KmProsesKarakteristigi, KmResim,
} from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { operasyonMetni, type RotaOperasyonu } from './gruplar.ts';
import { ozelSinifMi } from './matris.ts';
import { olceniOku, OLCENLER, ZAMANLAR } from './numune-plani.ts';

// 3848-3 kontrol planı tablosu (AIAG biçimi): satır balon (karakteristik). Kontrol eden operasyon grup atamasıdır (3693), oluşturan
// operasyon ve sınıf karakteristik matrisinden (3848-1), numune op'un numune planından (3689-2). Yeni olan yalnız aşama ve tepki planıdır.
export const ASAMALAR: readonly { deger: KmKontrolAsamasi; ad: string }[] = [
  { deger: 'prototip', ad: 'Prototip' }, { deger: 'on_seri', ad: 'Ön seri' }, { deger: 'seri', ad: 'Seri' },
];
export const asamaAdi = (a: KmKontrolAsamasi | null | undefined): string => ASAMALAR.find((x) => x.deger === a)?.ad ?? 'Aşama seçilmedi';

export interface KontrolSatiri {
  no: number; olcu: string; tur: string | null; sinif: string | null; tolerans: string;
  olusturan: string | null; kontrolEden: string[]; olcum: string | null; numune: string[]; tepki: string | null;
}

const sayiMetni = (v: string | number | null): string | null => (v === null ? null : String(v));

// Tolerans yazılı metin; yoksa alt-üst sınırdan kurulur; ikisi de yoksa boş (uydurulmaz).
export function toleransMetni(b: Pick<KmResim['balonlar'][number], 'tolerans' | 'alt' | 'ust'>): string {
  if (b.tolerans) return b.tolerans;
  const alt = sayiMetni(b.alt), ust = sayiMetni(b.ust);
  if (alt !== null && ust !== null) return `${alt} – ${ust}`;
  if (alt !== null) return `≥ ${alt}`;
  if (ust !== null) return `≤ ${ust}`;
  return '';
}

function olcumMetni(b: KmResim['balonlar'][number]): string | null {
  const yontem = b.yontem === 'cmm' ? 'CMM' : b.yontem === 'elle' ? 'Elle' : null;
  const parca = [b.alet, yontem].filter((x): x is string => Boolean(x));
  return parca.length > 0 ? parca.join(' · ') : null;
}

const kuralKapsar = (k: KmNumuneKurali, b: KmResim['balonlar'][number]): boolean =>
  k.balonlar === 'hepsi' || (k.balonlar === 'kritik' ? b.kritik : k.balonlar.includes(b.no));

export function kuralMetni(k: KmNumuneKurali): string {
  const zaman = ZAMANLAR.find((z) => z.ne === k.ne)?.ad ?? k.ne;
  const ne = k.n === undefined ? zaman : zaman.replace('N', String(k.n));
  return `${ne} · ${OLCENLER.find((o) => o.deger === olceniOku(k.kim))?.ad ?? ''}`;
}

export function kontrolPlaniKur(resim: KmResim, rota: readonly RotaOperasyonu[], planlar: readonly KmNumunePlani[]): KontrolSatiri[] {
  const opAdi = new Map(rota.map((o) => [o.operasyonId, operasyonMetni(o)]));
  const kontrol = new Map<number, RotaOperasyonu[]>();
  for (const g of resim.gruplar ?? []) {
    for (const o of g.operasyonlar) {
      const r = rota.find((x) => x.operasyonId === o.operasyonId);
      if (!r) continue;
      for (const no of g.balonlar) kontrol.set(no, [...(kontrol.get(no) ?? []), r]);
    }
  }
  return [...resim.balonlar].sort((a, b) => a.no - b.no).map((b): KontrolSatiri => {
    const kontrolEden = [...(kontrol.get(b.no) ?? [])].sort((x, y) => x.opNo - y.opNo);
    const numune = kontrolEden.flatMap((o) => (planlar.find((p) => p.opNo === o.opNo)?.kurallar ?? [])
      .filter((k) => kuralKapsar(k, b)).map((k) => `Op ${String(o.opNo)}: ${kuralMetni(k)}`));
    const olusturan = b.olusturanOperasyonId ?? null;
    return {
      no: b.no, olcu: b.nominal, tur: b.tur, sinif: b.sinif ?? (b.kritik ? 'Kritik' : null), tolerans: toleransMetni(b),
      olusturan: olusturan === null ? null : (opAdi.get(olusturan) ?? 'Rotada yok'),
      kontrolEden: kontrolEden.map(operasyonMetni), olcum: olcumMetni(b),
      numune: b.siklik ? [b.siklik, ...numune] : numune, tepki: b.tepkiPlani ?? null,
    };
  });
}

// 3970 a: PFMEA bağı. Ürün karakteristiği balon numarasıyla PFMEA zincirine eşleşir; proses karakteristiği Kalite'de yazılan satırdır ve
// zincire kararlı zincir numarasıyla bağlanır. Kontrol yöntemi zincirin önleme ve tespitinden canlı okunur (burada yazılmaz).
// Riskli zincir (AP Yüksek ya da balonu CC/SC) karşılıksızsa ya da karşılığında tepki (proseste numune de) yoksa satır "eksik"tir.
export type PlanCesidi = 'urun' | 'proses' | 'eksik';
export type PfmeaOnceligi = NonNullable<KmPfmeaZinciri['oncelik']>;
export interface PlanSatiri {
  anahtar: string; cesit: PlanCesidi;
  urun: KontrolSatiri | null; proses: KmProsesKarakteristigi | null; zincir: KmPfmeaZinciri | null;
  pfmeaYontemi: string | null; oncelik: PfmeaOnceligi | null; zincirler: number[]; pfmeadaYok: boolean; eksik: string | null;
}

const ONCELIK_SIRASI: readonly PfmeaOnceligi[] = ['yuksek', 'orta', 'dusuk'];
export const ONCELIK_ADI: Record<PfmeaOnceligi, string> = { yuksek: 'Yüksek', orta: 'Orta', dusuk: 'Düşük' };
const enYuksek = (z: readonly KmPfmeaZinciri[]): PfmeaOnceligi | null =>
  ONCELIK_SIRASI.find((o) => z.some((x) => x.oncelik === o)) ?? null;
const yontemMetni = (z: readonly KmPfmeaZinciri[]): string | null => {
  const parca = z.map((x) => [x.onleme ? `Önleme: ${x.onleme}` : null, x.tespit ? `Tespit: ${x.tespit}` : null].filter(Boolean).join(' · ')).filter((x) => x !== '');
  return parca.length > 0 ? [...new Set(parca)].join('; ') : null;
};
const bos = (v: string | null | undefined): boolean => v === null || v === undefined || v.trim() === '';

export function pfmeaPlaniKur(satirlar: readonly KontrolSatiri[], proses: readonly KmProsesKarakteristigi[], pfmea: KmPfmeaKaynagi | null): PlanSatiri[] {
  const zincirler = pfmea?.zincirler ?? [];
  const urun = satirlar.map((s, i): PlanSatiri => {
    const z = zincirler.filter((x) => x.balonNo === s.no);
    const riskli = z.length > 0 && (z.some((x) => x.oncelik === 'yuksek') || ozelSinifMi(s.sinif));
    return {
      anahtar: `b${String(s.no)}-${String(i)}`, cesit: 'urun', urun: s, proses: null, zincir: null,
      pfmeaYontemi: yontemMetni(z), oncelik: enYuksek(z), zincirler: z.map((x) => x.zincirNo), pfmeadaYok: false,
      eksik: riskli && bos(s.tepki) ? 'Tepki planı yok' : null,
    };
  });
  const pr = proses.map((p, i): PlanSatiri => {
    const z = p.zincirNo === null ? [] : zincirler.filter((x) => x.zincirNo === p.zincirNo);
    const riskli = z.some((x) => x.oncelik === 'yuksek');
    const eksikler = riskli ? [bos(p.numune) ? 'numune' : null, bos(p.tepki) ? 'tepki' : null].filter((x): x is string => x !== null) : [];
    return {
      anahtar: `p${String(i)}`, cesit: 'proses', urun: null, proses: p, zincir: null,
      pfmeaYontemi: yontemMetni(z), oncelik: enYuksek(z), zincirler: p.zincirNo === null ? [] : [p.zincirNo],
      pfmeadaYok: pfmea !== null && p.zincirNo !== null && z.length === 0,
      eksik: eksikler.length === 2 ? 'Numune ve tepki yazılmadı' : eksikler[0] === 'numune' ? 'Numune yazılmadı' : eksikler[0] === 'tepki' ? 'Tepki planı yok' : null,
    };
  });
  const balonlar = new Set(satirlar.map((s) => s.no));
  const bagliZincirler = new Set(proses.flatMap((p) => (p.zincirNo === null ? [] : [p.zincirNo])));
  const karsiliksiz = zincirler.filter((z) => z.oncelik === 'yuksek' && (z.balonNo === null ? !bagliZincirler.has(z.zincirNo) : !balonlar.has(z.balonNo)))
    .map((z): PlanSatiri => ({
      anahtar: `z${String(z.zincirNo)}`, cesit: 'eksik', urun: null, proses: null, zincir: z,
      pfmeaYontemi: yontemMetni([z]), oncelik: z.oncelik, zincirler: [z.zincirNo], pfmeadaYok: false,
      eksik: z.balonNo === null ? 'Proses satırı yok' : `Balon ${String(z.balonNo)} resimde yok`,
    }));
  return [...urun, ...pr, ...karsiliksiz];
}

// Proses satırına bağlanabilen zincirler: balonu olmayanlar (balonlu zincir ürün karakteristiğidir).
export const prosesZincirleri = (pfmea: KmPfmeaKaynagi | null): KmPfmeaZinciri[] => (pfmea?.zincirler ?? []).filter((z) => z.balonNo === null);

// Düzenleme taslağı: aşama, balon numarasıyla tepki metni ve proses satırları. Boş metin satır taşımaz (sunucuda tepki kalkar); adı boş
// proses satırı gönderilmez.
export interface ProsesTaslagi {
  anahtar: number; opNo: string; karakteristik: string; spesifikasyon: string; olcum: string; numune: string; siklik: string; tepki: string; zincirNo: string;
}
export interface KontrolTaslagi { asama: KmKontrolAsamasi | null; tepkiler: Record<number, string>; proses: ProsesTaslagi[] }
export const prosesTaslagi = (p: Partial<KmProsesKarakteristigi>, anahtar: number): ProsesTaslagi => ({
  anahtar, opNo: p.opNo === undefined ? '' : String(p.opNo), karakteristik: p.karakteristik ?? '', spesifikasyon: p.spesifikasyon ?? '', olcum: p.olcum ?? '',
  numune: p.numune ?? '', siklik: p.siklik ?? '', tepki: p.tepki ?? '', zincirNo: p.zincirNo == null ? '' : String(p.zincirNo),
});
export const kontrolTaslagiKur = (resim: KmResim): KontrolTaslagi => ({
  asama: resim.kontrolAsamasi ?? null,
  tepkiler: Object.fromEntries(resim.balonlar.map((b) => [b.no, b.tepkiPlani ?? ''])),
  proses: (resim.prosesKarakteristikleri ?? []).map((p, i) => prosesTaslagi(p, i + 1)),
});
const metinVeyaNull = (v: string): string | null => (v.trim() === '' ? null : v.trim());
export const prosesGovdesi = (t: readonly ProsesTaslagi[]): KmProsesKarakteristigi[] => t
  .filter((p) => p.karakteristik.trim() !== '' && p.opNo !== '')
  .map((p) => ({
    opNo: Number(p.opNo), karakteristik: p.karakteristik.trim(), spesifikasyon: metinVeyaNull(p.spesifikasyon), olcum: metinVeyaNull(p.olcum),
    numune: metinVeyaNull(p.numune), siklik: metinVeyaNull(p.siklik), tepki: metinVeyaNull(p.tepki), zincirNo: p.zincirNo === '' ? null : Number(p.zincirNo),
  }));
export const kontrolGovdesi = (resim: KmResim, t: KontrolTaslagi): KmKontrolTablosuGovdesi => ({
  surum: resim.kontrolTablosuSurum ?? 1, planSurum: resim.surum, asama: t.asama,
  tepkiler: Object.entries(t.tepkiler).map(([no, tepki]) => ({ no: Number(no), tepki: tepki.trim() })).filter((x) => x.tepki !== '').sort((a, b) => a.no - b.no),
  // Proses satırlarını okumayan eski sunucu cevabında alan yoktur; o zaman satır da gönderilmez (sunucuda dokunulmaz).
  ...(resim.prosesKarakteristikleri !== undefined || t.proses.length > 0 ? { prosesKarakteristikleri: prosesGovdesi(t.proses) } : {}),
});
export const kontrolTaslagiDegisti = (resim: KmResim, t: KontrolTaslagi): boolean =>
  JSON.stringify(kontrolGovdesi(resim, kontrolTaslagiKur(resim))) !== JSON.stringify(kontrolGovdesi(resim, t));

// 4181 b: Proses'teki kontrol planı satırları PFMEA sırasıyla dizer: operasyon, sonra zincir numarası. Ürün satırının operasyonu bağlı
// zincirlerinden (en küçük op), proses satırınınki kendi operasyonundan, eksik satırınki zincirinden gelir. PFMEA'da karşılığı olmayan
// satır (zincirsiz balon) en sona düşer; operasyonsuz zincirli satır ondan önce, zincir sırasıyla. Eşitlikte bugünkü sıra korunur.
export function planOpNo(s: PlanSatiri, pfmea: KmPfmeaKaynagi | null): number | null {
  if (s.proses) return s.proses.opNo;
  if (s.zincir) return s.zincir.opNo;
  const oplar = (pfmea?.zincirler ?? []).filter((z) => s.zincirler.includes(z.zincirNo) && z.opNo !== null).map((z) => z.opNo as number);
  return oplar.length > 0 ? Math.min(...oplar) : null;
}

export function pfmeaSirasi(plan: readonly PlanSatiri[], pfmea: KmPfmeaKaynagi | null): PlanSatiri[] {
  const SON = Number.MAX_SAFE_INTEGER;
  const anahtar = plan.map((s, i) => ({ s, i, op: planOpNo(s, pfmea) ?? SON, z: s.zincirler.length > 0 ? Math.min(...s.zincirler) : SON }));
  return anahtar.sort((a, b) => a.op - b.op || a.z - b.z || a.i - b.i).map((x) => x.s);
}

// 4181-2: Düzenleme kipindeki tepki tablosu planla aynı sırada durur (Proses'te PFMEA sırası, KM sekmesinde balon sırası): balonlar plandaki
// ilk ürün satırlarının sırasıyla gelir; planda ürün satırı olmayan balon bugünkü sırasıyla sona düşer.
export function tepkiSirasi(satirlar: readonly KontrolSatiri[], plan: readonly PlanSatiri[]): KontrolSatiri[] {
  const sira = new Map<number, number>();
  for (const s of plan) if (s.urun !== null && !sira.has(s.urun.no)) sira.set(s.urun.no, sira.size);
  const SON = Number.MAX_SAFE_INTEGER;
  return satirlar.map((s, i) => ({ s, i, k: sira.get(s.no) ?? SON })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.s);
}
