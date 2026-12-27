import { createHash } from 'node:crypto';
import type { DenetimPlani, PlanFarki } from '#paylasilan/sozlesme/denetim-plani.ts';

// Yıllık planın onayı ve sonrasındaki fark. Saf: kayıtlar, adlar ve bugün dışarıdan gelir.

export interface PlanSatiri { denetimId: number; departmanNo: number; bolum: string; listeId: number; liste: string; denetciId: number; planTarihi: string }
export interface PlanDenetimi extends PlanSatiri { no: string; durum: 'planli' | 'suruyor' | 'bitti' | 'iptal' }

export const planYili = (tarih: string): number => Number(tarih.slice(0, 4));
// Planın yılı plan tarihinden gelir: Aralık'ta açılan Ocak denetimi gelecek yılın planındadır. İptal edilen planda sayılmaz.
export const yilinPlani = (denetimler: readonly PlanDenetimi[], yil: number): PlanDenetimi[] =>
  denetimler.filter((d) => d.durum !== 'iptal' && planYili(d.planTarihi) === yil)
    .sort((a, b) => (a.planTarihi < b.planTarihi ? -1 : a.planTarihi > b.planTarihi ? 1 : a.denetimId - b.denetimId));

// Yalnız planın alanları: denetimin başlaması ya da bitmesi planı değiştirmez, ad değişikliği de değiştirmez.
const ayniMi: Readonly<Record<PlanFarki['alanlar'][number]['alan'], (a: PlanSatiri, b: PlanSatiri) => boolean>> = {
  bolum: (a, b) => a.departmanNo === b.departmanNo,
  liste: (a, b) => a.listeId === b.listeId,
  denetci: (a, b) => a.denetciId === b.denetciId,
  tarih: (a, b) => a.planTarihi === b.planTarihi,
};
export const planOzeti = (satirlar: readonly PlanSatiri[]): string =>
  createHash('sha256').update([...satirlar].sort((a, b) => a.denetimId - b.denetimId)
    .map((s) => [s.denetimId, s.departmanNo, s.listeId, s.denetciId, s.planTarihi].join(':')).join('|')).digest('hex');

export const gunMetni = (iso: string): string => iso.split('-').reverse().join('.');

// Net fark, denetim başına bir: tarih ile denetçi birlikte değişirse bir, değişip geri dönerse sıfırdır.
export function planFarki(onaylanan: readonly PlanSatiri[], simdiki: readonly PlanSatiri[], noBul: (denetimId: number) => string, adBul: (kisiId: number) => string): PlanFarki[] {
  const metin = { bolum: (s: PlanSatiri) => s.bolum, liste: (s: PlanSatiri) => s.liste, denetci: (s: PlanSatiri) => adBul(s.denetciId), tarih: (s: PlanSatiri) => gunMetni(s.planTarihi) };
  const yeniler = new Map(simdiki.map((s) => [s.denetimId, s]));
  const eskiler = new Set(onaylanan.map((s) => s.denetimId));
  const satir = (s: PlanSatiri, tur: PlanFarki['tur'], alanlar: PlanFarki['alanlar'] = []): PlanFarki => ({ denetimId: s.denetimId, no: noBul(s.denetimId), bolum: s.bolum, tur, alanlar });
  return [
    ...onaylanan.flatMap((eski) => {
      const yeni = yeniler.get(eski.denetimId);
      if (yeni === undefined) return [satir(eski, 'cikti')];
      const alanlar = (Object.keys(ayniMi) as (keyof typeof ayniMi)[]).filter((a) => !ayniMi[a](eski, yeni)).map((alan) => ({ alan, eski: metin[alan](eski), yeni: metin[alan](yeni) }));
      return alanlar.length === 0 ? [] : [satir(yeni, 'degisti', alanlar)];
    }),
    ...simdiki.filter((s) => !eskiler.has(s.denetimId)).map((s) => satir(s, 'eklendi')),
  ];
}

// Geriye dönük onay denetçiye yanlış izlenim verir: geçmiş yılın planı onaylanmaz.
export function onayEngeli(p: { yil: number; adet: number; onayli: boolean; fark: number }, bugun: string): string | null {
  if (p.yil < planYili(bugun)) return `${String(p.yil)} yılı geçti; geçmiş yılın planı onaylanmaz.`;
  if (p.adet === 0) return `${String(p.yil)} için planlanmış denetim yok.`;
  if (p.onayli && p.fark === 0) return 'Plan onaylı; onaydan sonra değişen bir şey yok.';
  return null;
}

// Bu yıl hep görünür; gelecek yıl Aralık'ta ya da denetimi varsa, geçmiş yıl onayı varsa.
export function gorunenYillar(denetimler: readonly PlanDenetimi[], onayliYillar: readonly number[], bugun: string): number[] {
  const buYil = planYili(bugun);
  const planli = denetimler.filter((d) => d.durum !== 'iptal').map((d) => planYili(d.planTarihi)).filter((y) => y > buYil);
  return [...new Set([buYil, ...(bugun.slice(5, 7) === '12' ? [buYil + 1] : []), ...planli, ...onayliYillar])].sort((a, b) => b - a);
}

export type OnayDurumu = Pick<DenetimPlani, 'yil'> & { adet: number; basladi: boolean; onayli: boolean; fark: number };
export const planOnaysiz = (d: OnayDurumu, bugun: string): boolean => d.adet > 0 && !d.onayli && (d.basladi || bugun.slice(5) >= '04-01');

// Takvimle üç yıl: 29 Şubat'ın karşılığı olmayan yılda süre 28 Şubat'ta dolar.
export function ucYilSonra(gun: string): string {
  const yil = String(planYili(gun) + 3);
  return `${yil}${gun.endsWith('02-29') ? '-02-28' : gun.slice(4)}`;
}
export interface BolumDenetimi { departmanNo: number; planTarihi: string; durum: PlanDenetimi['durum']; bitisGunu: string | null }
// Süren ya da günü gelmemiş planı olan bölüm listelenmez; günü geçmiş, başlamamış plan sayılmaz. Hiç biten denetimi olmayan ayrı durur:
// denetimi program öncesinde yapılmış olabilir.
export function denetlenmeyenBolumler(bolumler: readonly { no: number; ad: string }[], denetimler: readonly BolumDenetimi[], bugun: string):
{ ucYil: { ad: string; son: string }[]; kayitsiz: string[] } {
  const ucYil: { ad: string; son: string }[] = [];
  const kayitsiz: string[] = [];
  for (const b of bolumler) {
    const kendi = denetimler.filter((d) => d.departmanNo === b.no && d.durum !== 'iptal');
    if (kendi.some((d) => d.durum === 'suruyor' || (d.durum === 'planli' && d.planTarihi >= bugun))) continue;
    const son = kendi.flatMap((d) => (d.durum === 'bitti' && d.bitisGunu !== null ? [d.bitisGunu] : [])).sort().at(-1);
    if (son === undefined) kayitsiz.push(b.ad);
    else if (ucYilSonra(son) <= bugun) ucYil.push({ ad: b.ad, son });
  }
  return { ucYil: ucYil.sort((a, b) => (a.son < b.son ? -1 : 1)), kayitsiz: kayitsiz.sort((a, b) => a.localeCompare(b, 'tr-TR')) };
}
