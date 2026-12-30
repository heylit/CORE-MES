import { ISLEMLER } from '#paylasilan/islemler.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { AKIS } from './yetki-beklentisi/akis.ts';
import { ARKON } from './yetki-beklentisi/arkon.ts';
import { ATOLYE } from './yetki-beklentisi/atolye.ts';
import { AYARLAR } from './yetki-beklentisi/ayarlar.ts';
import { BELGE_MERKEZI } from './yetki-beklentisi/belge-merkezi.ts';
import { BILDIRIM } from './yetki-beklentisi/bildirim.ts';
import { CIZELGE } from './yetki-beklentisi/cizelge.ts';
import { CNC_KURULUM } from './yetki-beklentisi/cnc-kurulum.ts';
import { DEGISIKLIK_YONETIMI } from './yetki-beklentisi/degisiklik-yonetimi.ts';
import { DENETIM } from './yetki-beklentisi/denetim.ts';
import { DENETIM_HAZIRLIK } from './yetki-beklentisi/denetim-hazirlik.ts';
import { DURUS_NEDENLERI } from './yetki-beklentisi/durus-nedenleri.ts';
import { ETIKET_MERKEZI } from './yetki-beklentisi/etiket-merkezi.ts';
import { FINANS } from './yetki-beklentisi/finans.ts';
import { FORMLAR } from './yetki-beklentisi/formlar.ts';
import { GEOMETRI } from './yetki-beklentisi/geometri.ts';
import { IDARI_ISLER } from './yetki-beklentisi/idari-isler.ts';
import { IK } from './yetki-beklentisi/ik.ts';
import { IMZA_YETKILERI } from './yetki-beklentisi/imza-yetkileri.ts';
import { ISTASYONLAR } from './yetki-beklentisi/istasyonlar.ts';
import { KALIBRASYON } from './yetki-beklentisi/kalibrasyon.ts';
import { KALITE_MERKEZI } from './yetki-beklentisi/kalite-merkezi.ts';
import { KISILER } from './yetki-beklentisi/kisiler.ts';
import { KUYRUK } from './yetki-beklentisi/kuyruk.ts';
import { LOGO } from './yetki-beklentisi/logo.ts';
import { MALZEME_IZI } from './yetki-beklentisi/malzeme-izi.ts';
import { MALZEMELER } from './yetki-beklentisi/malzemeler.ts';
import { MARKALAMA } from './yetki-beklentisi/markalama.ts';
import { MATRIS } from './yetki-beklentisi/matris.ts';
import { MESAI } from './yetki-beklentisi/mesai.ts';
import { MESAJ } from './yetki-beklentisi/mesaj.ts';
import { MUSTERI_TEDARIKCI } from './yetki-beklentisi/musteri-tedarikci.ts';
import { NIZAMIYE } from './yetki-beklentisi/nizamiye.ts';
import { OEE } from './yetki-beklentisi/oee.ts';
import { ORTAK_DOSYALAR } from './yetki-beklentisi/ortak-dosyalar.ts';
import { PANO } from './yetki-beklentisi/pano.ts';
import { PLAN } from './yetki-beklentisi/plan.ts';
import { PORTAL } from './yetki-beklentisi/portal.ts';
import { PROFIL } from './yetki-beklentisi/profil.ts';
import { PROJELER } from './yetki-beklentisi/projeler.ts';
import { PROSES } from './yetki-beklentisi/proses.ts';
import { RECETE_ROTA } from './yetki-beklentisi/recete-rota.ts';
import { ROTA } from './yetki-beklentisi/rota.ts';
import { SAAT } from './yetki-beklentisi/saat.ts';
import { SATIN_ALMA } from './yetki-beklentisi/satin-alma.ts';
import { SEVKIYAT } from './yetki-beklentisi/sevkiyat.ts';
import { SIPARISLER } from './yetki-beklentisi/siparisler.ts';
import { SMARTES } from './yetki-beklentisi/smartes.ts';
import { STOK } from './yetki-beklentisi/stok.ts';
import { TAKIMHANE } from './yetki-beklentisi/takimhane.ts';
import { TAKVIM } from './yetki-beklentisi/takvim.ts';
import { TERMINAL } from './yetki-beklentisi/terminal.ts';
import { TOPLANTILAR } from './yetki-beklentisi/toplantilar.ts';
import { URETIM_EMIRLERI } from './yetki-beklentisi/uretim-emirleri.ts';
import { VARDIYA } from './yetki-beklentisi/vardiya.ts';
import { ROL_ADLARI } from './yetki-beklentisi/roller.ts';
import type { RolParcasi } from './yetki-beklentisi/tur.ts';

