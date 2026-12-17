import { YAKIN_EN_AZ, uzakMi, type GanttOlcegi } from './olcek.ts';

// Gantt zaman ekseninin işaretleri (saf). Eksen saat cinsindendir: 0, başlangıç gününün 00:00'ıdır; px bir saatin ekrandaki enidir.
// Veri yoksa boş liste; işaret uydurulmaz.

export interface GunIsareti { gun: number; sol: number; en: number }
export interface SaatIsareti { gun: number; saat: number; sol: number }
export interface TakvimIsareti { tarih: string; sol: number; en: number }

export const SAATLER = [4, 8, 12, 16, 20] as const;
// Saat yazısının en az eni (px): bundan dar aralıkta saat çizgisi çizilmez.
export const SAAT_YAZISI = 26;
// Uzak görünümde gün yazısının ("17.12") en az eni (px): hafta bundan darsa başlık iki, dört... haftada bir yazılır; yazılar üst üste binmez.
export const GUN_YAZISI = 44;

// Uzak görünüm: Ay ve Yıl ya da yakın ölçeklerin alt sınırının altına inen yakınlaştırma.
export const uzakGorunum = (olcek: GanttOlcegi, px: number): boolean => uzakMi(olcek) || px < YAKIN_EN_AZ;

// Saat çizgileri yalnız yazısı sığan ölçekte: dört saatte bir, olmazsa sekiz saatte bir; uzak görünümde hiç.
export function saatAdimi(uzak: boolean, px: number): 0 | 4 | 8 {
  if (uzak) return 0;
  return px * 4 >= SAAT_YAZISI ? 4 : px * 8 >= SAAT_YAZISI ? 8 : 0;
}

// Gün başlıkları: yakında her gün; uzak görünümde haftada bir, hafta yazıya dar gelirse (Yıl, dar ekran) iki, dört... haftada bir.
export function gunIsaretleri(gunSayisi: number, uzak: boolean, px: number): GunIsareti[] {
  let adim = uzak ? 7 : 1;
  if (uzak && px > 0) while (adim * 24 * px < GUN_YAZISI && adim < gunSayisi) adim *= 2;
  const l: GunIsareti[] = [];
  for (let g = 0; g < gunSayisi; g += adim) l.push({ gun: g, sol: g * 24 * px, en: adim * 24 * px });
  return l;
}

export function saatIsaretleri(gunSayisi: number, uzak: boolean, px: number): SaatIsareti[] {
  const adim = saatAdimi(uzak, px);
  if (adim === 0) return [];
  const l: SaatIsareti[] = [];
  for (let g = 0; g < gunSayisi; g++) for (const h of SAATLER) if (h % adim === 0) l.push({ gun: g, saat: h, sol: (g * 24 + h) * px });
  return l;
}

// Takvim başlığı (iki katlı: ay üstte, hafta altta). bas: eksenin ilk günü (YYYY-AA-GG). Hafta pazartesi başlar; ilk ve son parça
// eksenin içinde kalan kadardır. Tarih UTC ile sayılır: yalnız gün aritmetiği yapılır, saat dilimi kaymaz.
const gunEkle = (tarih: string, gun: number): string => {
  const d = new Date(`${tarih}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + gun);
  return d.toISOString().slice(0, 10);
};
const haftaninGunu = (tarih: string): number => (new Date(`${tarih}T00:00:00Z`).getUTCDay() + 6) % 7;

function parcala(bas: string, gunSayisi: number, px: number, yeniMi: (tarih: string, g: number) => boolean): TakvimIsareti[] {
  const l: TakvimIsareti[] = [];
  for (let g = 0; g < gunSayisi; g++) {
    const t = gunEkle(bas, g);
    if (g === 0 || yeniMi(t, g)) l.push({ tarih: t, sol: g * 24 * px, en: 0 });
    const son = l.at(-1)!;
    son.en = (g + 1) * 24 * px - son.sol;
  }
  return l;
}
export const ayIsaretleri = (bas: string, gunSayisi: number, px: number): TakvimIsareti[] => parcala(bas, gunSayisi, px, (t) => t.endsWith('-01'));
export const haftaIsaretleri = (bas: string, gunSayisi: number, px: number): TakvimIsareti[] => parcala(bas, gunSayisi, px, (t) => haftaninGunu(t) === 0);
