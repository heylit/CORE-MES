import type { HataliYeri } from '#paylasilan/sozlesme/hatali-yeri.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';

// 5349: hatalı parçanın yeri terminalde ve Kalite Merkezi'nde aynı sözle yazar.
// Kaliteye verilmemiş: parça istasyondadır ya da payı hâlâ sağlam lottadır; kişi için ikisi aynıdır.
export const kaliteyeVerilmedi = (y: HataliYeri | null): boolean => y?.durum === 'istasyonda' || y?.durum === 'ayrilmadi';
export function yerRozeti(y: HataliYeri): { ad: string; ton: RozetTonu } {
  if (y.durum === 'yolda') return { ad: 'Kaliteye yolda', ton: 'bilgi' };
  return kaliteyeVerilmedi(y) ? { ad: 'İstasyonda', ton: 'uyari' } : { ad: y.ad ?? 'Kalitede', ton: 'tamam' };
}
// Operatöre alanın adı tek başına kalitenin aldığını söylemez.
export const terminalYerRozeti = (y: HataliYeri): { ad: string; ton: RozetTonu } => {
  const r = yerRozeti(y);
  return r.ton === 'tamam' && y.ad !== null ? { ...r, ad: `Kalitede · ${y.ad}` } : r;
};

// İstasyon adına kesmeyle gelen yönelme ve ayrılma eki: "Freze 2'ye", "Taşlama'dan". Sondaki sayı okunuşuyla, sözcük son ünlüsüyle uyar.
// Ek kesin değilse (kısaltma, "Kalite Bölümü" gibi iyelik taşıyabilen ad) null döner; ekran eksiz cümle kurar.
const BIRLER = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const ONLAR = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
const okunus = (sayi: string): string => {
  const bir = Number(sayi.at(-1)), on = Number(sayi.at(-2) ?? '0');
  return bir > 0 || sayi.length === 1 ? BIRLER[bir]! : on > 0 ? ONLAR[on]! : /000$/.test(sayi) ? 'bin' : 'yüz';
};
export function ekli(ad: string, ek: 'yonelme' | 'ayrilma'): string | null {
  const sayi = /\d+$/.exec(ad)?.[0];
  const soz = sayi === undefined ? /\p{L}+$/u.exec(ad)?.[0].toLocaleLowerCase('tr') : okunus(sayi);
  const unlu = soz === undefined ? undefined : [...soz].filter((h) => 'aeıioöuü'.includes(h)).at(-1);
  if (soz === undefined || unlu === undefined || (sayi === undefined && 'ıiuü'.includes(soz.at(-1)!))) return null;
  const son = soz.at(-1)!, a = 'aıou'.includes(unlu) ? 'a' : 'e';
  if (ek === 'yonelme') return `${ad}'${'aeıioöuü'.includes(son) ? 'y' : ''}${a}`;
  return `${ad}'${'fstkçşhp'.includes(son) ? 't' : 'd'}${a}n`;
}
export const gonderMetni = (hedef: string | null): string => {
  if (hedef === null) return 'Gönder';
  const e = ekli(hedef, 'yonelme');
  return e === null ? `Gönder: ${hedef}` : `${e} gönder`;
};