// Onaylı rol x işlem matrisi: yetki testlerinin tek beklentisi. Rol göçleri bunu veritabanına yazar, `kurulum/yetki-matrisi.md`
// okunur hâlidir; üçünün aynı olduğunu `araclar/yetki-matrisi.test.ts` ölçer. Testler rol işlem listesini kendileri tutmaz,
// buradan alır: matris değişince yalnız bu dosya, göç ve belge değişir. Matris yalnız kullanıcı kararıyla değişir.

export interface BeklenenRol {
  readonly ad: string;
  readonly islemler: readonly Islem[];
}

// Bayraklı rol satır taşımaz, kayıtlı her işlemi alır.
export const YONETICI_ROLU = { kod: 'yonetici', ad: 'Sistem Yöneticisi' } as const;

// Modül başına parça (araclar/yetki-beklentisi/<modül>.ts): iki iş farklı modülün yetkisini değiştirince aynı satırda çakışmaz.
// Yeni modülün parçası bu listeye eklenir; parçadaki işlemin modülü yetki-matrisi.test.ts ile denetlenir.
export const ROL_PARCALARI: Readonly<Record<string, RolParcasi>> = {
  akis: AKIS,
  arkon: ARKON,
  atolye: ATOLYE,
  ayarlar: AYARLAR,
  'belge-merkezi': BELGE_MERKEZI,
  bildirim: BILDIRIM,
  cizelge: CIZELGE,
  'cnc-kurulum': CNC_KURULUM,
  'degisiklik-yonetimi': DEGISIKLIK_YONETIMI,
  denetim: DENETIM,
  'denetim-hazirlik': DENETIM_HAZIRLIK,
  'durus-nedenleri': DURUS_NEDENLERI,
  'etiket-merkezi': ETIKET_MERKEZI,
  finans: FINANS,
  formlar: FORMLAR,
  geometri: GEOMETRI,
  'idari-isler': IDARI_ISLER,
  ik: IK,
  'imza-yetkileri': IMZA_YETKILERI,
  istasyonlar: ISTASYONLAR,
  kalibrasyon: KALIBRASYON,
  'kalite-merkezi': KALITE_MERKEZI,
  kisiler: KISILER,
  kuyruk: KUYRUK,
  logo: LOGO,
  'malzeme-izi': MALZEME_IZI,
  malzemeler: MALZEMELER,
  markalama: MARKALAMA,
  matris: MATRIS,
  mesai: MESAI,
  mesaj: MESAJ,
  'musteri-tedarikci': MUSTERI_TEDARIKCI,
  nizamiye: NIZAMIYE,
  oee: OEE,
  'ortak-dosyalar': ORTAK_DOSYALAR,
  pano: PANO,
  plan: PLAN,
  portal: PORTAL,
  profil: PROFIL,
  projeler: PROJELER,
  proses: PROSES,
  'recete-rota': RECETE_ROTA,
  rota: ROTA,
  saat: SAAT,
  'satin-alma': SATIN_ALMA,
  sevkiyat: SEVKIYAT,
  siparisler: SIPARISLER,
  smartes: SMARTES,
  stok: STOK,
  takimhane: TAKIMHANE,
  takvim: TAKVIM,
  terminal: TERMINAL,
  toplantilar: TOPLANTILAR,
  'uretim-emirleri': URETIM_EMIRLERI,
  vardiya: VARDIYA,
};

