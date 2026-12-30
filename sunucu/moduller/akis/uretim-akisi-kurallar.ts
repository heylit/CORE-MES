import type {
  UretimAkisiAsamasi, UretimAkisiKaynagi, UretimAkisiSahibi, UretimAkisiSatiri, UretimAkisiSonucu, UretimAkisiStokDuzeltmesi, UretimAkisiYerSecimi,
  UretimAkisiYerTuru,
} from '#paylasilan/sozlesme/uretim-akisi.ts';
import {
  SORUNLU_SONUCLAR, URETIM_AKISI_ASAMA_ADLARI, URETIM_AKISI_ASAMALARI, URETIM_AKISI_KAYNAK_ADLARI, URETIM_AKISI_SAHIP_ADLARI, URETIM_AKISI_SONUC_ADLARI,
  URETIM_AKISI_EMIRSIZ, URETIM_AKISI_SUZULEN_SUTUNLAR,
} from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { UretimAkisiSiralananSutun, UretimAkisiSuzulenSutun } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { kararOlayiMi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { BEKLEME_NEDENI_ADLARI, GECIS_KURALI_ADI, OPERASYONA_OZGU_MADDE_ADI, TALIMAT_OKUNDU } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimStatusu, HazirlikMaddesi, KapanisMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { aramaMetni } from './kurallar.ts';
import { tesisGunBasi, tesisSaati } from '#paylasilan/tesis-zamani.ts';

// 4218 dilim 1: üretim akışı satırının saf kuralları. Kaynak satır üretim emirleri modülünün defterlerinden gelir
// (başlat/bitir, olay, sayım, reddedilen komut); adlar çözülmüş olarak verilir.

export type KaynakTuru =
  | 'baslat' | 'bitir' | 'duraklat' | 'durdur' | 'devam' | 'ayar'
  | 'saglam' | 'hurda' | 'duzeltme' | 'karar_bekliyor' | 'bekleyen_azaltma' | 'kalite_onay' | 'kalite_red' | 'kalite_ayirma' | 'ret';

export interface AdliKimlik { id: number; ad: string }

// 4274: reddedilen elle girişin girilen değerleri (Üretim Emirleri ret izinden).
export interface RetGirilen { baslangic?: string; bitis?: string; saglam?: number; hurda?: number }

export interface AkisKaynagi {
  id: string;
  tur: KaynakTuru;
  zaman: string;
  emir: { id: number; no: string } | null;
  parca: { no: string; ad: string } | null;
  adim: { id: number; opNo: number; ad: string } | null;
  makine: AdliKimlik | null;
  istasyon: AdliKimlik | null;
  ureten: AdliKimlik | null;
  adet: number | null;
  kaynak: string | null;
  // 5425: karar bekleyen sayımda kararı hâlâ verilmemiş ve sonradan azaltılmış adet.
  bekleyen?: number;
  azaltilan?: number;
  // 4276: çalışan adımın başlama anı; yoksa boş.
  adimBaslama?: string | null;
  // 4276: saatsiz elle sayım.
  saatsiz?: boolean;
  // 4401 D1: nötrlenmiş sayım satırının (son düzeltmesi adedi 0'a indirdi) düzeltme nedeni.
  notrNedeni?: string | null;
  // 4695: bitirme satırının bitişi sonradan geri alındı.
  bitisGeriAlindi?: boolean;
  // 4676: SmartES kullanıcısının CORE kişisi bulunamadığı için ayardaki kişiyle yazılan kaydın notu.
  yedekKisiNotu?: string | null;
  // Duruş ya da hurda nedeninin adı.
  nedenAdi: string | null;
  ret: { kod: string; neden: string; modul: string; yol: string; girilen?: RetGirilen | null } | null;
}

// Sahiplik reddinin iletileri (4219 D4): sahibi modülün sabitleridir, servis verir.
export interface SahiplikIletileri { smartes: string; terminal: string }

const ISLEM_ADLARI: Readonly<Record<Exclude<KaynakTuru, 'ret'>, string>> = {
  baslat: 'Başlatıldı', bitir: 'Çalışma', duraklat: 'Duraklatıldı', durdur: 'Durduruldu', devam: 'Devam edildi', ayar: 'Ayar',
  saglam: 'Sağlam sayım', hurda: 'Hurda', duzeltme: 'Sayım düzeltmesi', kalite_onay: 'Kalite onayı', kalite_red: 'Kalite reddi',
  kalite_ayirma: 'Kaliteye ayrıldı', karar_bekliyor: 'Karar bekliyor', bekleyen_azaltma: 'Bekleyen sayım azaltıldı',
};

// Reddedilen komutun adı yolundan: ilk eşleşen parça (yol kalıbıdır, kimlik taşımaz). Tanınmayan komut genel adla görünür.
const KOMUT_ADLARI: readonly (readonly [RegExp, string, UretimAkisiAsamasi])[] = [
  [/\/gecmis-giris/, 'Geçmiş giriş', 'uretim'],
  [/\/kapanis/, 'Kapanış', 'kapanis'],
  [/\/kapat$/, 'Emri kapatma', 'kapanis'],
  [/hazirlik/, 'Hazırlık', 'hazirlik'],
  [/fason/, 'Fason', 'fason'],
  [/\/(baslat|devral)/, 'Başlatma', 'uretim'],
  [/\/bitir/, 'Bitirme', 'uretim'],
  [/\/(duraklat|durdur|devam)/, 'Duraklatma / devam', 'uretim'],
  [/\/(sayim|sayimlar|hurda|hatali)/, 'Sayım', 'uretim'],
  [/\/(adim-durumu|katil|katilim|makine)/, 'Adım işlemi', 'uretim'],
  [/\/(iptal|plana-al|bol|birlestir|oncelik|termin|emir-turu|uretim-yeri|parca-revizyonu)/, 'Emir işlemi', 'emir'],
];
const MODUL_ASAMASI: Readonly<Record<string, UretimAkisiAsamasi>> = {
  stok: 'stok', 'kalite-merkezi': 'kalite', smartes: 'uretim', arkon: 'uretim',
};

const MODUL_KOMUTU: Readonly<Record<string, string>> = {
  stok: 'Stok işlemi', 'kalite-merkezi': 'Kalite işlemi', smartes: 'SmartES kaydı', arkon: 'Terminal kaydı',
};

export function retIslemi(ret: { modul: string; yol: string }): { islem: string; asama: UretimAkisiAsamasi } {
  const eslesen = KOMUT_ADLARI.find(([kalip]) => kalip.test(ret.yol));
  const modulAsamasi = MODUL_ASAMASI[ret.modul];
  if (modulAsamasi !== undefined && ret.modul !== 'uretim-emirleri') {
    return { islem: eslesen?.[1] ?? MODUL_KOMUTU[ret.modul] ?? 'Komut', asama: modulAsamasi };
  }
  return eslesen === undefined ? { islem: 'Emir işlemi', asama: 'emir' } : { islem: eslesen[1], asama: eslesen[2] };
}

// Sayımın kaynağı listede üç türdür: geçmiş girişi ve SmartES adımının telafisini kişi yazmıştır.
export function kaynakTuru(kaynak: string | null): UretimAkisiKaynagi | null {
  if (kaynak === 'terminal' || kaynak === 'smartes' || kaynak === 'elle') return kaynak;
  if (kaynak === 'gecmis' || kaynak === 'telafi') return 'elle';
  return null;
}

// 4219 D4: makinede üretimi giren kaynak dışından gelen komut reddedilmişse sahip yazılır; neden metni sahibi modülün sabitidir.
export function sahiplikSahibi(neden: string, iletiler: SahiplikIletileri): UretimAkisiSahibi | null {
  if (neden === iletiler.smartes) return 'smartes';
  if (neden === iletiler.terminal) return 'terminal';
  return null;
}

const DAKIKA = 60_000;
export function sureDakika(baslangic: string | null, bitis: string | null): number | null {
  if (baslangic === null || bitis === null) return null;
  const fark = Date.parse(bitis) - Date.parse(baslangic);
  return Number.isFinite(fark) && fark >= 0 ? Math.floor(fark / DAKIKA) : null;
}

// Yalnız tarihli girdi tesis gününün başı (başlangıç) ya da sonu (bitiş) olarak gösterilir.
const GUN = /^\d{4}-\d{2}-\d{2}$/;
const gunAni = (z: string | undefined, son: boolean): string | null =>
  z === undefined ? null : !GUN.test(z) ? z : new Date(son ? tesisGunBasi(sonrakiTesisGunu(z)) - 1 : tesisGunBasi(z)).toISOString();
const sonrakiTesisGunu = (z: string): string => new Date(Date.parse(`${z}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function retDegerleri(g: RetGirilen | null) {
  const baslangic = gunAni(g?.baslangic, false);
  const bitis = gunAni(g?.bitis, true);
  return { baslangic, bitis, sureDk: sureDakika(baslangic, bitis), saglam: g?.saglam ?? null, hurda: g?.hurda ?? null };
}

function bekleyenNotu(adet: number, bekleyen: number, azaltilan: number): string {
  if (azaltilan >= adet) return `${String(adet)} adet, tamamı azaltıldı`;
  return [
    `${String(adet)} adet`, azaltilan > 0 ? `${String(azaltilan)} adedi azaltıldı` : null,
    bekleyen <= 0 ? 'kararı verildi' : bekleyen < adet ? `${String(bekleyen)} adedi bekliyor` : null,
  ].filter((x) => x !== null).join(', ');
}

export function akisSatiri(k: AkisKaynagi, iletiler: SahiplikIletileri): UretimAkisiSatiri {
  const ortak = {
    id: k.id, zaman: k.zaman, emir: k.emir, parca: k.parca, adim: k.adim, makine: k.makine, istasyon: k.istasyon, ureten: k.ureten,
    kaynak: kaynakTuru(k.kaynak),
    // 4248 G5: Giren/Nereden/Çıkan/Nereye adım düzeyinde sonraki dilimde dolar.
    giren: null, nereden: null, cikan: null, nereye: null,
  };
  if (k.ret !== null) {
    const { islem, asama } = retIslemi(k.ret);
    return {
      // 4274: reddedilen elle girişte girilen aralık ve adetler satırda kalır (kullanıcı neyin reddedildiğini görür).
      ...ortak, asama, islem, ...retDegerleri(k.ret.girilen ?? null),
      sonuc: 'reddedildi', sahip: sahiplikSahibi(k.ret.neden, iletiler), neden: k.ret.neden,
    };
  }
  const tur = k.tur === 'ret' ? 'saglam' : k.tur;
  const bitis = tur === 'bitir' ? k.zaman : null;
  // 4276: süren adımın öteki satırları (duraklatma, devam, sayım) adımın başlama anını gösterir; başlatma satırı aralık dışında kalsa da.
  // Bitirmenin başlangıcı ve satır süreleri adımın bütün olaylarından sonradan yazılır (kayit-sureleri.ts).
  const baslangic = tur === 'bitir' ? null : tur === 'baslat' ? k.zaman : k.adimBaslama ?? null;
  const saglamTuru = tur === 'saglam' || tur === 'duzeltme' || tur === 'kalite_onay' || tur === 'kalite_ayirma' || tur === 'bitir';
  const hurdaTuru = tur === 'hurda' || tur === 'kalite_red';
  const gecmis = k.kaynak === 'gecmis';
  const notr = k.notrNedeni != null && (tur === 'saglam' || tur === 'hurda');
  const geriAlindi = tur === 'bitir' && k.bitisGeriAlindi === true;
  // Karar bekleyen adet sayı sütununda durmaz: karar kendi sayımını (sağlam ya da hurda) yazar, burada da dursa iki kez sayılırdı.
  const bekleyen = tur === 'karar_bekliyor' ? k.bekleyen ?? 0 : 0;
  const kararNotu = k.adet === null ? null
    : tur === 'bekleyen_azaltma' ? `${String(-k.adet)} adet`
      : tur === 'karar_bekliyor' ? bekleyenNotu(k.adet, bekleyen, k.azaltilan ?? 0) : null;
  const nedenler = [kararNotu, gecmis ? 'Geçmiş giriş' : null, k.nedenAdi, k.yedekKisiNotu ?? null, notr ? `Nötrlendi: ${k.notrNedeni ?? ''}` : null, geriAlindi ? 'Bitiş geri alındı' : null]
    .filter((x): x is string => x !== null && x !== '');
  return {
    ...ortak,
    asama: kararOlayiMi(tur) ? 'kalite' : 'uretim',
    islem: tur === 'karar_bekliyor' && bekleyen <= 0 ? 'Karar bekleyen sayım' : ISLEM_ADLARI[tur],
    baslangic, bitis, sureDk: null,
    saglam: saglamTuru ? k.adet : null,
    hurda: hurdaTuru ? k.adet : null,
    // Nötrlenen satır silinmez: eski adedi ve kaydıyla kalır, sonucu "Geri alındı" olur.
    sonuc: notr || geriAlindi ? 'geri_alindi' : bekleyen > 0 ? 'bekliyor' : 'yazildi', sahip: null,
    neden: nedenler.length === 0 ? null : nedenler.join(' · '),
    ...(k.saatsiz === true ? { saatsiz: true as const } : {}),
    ...(bekleyen > 0 ? { bekleyenAdet: bekleyen } : {}),
  };
}

// ---- 4248 G1: Emir, Hazırlık, Fason ve Kapanış satırları (üretim emirleri modülünün defterleri) -----------------------------------
export type AsamaTuru =
  | 'emir_acildi' | 'emir_iptal' | 'emir_katildi' | 'emir_bekletildi' | 'emir_devam' | 'emir_adedi'
  | 'hazirlik_onay' | 'hazirlik_eksik' | 'hazirlik_kaldir'
  | 'fason_gidis' | 'fason_donus' | 'fason_gidis_duzeltme'
  | 'kapanis_kalite_onay' | 'kapanis_mudur_onay' | 'kapanis_kalite_ret' | 'kapanis_mudur_ret' | 'kapanis_muaf' | 'kapanis_tamamlandi'
  | 'kapanis_geri_acildi'
  // 4248 G3: Kalite aşaması (ilk parça ve numune Kalite Merkezi'nden, hatalı parça üretim emirlerinden).
  | 'ilk_parca_onay' | 'ilk_parca_ret' | 'numune_istendi' | 'numune_onay' | 'numune_ret' | 'numune_sapma'
  | 'hatali_ayrildi' | 'hatali_rework' | 'hatali_hurda' | 'hatali_red' | 'hatali_kabul' | 'hatali_sartli_kabul';
export interface AsamaAkisKaynagi {
  id: string;
  tur: AsamaTuru;
  zaman: string;
  emir: { id: number; no: string };
  parca: { no: string; ad: string } | null;
  adim: { id: number; opNo: number; ad: string } | null;
  istasyon: AdliKimlik | null;
  ureten: AdliKimlik | null;
  adet: number | null;
  hurda: number | null;
  madde: string | null;
  gerekce: string | null;
  // Fason satırında firma (adıyla); firmasız fason adımında null.
  firma: AdliKimlik | null;
  // 4248 G3: hatalı parçanın neden adı; numunede ölçülecek balon sayısı ve kritik işareti.
  nedenAdi?: string | null;
  balon?: number | null;
  kritik?: boolean;
}

const ASAMA_ISLEMLERI: Readonly<Record<AsamaTuru, readonly [UretimAkisiAsamasi, string]>> = {
  emir_acildi: ['emir', 'Emir açıldı'], emir_iptal: ['emir', 'Emir iptal edildi'], emir_katildi: ['emir', 'Başka emre katıldı'],
  emir_bekletildi: ['emir', 'Emir bekletildi'], emir_devam: ['emir', 'Bekletme kaldırıldı'], emir_adedi: ['emir', 'Emir adedi değişti'],
  hazirlik_onay: ['hazirlik', 'Hazırlık onaylandı'], hazirlik_eksik: ['hazirlik', 'Hazırlık eksik işaretlendi'],
  hazirlik_kaldir: ['hazirlik', 'Hazırlık onayı kaldırıldı'],
  fason_gidis: ['fason', 'Fasona gönderildi'], fason_donus: ['fason', 'Fasondan döndü'], fason_gidis_duzeltme: ['fason', 'Fason gidiş düzeltmesi'],
  kapanis_kalite_onay: ['kapanis', 'Kalite onayı'], kapanis_mudur_onay: ['kapanis', 'Müdür onayı'],
  kapanis_kalite_ret: ['kapanis', 'Kalite geri çevirdi'], kapanis_mudur_ret: ['kapanis', 'Müdür geri çevirdi'],
  kapanis_muaf: ['kapanis', 'Madde muaf tutuldu'], kapanis_tamamlandi: ['kapanis', 'Emir kapandı'], kapanis_geri_acildi: ['kapanis', 'Emir geri açıldı'],
  ilk_parca_onay: ['kalite', 'İlk parça onaylandı'], ilk_parca_ret: ['kalite', 'İlk parça reddedildi'],
  numune_istendi: ['kalite', 'Numune istendi'], numune_onay: ['kalite', 'Numune onaylandı'], numune_ret: ['kalite', 'Numune reddedildi'],
  numune_sapma: ['kalite', 'Numune sapmayla kabul edildi'],
  hatali_ayrildi: ['kalite', 'Hatalı parça ayrıldı'], hatali_rework: ['kalite', 'Hatalı parça: yeniden işleme'],
  hatali_hurda: ['kalite', 'Hatalı parça: hurda'], hatali_red: ['kalite', 'Hatalı parça: red'], hatali_kabul: ['kalite', 'Hatalı parça: kabul'],
  hatali_sartli_kabul: ['kalite', 'Hatalı parça: şartlı kabul'],
};
// Kapanışta onayın geri çevrilmesi kişinin bakması gereken satırdır (Reddedildi); geri açılış ve onayı kaldırma Geri alındı.
// 4248 G3: ilk parça ve numune reddi, hatalı parçada red kararı da Reddedildi.
const ASAMA_SONUCU: Partial<Readonly<Record<AsamaTuru, UretimAkisiSonucu>>> = {
  kapanis_kalite_ret: 'reddedildi', kapanis_mudur_ret: 'reddedildi', kapanis_geri_acildi: 'geri_alindi', hazirlik_kaldir: 'geri_alindi',
  ilk_parca_ret: 'reddedildi', numune_ret: 'reddedildi', hatali_red: 'reddedildi',
};
// Adedi Neden'de yazılan satırlar ("N adet"): emir açılışı, ilk parça kararı ve hatalı parça. Hatalı parça kararı sayı sütunu taşımaz:
// karar kendi sayımını (sağlam ya da hurda) yazar ve o sayım Üretim satırıdır; burada da sayılsa toplam iki kez sayardı (Risk G3).
// 4410: gidiş düzeltmesinin adedi eksidir (Çıkan sütunu eksi taşımaz); Neden'de "-N adet" yazılır, parça firmadan döner.
const adetNedende = (t: AsamaTuru): boolean => t === 'emir_acildi' || t === 'fason_gidis_duzeltme' || t.startsWith('ilk_parca_') || t.startsWith('hatali_');
// Düzeltilen gidiş silinmez: terslerinin nedeni "Düzeltildi" ile görünür.
const gerekceMetni = (k: AsamaAkisKaynagi): string | null => (k.tur === 'fason_gidis' && k.gerekce !== null ? `Düzeltildi: ${k.gerekce}` : k.gerekce);

// Madde adları ekrandaki adlarla aynıdır (hazırlık ve kapanış ekranları); bilinmeyen kod olduğu gibi görünür.
const HAZIRLIK_MADDE_ADI: Readonly<Record<Exclude<HazirlikMaddesi, keyof typeof OPERASYONA_OZGU_MADDE_ADI>, string>> = {
  cnc: 'CNC kurulumu', cizim: 'Çizim revizyonu', yayin: 'Terminale gönderildi', rota: 'Rota yürürlükte', malzeme: 'Malzeme (girdi stoğu)',
  'takim-omru': 'Takım ömrü', 'takim-hazirla': 'Takım hazırla', makine: 'Makine durumu', talimat: 'Hazırlık talimatı', 'ek-madde': 'Ek hazırlık maddesi',
  aparat: 'Aparat', 'olcu-aleti': 'Ölçü aleti (kalibrasyon)', [TALIMAT_OKUNDU]: 'Talimat okundu',
};
const KAPANIS_MADDE_ADI: Readonly<Record<KapanisMaddesi, string>> = {
  'is-emirleri': 'Bütün iş emirleri bitti', 'ilk-parca': 'İlk parça kararı', hatali: 'Karar bekleyen parça ve hatalı kaydı yok',
  olcum: 'Ölçüm ve numune kararları', izlenebilirlik: 'Malzeme izlenebilirliği (lot, sertifika no)', fason: 'Fason dönüşleri ve özel proses belgesi',
  stok: 'Stoğa işlendi (kalan sarf, çıktı)', sevkiyat: 'Sevkiyat: sipariş adedi depodan çıktı', ncr: 'Açık uygunsuzluk (NCR) yok',
};
const hazirlikMaddeAdi = (kod: string): string =>
  (HAZIRLIK_MADDE_ADI as Readonly<Record<string, string>>)[kod] ?? (OPERASYONA_OZGU_MADDE_ADI as Readonly<Record<string, { ad: string }>>)[kod]?.ad ?? kod;
const beklemeNedeniAdi = (kod: string): string => (BEKLEME_NEDENI_ADLARI as Readonly<Record<string, string>>)[kod] ?? kod;
const kapanisMaddeAdi = (kod: string): string => (KAPANIS_MADDE_ADI as Readonly<Record<string, string>>)[kod] ?? kod;

export function asamaAkisSatiri(k: AsamaAkisKaynagi): UretimAkisiSatiri {
  const [asama, islem] = ASAMA_ISLEMLERI[k.tur];
  const fasonYeri: UretimAkisiYerSecimi | null = k.tur === 'fason_gidis' || k.tur === 'fason_donus' || k.tur === 'fason_gidis_duzeltme'
    ? { tur: 'fason', ad: k.firma?.ad ?? 'Fason firması', konumId: null, istasyonId: null, firmaId: k.firma?.id ?? null, rota: false, islem: null }
    : null;
  const adet = k.tur === 'emir_adedi' ? `${String(k.hurda ?? '')} → ${String(k.adet ?? '')} adet` : adetNedende(k.tur) && k.adet !== null ? `${String(k.adet)} adet` : null;
  const madde = k.madde === null ? null : k.tur === 'emir_bekletildi' || k.tur === 'emir_devam' ? beklemeNedeniAdi(k.madde) : k.tur.startsWith('kapanis_') ? kapanisMaddeAdi(k.madde) : hazirlikMaddeAdi(k.madde);
  const kritik = k.kritik === true ? 'Kritik' : null;
  const balon = k.balon == null ? null : `${String(k.balon)} balon`;
  const nedenler = [kritik, adet, balon, madde, k.nedenAdi ?? null, gerekceMetni(k)].filter((x): x is string => x != null && x !== '');
  return {
    id: k.id, zaman: k.zaman, asama, islem, emir: k.emir, parca: k.parca, adim: k.adim, makine: null, istasyon: k.istasyon, ureten: k.ureten,
    baslangic: null, bitis: null, sureDk: null,
    // Emir açılışında adet emrin adedidir; fason dönüşünde gelen sağlam ve hurda.
    saglam: k.tur === 'fason_donus' ? k.adet : null,
    hurda: k.tur === 'fason_donus' ? k.hurda : null,
    kaynak: null, sonuc: ASAMA_SONUCU[k.tur] ?? 'yazildi', sahip: null,
    neden: nedenler.length === 0 ? null : nedenler.join(' · '),
    giren: null,
    nereden: k.tur === 'fason_donus' || k.tur === 'fason_gidis_duzeltme' ? fasonYeri : null,
    cikan: k.tur === 'fason_gidis' ? k.adet : null,
    nereye: k.tur === 'fason_gidis' ? fasonYeri : null,
  };
}

// ---- 5425: işe katılma ve emrin öteki defterleri ---------------------------------------------------------------------------------
export interface KatilimAkisKaynagi {
  id: string; tur: 'katildi' | 'ayrildi' | 'ara_verdi'; giris: string; zaman: string;
  emir: { id: number; no: string }; parca: { no: string; ad: string } | null; adim: { id: number; opNo: number; ad: string } | null;
  istasyon: AdliKimlik | null; ureten: AdliKimlik | null;
}
const KATILIM_ISLEMI: Readonly<Record<KatilimAkisKaynagi['tur'], string>> = { katildi: 'İşe katıldı', ayrildi: 'İşten ayrıldı', ara_verdi: 'Çalışmasına ara verdi' };
// Kişinin ayrılması operasyonu bitirmez: başlangıç ve bitiş boş kalır, yalnız kişinin çalıştığı süre yazılır.
export function katilimAkisSatiri(k: KatilimAkisKaynagi): UretimAkisiSatiri {
  return {
    id: k.id, zaman: k.zaman, asama: 'uretim', islem: KATILIM_ISLEMI[k.tur], emir: k.emir, parca: k.parca, adim: k.adim, makine: null, istasyon: k.istasyon, ureten: k.ureten,
    baslangic: null, bitis: null, sureDk: k.tur === 'katildi' ? null : sureDakika(k.giris, k.zaman), ...(k.tur === 'katildi' ? {} : { sureTuru: 'katilim' as const }),
    saglam: null, hurda: null, kaynak: null, sonuc: 'yazildi', sahip: null, neden: null, giren: null, nereden: null, cikan: null, nereye: null,
  };
}

export type EkHareketTuru =
  | 'hazirlik_durdu' | 'hazirlik_durus_bitti' | 'oncelik' | 'termin_uygula' | 'termin_yoksay' | 'bitis_geri' | 'uretim_yeri' | 'statu_yaz' | 'statu_kaldir' | 'sira_disi'
  | 'kartsiz_istek' | 'kartsiz_izin' | 'kartsiz_ret' | 'kartsiz_kullanildi' | 'muafiyet' | 'fason_aktarim' | 'fason_fazla' | 'fason_fazla_kabul' | 'ikame' | 'bolundu'
  | 'kol_katildi' | 'hatali_geri' | 'hatali_geri_alindi' | 'muayene_karari' | 'muayene_karari_geri' | 'muayene_randevusu' | 'muayene_randevusu_iptal';
export interface EkHareketKaynagi {
  id: string; tur: EkHareketTuru; zaman: string;
  emir: { id: number; no: string }; parca: { no: string; ad: string } | null; adim: { id: number; opNo: number; ad: string } | null;
  makine: AdliKimlik | null; istasyon: AdliKimlik | null; ureten: AdliKimlik | null;
  adet: number | null; hurda: number | null; eski: string | null; yeni: string | null; gerekce: string | null; nedenAdi: string | null;
  eskiFirma: AdliKimlik | null; yeniFirma: AdliKimlik | null; eskiKisi: AdliKimlik | null; anaMalzeme: string | null; alternatifMalzeme: string | null;
  bagliEmir: { id: number; no: string } | null; baslangic: string | null;
}
// Elle yazılan statünün, yer ve izin kararının aşaması Emir'dir: Üretim ve Fason satırı refakat görünümünde operasyonu başlatır.
const EK_HAREKETLER: Readonly<Record<EkHareketTuru, readonly [UretimAkisiAsamasi, string]>> = {
  hazirlik_durdu: ['hazirlik', 'Hazırlık durdu'], hazirlik_durus_bitti: ['hazirlik', 'Hazırlık duruşu bitti'], muafiyet: ['hazirlik', 'Hazırlık maddesi muaf tutuldu'],
  oncelik: ['emir', 'Öncelik değişti'], termin_uygula: ['emir', 'Termin değişti'], termin_yoksay: ['emir', 'Termin değişikliği uygulanmadı'], bitis_geri: ['emir', 'Bitiş geri alındı'],
  uretim_yeri: ['emir', 'Üretim yeri değişti'], statu_yaz: ['emir', 'Statü elle yazıldı'], statu_kaldir: ['emir', 'Elle statü kaldırıldı'], sira_disi: ['emir', 'Sıra dışı başlatıldı'],
  kartsiz_istek: ['emir', 'Kartsız başlatma istendi'], kartsiz_izin: ['emir', 'Kartsız başlatmaya izin verildi'], kartsiz_ret: ['emir', 'Kartsız başlatma reddedildi'],
  kartsiz_kullanildi: ['emir', 'Kartsız başlatıldı'], bolundu: ['emir', 'Alt emir açıldı'], kol_katildi: ['emir', 'Alt emir katıldı'],
  fason_aktarim: ['fason', 'Başka firmaya aktarıldı'], fason_fazla: ['fason', 'Fasondan fazla döndü'], fason_fazla_kabul: ['fason', 'Fazla dönüş kabul edildi'],
  ikame: ['malzeme', 'Yerine başka malzeme seçildi'], hatali_geri: ['kalite', 'Hatalı parça ayrıldı'], hatali_geri_alindi: ['kalite', 'Hatalı parça ayırma geri alındı'],
  muayene_karari: ['kalite', 'Kaynağında muayene kararı'], muayene_karari_geri: ['kalite', 'Kaynağında muayene kararı geri alındı'],
  muayene_randevusu: ['kalite', 'Muayene randevusu'], muayene_randevusu_iptal: ['kalite', 'Muayene randevusu iptal edildi'],
};
// Statü adları ekrandaki adlarla aynıdır (Adım durumu ekranı).
const STATU_ADI: Readonly<Record<AdimStatusu, string>> = {
  bitti: 'Bitti', iptal: 'İptal', uretimde: 'Üretimde', duraklatildi: 'Duraklatıldı', durdu: 'Durdu', fasonda: 'Fasonda', beklemede: 'Beklemede', program: 'Program hazır değil',
  cizim: 'Çizim revizyonu bekleniyor', yayin: 'Terminale gönderilmedi', makine: 'Makine hazır değil', talep: 'Talep bekliyor', siparis: 'Sipariş bekliyor', malzeme: 'Malzeme bekliyor',
  firma: 'Fason firma bekleniyor', bekleme: 'Bekleme sürüyor', baslayabilir: 'Başlayabilir', onceki: 'Önceki adımı bekliyor', diger: 'Diğer',
};
const statuAdi = (kod: string): string => (STATU_ADI as Readonly<Record<string, string>>)[kod] ?? kod;

// Eski yer kaydın kendisindedir; yeni yer fason firmasıdır, yoksa adım atölyededir ya da firması henüz seçilmemiştir (kayıt ayırmaz).
function yerDegisimi(k: EkHareketKaynagi): string {
  const gun = (x: string | null): string => (x === null ? 'süresiz' : `${x} gün`);
  if (k.eskiFirma !== null && k.yeniFirma !== null && k.eskiFirma.id === k.yeniFirma.id) return `${k.yeniFirma.ad}, termin ${gun(k.eski)} → ${gun(k.yeni)}`;
  return `${(k.eskiFirma ?? k.makine ?? k.eskiKisi ?? k.istasyon)?.ad ?? 'Yer seçilmemiş'} → ${k.yeniFirma?.ad ?? 'fason firması yok'}`;
}
// '2026-03-05 14:30' okunan saat, akışın öteki tarihleri gibi yazılır.
const anYazisi = (an: string): string => tesisSaati(Date.parse(an)).replace(/^(\d+)-(\d+)-(\d+)/, '$3.$2.$1');
function ekAyrintisi(k: EkHareketKaynagi): string | null {
  const adet = k.adet === null ? null : `${String(k.adet)} adet`;
  switch (k.tur) {
    case 'oncelik': return `${k.eski ?? ''} → ${k.yeni ?? ''}`;
    case 'termin_uygula': return `${k.eski ?? 'terminsiz'} → ${k.yeni ?? ''}`;
    case 'termin_yoksay': return `Yeni termin ${k.yeni ?? ''}, emir ${k.eski ?? 'terminsiz'} kaldı`;
    case 'bitis_geri': return `${String(k.adet ?? 0)} sağlamla bitmişti`;
    case 'uretim_yeri': return yerDegisimi(k);
    case 'statu_yaz': return k.yeni === null ? null : statuAdi(k.yeni);
    case 'sira_disi': return `OP ${k.yeni ?? ''} tamamlanmadan, ${String(k.adet ?? 0)} parça hazırken`;
    case 'muafiyet': return k.yeni === null ? null : hazirlikMaddeAdi(k.yeni);
    case 'fason_fazla': return `Firmada ${k.eski ?? ''}, dönen ${k.yeni ?? ''}, fazla ${String(k.adet ?? '')}`;
    case 'ikame': return `${k.anaMalzeme ?? ''} yerine ${k.alternatifMalzeme ?? ''}`;
    case 'fason_fazla_kabul': case 'bolundu': case 'kol_katildi': case 'hatali_geri': case 'hatali_geri_alindi': return adet;
    case 'muayene_karari': return `${String(k.adet ?? 0)} kabul, ${String(k.hurda ?? 0)} ret${[k.yeni, k.eski].filter(Boolean).map((x) => ` · ${x!}`).join('')}`;
    case 'muayene_karari_geri': return `${String(k.adet ?? 0)} kabul, ${String(k.hurda ?? 0)} ret`;
    case 'muayene_randevusu': case 'muayene_randevusu_iptal': return [k.yeni === null ? null : anYazisi(k.yeni), k.eski].filter(Boolean).join(' · ') || null;
    case 'hazirlik_durdu': case 'hazirlik_durus_bitti': case 'statu_kaldir': case 'kartsiz_istek': case 'kartsiz_izin': case 'kartsiz_ret': case 'kartsiz_kullanildi': case 'fason_aktarim': return null;
  }
}
export function ekHareketSatiri(k: EkHareketKaynagi): UretimAkisiSatiri {
  const [asama, islem] = EK_HAREKETLER[k.tur];
  const aktarim = k.tur === 'fason_aktarim';
  const firmaYeri = (f: AdliKimlik | null): UretimAkisiYerSecimi =>
    ({ tur: 'fason', ad: f?.ad ?? 'Fason firması', konumId: null, istasyonId: null, firmaId: f?.id ?? null, rota: false, islem: null });
  const duzen = k.tur === 'uretim_yeri';
  const nedenler = [ekAyrintisi(k), k.nedenAdi, k.gerekce].filter((x): x is string => x !== null && x !== '');
  return {
    id: k.id, zaman: k.zaman, asama, islem, emir: k.emir, parca: k.parca, adim: k.adim,
    // Yer değişiminde kaydın makinesi ve istasyonu bırakılan yerdir; satırın yeri sanılmasın diye yalnız ayrıntıda yazar.
    makine: duzen ? null : k.makine, istasyon: duzen ? null : k.istasyon, ureten: k.ureten,
    baslangic: null, bitis: null,
    sureDk: k.baslangic === null ? null : sureDakika(k.baslangic, k.zaman), ...(k.baslangic === null ? {} : { sureTuru: 'duraklama' as const }),
    // Aktarım, firmadan dönüşün yerine geçer: gelen sağlam ve hurda adımın adedidir.
    saglam: aktarim ? k.adet : null, hurda: aktarim ? k.hurda : null, kaynak: null,
    sonuc: k.tur === 'hatali_geri' ? 'geri_alindi' : k.tur === 'kartsiz_ret' ? 'reddedildi' : 'yazildi', sahip: null,
    neden: nedenler.length === 0 ? null : nedenler.join(' · '), giren: null,
    nereden: aktarim ? firmaYeri(k.eskiFirma) : null, cikan: null, nereye: aktarim ? firmaYeri(k.yeniFirma) : null,
    ...(k.bagliEmir === null ? {} : { bagliEmir: k.bagliEmir }),
  };
}

// ---- 5425: refakat kartı, teslim itirazı, sevk ve uygunsuzluk -----------------------------------------------------------------------
export interface EmirKaydi {
  id: string; zaman: string; emir: { id: number; no: string }; parca: { no: string; ad: string } | null; adim: { id: number; opNo: number; ad: string } | null;
  ureten: AdliKimlik | null;
}
interface KartNo { id: number; no: string }
export type KartAkisKaynagi = EmirKaydi & { tur: 'kart_acildi' | 'kart_ayrildi' | 'kart_birlesti' | 'kart_iptal' | 'teslim_itiraz'; adet: number | null; kart: KartNo | null; digerKart: KartNo | null; ayrilma: 'bolme' | 'birlesme' | 'karantina' | 'hurda' | 'rework' | 'devir' | null; neden: string | null };
export type SevkAkisKaynagi = EmirKaydi & { tur: 'sevke_hazir' | 'sevkten_cikarildi' | 'teslim_edildi' | 'firma_aldi'; adet: string | null; belgeNo: string | null };
export type UygunsuzlukAkisKaynagi = EmirKaydi & { tur: 'uygunsuzluk_acildi' | 'uygunsuzluk_karari' | 'uygunsuzluk_kapandi'; no: string; karar: string | null; gerekce: string | null };
const emirKaydi = (k: EmirKaydi, asama: UretimAkisiAsamasi, islem: string, nedenler: readonly (string | null)[]): UretimAkisiSatiri => {
  const dolu = nedenler.filter((x): x is string => x !== null && x !== '');
  return {
    id: k.id, zaman: k.zaman, asama, islem, emir: k.emir, parca: k.parca, adim: k.adim, makine: null, istasyon: null, ureten: k.ureten,
    baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null, sonuc: 'yazildi', sahip: null,
    neden: dolu.length === 0 ? null : dolu.join(' · '), giren: null, nereden: null, cikan: null, nereye: null,
  };
};
const adetMetni = (adet: number | string | null): string | null => (adet === null ? null : `${String(adet).replace('.', ',')} adet`);
const KART_ISLEMI: Readonly<Record<Exclude<KartAkisKaynagi['tur'], 'teslim_itiraz'>, string>> = {
  kart_acildi: 'Refakat kartı açıldı', kart_ayrildi: 'Refakat kartı ayrıldı', kart_birlesti: 'Refakat kartı birleşti', kart_iptal: 'Refakat kartı iptal edildi',
};
const AYRILMA_NEDENI: Readonly<Record<NonNullable<KartAkisKaynagi['ayrilma']>, string>> = {
  bolme: 'bölündü', birlesme: 'birleştirildi', karantina: 'kaliteye ayrıldı', hurda: 'hurdaya ayrıldı', rework: 'yeniden işlemeye ayrıldı', devir: 'devredildi',
};
export function kartAkisSatiri(k: KartAkisKaynagi): UretimAkisiSatiri {
  if (k.tur === 'teslim_itiraz') return emirKaydi(k, 'malzeme', 'Teslime itiraz edildi', [k.neden]);
  const diger = k.digerKart === null ? null : k.tur === 'kart_birlesti' ? `${k.digerKart.no} kartına` : `${k.digerKart.no} kartından`;
  const satir = emirKaydi(k, 'emir', KART_ISLEMI[k.tur], [adetMetni(k.adet), diger, k.tur === 'kart_ayrildi' && k.ayrilma !== null ? AYRILMA_NEDENI[k.ayrilma] : null]);
  return k.kart === null ? satir : { ...satir, kart: k.kart };
}
const SEVK_ISLEMI: Readonly<Record<SevkAkisKaynagi['tur'], string>> = {
  sevke_hazir: 'Sevke hazır', sevkten_cikarildi: 'Sevk listesinden çıkarıldı', teslim_edildi: 'Teslim edildi', firma_aldi: 'Firma teslim aldı',
};
// Sevk emrin sonundadır: aşaması Stok'tur. Belge no'ya emir numarası yazılmışsa yinelenmez.
export const sevkAkisSatiri = (k: SevkAkisKaynagi): UretimAkisiSatiri =>
  emirKaydi(k, 'stok', SEVK_ISLEMI[k.tur], [adetMetni(k.adet), k.belgeNo === null || k.belgeNo === k.emir.no ? null : `Belge ${k.belgeNo}`]);
const UYGUNSUZLUK_ISLEMI: Readonly<Record<UygunsuzlukAkisKaynagi['tur'], string>> = {
  uygunsuzluk_acildi: 'Uygunsuzluk açıldı', uygunsuzluk_karari: 'Uygunsuzluk kararı', uygunsuzluk_kapandi: 'Uygunsuzluk kapandı',
};
export const uygunsuzlukAkisSatiri = (k: UygunsuzlukAkisKaynagi): UretimAkisiSatiri => emirKaydi(k, 'kalite', UYGUNSUZLUK_ISLEMI[k.tur], [k.no, k.karar, k.gerekce]);

// ---- 4248 G4: CORE'a yazılamayan terminal kaydı (Arkon yansıması) ---------------------------------------------------------------
export interface YansimaAkisKaynagi {
  id: string;
  // Arkon kayıt türü: events (olay), counts (sayım); öteki türler genel adla.
  tur: string;
  sonuc: 'bekliyor' | 'reddedildi' | 'eslenemedi' | 'hatali';
  neden: string | null;
  zaman: string;
  emir: { id: number; no: string } | null;
  parca: { no: string; ad: string } | null;
  makine: AdliKimlik | null;
  istasyon: AdliKimlik | null;
  ureten: AdliKimlik | null;
}
const YANSIMA_ISLEMI: Readonly<Record<string, string>> = { events: 'Terminal olayı', counts: 'Terminal sayımı' };
// Yazılamayan "hatali" kayıt kişinin bakması gerekendir: Eşlenemedi (yönetici yeniden dener). Satır sayı taşımaz: yazılmamış kayıt
// emrin sayısına girmemiştir; yazılınca kendi Üretim satırı olur (Risk G4 b).
const YANSIMA_SONUCU: Readonly<Record<YansimaAkisKaynagi['sonuc'], UretimAkisiSonucu>> = {
  bekliyor: 'bekliyor', reddedildi: 'reddedildi', eslenemedi: 'eslenemedi', hatali: 'eslenemedi',
};
export function yansimaAkisSatiri(k: YansimaAkisKaynagi): UretimAkisiSatiri {
  return {
    id: k.id, zaman: k.zaman, asama: 'uretim', islem: YANSIMA_ISLEMI[k.tur] ?? 'Terminal kaydı',
    emir: k.emir, parca: k.parca, adim: null, makine: k.makine, istasyon: k.istasyon, ureten: k.ureten,
    baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: 'terminal',
    sonuc: YANSIMA_SONUCU[k.sonuc], sahip: null, neden: k.neden,
    giren: null, nereden: null, cikan: null, nereye: null,
  };
}

// ---- 4248 G4c: paket yayını (Gönderim) -----------------------------------------------------------------------------------------
export interface GonderimAkisKaynagi {
  id: string;
  yayinda: boolean;
  zaman: string;
  emir: { id: number; no: string } | null;
  parca: { no: string; ad: string } | null;
  adim: { id: number; opNo: number; ad: string } | null;
  istasyon: AdliKimlik | null;
  ureten: AdliKimlik | null;
}
// Paket terminale gönderildi ya da geri çekildi: komut yazılmıştır (Yazıldı); sayı taşımaz. Kaynak alanı üretimin kanalıdır, boş.
export function gonderimAkisSatiri(k: GonderimAkisKaynagi): UretimAkisiSatiri {
  return {
    id: k.id, zaman: k.zaman, asama: 'gonderim', islem: k.yayinda ? 'Terminale gönderildi' : 'Paket geri çekildi',
    emir: k.emir, parca: k.parca, adim: k.adim, makine: null, istasyon: k.istasyon, ureten: k.ureten,
    baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null,
    sonuc: 'yazildi', sahip: null, neden: null, giren: null, nereden: null, cikan: null, nereye: null,
  };
}

// ---- 4248 G6: aşılan engel (4213 kural geçişi izi; Sorarak geç, Direkt geç ve alışma kipi) -------------------------------------
export interface KuralGecisiAkisKaynagi {
  id: string;
  zaman: string;
  kural: string;
  kip: 'sor' | 'gec' | 'alisma' | 'elle';
  eylem: string;
  gerekce: string | null;
  ayrinti: string;
  emir: { id: number; no: string };
  parca: { no: string; ad: string } | null;
  adim: { id: number; opNo: number; ad: string } | null;
  makine: AdliKimlik | null;
  istasyon: AdliKimlik | null;
  ureten: AdliKimlik | null;
}
// 4273: ad listesi terminal gerekçe penceresi, Terminal kuralları sayfası ve geçilen kurallar listesiyle tek kaynaktır; tanınmayan kod kendisiyle görünür.
const KURAL_ADI: Readonly<Record<string, string>> = GECIS_KURALI_ADI;
const KIP_ADI: Readonly<Record<KuralGecisiAkisKaynagi['kip'], string>> = {
  sor: 'Gerekçeyle geçti', gec: 'Uyarıyla geçti', alisma: 'Alışma kipi', elle: 'Elle girişte uyarıyla geçti',
};
const EYLEM_ADI: Readonly<Record<string, string>> = {
  baslat: 'Başlatma', devam: 'Devam', devral: 'Devralma', ayar: 'Ayar', katil: 'Katılma', sayim: 'Sayım', onay: 'Onay', bitir: 'Bitirme',
  durus: 'Duruş', hurda: 'Hurda',
};
// Geçiş sayı taşımaz: geçilen komutun kendi satırı (başlatma, sayım) ayrıca yazılır, adet orada sayılır.
export function kuralGecisiAkisSatiri(k: KuralGecisiAkisKaynagi): UretimAkisiSatiri {
  const neden = [KURAL_ADI[k.kural] ?? k.kural, KIP_ADI[k.kip], k.gerekce === null ? null : `Gerekçe: ${k.gerekce}`, k.ayrinti]
    .filter((x): x is string => x !== null && x.trim() !== '').join(' · ');
  return {
    id: k.id, zaman: k.zaman, asama: 'uretim', islem: EYLEM_ADI[k.eylem] ?? 'Terminal komutu',
    emir: k.emir, parca: k.parca, adim: k.adim, makine: k.makine, istasyon: k.istasyon, ureten: k.ureten,
    baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: k.kip === 'elle' ? 'elle' : 'terminal',
    sonuc: 'engel_asildi', sahip: null, neden,
    giren: null, nereden: null, cikan: null, nereye: null,
  };
}

// ---- 4248 G4: SmartES hareketi (yazılmamış ya da duruş nedeni eşlenmeden yazılmış) -----------------------------------------------
export interface SmartesAkisKaynagi {
  id: string;
  tur: string;
  durum: 'bekliyor' | 'kisi-bekliyor' | 'yazildi' | 'hata' | 'inceleme';
  durusEslenmemis: boolean;
  aktiviteAdi: string | null;
  smartesKullanici: string | null;
  zaman: string;
  emir: { id: number; no: string } | null;
  parca: { no: string; ad: string } | null;
  adim: { id: number; opNo: number; ad: string } | null;
  makine: AdliKimlik | null;
  istasyon: AdliKimlik | null;
  ureten: AdliKimlik | null;
}
const SMARTES_HAREKETI: Readonly<Record<string, string>> = {
  ayar: 'Ayar', baslat: 'Başlatıldı', duraklat: 'Duraklatıldı', devam: 'Devam edildi', durdur: 'Durduruldu', bitir: 'Bitirildi',
  'zaman-degisti': 'Zaman değişti',
};
export const SMARTES_KISI_ESLENMEDI = 'SmartES kullanıcısı CORE kişisine eşlenmedi';
export const SMARTES_DURUS_ESLENMEDI = 'Duruş nedeni eşlenmedi';
export const SMARTES_YAZILAMADI = 'CORE bu hareketi yazamadı; SmartES ekranından yeniden deneyin';
export const SMARTES_ZAMAN_DEGISTI = "SmartES'te zamanı değişti; CORE kaydı değişmedi";
// Kişi ya da duruş nedeni eşlenmemiş hareket Eşlenemedi, CORE'un reddettiği Reddedildi, sırası gelmemiş ve zamanı değişmiş Bekliyor.
// Satır sayı taşımaz: duruş nedeni eşlenmeden yazılan hareketin kendi Üretim satırı vardır (Risk G4 b).
export function smartesAkisSatiri(k: SmartesAkisKaynagi): UretimAkisiSatiri {
  const ekle = (ana: string, ad: string | null): string => (ad === null || ad === '' ? ana : `${ana}: ${ad}`);
  const [sonuc, neden]: [UretimAkisiSonucu, string | null] =
    k.durum === 'kisi-bekliyor' ? ['eslenemedi', ekle(SMARTES_KISI_ESLENMEDI, k.smartesKullanici)]
    : k.durum === 'hata' ? ['reddedildi', SMARTES_YAZILAMADI]
    : k.durum === 'inceleme' ? ['bekliyor', SMARTES_ZAMAN_DEGISTI]
    : k.durum === 'yazildi' ? ['eslenemedi', ekle(SMARTES_DURUS_ESLENMEDI, k.aktiviteAdi)]
    : ['bekliyor', null];
  return {
    id: k.id, zaman: k.zaman, asama: 'uretim', islem: SMARTES_HAREKETI[k.tur] ?? 'SmartES hareketi',
    emir: k.emir, parca: k.parca, adim: k.adim, makine: k.makine, istasyon: k.istasyon, ureten: k.ureten,
    baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: 'smartes',
    sonuc, sahip: null, neden, giren: null, nereden: null, cikan: null, nereye: null,
  };
}

// ---- 4277 D4: yazılamayan SmartES sayımı (doğrudan kip) --------------------------------------------------------------------------
export interface SmartesSayimAkisKaynagi {
  id: string;
  tur: string;
  adet: number;
  // Hata (CORE reddi) ya da bekleme (kişi/fire eşlemesi); tür smartes modülünün tanıdığı türdür.
  hataMi: boolean;
  neden: 'kisi-eslenmedi' | 'fire-eslenmedi' | 'adim-calismiyor' | 'emir-kapali' | 'is-emri-yok' | 'kaynak-degisti' | 'eksi-fire' | 'diger';
  smartesKullanici: string | null;
  fireAdi: string | null;
  zaman: string;
  emir: { id: number; no: string } | null;
  parca: { no: string; ad: string } | null;
  adim: { id: number; opNo: number; ad: string } | null;
  makine: AdliKimlik | null;
  istasyon: AdliKimlik | null;
}
export const SMARTES_SAYIM_YAZILAMADI = 'SmartES kaydı: yazılamadı';
const SAYIM_ISLEMI: Readonly<Record<string, string>> = {
  saglam: 'Sayım', hurda: 'Hurda', hatali: 'Hatalı parça', 'sayim-duzeltme': 'Sayım düzeltmesi', red: 'Fire',
};
const SAYIM_NEDENI: Readonly<Record<SmartesSayimAkisKaynagi['neden'], string>> = {
  'kisi-eslenmedi': 'SmartES kullanıcısı CORE kişisine eşlenmedi', 'fire-eslenmedi': 'Fire adı eşlenmedi', 'adim-calismiyor': 'adım çalışmıyor',
  'emir-kapali': 'emir kapalı', 'is-emri-yok': 'iş emri bulunamadı', 'kaynak-degisti': 'sayım kaynağı SmartES değil',
  'eksi-fire': 'azalan fire geri alınmaz, kaydı reddedin', diger: 'CORE kaydı reddetti',
};
// Satır sayı taşımaz (Risk G4 b): adet nedende yazılır; sayım yazılınca kendi Üretim satırı doğar ve bu satır akıştan düşer.
export function smartesSayimAkisSatiri(k: SmartesSayimAkisKaynagi): UretimAkisiSatiri {
  const ad = k.neden === 'kisi-eslenmedi' ? k.smartesKullanici : k.neden === 'fire-eslenmedi' ? k.fireAdi : null;
  const tur = SAYIM_NEDENI[k.neden] + (ad === null || ad === '' ? '' : `: ${ad}`);
  return {
    id: k.id, zaman: k.zaman, asama: 'uretim', islem: SAYIM_ISLEMI[k.tur] ?? 'Sayım',
    emir: k.emir, parca: k.parca, adim: k.adim, makine: k.makine, istasyon: k.istasyon, ureten: null,
    baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: 'smartes',
    sonuc: k.hataMi ? 'reddedildi' : 'eslenemedi', sahip: null,
    neden: `${SMARTES_SAYIM_YAZILAMADI} · ${tur} · ${String(k.adet)} adet`,
    giren: null, nereden: null, cikan: null, nereye: null,
  };
}

// ---- 4248 G2: Malzeme ve Stok satırları (stok modülünün emre bağlı istek, teslim ve hareketi) ------------------------------------
export interface StokAkisKonumGirdisi { id: number; kod: string; ad: string | null; tur: string; istasyonId: number | null }
export interface StokAkisKaynagi {
  id: string;
  tur: 'istek_acildi' | 'istek_kapandi' | 'teslim_gonderildi' | 'teslim_kapandi' | 'fason_birakildi' | 'fason_devri' | 'hareket';
  zaman: string;
  emir: { id: number; no: string } | null;
  parca: { no: string; ad: string } | null;
  adim: { id: number; opNo: number; ad: string } | null;
  ureten: AdliKimlik | null;
  malzeme: { id: number; ad: string; birim: string | null };
  miktar: string;
  karsilanan: string | null;
  kaynak: StokAkisKonumGirdisi | null;
  hedef: StokAkisKonumGirdisi | null;
  // İstekte konum yoktur: hedef istasyon ve (varsa) kaynak istasyon adıyla verilir.
  istasyon: AdliKimlik | null;
  kaynakIstasyon: AdliKimlik | null;
  durum: string;
  cikisNedeni: string | null;
  girisKaynagi: string | null;
  statuDegisti: boolean;
  geriAlindi: boolean;
  neden: string | null;
  // 5425: emrin harcadığı lotun mal kabulü; miktar emrin payı değil lotun tamamıdır.
  lotunTamami?: boolean;
  // 4500 D2: emre bağlı değil (üretim yeri hareketi); satırda açılabilen düzeltme (kapanış kilidi eklenmiş).
  emirsiz: boolean;
  duzelt: UretimAkisiStokDuzeltmesi | null;
  // Fason devrinin parça adedi; öteki satırda miktar malzemenin birimindedir.
  adet: number | null;
}

const KONUM_YER_TURU: Readonly<Record<string, UretimAkisiYerTuru>> = {
  istasyon: 'istasyon', raf_gozu: 'depo', depo_zemini: 'depo', ara_alan: 'ara_alan', kabul: 'kabul', fason: 'fason',
};
export function konumYeri(k: StokAkisKonumGirdisi | null): UretimAkisiYerSecimi | null {
  if (k === null) return null;
  return { tur: KONUM_YER_TURU[k.tur] ?? 'diger', ad: k.ad ?? k.kod, konumId: k.id, istasyonId: k.istasyonId, firmaId: null, rota: false, islem: null };
}
const istasyonYeri = (i: AdliKimlik | null): UretimAkisiYerSecimi | null =>
  (i === null ? null : { tur: 'istasyon', ad: i.ad, konumId: null, istasyonId: i.id, firmaId: null, rota: false, islem: null });
// Stok konumu olmayan, istasyonun haritadaki çıkış alanı.
const CIKIS_ALANI: UretimAkisiYerSecimi = { tur: 'diger', ad: 'Çıkış alanı', konumId: null, istasyonId: null, firmaId: null, rota: false, islem: null };
const DEPO_YERI: UretimAkisiYerSecimi = { tur: 'depo', ad: 'Depo', konumId: null, istasyonId: null, firmaId: null, rota: false, islem: null };

function hareketIslemi(k: StokAkisKaynagi): string {
  if (k.durum === 'cikis') return k.cikisNedeni === 'uretime_sarf' ? 'Sarf' : k.cikisNedeni === 'fire' ? 'Fire' : 'Çıkış';
  if (k.durum === 'giris') return k.girisKaynagi === 'uretim' ? 'Üretim girişi' : 'Giriş';
  if (k.durum === 'transfer') return k.statuDegisti ? 'Statü değişimi' : 'Taşıma';
  if (k.durum === 'geri_alma') return 'Geri alma';
  return 'Sayım düzeltmesi';
}
function stokIslemi(k: StokAkisKaynagi): string {
  switch (k.tur) {
    case 'istek_acildi': return 'Malzeme istendi';
    case 'istek_kapandi': return k.durum === 'teslim' ? 'İstek teslim edildi' : k.neden !== null ? 'İstek reddedildi' : 'İstek iptal edildi';
    case 'teslim_gonderildi': return k.durum === 'yolda' ? 'Teslim gönderildi' : 'Taşındı';
    case 'teslim_kapandi': return k.durum === 'teslim' ? 'Teslim alındı' : k.durum === 'red' ? 'Teslim reddedildi' : 'Teslim iptal edildi';
    case 'fason_birakildi': return k.hedef === null ? 'Çıkış alanına bırakıldı' : 'Sevkiyat alanına götürüldü';
    case 'fason_devri': return k.durum === 'geri_cekildi' ? 'Bırakma geri çekildi'
      : k.durum === 'alindi_birakmasiz' ? 'Bırakılmadan teslim alındı' : 'Depo teslim aldı';
    case 'hareket': return hareketIslemi(k);
  }
}
function stokSonucu(k: StokAkisKaynagi): UretimAkisiSonucu {
  if (k.geriAlindi) return 'geri_alindi';
  if ((k.tur === 'teslim_kapandi' || k.tur === 'teslim_gonderildi') && k.durum === 'red') return 'reddedildi';
  if (k.tur === 'istek_kapandi' && k.durum === 'iptal') return k.neden !== null ? 'reddedildi' : 'geri_alindi';
  if (k.tur === 'teslim_kapandi' && k.durum === 'iptal') return 'geri_alindi';
  return 'yazildi';
}
// Üretimden giriş adet olarak Çıkan'da da görünür (tam sayıysa); öteki satırda taşınan malzeme Giren'dir.
function cikanAdet(k: StokAkisKaynagi): number | null {
  if (k.adet !== null) return k.adet;
  if (k.tur !== 'hareket' || k.durum !== 'giris' || k.girisKaynagi !== 'uretim') return null;
  return /^\d+(\.0+)?$/.test(k.miktar) ? Number.parseInt(k.miktar, 10) : null;
}

export function stokAkisSatiri(k: StokAkisKaynagi): UretimAkisiSatiri {
  const istek = k.tur === 'istek_acildi' || k.tur === 'istek_kapandi';
  const fason = k.tur === 'fason_birakildi' || k.tur === 'fason_devri';
  const miktar = k.tur === 'istek_kapandi' || k.tur === 'teslim_kapandi' || k.tur === 'fason_devri' ? (k.karsilanan ?? k.miktar) : k.miktar;
  return {
    id: k.id, zaman: k.zaman, asama: k.tur === 'hareket' ? 'stok' : fason ? 'fason' : 'malzeme', islem: stokIslemi(k),
    emir: k.emir, parca: k.parca, adim: k.adim, makine: null, istasyon: istek ? k.istasyon : null, ureten: k.ureten,
    baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null,
    sonuc: stokSonucu(k), sahip: null, neden: k.lotunTamami === true ? ['Lotun tamamı', k.neden].filter((x) => x !== null).join(' · ') : k.neden,
    giren: { malzemeId: k.malzeme.id, ad: k.malzeme.ad, miktar, birim: k.malzeme.birim },
    nereden: istek ? (istasyonYeri(k.kaynakIstasyon) ?? DEPO_YERI) : konumYeri(k.kaynak),
    cikan: cikanAdet(k),
    nereye: istek ? istasyonYeri(k.istasyon) : k.tur === 'fason_birakildi' && k.hedef === null ? CIKIS_ALANI : k.durum === 'geri_cekildi' ? null : konumYeri(k.hedef),
    ...(k.duzelt === null ? {} : { stokDuzelt: k.duzelt }),
    ...(k.emirsiz ? { emirsiz: true as const } : {}),
  };
}

// 4500 D2: kapanışı tamamlanan emrin stok kaydı da değişmez (1080 a); engel kapanışınsa ekran "Kapanışı geri aç" gösterir. Emirsiz
// satırda kapanış kilidi yok (Varsayım 5).
export function stokDuzeltmesi(
  d: { tur: 'hareket' | 'teslim'; id: number; eylemler: readonly UretimAkisiStokDuzeltmesi['eylemler'][number][]; engel: string | null } | null,
  kapanisKilidi: string | null,
): UretimAkisiStokDuzeltmesi | null {
  if (d === null) return null;
  if (d.engel === null && kapanisKilidi !== null) return { tur: d.tur, id: d.id, eylemler: [], engel: kapanisKilidi, kapanisKilitli: true };
  return { tur: d.tur, id: d.id, eylemler: [...d.eylemler], engel: d.engel, kapanisKilitli: false };
}

// ---- 4248 G5: üretim satırında adımın Giren/Nereden/Çıkan/Nereye hücreleri (adım düzeyinde, varsayım 1) ----------------------------
export interface AdimYerGirdisi {
  giren: { malzemeId: number; ad: string; miktar: string | null; birim: string | null } | null;
  nereden: StokAkisKonumGirdisi | null;
  neredenIstek: { id: number; durum: 'istendi' | 'alindi'; kaynakIstasyon: AdliKimlik | null } | null;
  nereye: StokAkisKonumGirdisi | null;
  nereyeTeslim: { id: number; durum: 'yolda' | 'alindi'; hareketId: number | null } | null;
  istasyonKonumId: number | null;
}
// Açık istek varsa Nereden isteğin kaynağıdır (seçilen yer ve hali); yoksa girdinin düşüldüğü ya da durduğu konum. Nereye teslim varsa
// hedefi, yoksa çıktının durduğu istasyon. Rota işareti konuma göredir (4248 R, 4338): Nereden adımın giriş yeri (yoksa öncülün yeri),
// Nereye adımın çıkış yeri, sonraki adımın seçili girişi ya da istasyonun kendisi.
// rotaIciHedefler: Nereye'den başka gerekçesiz gidilen yerler (4338: çıkış yeri seçilmemişse sonraki adımın girişi ya da istasyonu).
export interface AdimRotaKonumu { girisKonumId: number | null; nereyeKonumId: number | null; rotaIciHedefler?: readonly number[] }
export function adimYerleri(
  s: UretimAkisiSatiri, o: AdimYerGirdisi, cikan: number | null, rota: AdimRotaKonumu,
): UretimAkisiSatiri {
  const istek = o.neredenIstek;
  const durdugu = konumYeri(o.nereden);
  const nereden = istek !== null
    ? { ...(istasyonYeri(istek.kaynakIstasyon) ?? DEPO_YERI), islem: { tur: 'istek' as const, id: istek.id, durum: istek.durum, hareketId: null } }
    : durdugu === null ? null : { ...durdugu, rota: rota.girisKonumId !== null && o.nereden?.id === rota.girisKonumId };
  const teslim = o.nereyeTeslim;
  const hedef = konumYeri(o.nereye);
  // 4338: teslim yokken çıktı istasyonda durur; rota Nereye'si istasyonun kendisiyse (parça istasyonda kalır) hücre rota işaretlidir.
  const nereyeRota = o.nereye != null && (o.nereye.id === rota.nereyeKonumId || (rota.rotaIciHedefler ?? []).includes(o.nereye.id));
  const nereye = hedef === null ? null : teslim === null ? { ...hedef, rota: nereyeRota } : {
    ...hedef, rota: nereyeRota, islem: { tur: 'teslim' as const, id: teslim.id, durum: teslim.durum, hareketId: teslim.hareketId },
  };
  return { ...s, giren: o.giren, nereden, cikan, nereye };
}

export const sorunluMu = (s: { sonuc: UretimAkisiSonucu }): boolean => SORUNLU_SONUCLAR.includes(s.sonuc);

export type AkisSuzgeci = {
  asama?: UretimAkisiAsamasi | undefined;
  kaynak?: UretimAkisiKaynagi | undefined;
  sorunlu: boolean;
  ara?: string | undefined;
} & { [K in UretimAkisiSuzulenSutun as `s_${K}`]?: string | undefined };

// 4276-3: sütunun ekranda yazılan metni (istemci sütunlarıyla aynı; ad eşlemeleri paylaşılan sabitlerde). Sütun süzgeci bunun içinde arar.
export function akisSutunMetni(s: UretimAkisiSatiri, sutun: UretimAkisiSuzulenSutun): string {
  switch (sutun) {
    // 4500 D2: emirsiz stok satırı Emir sütununda "Emirsiz" yazar; süzgeçte bu değerle bulunur.
    case 'emir': return s.emir?.no ?? (s.emirsiz === true ? URETIM_AKISI_EMIRSIZ : '');
    case 'parca': return s.parca === null ? '' : `${s.parca.no} ${s.parca.ad}`;
    case 'asama': return URETIM_AKISI_ASAMA_ADLARI[s.asama];
    case 'durum': return s.sahip === null ? URETIM_AKISI_SONUC_ADLARI[s.sonuc] : `${URETIM_AKISI_SONUC_ADLARI[s.sonuc]} · sahip ${URETIM_AKISI_SAHIP_ADLARI[s.sahip]}`;
    case 'kaynak': return s.kaynak === null ? '' : URETIM_AKISI_KAYNAK_ADLARI[s.kaynak];
    // Sütun "Makine / istasyon"dur: makinesi olmayan satırda istasyon yazar, süzgeç de onu bulur.
    case 'makine': return s.makine?.ad ?? s.istasyon?.ad ?? '';
    case 'istasyon': return s.istasyon?.ad ?? '';
    case 'ureten': return s.ureten?.ad ?? '';
    case 'adim': return s.adim === null ? '' : `OP ${String(s.adim.opNo)} ${s.adim.ad}`;
    case 'islem': return s.islem;
    case 'neden': return [s.bagliEmir?.no, s.neden].filter((x) => x != null && x !== '').join(' · ');
  }
}

// 5658: sütun sırası. Değeri olmayan satır iki yönde de sondadır; eşit satırlar en yeniden eskiye kalır.
function siraDegeri(s: UretimAkisiSatiri, sutun: UretimAkisiSiralananSutun): number | string | null {
  switch (sutun) {
    case 'zaman': return Date.parse(s.zaman);
    case 'adim': return s.adim?.opNo ?? null;
    case 'saglam': return s.saglam;
    case 'hurda': return s.hurda;
    case 'sure': return s.sureDk;
    case 'emir': case 'parca': case 'asama': case 'islem': case 'makine': case 'istasyon': case 'ureten': case 'kaynak': case 'durum': return akisSutunMetni(s, sutun) || null;
  }
}
export function akisiSirala(satirlar: readonly UretimAkisiSatiri[], sutun: UretimAkisiSiralananSutun, yon: 'artan' | 'azalan'): UretimAkisiSatiri[] {
  const metin = new Intl.Collator('tr', { numeric: true });
  const isaret = yon === 'artan' ? 1 : -1;
  return satirlar.map((s, i) => ({ s, i, d: siraDegeri(s, sutun) })).sort((a, b) => {
    if (a.d === null || b.d === null) return a.d === b.d ? a.i - b.i : a.d === null ? 1 : -1;
    const f = typeof a.d === 'number' && typeof b.d === 'number' ? a.d - b.d : metin.compare(String(a.d), String(b.d));
    return f * isaret || a.i - b.i;
  }).map((x) => x.s);
}

function suzgectenGecer(s: UretimAkisiSatiri, suzgec: AkisSuzgeci, aranan: string, sutunlar: readonly [UretimAkisiSuzulenSutun, string][]): boolean {
  if (suzgec.kaynak !== undefined && s.kaynak !== suzgec.kaynak) return false;
  if (suzgec.sorunlu && !sorunluMu(s)) return false;
  for (const [sutun, metin] of sutunlar) if (!aramaMetni(akisSutunMetni(s, sutun)).includes(metin)) return false;
  if (aranan === '') return true;
  // 5658: arama satırda yazan adları bulur; ayrı alanların sonu ile başı birleşip yanlış eşleşmesin diye alanlar satır sonuyla ayrılır.
  // Üretim satırının Nereden ve Nereye yeri sayfa seçildikten sonra yazılır, aramaya girmez.
  return aramaMetni([
    s.emir?.no, akisSutunMetni(s, 'parca'), s.ureten?.ad, s.makine?.ad, s.istasyon?.ad, akisSutunMetni(s, 'adim'), s.islem, akisSutunMetni(s, 'neden'),
    s.kart?.no, s.giren?.ad, s.nereden?.ad, s.nereye?.ad,
  ].filter(Boolean).join('\n')).includes(aranan);
}

// Aşama çipinin sayıları aşama süzgecinden önce sayılır: çip öteki aşamalarda kaç satır olduğunu da gösterir.
// 4276: satırlar en yeniden geriye tek tek verilir; süzgeçten geçen satır aşama sayısına girer, aşama süzgecinden de geçerse eşleşir (true).
// Aşama çipleri aşama süzgecinden önceki sayılardır (bugünkü kural); bellek yalnız sayıları tutar.
export function akisSayaci(suzgec: AkisSuzgeci): {
  ekle: (s: UretimAkisiSatiri) => boolean; asamalar: Record<UretimAkisiAsamasi, { toplam: number; sorunlu: number }>;
} {
  const aranan = aramaMetni(suzgec.ara ?? '');
  const sutunlar = URETIM_AKISI_SUZULEN_SUTUNLAR.flatMap((k): [UretimAkisiSuzulenSutun, string][] => {
    const m = aramaMetni(suzgec[`s_${k}`] ?? '');
    return m === '' ? [] : [[k, m]];
  });
  const asamalar = Object.fromEntries(URETIM_AKISI_ASAMALARI.map((a) => [a, { toplam: 0, sorunlu: 0 }])) as Record<UretimAkisiAsamasi, { toplam: number; sorunlu: number }>;
  return {
    asamalar,
    ekle: (s) => {
      if (!suzgectenGecer(s, suzgec, aranan, sutunlar)) return false;
      asamalar[s.asama].toplam += 1;
      if (sorunluMu(s)) asamalar[s.asama].sorunlu += 1;
      return suzgec.asama === undefined || s.asama === suzgec.asama;
    },
  };
}

export function akisiSuz(satirlar: readonly UretimAkisiSatiri[], suzgec: AkisSuzgeci): {
  satirlar: UretimAkisiSatiri[]; asamalar: Record<UretimAkisiAsamasi, { toplam: number; sorunlu: number }>;
} {
  const sayac = akisSayaci(suzgec);
  return { satirlar: satirlar.filter((s) => sayac.ekle(s)), asamalar: sayac.asamalar };
}
