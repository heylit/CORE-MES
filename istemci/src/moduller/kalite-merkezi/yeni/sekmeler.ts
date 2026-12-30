import type { ComponentType, ReactNode } from 'react';
import { KALITE_MERKEZI_IKINCI_MENU } from '#paylasilan/sayfalar/kalite-merkezi.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { MenuOgesi } from '../../../ortak/arayuz/Menu.tsx';
import { Arsiv, ArsivSayaci } from './arsiv/index.tsx';
import { Ayarlar, AyarlarSayaci } from './ayarlar/index.tsx';
import { Belgeler, BelgelerSayaci } from './belgeler/index.tsx';
import { Bugun, BugunSayaci } from './bugun/index.tsx';
import { AletTurleriGorunumu, Cihazlar, CihazlarSayaci } from './cihazlar/index.tsx';
import { Dof, DofSayaci } from './dof/index.tsx';
import { IsEmirleri, IsEmirleriSayaci } from './emirler/index.tsx';
import { Formlar, FormlarSayaci } from './formlar/index.tsx';
import { Gostergeler, GostergelerSayaci } from './gostergeler/index.tsx';
import { DegisiklikIzi, DegisiklikIziSayaci } from './iz/index.tsx';
import { HataliParcalar, HataliParcalarSayaci } from './hatali/index.tsx';
import { GirisKontrolu, GirisKontroluSayaci } from './giris/index.tsx';
import { Kullanicilar, KullanicilarSayaci } from './kullanicilar/index.tsx';
import { TeknikKutuphane, TeknikKutuphaneSayaci } from './kutuphane/index.tsx';
import { LotKabul, LotKabulSayaci } from './lot/index.tsx';
import { BekleyenMuayeneler, BitenMuayeneler, MuayenelerSayaci } from './muayene/index.tsx';
import { Uygunsuzluklar, UygunsuzluklarSayaci } from './ncr/index.tsx';
import { VirListesi, VirSayaci } from './vir/index.tsx';
import { Parcalar, ParcalarSayaci } from './parcalar/index.tsx';
import { PpapDosyalari, PpapDosyalariSayaci } from './ppap/index.tsx';
import { ResimVeModellerSayaci } from '../studyo/index.tsx';
import { ResimVeModellerSayfasi } from '../studyo/ResimListesi.tsx';
import { OlcumAnalizi } from './spc/index.tsx';
import { Tedarikciler, TedarikcilerSayaci } from './tedarikciler/index.tsx';
import { BakilacakIslerYuvasi } from '../../../ortak/arayuz/bakilacak-isler-yuvasi.tsx';
import { Terimler, TerimlerSayaci } from './terimler/index.tsx';
import type { KmGecis, KmGorunum } from './tipler.ts';
import type { KmVerisi } from './veri.ts';
import type { KmYetkisi } from './yetki.ts';

export type { KmGecis, KmGorunum } from './tipler.ts';

export interface EkranOzellikleri {
  veri: KmVerisi;
  yetki: KmYetkisi;
  // Başka görünümden gelen istek (kayıt aç, yeni kayıt ön değerleri). Görünüm işleyince `gecisTamam` çağırır: geri gelişte yinelenmez.
  gecis: KmGecis | null;
  gecisTamam: () => void;
  git: (gorunum: KmGorunum, gecis?: KmGecis) => void;
  // Büyük yazı: düğme ve tercih kabukta; kök `.tc-km-atolye` sınıfını da taşır, parça CSS'i ona bağlanabilir.
  atolye: boolean;
  // Üst eylem satırını (Büyük yazı, Yeni) kendi çizen görünüme verilir (Resim ve modeller, 3907): satır ayrıca çizilmez.
  ustEylem?: KmUstEylem;
}

export interface KmUstEylem {
  atolyeDegistir: () => void;
  yeni: MenuOgesi[] | null;
  sekmeler: ReactNode;
}

// Uygulamanın navCounts karşılığı: rozet sayısı ve kötü tonu; sayaç yoksa null.
export type KmSayaci = ((veri: KmVerisi) => { n: number; kotu: boolean } | null) | null;

export interface KmGorunumTanimi {
  anahtar: KmGorunum;
  baslik: string;
  ekran: ComponentType<EkranOzellikleri>;
  sayac: KmSayaci;
  // Görünüm üst eylem satırını kendi çizer (ustEylem alır).
  kendiUstu?: true;
  // Sekmesi yalnız bu kişide (`ayar`), yalnız açıkken (`acikken`: menüden kalkan, adresi yaşayan görünüm) ya da yalnız içinde iş varken (`bakilacak`) çizilir.
  sekme?: 'ayar' | 'acikken' | 'bakilacak';
}

