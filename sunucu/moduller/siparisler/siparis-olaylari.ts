import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';

// Sipariş onaylandı (286 b): stüdyodan açılan acil siparişin emrini plan açar. Plan bu modülü okur; bu modül onu ithal etseydi
// modüller döngüye girerdi. Bu yüzden dinleyici kendini kaydeder (emir-olaylari.ts kalıbı). Olay onayla aynı işlemde verilir;
// dinleyicinin reddi onayı da geri alır ve hatası çağırana döner.
export interface SiparisOnaylandiOlayi {
  siparisId: number;
  kullanici: Kullanici;
  // 3272: onay penceresinde değiştirilen proje numarası; verilmezse proje sipariş numarasından açılır.
  projeKodu?: string | undefined;
  // 4020 c: onay penceresinde seçilen var olan proje; verilirse yeni proje açılmaz.
  projeId?: number | undefined;
  // 4763: onaylı siparişe sonradan eklenen kalemler; verilirse yalnız onların emri açılır, eski kalemlerinkine dokunulmaz.
  yalnizKalemler?: readonly number[] | undefined;
  // 5666: onay penceresinde alt parça için yapılan seçim; seçilmeyen parçada varsayılan geçerlidir.
  altParcaSecimleri?: readonly { kalemId: number; partiId: number | null; malzemeNo: number; secim: 'uret' | 'stok' }[] | undefined;
  // Dinleyicinin onayı durdurmayan uyarıları; onaylayana cevapla döner.
  uyarilar?: string[] | undefined;
}

// 3272-3 a: onayı geri alınan ve iptal edilen sipariş. Üretim emirleri kendiliğinden açılmış, işi başlamamış emri bu olaylarla
// siparişten çözer ya da iptal eder; kural ve işlem onundur. Olay durum değişikliğiyle aynı işlemde verilir.
export interface SiparisDurumOlayi {
  siparisId: number;
  kullanici: Kullanici;
  // 4895: yeni sürümde adedi artan kalemler; depo ayırması yalnız bunlarda büyür.
  adediArtanlar?: readonly number[] | undefined;
}

// 5819: kapanan siparişte iptal edilen emirlerin numarasını dinleyici yazar; kapatana cevapla döner.
export interface SiparisKapandiOlayi extends SiparisDurumOlayi { iptalEdilenEmirler: string[] }

type Dinleyici<O> = (db: Db, olay: O) => Promise<void>;
export type SiparisOnaylandiDinleyicisi = Dinleyici<SiparisOnaylandiOlayi>;
export type SiparisDurumDinleyicisi = Dinleyici<SiparisDurumOlayi>;

// Dönen işlev kaydı kaldırır (testler kendi dinleyicisini bırakır).
function olay<O>(): { dinle: (d: Dinleyici<O>) => () => void; bildir: (db: Db, o: O) => Promise<void> } {
  const dinleyiciler: Dinleyici<O>[] = [];
  return {
    dinle: (d) => {
      dinleyiciler.push(d);
      return () => {
        const i = dinleyiciler.indexOf(d);
        if (i >= 0) dinleyiciler.splice(i, 1);
      };
    },
    bildir: async (db, o) => { for (const d of [...dinleyiciler]) await d(db, o); },
  };
}

// Kişinin yalnız kimliği taşınır: iade kararını değiştiren stok hareketi kişinin yetkilerini bilmez.
export type SiparisDegistiOlayi = Omit<SiparisDurumOlayi, 'kullanici'> & { kullanici: Pick<Kullanici, 'id'> };

const onaylandi = olay<SiparisOnaylandiOlayi>();
const onayiGeriAlindi = olay<SiparisDurumOlayi>();
const iptalEdildi = olay<SiparisDurumOlayi>();
const kapandi = olay<SiparisKapandiOlayi>();

export const siparisOnaylandiDinle = onaylandi.dinle;
export const siparisOnaylandiBildir = onaylandi.bildir;
export const siparisOnayiGeriAlindiDinle = onayiGeriAlindi.dinle;
export const siparisOnayiGeriAlindiBildir = onayiGeriAlindi.bildir;
export const siparisIptalEdildiDinle = iptalEdildi.dinle;
export const siparisIptalEdildiBildir = iptalEdildi.bildir;
export const siparisKapandiDinle = kapandi.dinle;
export const siparisKapandiBildir = kapandi.bildir;

// Sipariş değişti (2067, kart 3288-2): açılış, düzenleme ve her durum geçişi aynı işlemde verilir; Ortak Dosyalar siparişin klasörünü
// açar, adını ve arşiv durumunu eşitler. Dinleyici güncel kaydı kendisi okur.
const degisti = olay<SiparisDegistiOlayi>();
export const siparisDegistiDinle = degisti.dinle;
export const siparisDegistiBildir = degisti.bildir;

// 3427-4 a: onaylı sipariş yeni sürümle düzenlendi (SIP-40). Termin değişmiş olabilir: bağlı proje bitişi ve başlamamış emir teslimi
// onaydaki dinleyicilerle kayar. Olay sürümle aynı işlemde verilir.
const revizeEdildi = olay<SiparisDurumOlayi>();

// 3829 dilim 2b: RFQ açıldı, düzenlendi ya da iptal edildi; Ortak Dosyalar RFQ'nun belge klasörünü açar, adını ve arşivini eşitler.
// Olay yazmayla aynı işlemde verilir; dinleyici güncel kaydı kendisi okur.
export interface RfqOlayi { rfqId: number; kullanici: Kullanici }
const rfqDegisti = olay<RfqOlayi>();
export const rfqDegistiDinle = rfqDegisti.dinle;
export const rfqDegistiBildir = rfqDegisti.bildir;
export const siparisRevizeEdildiDinle = revizeEdildi.dinle;
export const siparisRevizeEdildiBildir = revizeEdildi.bildir;
