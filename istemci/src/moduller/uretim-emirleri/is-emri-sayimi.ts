import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';

type IsEmri = AdimliEmirCevabi['emir']['isEmirleri'][number];

// 4626: liste açılımında iş emri başına sayılar. Fason adımın sayısı gidiş-dönüş hareketlerinden, öteki adımınki sayımdan gelir;
// biten adımda kapanış değeri (saglamAdet) esastır; hiç gönderilmemiş fasonda sayı yoktur. Sayımı olmayan adımda null döner, sıfır uydurulmaz.
export function adimSaglami(i: IsEmri): number | null {
  if (i.fason !== null) return i.fason.gonderilen === 0 ? null : i.fason.donenSaglam;
  if (i.durum === 'tamam' && i.saglamAdet !== null) return i.saglamAdet;
  return i.sayim?.saglam ?? null;
}

export function adimHurdasi(i: IsEmri): number | null {
  if (i.fason !== null) return i.fason.gonderilen === 0 ? null : i.fason.donenHurda;
  return i.sayim?.hurda ?? null;
}

export const adimHatalisi = (i: IsEmri): number | null => i.sayim?.hatali ?? null;

// Önceki adımdan gelmiş, bu adımda henüz işlenmemiş parça; eksi değer bu adımın önceki adımdan fazla saydığıdır (647 a).
export const adimBekleyeni = (i: IsEmri): number | null => i.eksik ?? null;

const dk = (s: string | null): string | null => (s === null ? null : Number(s).toLocaleString('tr-TR', { maximumFractionDigits: 2 }));

// Süre: ayar (bir kez) ve parça başı süre; "10 dk + 1,5 dk/adet". Biri yoksa yalnız öteki, ikisi de yoksa null.
export function sureOzeti(i: IsEmri): string | null {
  const a = dk(i.ayarSuresiDk);
  const b = dk(i.birimSureDk);
  if (a === null && b === null) return null;
  if (b === null) return `${String(a)} dk ayar`;
  return a === null ? `${b} dk/adet` : `${a} dk + ${b} dk/adet`;
}
