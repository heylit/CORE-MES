import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { yerel } from '../cekirdek/yerel.ts';

// Ortak cihazın istasyonunu yetkili kişi bir kez kaydeder. Cihaz makineye bağlanmaz: gizli bağ, başka makinenin işini listeden siliyordu;
// makine iş başına seçilir.
const CIHAZ_KIMLIGI = 'cihaz';

// Eski sürümün bıraktığı makine bağı okunmaz, terminal açılınca silinir.
export const eskiMakineBaginiSil = (): void => { yerel.yaz('machine', null); };

// Cihaz kimliği yalnız kaydın izini (sunucudaki arkon_cihaz_bagi) aynı cihaza bağlar; kişi ya da donanım bilgisi taşımaz.
export function kayitliCihazKimligi(): string | null {
  const kayitli = yerel.oku<string>(CIHAZ_KIMLIGI);
  return kayitli && /^[0-9a-f-]{36}$/.test(kayitli) ? kayitli : null;
}
export function cihazKimligi(): string {
  const kayitli = kayitliCihazKimligi();
  if (kayitli !== null) return kayitli;
  const yeni = yeniIstekKimligi();
  yerel.yaz(CIHAZ_KIMLIGI, yeni);
  return yeni;
}

export function cihaziBagla(istasyon: string): void {
  yerel.yaz('station', istasyon);
  eskiMakineBaginiSil();
}
