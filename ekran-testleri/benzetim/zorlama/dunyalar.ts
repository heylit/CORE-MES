import { alisDizisiIslemleri, alisDunyasiAc } from './alis-dunyasi.ts';
import { depoDizisiIslemleri, depoDunyasiAc } from './depo-dunyasi.ts';
import type { DunyaAdi } from './diziler.ts';
import { finansDizisiIslemleri, finansDunyasiAc } from './finans-dunyasi.ts';
import { ISLEMLER } from './islemler.ts';
import type { Islem } from './islemler.ts';
import type { KopyaVt } from './kopya.ts';
import type { Sinanan } from './kosucu.ts';
import { planDizisiIslemleri, planDunyasiAc } from './plan-dunyasi.ts';
import { sevkDizisiIslemleri, sevkDunyasiAc } from './sevk-dunyasi.ts';
import { tohumunIslemleri } from './uretici.ts';

// Rastgele üretim dizisinin hiç varamadığı işler kendi fabrikasından başlar: her biri üretim fabrikasının bir kez ilerletilmiş kopyasıdır.
type OzelDunya = Exclude<DunyaAdi, 'uretim'>;
interface Tanim { ac(s: Sinanan, kopya: KopyaVt): Promise<Sinanan>; islemler(): readonly Islem[]; uzunluk: number; ne: string }
export const OZEL_DUNYALAR: Readonly<Record<OzelDunya, Tanim>> = {
  sevk: { ac: sevkDunyasiAc, islemler: sevkDizisiIslemleri, uzunluk: 30, ne: 'ürün yola çıkarken sipariş değişir' },
  alis: { ac: alisDunyasiAc, islemler: alisDizisiIslemleri, uzunluk: 30, ne: 'mal gelirken sipariş, giriş kontrolü ve üretim değişir' },
  depo: { ac: depoDunyasiAc, islemler: depoDizisiIslemleri, uzunluk: 40, ne: 'istenen mal depodan yoldayken istek, araba ve üretim değişir' },
  finans: { ac: finansDunyasiAc, islemler: finansDizisiIslemleri, uzunluk: 40, ne: 'para girip çıkarken çek, ay kilidi ve onay değişir' },
  plan: { ac: planDunyasiAc, islemler: planDizisiIslemleri, uzunluk: 40, ne: 'atölye sayarken plan değişir' },
};
export const OZEL_ADLAR = Object.keys(OZEL_DUNYALAR) as OzelDunya[];

// Yazılmış diziyi yinelerken adımların çözüldüğü liste. Üretim tohumunun kısalttığı liste değil bütünü gerekir: dizi başka tohumdan gelmiştir.
export const dunyaListesi = (ad: DunyaAdi): readonly Islem[] => (ad === 'uretim' ? ISLEMLER : OZEL_DUNYALAR[ad].islemler());
// Rastgele dizinin çekildiği liste.
export const dunyaIslemleri = (ad: DunyaAdi, tohum: number): readonly Islem[] => (ad === 'uretim' ? tohumunIslemleri(tohum) : OZEL_DUNYALAR[ad].islemler());

export interface Dunyalar {
  al(ad: DunyaAdi): Promise<Sinanan>;
  sil(): Promise<void>;
}
// Fabrika ilk istendiğinde kurulur, koşunun sonunda silinir.
export function dunyalarAc(uretim: Sinanan, kopya: KopyaVt): Dunyalar {
  const acik = new Map<OzelDunya, Promise<Sinanan>>();
  return {
    al(ad) {
      if (ad === 'uretim') return Promise.resolve(uretim);
      const d = acik.get(ad) ?? OZEL_DUNYALAR[ad].ac(uretim, kopya);
      acik.set(ad, d);
      return d;
    },
    async sil() { for (const d of acik.values()) await d.then((x) => kopya.sil(x.dunya), () => undefined); },
  };
}
