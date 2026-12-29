import type { Siralama } from '../../../../ortak/veri/liste-durumu.ts';
import type { Gun, Kutu } from './kurallar.ts';
import type { SecimAmaci } from './secim.ts';

// 4714: tablodan pakete ya da gönderme penceresine gidip geri gelince aynı süzgeç, sıralama, arama, kutu ve seçim durur. Yalnız son
// ayrılış tutulur ve yalnız gezinme geçmişindeki aynı yere dönülünce geri verilir; sayfa yenilenince ya da menüden gelince tablo süzgeçsiz açılır.
export interface TabloHali {
  suzgec: Readonly<Record<string, string>>; siralama: Siralama | null; arama: string; kutu: Kutu | null; gun: Gun; degisen: ReadonlySet<string>; secim: ReadonlyMap<number, SecimAmaci> | null;
}
let son: { yer: string; hal: TabloHali } | null = null;
export const haliSakla = (yer: string, hal: TabloHali): void => { son = { yer, hal }; };
export const saklananHal = (yer: string): TabloHali | null => (son?.yer === yer ? son.hal : null);
// Seçilen işler gönderildi ya da dolduruldu: dönüşte seçim kapalı gelir.
export const secimiBirak = (): void => { if (son !== null) son = { ...son, hal: { ...son.hal, secim: null } }; };
export const haliUnut = (): void => { son = null; };
