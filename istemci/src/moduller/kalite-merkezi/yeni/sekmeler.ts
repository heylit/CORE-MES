import type { ComponentType } from 'react';
import { KALITE_MERKEZI_IKINCI_MENU } from '#paylasilan/sayfalar/kalite-merkezi.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { Bugun, BugunSayaci } from './bugun/index.tsx';
import { AletTurleriGorunumu, Cihazlar, CihazlarSayaci } from './cihazlar/index.tsx';
import { IsEmirleri, IsEmirleriSayaci } from './emirler/index.tsx';
import { Gostergeler, GostergelerSayaci } from './gostergeler/index.tsx';
import { HataliParcalar, HataliParcalarSayaci } from './hatali/index.tsx';
import { GirisKontrolu, GirisKontroluSayaci } from './giris/index.tsx';
import { Kayitlar, KayitlarSayaci } from './kayitlar/index.tsx';
import { LotKabul, LotKabulSayaci } from './lot/index.tsx';
import { Uygunsuzluklar, UygunsuzluklarSayaci } from './uygunsuzluk/index.tsx';
import { Parcalar, ParcalarSayaci } from './parcalar/index.tsx';
import { ResimVeModellerSayaci } from '../studyo/index.tsx';
import { ResimVeModellerSayfasi } from '../studyo/Sayfa.tsx';
import { BakilacakIslerYuvasi } from '../../../ortak/arayuz/bakilacak-isler-yuvasi.tsx';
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
  // Yalnız `kendiUstu` görünüme verilir.
  atolyeDegistir?: () => void;
}

// Uygulamanın navCounts karşılığı: rozet sayısı ve kötü tonu; sayaç yoksa null.
export type KmSayaci = ((veri: KmVerisi) => { n: number; kotu: boolean } | null) | null;

export interface KmGorunumTanimi {
  anahtar: KmGorunum;
  baslik: string;
  ekran: ComponentType<EkranOzellikleri>;
  sayac: KmSayaci;
  // Görünüm sayfayı kaplar; Büyük yazı kendi araç şeridindedir (atolyeDegistir alır).
  kendiUstu?: true;
  // Büyük yazı görünümün listesinin "…" menüsündedir (KmMenusu); üst satırda ayrı düğme çizilmez.
  menusuListede?: true;
  // Sayfanın içinde bölümün öteki görünümüne geçilen sekme çizilir.
  sekmeli?: true;
}

// Hangi bölümde ve hangi sırada olduğu ikinci menüdedir (paylasilan/sayfalar/kalite-merkezi.ts).
export const GORUNUMLER: readonly KmGorunumTanimi[] = [
  { anahtar: 'bugun', baslik: 'Kalite işleri', ekran: Bugun, sayac: BugunSayaci, menusuListede: true },
  { anahtar: 'giris-kontrolu', baslik: 'Giriş kontrolü (GKK)', ekran: GirisKontrolu, sayac: GirisKontroluSayaci, menusuListede: true },
  { anahtar: 'hatali-parcalar', baslik: 'Hatalı parçalar', ekran: HataliParcalar, sayac: HataliParcalarSayaci },
  { anahtar: 'bakilacak-isler', baslik: 'Bakılacak işler', ekran: BakilacakIslerYuvasi, sayac: null },
  { anahtar: 'lot-kabul', baslik: 'Lot kabul (AQL)', ekran: LotKabul, sayac: LotKabulSayaci },
  { anahtar: 'parcalar', baslik: 'Parçalar', ekran: Parcalar, sayac: ParcalarSayaci, menusuListede: true },
  { anahtar: 'resimler', baslik: 'Resim ve modeller', ekran: ResimVeModellerSayfasi, sayac: ResimVeModellerSayaci, kendiUstu: true },
  { anahtar: 'uygunsuzluklar', baslik: 'Uygunsuzluk', ekran: Uygunsuzluklar, sayac: UygunsuzluklarSayaci, menusuListede: true },
  { anahtar: 'cihazlar', baslik: 'Ölçü aletleri', ekran: Cihazlar, sayac: CihazlarSayaci, sekmeli: true },
  { anahtar: 'alet-turleri', baslik: 'Alet türleri', ekran: AletTurleriGorunumu, sayac: null, sekmeli: true },
  { anahtar: 'kayitlar', baslik: 'Kayıtlar', ekran: Kayitlar, sayac: KayitlarSayaci, menusuListede: true },
  { anahtar: 'is-emirleri', baslik: 'Üretim emirleri', ekran: IsEmirleri, sayac: IsEmirleriSayaci, menusuListede: true },
  { anahtar: 'gostergeler', baslik: 'Göstergeler', ekran: Gostergeler, sayac: GostergelerSayaci, menusuListede: true },
];

export const KOK_YOL = '/kalite-merkezi';
export const gorunumYolu = (g: KmGorunum): string => (g === 'bugun' ? KOK_YOL : `${KOK_YOL}/${g}`);
export const STUDYO_YOLU = gorunumYolu('resimler');
export const OLCU_ALETLERI_YOLU = gorunumYolu('cihazlar');
export const studyoYolu = (malzemeNo?: number): string => (malzemeNo === undefined ? STUDYO_YOLU : `${STUDYO_YOLU}?parca=${String(malzemeNo)}`);
export const gorunumTanimi = (g: string | undefined): KmGorunumTanimi | undefined => GORUNUMLER.find((x) => x.anahtar === (g ?? 'bugun'));

// Açık görünümün bölümündeki sekmeler, menüdeki sırayla. Kişi menüde göremediği görünümün sekmesini de görmez.
export function bolumSekmeleri(acik: KmGorunum, gorur: (islem: Islem) => boolean): readonly KmGorunumTanimi[] {
  if (gorunumTanimi(acik)?.sekmeli !== true) return [];
  const grup = KALITE_MERKEZI_IKINCI_MENU.gruplar.find((g) => g.maddeler.some((m) => m.yol === gorunumYolu(acik)));
  return (grup?.maddeler ?? []).flatMap((m): readonly KmGorunumTanimi[] => {
    const t = GORUNUMLER.find((x) => gorunumYolu(x.anahtar) === m.yol);
    return t?.sekmeli === true && [m.islem, ...('veya' in m ? m.veya : [])].some(gorur) ? [t] : [];
  });
}
