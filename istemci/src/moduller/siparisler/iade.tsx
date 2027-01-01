// 5818: müşteriden dönen parçanın siparişteki sayıları. Toplamlar sunucudan gelir; ekran yalnız göndereceği adedi (miktar + ek) okur.
import type { KalemIadesiOzeti } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import { Rozet } from '../../ortak/arayuz/index.ts';
import { miktarMetni } from './gorunum.ts';

type Iade = KalemIadesiOzeti | undefined;
const yuvarla = (x: number): number => Math.round(x * 10_000) / 10_000;
const adet = (n: number): string => miktarMetni(String(n));

export const sevkHedefi = (miktar: number, iade: Iade): number => yuvarla(miktar + (iade?.ek ?? 0));
// Hedef, siparişin kendi adediyle birlikte yazılır: toplamı görenin aklında karşılığı olmaz.
export const hedefMetni = (miktar: number, iade: Iade): string => `${adet(miktar)}${(iade?.ek ?? 0) > 0 ? ` + ${adet(iade!.ek)} iade` : ''}`;
export const sevkKalani = (miktar: number, sevkEdilen: number, iade: Iade): number => Math.max(0, yuvarla(sevkHedefi(miktar, iade) - sevkEdilen));
// Kararı verilmemiş iade varken kalem tamam sayılmaz.
export const sevkiTamam = (miktar: number, sevkEdilen: number, iade: Iade): boolean => sevkEdilen >= sevkHedefi(miktar, iade) && (iade?.bekleyen ?? 0) <= 0;
export const iadeYerineGiden = (iade: Iade): number => (iade === undefined ? 0 : yuvarla(iade.gonderilecek - iade.yerineBekleyen));

export const iadeSayisi = (iade: Iade): string | null => (iade === undefined || iade.donen <= 0 ? null : `${adet(iade.donen)} iade`);
export const iadeRozetMetinleri = (iadeler: readonly Iade[]): string[] => {
  const topla = (sec: (x: KalemIadesiOzeti) => number): number => yuvarla(iadeler.reduce((t, x) => t + (x === undefined ? 0 : sec(x)), 0));
  const [karar, yerine] = [topla((x) => x.bekleyen), topla((x) => x.yerineBekleyen)];
  return [...(karar > 0 ? [`${adet(karar)} iade karar bekliyor`] : []), ...(yerine > 0 ? [`İade yerine ${adet(yerine)} bekliyor`] : [])];
};
export const IadeRozetleri = ({ iadeler }: { iadeler: readonly Iade[] }) => <>{iadeRozetMetinleri(iadeler).map((m) => <Rozet key={m} ton="uyari" gorunum="cizgi">{m}</Rozet>)}</>;
