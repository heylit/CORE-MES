import type {
  KmKontrolAsamasi, KmKontrolTablosuGovdesi, KmNumuneKurali, KmNumunePlani, KmResim,
} from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { operasyonMetni, type RotaOperasyonu } from './gruplar.ts';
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
export function toleransMetni(b: KmResim['balonlar'][number]): string {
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

// Düzenleme taslağı: aşama ve balon numarasıyla tepki metni. Boş metin satır taşımaz (sunucuda tepki kalkar).
export interface KontrolTaslagi { asama: KmKontrolAsamasi | null; tepkiler: Record<number, string> }
export const kontrolTaslagiKur = (resim: KmResim): KontrolTaslagi => ({
  asama: resim.kontrolAsamasi ?? null,
  tepkiler: Object.fromEntries(resim.balonlar.map((b) => [b.no, b.tepkiPlani ?? ''])),
});
export const kontrolGovdesi = (resim: KmResim, t: KontrolTaslagi): KmKontrolTablosuGovdesi => ({
  surum: resim.kontrolTablosuSurum ?? 1, planSurum: resim.surum, asama: t.asama,
  tepkiler: Object.entries(t.tepkiler).map(([no, tepki]) => ({ no: Number(no), tepki: tepki.trim() })).filter((x) => x.tepki !== '').sort((a, b) => a.no - b.no),
});
export const kontrolTaslagiDegisti = (resim: KmResim, t: KontrolTaslagi): boolean =>
  JSON.stringify(kontrolGovdesi(resim, kontrolTaslagiKur(resim))) !== JSON.stringify(kontrolGovdesi(resim, t));
