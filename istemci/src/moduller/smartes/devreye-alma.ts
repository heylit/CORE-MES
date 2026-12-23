import type { DevreyeAraParca, DevreyeGirdisi, DevreyeKaynagi, DevreyeOnizlemesi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { zamanMetni } from './gosterim.ts';

// 4760: devreye alma önizlemesinin ekran metinleri ve fark seçimi (saf).

// Kişinin seçimi: adım -> hesaba katılacak adet. null: seçim yapılmadı, sunucu yazılabilir farkların tamamını katar.
export type FarkSecimi = ReadonlyMap<number, number> | null;

export const farkSorgusu = (s: FarkSecimi): string => (s === null ? '' : `?farklar=${[...s].filter(([, adet]) => adet > 0).map(([id, adet]) => `${String(id)}:${String(adet)}`).join(',')}`);

export const secilebilir = (a: DevreyeOnizlemesi['adimlar'][number]): boolean => a.engel === null && a.fark !== null && a.fark > 0;

// Seçim başlarken ekranda görünen adetler taşınır; değişen adım dışındakiler aynı kalır.
export function secimiDegistir(s: FarkSecimi, adimlar: DevreyeOnizlemesi['adimlar'], isEmriId: number, adet: number): Map<number, number> {
  const m = new Map(s ?? adimlar.filter(secilebilir).map((a) => [a.isEmriId, a.secilen] as const));
  return m.set(isEmriId, adet);
}

// 0 ile fark arasında tam sayı; değilse null (sunucuya gitmez).
export function gecerliAdet(metin: string, fark: number): number | null {
  if (!/^\d{1,9}$/.test(metin.trim())) return null;
  const n = Number(metin);
  return n <= fark ? n : null;
}

const birimli = (miktar: string, birim: string | null): string => `${miktar.replace('.', ',')}${birim === null ? '' : ` ${birim}`}`;
export const kaynakMetni = (k: DevreyeKaynagi, birim: string | null): string => `${birimli(k.miktar, birim)} · ${k.konum}${k.lotNo === null ? '' : ` · lot ${k.lotNo}`}`;
export const malzemeMetni = (x: { kod: string | null; ad: string | null }): string => [x.kod, x.ad].filter((m) => m !== null).join(' ');

export const girdiNotlari = (g: DevreyeGirdisi): string[] => (g.engel !== null ? [g.engel] : [
  ...(g.verilen === '0' ? [] : [`${birimli(g.verilen, g.birim)} emre önceden verilmiş, düşüldü.`]),
  ...(g.eksik === null ? [] : [`${birimli(g.eksik, g.birim)} CORE stoğunda yok.`]),
]);
export const miktarMetni = birimli;
// Kişi hammaddenin depoda hâlâ görünüp görünmediğine bu tarihlerle karar verir; kayıt yoksa tarih uydurulmaz.
export const sayimNotlari = (g: DevreyeGirdisi): string[] => (g.engel !== null ? [] : [
  g.sonSayim === null ? 'Sayım kaydı yok' : `Son sayım ${zamanMetni(g.sonSayim)}`, ...(g.acilisGirisi === null ? [] : [`Açılış girişi ${zamanMetni(g.acilisGirisi)}`]),
]);

// Ara parçanın ne olacağı: eksik önüne girer, fazla önünden düşer.
export function onIslemi(a: DevreyeAraParca): string | null {
  if (a.engel !== null || a.adet === null) return null;
  const adet = `${a.adet.toLocaleString('tr-TR')} parça`;
  return a.yon === 'eksik' ? `${adet} girer${a.konum === null ? '' : ` · ${a.konum}`}` : `${adet} düşer`;
}
export const onNotlari = (a: DevreyeAraParca): string[] => [
  ...(a.engel === null ? [] : [a.engel]), ...a.kaynaklar.map((k) => kaynakMetni(k, a.birim)),
  ...(a.yetmeyen === null ? [] : [`${birimli(a.yetmeyen, a.birim)} CORE stoğunda bulunamadı.`]), ...a.uyarilar,
];
