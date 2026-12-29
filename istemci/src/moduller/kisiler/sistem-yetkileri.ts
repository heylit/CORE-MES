import { ETKISIZ_ISLEMLER, VERI_ISLEMLERI, type VeriIslemi } from '#paylasilan/islemler.ts';
import { grupAdi, islemAdi, islemGrubu } from '#paylasilan/islem-adlari.ts';

// Sistem yetkileri (RACI, 4100 a "Ayrı sekme"): harfler rol yetkilerinden okunur, elle yazılmaz. Onaylama işini veren yetki A,
// uygulama işini veren yetki R sayılır; görme (okuma) yetkileri iş değildir, gösterilmez. Yetki burada değişmez (Yetkiler ekranı).
export type IsTuru = 'onay' | 'uygulama';

// Onaylama işleri tek listede durur; adında "onay" geçip onay olmayanlar (eşik ayarı, onaya gönderme) bilerek dışarıdadır.
export const ONAY_ISLEMLERI: readonly VeriIslemi[] = [
  'belge-merkezi.yayinla', 'belge-merkezi.yonetim-yayimla', 'cnc-kurulum.hazirlik-onayla', 'degisiklik-yonetimi.musteri-onayi', 'degisiklik-yonetimi.yayinla',
  'degisiklik-yonetimi.fai-onayla', 'degisiklik-yonetimi.konfigurasyon-kilitle', 'ik.izin-onay', 'ik.devam-onay', 'ik.pozisyon-onay',
  'finans.onay', 'kalite-merkezi.onayla', 'malzemeler.onayla', 'proses.nc-onayla', 'proses.sop-onayla', 'plan.kilitle', 'plan.canliya-al',
  'rota.onayla', 'rota.sartname-yayinla', 'satin-alma.onayla', 'satin-alma.planlama-onayi', 'sevkiyat.onayla', 'siparisler.onayla', 'siparisler.iskonto-onayla',
  'siparisler.termin-onayla', 'smartes.adet-onayla', 'stok.eksi-onayla', 'stok.skt-onayla', 'stok.sayim-onayla', 'formlar.onayla',
  'uretim-emirleri.kapanis-kalite', 'uretim-emirleri.kapanis-onay',
];

const okumaMi = (islem: string): boolean => /(^|-)oku$/.test(islem.split('.')[1] ?? '');

export interface SistemIsi { islem: VeriIslemi; ad: string; modul: string; modulAdi: string; tur: IsTuru }

export const SISTEM_ISLERI: readonly SistemIsi[] = VERI_ISLEMLERI
  .filter((i) => !ETKISIZ_ISLEMLER.includes(i) && !okumaMi(i))
  .map((i) => ({ islem: i, ad: islemAdi(i), modul: islemGrubu(i), modulAdi: grupAdi(islemGrubu(i)), tur: ONAY_ISLEMLERI.includes(i) ? 'onay' : 'uygulama' }));

export const harfi = (tur: IsTuru): 'A' | 'R' => (tur === 'onay' ? 'A' : 'R');

// Onaylama yetkisi değişirken ve telefonda (yanlış dokunma kolay) önce sorulur; ötekiler hemen değişir ve geri alınabilir (4872 madde 26 a).
export const degisimSorulurMu = (tur: IsTuru, telefon: boolean): boolean => tur === 'onay' || telefon;

// Bayraklı (bütün işlemler) rol her işi verir; matrise girerse her satır onunla dolar ve kimin neyi yaptığı görünmez.
export function matrisRolleri<R extends { yonetici: boolean | null }>(roller: readonly R[]): R[] {
  return roller.filter((r) => r.yonetici !== true);
}

// Onaylama işi olup hiçbir (bayraksız) rolde bulunmayan işler: onu yalnız yönetici yapabilir.
export function onaylayaniYok(isler: readonly SistemIsi[], roller: readonly { islemler: readonly string[] }[]): SistemIsi[] {
  return isler.filter((i) => i.tur === 'onay' && !roller.some((r) => r.islemler.includes(i.islem)));
}
