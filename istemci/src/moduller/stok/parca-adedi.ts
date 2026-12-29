import { miktarGirdisi, miktarMetni } from './gorunum.ts';

// 4698: ara adım parçası stokta hammaddesinin biriminde durur; satırın birAdet'i bir parçanın kaç birim olduğunu söyler. Operatör parça
// sayar: satır ve kutu adet gösterir, sunucuya stok miktarı gider. birAdet yoksa bir parça bir birimdir ya da oranı bilinmez, sayı olduğu gibidir.
// Parça olmayan malzemede (40 kg çubuk) sayı biriminin adıyla yazılır; kutunun adı da birimi söyler.
type BirAdet = number | undefined;
export interface Olcu { birAdet?: number | undefined; birim?: string | undefined }

// Stok üç ondalığa yukarı yuvarlanır; o kadarlık fark tam parçayı "2,997 adet" göstermesin.
export function parcaSayisi(miktar: string | number, birAdet: number): number {
  const n = Number(miktar) / birAdet;
  const tam = Math.round(n);
  return Math.abs(n - tam) <= Math.min(0.49, Math.max(0.01, 0.0011 / birAdet)) ? tam : Math.round(n * 1000) / 1000;
}
const adedi = (miktar: string, birAdet: BirAdet): string => (birAdet === undefined ? miktar : String(parcaSayisi(miktar, birAdet)));

export const adetSayisi = (miktar: string, { birAdet }: Olcu): string => miktarMetni(adedi(miktar, birAdet));
export const adetMetni = (miktar: string, x: Olcu): string => {
  const birim = x.birAdet === undefined ? x.birim : 'adet';
  return birim === undefined ? adetSayisi(miktar, x) : `${adetSayisi(miktar, x)} ${birim}`;
};
// İşin girdisi: adetle izlenen çubuktan yapılmış ara adım parçası çubukla değil parçayla sayılır (1,75 çubuk 100 parça); ötekiler kendi biriminde.
export const girdiOlcusu = (m: { birim: string | null; birAdet: string; tasinan: boolean }): Olcu => {
  const bir = Number(m.birAdet);
  return m.tasinan && bir > 0 && bir !== 1 && m.birim?.trim().toLocaleLowerCase('tr') === 'adet' ? { birAdet: bir } : { birim: m.birim || undefined };
};
export const kutuAdi = (on: string, x: Olcu): string => (x.birAdet === undefined && x.birim !== undefined ? `${on} miktar (${x.birim})` : `${on} adet`);
// Kutuya binlik ayırıcısız yazılır ("2.000" değil "2000"); stokMiktari geri çevirir.
export const adetGirdisi = (miktar: string, x: Olcu): string => adetSayisi(miktar, x).replace(/\./g, '');
// Kutudaki adedin stok miktarı. Satırın tamamı yazılıysa satırın miktarı aynen gider: yuvarlama artığı yerinde kalmaz.
// Bir kısmı yazılıysa geride kalan parçaların miktarı aşağı yuvarlanıp fark gider: her gönderme ayrı yuvarlansaydı son parçalara miktar yetmezdi.
export function stokMiktari(girdi: string, tamami: string, x: Olcu): string {
  const { birAdet } = x;
  const adet = miktarGirdisi(girdi);
  if (birAdet === undefined || !(Number(adet) > 0)) return adet;
  if (girdi === adetGirdisi(tamami, x)) return tamami;
  const miktar = Math.ceil(Number(adet) * birAdet * 1000 - 0.001) / 1000;
  const duran = parcaSayisi(tamami, birAdet);
  if (Number(adet) >= duran) return miktar.toFixed(3);
  const kalan = Math.floor((duran - Number(adet)) * birAdet * 1000 + 0.001) / 1000;
  const tamParca = Number.isInteger(duran) && Math.abs(Number(tamami) - duran * birAdet) <= 0.0011 && kalan < Number(tamami);
  return (tamParca ? Number(tamami) - kalan : Math.min(miktar, Number(tamami))).toFixed(3);
}