// Başlık sekmenin adıdır; hangi bölümde ve hangi sırada olduğu ikinci menüdedir (paylasilan/sayfalar/kalite-merkezi.ts).
export const GORUNUMLER: readonly KmGorunumTanimi[] = [
  { anahtar: 'bugun', baslik: 'Kalite işleri', ekran: Bugun, sayac: BugunSayaci },
  { anahtar: 'giris-kontrolu', baslik: 'Giriş kontrolü (GKK)', ekran: GirisKontrolu, sayac: GirisKontroluSayaci },
  { anahtar: 'hatali-parcalar', baslik: 'Hatalı parçalar', ekran: HataliParcalar, sayac: HataliParcalarSayaci },
  { anahtar: 'bakilacak-isler', baslik: 'Bakılacak işler', ekran: BakilacakIslerYuvasi, sayac: null, sekme: 'bakilacak' },
  { anahtar: 'lot-kabul', baslik: 'Lot kabul (AQL)', ekran: LotKabul, sayac: LotKabulSayaci },
  { anahtar: 'muayeneler', baslik: 'Muayeneler', ekran: BekleyenMuayeneler, sayac: MuayenelerSayaci },
  { anahtar: 'parcalar', baslik: 'Parçalar', ekran: Parcalar, sayac: ParcalarSayaci },
  { anahtar: 'resimler', baslik: 'Resim ve modeller', ekran: ResimVeModellerSayfasi, sayac: ResimVeModellerSayaci, kendiUstu: true },
  { anahtar: 'ppap', baslik: 'PPAP dosyaları', ekran: PpapDosyalari, sayac: PpapDosyalariSayaci },
  { anahtar: 'kutuphane', baslik: 'Teknik kütüphane', ekran: TeknikKutuphane, sayac: TeknikKutuphaneSayaci },
  { anahtar: 'olcum-analizi', baslik: 'Ölçüm analizi', ekran: OlcumAnalizi, sayac: null },
  { anahtar: 'uygunsuzluklar', baslik: 'Uygunsuzluklar (NCR)', ekran: Uygunsuzluklar, sayac: UygunsuzluklarSayaci },
  { anahtar: 'dof', baslik: 'DÖF / 8D', ekran: Dof, sayac: DofSayaci },
  { anahtar: 'vir', baslik: 'VIR (müşteri onayı)', ekran: VirListesi, sayac: VirSayaci },
  { anahtar: 'cihazlar', baslik: 'Ölçü aletleri', ekran: Cihazlar, sayac: CihazlarSayaci },
  { anahtar: 'alet-turleri', baslik: 'Alet türleri', ekran: AletTurleriGorunumu, sayac: null },
  { anahtar: 'biten-muayeneler', baslik: 'Biten muayeneler', ekran: BitenMuayeneler, sayac: MuayenelerSayaci },
  { anahtar: 'is-emirleri', baslik: 'Üretim emirleri', ekran: IsEmirleri, sayac: IsEmirleriSayaci },
  { anahtar: 'belgeler', baslik: 'Belgeler', ekran: Belgeler, sayac: BelgelerSayaci },
  { anahtar: 'formlar', baslik: 'Formlar', ekran: Formlar, sayac: FormlarSayaci },
  { anahtar: 'tedarikciler', baslik: 'Tedarikçiler', ekran: Tedarikciler, sayac: TedarikcilerSayaci },
  { anahtar: 'gostergeler', baslik: 'Kalite göstergeleri', ekran: Gostergeler, sayac: GostergelerSayaci },
  { anahtar: 'degisiklik-izi', baslik: 'Değişiklik izi', ekran: DegisiklikIzi, sayac: DegisiklikIziSayaci },
  { anahtar: 'arsiv', baslik: 'Arşiv', ekran: Arsiv, sayac: ArsivSayaci },
  { anahtar: 'kullanicilar', baslik: 'Kullanıcılar', ekran: Kullanicilar, sayac: KullanicilarSayaci, sekme: 'acikken' },
  { anahtar: 'terimler', baslik: 'Terimler', ekran: Terimler, sayac: TerimlerSayaci, sekme: 'acikken' },
  { anahtar: 'ayarlar', baslik: 'Ayarlar ve yedek', ekran: Ayarlar, sayac: AyarlarSayaci, sekme: 'ayar' },
];

export const KOK_YOL = '/kalite-merkezi';
export const gorunumYolu = (g: KmGorunum): string => (g === 'bugun' ? KOK_YOL : `${KOK_YOL}/${g}`);
export const STUDYO_YOLU = gorunumYolu('resimler');
export const OLCU_ALETLERI_YOLU = gorunumYolu('cihazlar');
export const gorunumTanimi = (g: string | undefined): KmGorunumTanimi | undefined => GORUNUMLER.find((x) => x.anahtar === (g ?? 'bugun'));

// Açık görünümün bölümündeki sekmeler, menüdeki sırayla. Kişi menüde göremediği görünümün sekmesini de görmez.
export function bolumSekmeleri(acik: KmGorunum, gorur: (islem: Islem) => boolean, ayar: boolean, bakilacakIsVar: boolean): readonly KmGorunumTanimi[] {
  const grup = KALITE_MERKEZI_IKINCI_MENU.gruplar.find((g) => g.maddeler.some((m) => m.yol === gorunumYolu(acik)));
  return (grup?.maddeler ?? []).flatMap((m): readonly KmGorunumTanimi[] => {
    const t = GORUNUMLER.find((x) => gorunumYolu(x.anahtar) === m.yol);
    if (t === undefined || ![m.islem, ...('veya' in m ? m.veya : [])].some(gorur)) return [];
    return t.sekme === undefined || t.anahtar === acik || (t.sekme === 'ayar' && ayar) || (t.sekme === 'bakilacak' && bakilacakIsVar) ? [t] : [];
  });
}
