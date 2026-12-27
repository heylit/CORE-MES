import type { ComponentType } from 'react';
import type { KatalogTuru } from '#paylasilan/sozlesme/malzemeler.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { LogoGonderimi } from '../LogoGonderimi.tsx';
import { Alternatifler } from './alternatifler/index.tsx';
import { AyarlarSayfasi } from './ayarlar-sayfasi/index.tsx';
import { Arsiv } from './arsiv/index.tsx';
import { Katalog } from './katalog/index.tsx';
import { Kilavuz } from './kilavuz/index.tsx';
import { YeniKart } from './sihirbaz/index.tsx';
import { TopluEkle } from './toplu/index.tsx';
import type { KatalogOrtami } from './tipler.ts';
import type { MalzemeYetkisi } from './yetki.ts';

// Yeni ekran menünün adresindedir (572, 527 1 a): bölüm yolları ikinci menünün yollarıdır (`/malzemeler`, `/malzemeler/yeni` ...).
export const YENI_KOK = '/malzemeler';

// `revizyon`: yeni revizyonun kopyalanacağı kart (ailenin yürürlükteki kartı); `ana`: kaydedilince altına bağlanacağı ana kart (3438 a).
// `bolum`: düzenlenecek kart bu adımda açılır (kart sayfasındaki bölüm kalemi).
// `metin`: katalogda aranıp bulunamayan metin; anlaşılan bilgiler yeni karta dolu gelir.
export interface YeniKartSecenegi { kart?: string; bolum?: string; metin?: string; kopya?: string; tur?: KatalogTuru; revizyon?: string; ana?: string }
export type DisSayfa = 'operasyon-tipleri' | 'rota-sablonlari' | 'urun-rotalari';

export interface Gezinti {
  // sekme: malzeme sayfasında açılacak sekme (4520 a: alternatif kaydedilince Alternatifler).
  katalog: (kimlik?: string, sekme?: 'alternatifler') => void;
  yeniKart: (s?: YeniKartSecenegi) => void;
  ayarlar: (bolum?: string) => void;
  kilavuz: () => void;
  disari: (anahtar: DisSayfa) => void;
  // Kart nolarıyla Etiket Merkezi'ni açar; adres kurulamazsa (geçerli no yok, sınır aşıldı) false döner.
  etiketMerkezi: (nolar: readonly number[]) => boolean;
}

export interface EkranOzellikleri {
  ortam: KatalogOrtami;
  yetki: MalzemeYetkisi;
  git: Gezinti;
}

export type Bolum = 'katalog' | 'kart' | 'toplu' | 'arsiv' | 'alternatif' | 'ayarlar' | 'logo' | 'kilavuz';

export interface BolumTanimi {
  anahtar: Bolum;
  baslik: string;
  simge: SimgeAdi;
  // Kök bölüm adres parçası almaz.
  yol: string;
  ekran: ComponentType<EkranOzellikleri>;
  gorur: (y: MalzemeYetkisi) => boolean;
}

// Sıra ve adlar ikinci menüyle aynıdır (paylasilan/sayfalar/malzemeler.ts); yeni kartı yalnız yazabilen görür.
// Logo gönderimi prototipte yoktur, kabuğun kendi sayfasıdır (kart #232); sekmede aynı sayfa değişmeden açılır (497/6 a).
export const BOLUMLER: readonly BolumTanimi[] = [
  { anahtar: 'kart', baslik: 'Yeni kart', simge: 'plus', yol: 'yeni', ekran: YeniKart, gorur: (y) => y.yaz },
  { anahtar: 'toplu', baslik: 'Toplu ekle', simge: 'grid', yol: 'toplu', ekran: TopluEkle, gorur: (y) => y.yaz },
  { anahtar: 'katalog', baslik: 'Katalog', simge: 'list', yol: '', ekran: Katalog, gorur: (y) => y.oku },
  // Arşiv (2114c): silinen kartları okuyan görür; geri getirme ve kalıcı silme düğmeleri yalnız onaycıda.
  { anahtar: 'arsiv', baslik: 'Arşiv', simge: 'box', yol: 'arsiv', ekran: Arsiv, gorur: (y) => y.oku },
  // 3437: kabul sınırları ve muadiller; düzenleme yalnız tanım yazanda.
  { anahtar: 'alternatif', baslik: 'İkame ve alternatifler', simge: 'layers', yol: 'alternatifler', ekran: Alternatifler, gorur: (y) => y.oku },
  // 4520 a: listeler, onay-kod-QR, Logo gönderimi, silinen kartlar ve kılavuz tek sayfada; eski adresleri kabuk bu sayfanın bölümüne yönlendirir.
  { anahtar: 'ayarlar', baslik: 'Ayarlar', simge: 'gear', yol: 'ayarlar', ekran: AyarlarSayfasi, gorur: (y) => y.oku },
  { anahtar: 'logo', baslik: 'Logo gönderimi', simge: 'upload', yol: 'logo', ekran: LogoGonderimi, gorur: (y) => y.oku },
  { anahtar: 'kilavuz', baslik: 'Kılavuz', simge: 'eye', yol: 'kilavuz', ekran: Kilavuz, gorur: (y) => y.oku },
];

export function bolumYolu(b: Bolum): string {
  const t = BOLUMLER.find((x) => x.anahtar === b);
  return t && t.yol !== '' ? `${YENI_KOK}/${t.yol}` : YENI_KOK;
}

export function adrestekiBolum(parca: string | undefined): Bolum | null {
  if (parca === undefined || parca === '') return 'katalog';
  return BOLUMLER.find((x) => x.yol === parca)?.anahtar ?? null;
}
