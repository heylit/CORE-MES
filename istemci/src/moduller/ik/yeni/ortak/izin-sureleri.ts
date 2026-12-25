import type { Izin } from '../tipler.ts';

// İznin kanuni süresi: 4857 sayılı Kanun m. 74 ve ek m. 2 (7578 sayılı Kanunla değişen hâli). Süreler en azdır, takvim günüdür ve işveren
// uzatabilir; bu yüzden yalnız öneridir, kaydı durdurmaz.
interface KanuniSure { gun: number | null; metin: string }
const KANUNI_SURELER: Readonly<Record<string, KanuniSure>> = {
  'Doğum izni': { gun: 168, metin: 'Kanuni süre 24 hafta: doğumdan önce 8, sonra 16 hafta.' },
  'Babalık izni': { gun: 10, metin: 'Kanuni süre 10 gün.' },
  'Evlilik izni': { gun: 3, metin: 'Kanuni süre 3 gün.' },
  'Ölüm izni': { gun: 3, metin: 'Kanuni süre 3 gün: anne, baba, eş, kardeş ya da çocuk için.' },
  'Süt izni': { gun: null, metin: 'Çocuk bir yaşına gelene kadar günde toplam 1,5 saat.' },
};
export const kanuniSure = (tur: string): KanuniSure | null => KANUNI_SURELER[tur] ?? null;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

// Türün kanuni süresini dolduran bitiş; süresi olmayan türde ya da başlangıç yazılmadan null.
export function onerilenBitis(tur: string, baslangic: string): string | null {
  const gun = kanuniSure(tur)?.gun ?? null;
  if (gun === null || !ISO.test(baslangic)) return null;
  const d = new Date(`${baslangic}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + gun - 1);
  return d.toISOString().slice(0, 10);
}

export const EN_AZ_BOLUM = 10;
const YILLIK = 'Yıllık izin';
const GECERLI = ['Onaylandı', 'Beklemede'];
const gunu = (l: Pick<Izin, 'gun'>): number => { const n = Number(l.gun); return Number.isFinite(n) ? n : 0; };

// 4857 m. 56: bölünen yıllık iznin bir bölümü en az 10 gündür. Bu izinle kalan ilk kez 10 günün altına iniyor ve izin yılında 10 günlük bölüm
// yoksa kalan gün döner; uyarıdır, kaydı durdurmaz. `kalan` onaylı izinler düşülmüş bakiye, `sonrakiHak` bir sonraki hak ediş günüdür.
export function bolunmeUyarisi(
  izin: Pick<Izin, 'id' | 'empId' | 'tur' | 'gun' | 'durum'>, izinler: readonly Izin[], kalan: number, sonrakiHak: string | null,
): number | null {
  if (izin.tur !== YILLIK || !sonrakiHak || !GECERLI.includes(izin.durum ?? '') || gunu(izin) <= 0 || gunu(izin) >= EN_AZ_BOLUM) return null;
  const yilBasi = `${Number(sonrakiHak.slice(0, 4)) - 1}${sonrakiHak.slice(4)}`;
  const kisinin = izinler.filter((l) => l.empId === izin.empId && l.tur === YILLIK && GECERLI.includes(l.durum ?? ''));
  const oteki = kisinin.filter((l) => l.id !== izin.id);
  if (oteki.some((l) => (l.baslangic ?? '') >= yilBasi && gunu(l) >= EN_AZ_BOLUM)) return null;
  const kayitli = kisinin.find((l) => l.id === izin.id);
  const once = kalan + (kayitli?.durum === 'Onaylandı' ? gunu(kayitli) : 0) - oteki.filter((l) => l.durum === 'Beklemede').reduce((t, l) => t + gunu(l), 0);
  const sonra = once - gunu(izin);
  return once >= EN_AZ_BOLUM && sonra < EN_AZ_BOLUM ? sonra : null;
}

export const bolunmeMetni = (kalan: string): string =>
  `Bu izinden sonra ${kalan} gün kalıyor. Bölünen yıllık iznin bir bölümü en az ${EN_AZ_BOLUM} gün olmalı; bu izin yılında kayıtlı böyle bir bölüm yok.`;
