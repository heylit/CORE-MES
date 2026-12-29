import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import { ORNEK_AYAR, ORNEK_KARTLAR } from '../ornek-veri.ts';
import { kayitTamamla, type KartKaydi, type KatalogKarti, type Nesne } from '../tipler.ts';
import { ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import { bosSatir, type Alan, type TopluSatir } from './kurallar.ts';

export const kartlar: KatalogKarti[] = ORNEK_KARTLAR.satirlar.flatMap((x) => (x.kayit === null ? [] : [{ kimlik: x.kimlik, no: x.no, surum: x.surum, kayit: kayitTamamla(x.kayit as Nesne) }]));
const ortam = ortamKur(ORNEK_AYAR);
export const baglam = (l: readonly KatalogKarti[] = kartlar): KuralBaglami =>
  K.kuralBaglami({ ortam, kartlar: l, kisi: { id: 7, ad: 'Deneme Yazan' }, birim: 'met', yetki: malzemeYetkisi((i) => i === 'sayfa.malzemeler' || i === 'malzemeler.yaz', ortam) });
export const kayitlar = (l: readonly KatalogKarti[] = kartlar): KartKaydi[] => l.map((k) => k.kayit);
export const satir = (h: Partial<Record<Alan, string>>, ek: Partial<TopluSatir> = {}): TopluSatir => ({ ...bosSatir(), h, ...ek });
