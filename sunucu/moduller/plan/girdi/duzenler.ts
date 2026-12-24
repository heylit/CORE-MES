import type { PlanDuzeni, planDuzenleri } from '../../vardiya/disari.ts';

export type PlanDuzenleri = Awaited<ReturnType<typeof planDuzenleri>>;

// 4931: vardiya düzenleri (bugün, dün, ileri dönemler) motor girdisinin kaynak biçiminde (ek.takvim ve cal.shifts; motor/girdi.js).
export interface TakvimVardiyasi { id: string; name: string; start: string; end: string; breaks: { start: string; end: string }[]; netDakika: number }
export interface TakvimDuzeni {
  // İş merkezi -> haftanın günü (0 pazar ... 6 cumartesi) -> vardiyalar; kişi -> vardiya.
  hafta: Record<string, Record<number, string[]>>;
  kisiVardiyasi: Record<string, string>;
}
export interface TakvimDonemi extends TakvimDuzeni { ilkGun: string; vardiyalar: TakvimVardiyasi[] }
export interface TakvimEki extends TakvimDuzeni { donemler: TakvimDonemi[]; dunkuDuzen: TakvimDonemi | null }

// Yalnız kullanımdaki vardiyalar, tabloların okunduğu sırayla. İleri değişiklik işlenmeden önce vardiya eski yerinde durur, işlenince saatine
// göre yer değiştirir; sıra burada kurulmazsa değişiklik günü gelince (saatler aynıyken) plan eskimiş görünürdü.
export function kullanimdakiVardiyalar(d: PlanDuzeni): PlanDuzeni['vardiyalar'] {
  return d.vardiyalar.filter((v) => v.aktif).sort((a, b) => a.baslangic.localeCompare(b.baslangic) || a.id - b.id)
    .map((v) => ({ ...v, molalar: [...v.molalar].sort((a, b) => a.baslangic.localeCompare(b.baslangic)) }));
}

export const takvimVardiyalari = (d: PlanDuzeni): TakvimVardiyasi[] => kullanimdakiVardiyalar(d).map((v) => ({
  id: String(v.id), name: v.ad, start: v.baslangic, end: v.bitis, breaks: v.molalar.map((m) => ({ start: m.baslangic, end: m.bitis })), netDakika: v.netDakika,
}));

function takvimDuzeni(d: PlanDuzeni): TakvimDuzeni {
  const hafta: TakvimDuzeni['hafta'] = {};
  for (const m of d.matris) ((hafta[String(m.isMerkeziId)] ??= {})[m.gun === 7 ? 0 : m.gun] ??= []).push(String(m.vardiyaId));
  return { hafta, kisiVardiyasi: Object.fromEntries(d.kisiVardiyalari.map((k) => [String(k.kisiId), String(k.vardiyaId)])) };
}
const takvimDonemi = (d: PlanDuzeni): TakvimDonemi => ({ ilkGun: d.ilkGun, vardiyalar: takvimVardiyalari(d), ...takvimDuzeni(d) });

export const takvimEki = (d: PlanDuzenleri): TakvimEki => ({
  ...takvimDuzeni(d.bugunku), donemler: d.ileri.map(takvimDonemi), dunkuDuzen: d.dunku === null ? null : takvimDonemi(d.dunku),
});