type YerlesikRol = keyof typeof ROL_ADLARI;
// Rolün işlemleri parça sırasıyla birleşir; sıra anlamsızdır (rolunIslemleri sıralar, testler küme karşılaştırır).
const rolKur = (kod: YerlesikRol): BeklenenRol => ({ ad: ROL_ADLARI[kod], islemler: Object.values(ROL_PARCALARI).flatMap((p) => p[kod] ?? []) });
export const ROL_MATRISI: Readonly<Record<YerlesikRol, BeklenenRol>> = {
  bakim: rolKur('bakim'),
  cam: rolKur('cam'),
  depo: rolKur('depo'),
  genel_mudur: rolKur('genel_mudur'),
  genel_mudur_yardimcisi: rolKur('genel_mudur_yardimcisi'),
  guvenlik_gorevlisi: rolKur('guvenlik_gorevlisi'),
  idari_isler: rolKur('idari_isler'),
  insan_kaynaklari: rolKur('insan_kaynaklari'),
  kalite: rolKur('kalite'),
  markalama_gorevlisi: rolKur('markalama_gorevlisi'),
  mudur: rolKur('mudur'),
  muhasebe_finans: rolKur('muhasebe_finans'),
  operator: rolKur('operator'),
  planlama_muduru: rolKur('planlama_muduru'),
  planlama_proje: rolKur('planlama_proje'),
  proses_muhendisi: rolKur('proses_muhendisi'),
  satin_alma: rolKur('satin_alma'),
  satin_alma_muduru: rolKur('satin_alma_muduru'),
  satis: rolKur('satis'),
  sevkiyat: rolKur('sevkiyat'),
  takimhane_operatoru: rolKur('takimhane_operatoru'),
  uretim_muduru: rolKur('uretim_muduru'),
  vardiya_sorumlusu: rolKur('vardiya_sorumlusu'),
};

export type RolKodu = keyof typeof ROL_MATRISI | typeof YONETICI_ROLU.kod;

// Hiçbir role verilmez; yalnız bayraklı yönetici yapar.
export const YALNIZ_YONETICIDE: readonly Islem[] = [
  'arkon.yonetici', 'degisiklik-yonetimi.ccb-karar', 'denetim.govde-oku', 'finans.onay-ayar', 'formlar.ayar-yaz', 'guvenlik.oku', 'guvenlik.yonet', 'kalite-merkezi.kurul-yerine',
  'kisiler.parola-degistir', 'kisiler.rol-yonet',
  'logo.birim-seti-yaz', 'mesaj.yonet', 'oturum.ortak-cihaz', 'plan.baslamis-diz', 'saglik.ayrinti-oku', 'sayfa.guvenlik', 'sevkiyat.sofor-kimlik-oku', 'sayfa.tezgah-baglantisi', 'smartes.esleme-yaz',
];

export const ROL_KODLARI: readonly RolKodu[] = [YONETICI_ROLU.kod, ...(Object.keys(ROL_MATRISI) as (keyof typeof ROL_MATRISI)[])];

export const rolKoduMu = (deger: string): deger is RolKodu => (ROL_KODLARI as readonly string[]).includes(deger);

// O rolle giren kişinin girişte alacağı işlemler, sıralı ve kopya.
export function rolunIslemleri(kod: RolKodu): Islem[] {
  return kod === YONETICI_ROLU.kod ? [...ISLEMLER].sort() : [...ROL_MATRISI[kod].islemler].sort();
}

// Birden çok rolün birleşimi: kişinin yetkisi rollerinin birleşimidir.
export function rollerinIslemleri(...kodlar: RolKodu[]): Islem[] {
  return [...new Set(kodlar.flatMap(rolunIslemleri))].sort();
}
