import type { IkEkrani } from '../gorunumler.ts';
import { Bugun as BugunEkrani } from './Bugun.tsx';
import { Gunluk as GunlukEkrani } from './Gunluk.tsx';
import { Raporlar as RaporlarEkrani } from './Raporlar.tsx';

// P5 bu klasörü sahiplenir (PARCA-SOZLESMESI.md); adlar gorunumler.ts'te sabittir.
export const Bugun: IkEkrani = BugunEkrani;
export const Raporlar: IkEkrani = RaporlarEkrani;
export const Gunluk: IkEkrani = GunlukEkrani;
// Kılavuz paneli iskelette henüz yerleşmedi (DEVIR: iskelet isteği); hazır bileşen buradan alınır.
export { YardimGorunumu } from './YardimGorunumu.tsx';
