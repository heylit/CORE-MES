// Operatör ekranının kayıt biçimi Arkon'un ortak modelidir (arkon/shared/model.ts): iş (Order) paket, sonuç ve ekran durumunun birleşimidir.
// Modelde `any` kalan alanlar (kararlar, hazırlık işaretleri, istasyon kaydı) burada tiplenir; kayıttaki değer olduğu gibi kalır.
import type { Meas, OlcuIzi, Order, Pkg, PlanItem, Result, SampleRequest } from '../hazirlik/tipler.ts';
import type { Olcen, Ton } from '../hazirlik/tipler.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';

export type { Meas, OlcuIzi, Order, Pkg, PlanItem, Result, SampleRequest, Olcen, Ton };

export type IsDurumu = Order['state'];

// Kalite kararı: numune sonucu gelince işe yazılır; ret kartı "Anladım" denene dek görünür.
// km: karar Kalite Merkezi'nin ilk parça reddidir; terminal durdurmaz, uyarır (559 2).
export interface KaliteKarari { status: string; bad?: string; note?: string; at: number; ack?: boolean; km?: boolean }

// Ekrandaki iş: paket ve sonuçla birleşmiş iş emri.
export interface Is extends Order {
  pkg?: Pkg;
  meas?: Record<string, Meas>;
  lastDecision?: KaliteKarari | null;
  // 4272: operatör hazırlığının x/y'si (sunucudan; terminal ekler, saklanmaz).
  hazirlik?: { x: number; y: number } | undefined;
  toolEvt?: number;
  acks?: Record<string, UyariOnayi>;
  kart?: number | null;
  // 4695: CORE'un bitişi en son geri aldığı an (sonuç belgesinden); yeni bir geri alma ekranda biten işi yeniden açar.
  geriAlma?: number | null;
  // Hazırlık sürerken duruldu: iş `setup` kalır, başlamamıştır; Hazırlığa devam ile döner.
  hazirlikDurdu?: boolean;
  // 3337-2 a: kart yokken yetkilinin yazdığı kartsız başlatma gerekçesi; başlatma kaydıyla sunucuya gider.
  // 4706: kartı kişi okutmadı ya da seçmedi, terminal istasyondaki tek malzemeden buldu.
  kartSistemden?: boolean;
  kartsizGerekce?: string | null;
  // 3771 a: yetkilinin telefondan verdiği kartsız başlatma izni; başlatma kaydıyla sunucuya gider, sunucu bir kez kullandırır.
  kartsizIzinId?: number | null;
}

export interface UyariOnayi { at: number; by: string; cnt: number; k: number; v?: number | undefined }

export interface SiradakiKontrol { v: number; u: 'parça' | 'dk'; b: PlanItem; who: Olcen }
export interface KontrolTakvimi { due: PlanItem[]; next: SiradakiKontrol | null; who: Record<number, Olcen>; why: Record<number, string> }

export type GorevEylemi =
  | 'start' | 'resume' | 'restart' | 'pause' | 'setup' | 'stop' | 'finish' | 'tool' | 'warns' | 'drawing' | 'st' | 'measure' | 'call'
  | 'prepnext' | 'ack' | 'sample' | 'next' | 'yeniden-ac' | 'ayir' | 'malzeme' | 'madde' | 'talimat';

// "Şimdi" kartı: işin o an beklediği adım ve düğmesi.
export interface Gorev {
  tone: Ton; icon: SimgeAdi; t: string; d: string;
  act?: GorevEylemi | null; btn?: string | null; act2?: GorevEylemi; btn2?: string;
  pulse?: boolean; quiet?: boolean; key?: string; dismiss?: boolean; toolId?: string; id?: number;
  // 3718 a: numune yolu adımları (tamamlanan tikli, geçerli vurgulu, bekleyen soluk); `d` yalnız ayrıntıyı taşır.
  adimlar?: readonly { ad: string; durum: 'bitti' | 'simdi' | 'bekliyor' }[];
}

// tmi: kontrol planında ilk parça ölçüsü yok ama TMI adımda ilk parça kararı istiyor (paketin `tmi.ilkParcaGerekli`); sağlam sayım TMI'de
// karar bekler, tablet ölçü istemez, yalnız söyler.
export interface IlkParcaDurumu { acik: boolean; yeniden?: boolean; sayilan: number; kararBekleyen?: number | null; tmi?: boolean }

// Çağrı takibi (Andon): aşama 0 çağrıldı, 1 alındı, 2 yolda, 3 geldi.
// hal: operatörün iletisinin sunucudaki sonucu; 'kuyrukta' bağlantı bekler. cid yeniden göndermede aynı kalır.
export type CagriIletisiHali = 'gidiyor' | 'kuyrukta' | 'gitti' | 'gitmedi';
export interface CagriIletisi { from: 'sys' | 'me' | 'them'; text: string; at: number; cid?: string; hal?: CagriIletisiHali; neden?: string | null; sessiz?: boolean }
export interface Cagri {
  k: string; l: string; d: string; eta: number; t0: number; stage: number; who: string | null; note: string | null;
  times: number[]; msgs: CagriIletisi[]; esc?: boolean;
}

// Durum çizgisinin parçası (eski ekranda segs): f ve t vardiya dakikasıdır, n duruş nedeni.
// is: dilimin işi (`siraAnahtari`). hazirligaDonus: duran hazırlığa bu ekranda dönüldü.
export interface DurumParcasi { f: number; t: number; s: string; n?: string | null | undefined; is?: string; hazirligaDonus?: boolean }

export type { SampleRequest as NumuneIstegi };

// 564 1 b, 600 a: kalite istasyonuna gelen numune; `kaliteIstasyonu` (istasyon kodu) yalnız sunucudan gelir.
export type KaliteNumunesi = SampleRequest & { kaliteIstasyonu?: string };

// 564 6 a, 600 a: kalite istasyonunun lot kararı sonuç belgesinin `lotKarari` alanıdır; `kayit` Kalite Merkezi'nin lot kaydıdır (sunucu yazar).
export type LotSinifi = 'Kritik' | 'Majör' | 'Minör';
export interface LotKarari {
  karar: 'kabul' | 'ret'; bulunan: Record<LotSinifi, number | null>; not?: string | null; at: number; by?: string;
  kayit?: { no: string; karar: 'Kabul' | 'Ret'; redde?: string; adet?: number; serbest?: string; uyari?: string };
  // 4816: reddedilen lotun yeniden kararı: kişinin gördüğü ret kaydı ve baktığı lot adedi (sunucu ikisini de denetler).
  yeniden?: string; N?: number;
}
