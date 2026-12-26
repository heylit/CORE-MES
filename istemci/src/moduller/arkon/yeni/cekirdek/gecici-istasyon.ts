import { GECICI_ISTASYON_ANAHTARI } from '../../../../../../arkon/web/src/data/yerel-temizlik.ts';
import { istasyonListesi, tabletIstasyonu } from './tesis.ts';
import type { Plant, User } from './tipler.ts';
import { yerel } from './yerel.ts';

// Kişinin başka bir istasyonuna geçişi: sekmenin belleğinde ve kişinin kimliğiyle durur. Cihazın kayıtlı istasyonu değişmez; başka kişi
// girince ya da çıkışta silinir.
interface Kayit { kisi: string; istasyon: string }
type Kisi = Pick<User, 'id' | 'st' | 'sts'>;

export function geciciIstasyonuSil(): void {
  try { window.sessionStorage.removeItem(GECICI_ISTASYON_ANAHTARI); } catch { /* depolama kapalı */ }
}

export function geciciIstasyonuYaz(kisi: Kisi, istasyon: string): void {
  const k: Kayit = { kisi: String(kisi.id), istasyon };
  try { window.sessionStorage.setItem(GECICI_ISTASYON_ANAHTARI, JSON.stringify(k)); } catch { /* depolama kapalı: geçilmez */ }
}

function kayitOku(): Kayit | null {
  try { return JSON.parse(window.sessionStorage.getItem(GECICI_ISTASYON_ANAHTARI) ?? 'null') as Kayit | null; } catch { return null; }
}

// Geçiş yalnız kişinin kendi istasyonlarına geçerlidir; yetkisi sonradan kalkarsa cihazın istasyonuna döner.
export function geciciIstasyon(tesis: Plant, kisi: Kisi | null, istasyonYonetimi: boolean): string | null {
  const k = kayitOku();
  if (k === null || kisi === null) return null;
  if (k.kisi !== String(kisi.id)) { geciciIstasyonuSil(); return null; }
  const izinli = istasyonYonetimi || (kisi.sts ?? []).includes(k.istasyon);
  return izinli && istasyonListesi(tesis).some((x) => x.id === k.istasyon) ? k.istasyon : null;
}

export const cihazinIstasyonu = (tesis: Plant, kisi: Kisi | null, istasyonYonetimi: boolean): string =>
  tabletIstasyonu(tesis, yerel.oku<string>('station'), kisi, istasyonYonetimi);

// Terminalin ve istasyona bakan öteki ekranların açtığı istasyon.
export const acilanIstasyon = (tesis: Plant, kisi: Kisi | null, istasyonYonetimi: boolean): string =>
  geciciIstasyon(tesis, kisi, istasyonYonetimi) ?? cihazinIstasyonu(tesis, kisi, istasyonYonetimi);
