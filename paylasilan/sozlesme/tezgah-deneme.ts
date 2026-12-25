import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';
import { TEZGAH_DURUMLARI } from './tezgah-baglantisi.ts';
import { ALAN_SECIMLERI, ALARM_KAYNAKLARI, DENEME_PENCERELERI, GECIS_OLCUTLERI, PROGRAM_ESLESMELERI, SAYAC_UYARILARI, SAYIM_BEKLEMELERI } from './tezgah-deneme-sabitleri.ts';

export * from './tezgah-deneme-sabitleri.ts';

// Tezgâh verisi deneme sayfası (kart 3811): sayım, duruş, alarm ve OEE gölge modda hesaplanır, hiçbir başka modüle yazılmaz.
// Pencere bugün, dün ya da son 7 gündür; değer geçmişi 24 saat olduğundan uzun pencere durum örneklerinden ve alarm olaylarından hesaplanır.
export const denemeSorgusu = z.object({ pencere: z.enum(DENEME_PENCERELERI).default('bugun') });

const pencereSemasi = z.object({ ad: z.enum(DENEME_PENCERELERI), baslangic: zamanSemasi, bitis: zamanSemasi });
// Tezgâh cihazının eşlendiği CORE makinesi; eşleme onaylı değilse null.
const makineSemasi = z.object({ id: z.number().int(), kod: z.string(), ad: z.string() }).nullable();
// Bölümün hesaplayamadığı kısımların nedeni (ör. başka modülden okuma yok); uydurulmaz, ekranda yazar.
const eksiklerSemasi = z.array(z.string());

/* ---------------- Eşleme ---------------- */
// 4289: örnek terminalin sayım yazım kipi; hesap sayfaları tezgâh adedinin üretim emrine geçip geçmediğini buna göre söyler.
export const tezgahSayimYazimiCevabi = z.object({ kip: z.enum(['kapali', 'onayla', 'dogrudan']) });
export type TezgahSayimYazimiCevabi = z.output<typeof tezgahSayimYazimiCevabi>;

export const tezgahEslemeCevabi = z.object({
  makineler: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })),
  cihazlar: z.array(z.object({
    cihazAdi: z.string(),
    kaynak: z.enum(['mtconnect', 'lsv2']),
    // Onaylı eşleme; yoksa null. Öneri ad benzerliğinden gelir ("CNC002" ile "CNC-002"), onaylanmadıkça hiçbir hesapta kullanılmaz.
    makineId: z.number().int().nullable(),
    oneriMakineId: z.number().int().nullable(),
    cevrimdeParca: z.number().int().positive(),
    durusEsigiDk: z.number().int().positive(),
    alarmKaynagi: z.enum(ALARM_KAYNAKLARI).nullable(),
    degistiren: z.string().nullable(),
    degisti: zamanSemasi.nullable(),
    // 4347 D3: probe'daki PartCount öğeleri ve sayılacak olarak seçilen (null: ilk sayaç; hedef/kalan alt türü atlanır).
    sayacAdaylari: z.array(z.object({ kimlik: z.string(), altTur: z.string().nullable(), bilesen: z.string().nullable() })),
    sayacOgesi: z.string().nullable(),
    // Seçim yok ve hedef/kalan dışında birden çok sayaç var.
    cokluSayac: z.boolean(),
    // 4624 bölüm 2: beş değerin seçili öğesi (null: otomatik) ve otomatik kuralın bugün okuduğu öğe (yoksa null).
    alanlar: z.array(z.object({ alan: z.enum(ALAN_SECIMLERI), secili: z.string().nullable(), otomatik: z.string().nullable() })),
    // Seçenekler: tezgâhın son okumasındaki kimlikli öğeler (koşul öğeleri hariç), son değeriyle.
    ogeAdaylari: z.array(z.object({ kimlik: z.string(), ad: z.string().nullable(), tur: z.string(), bilesen: z.string().nullable(), deger: z.string().nullable() })),
  })),
});
export type TezgahEslemeCevabi = z.output<typeof tezgahEslemeCevabi>;
export const tezgahEslemeGovdesi = z.object({
  makineId: z.number().int().positive().nullable(),
  cevrimdeParca: z.number().int().min(1).max(1000),
  durusEsigiDk: z.number().int().min(1).max(240),
  // 4347 D3: verilmezse kayıtlı seçim korunur; null ilk sayaçtır. Öğe tezgâhın sayaç adaylarından biri olmalıdır.
  sayacOgesi: z.string().min(1).max(100).nullable().optional(),
});
// 4624 bölüm 2: beş seçim birlikte yazılır; null otomatik kuraldır. Öğe tezgâhın son okumasında olmalıdır.
const OGE_KIMLIGI = z.string().min(1).max(100).nullable();
export const tezgahAlanSecimiGovdesi = z.object({
  secimler: z.object({ isMiliYuku: OGE_KIMLIGI, isMiliHizi: OGE_KIMLIGI, isMiliSicakligi: OGE_KIMLIGI, takim: OGE_KIMLIGI, ilerleme: OGE_KIMLIGI }),
});
// Alarmı okunamayan tezgâhta geçişte alarmın alınacağı kaynak (4128); null seçimi kaldırır.
export const tezgahAlarmKaynagiGovdesi = z.object({ alarmKaynagi: z.enum(ALARM_KAYNAKLARI).nullable() });

/* ---------------- Sayım ---------------- */
export const tezgahSayimCevabi = z.object({
  pencere: pencereSemasi,
  eksikler: eksiklerSemasi,
  makineler: z.array(z.object({
    cihazAdi: z.string(),
    makine: makineSemasi,
    cevrimdeParca: z.number().int(),
    // 4347 D3: tezgâh birden çok parça sayacı gönderiyor ve sayılacak olan seçilmedi (ilk sayaç sayılıyor).
    cokluSayac: z.boolean(),
    isler: z.array(z.object({
      // Terminaldeki makine kullanım aralığı; iş bilgisi (iş emri, OP, parça) başka modülden gelmezse null.
      baslangic: zamanSemasi,
      bitis: zamanSemasi.nullable(),
      isEmriNo: z.string().nullable(),
      op: z.string().nullable(),
      parcaNo: z.string().nullable(),
      // Sayacı parçaya çeviren değer: iş emri adımınınki (3814 a), OP adımsız kullanımda tezgâh eşlemesininki.
      cevrimdeParca: z.number().int().positive(),
      cevrimdeParcaKaynagi: z.enum(['emir', 'tezgah']),
      // Tezgâh sayacının aralıktaki artışı (geri gidişte taban yenilenir); okunamadıysa null.
      sayacFarki: z.number().int().nullable(),
      // Üretim artışı (kip otomatik, Dryrun ve Singleblock kapalı) × çevrimde parça.
      tezgahAdedi: z.number().int().nullable(),
      // Üretim sayılmayan artış (deneme, ayar, tek tümce, Dryrun) × çevrimde parça.
      denemeAyarAdedi: z.number().int().nullable(),
      // İlk parça onayına kadarki artış; onay anı bilinmiyorsa null.
      ayarAdedi: z.number().int().nullable(),
      saglam: z.number().int().nullable(),
      hurda: z.number().int().nullable(),
      farkAdet: z.number().int().nullable(),
      farkYuzde: z.number().nullable(),
      programlar: z.array(z.string()),
      programEslesmesi: z.enum(PROGRAM_ESLESMELERI),
      // Proses'te parça ve OP için kayıtlı (eski olmayan) NC program adları; kayıt yoksa boş (eşleşme tahmindir).
      ncProgramlari: z.array(z.string()),
      sayacGeriGitti: z.boolean(),
      // Heidenhain: işin onaylı program dosyasının boyutu ya da tarihi sonradan değişti; ölçülemiyorsa (MTConnect, liste yok) null.
      programDegisti: z.boolean().nullable(),
      // Geçiş açık olsaydı operatöre öneri olarak düşecek adet; hiçbir yere yazılmaz.
      golgeOneri: z.number().int().nullable(),
      // 4347 D4: sayaç sağlığı işaretleri (yalnız gösterim): donuk, büyük sıçrama, ısınma programı, sıfırlamada kayıp olası, kaynak değişti.
      sayacUyarilari: z.array(z.enum(SAYAC_UYARILARI)),
    })),
    // Makinede pencerede sayaç artışı görülen programlar; isEmirleri boşsa program hiçbir işe bağlanmadı.
    programKullanimi: z.array(z.object({
      program: z.string(), ilk: zamanSemasi, son: zamanSemasi, uretimArtisi: z.number().int(), denemeArtisi: z.number().int(), isEmirleri: z.array(z.string()),
    })),
  })),
});
export type TezgahSayimCevabi = z.output<typeof tezgahSayimCevabi>;

/* ---------------- Duruş ve alarm ---------------- */
export const CIZGI_HALLERI = ['calisiyor', 'bekliyor', 'alarm', 'baglanti-yok', 'vardiya-disi'] as const;
export const DURUS_SINIFLARI = ['ariza', 'olcum', 'is-yok', 'neden-sorulacak'] as const;
export const tezgahDurusCevabi = z.object({
  pencere: pencereSemasi,
  eksikler: eksiklerSemasi,
  makineler: z.array(z.object({
    cihazAdi: z.string(),
    makine: makineSemasi,
    durusEsigiDk: z.number().int(),
    cizgi: z.array(z.object({ baslangic: zamanSemasi, bitis: zamanSemasi, hal: z.enum(CIZGI_HALLERI) })),
    adaylar: z.array(z.object({
      baslangic: zamanSemasi, bitis: zamanSemasi, saniye: z.number().int(),
      sinif: z.enum(DURUS_SINIFLARI), metin: z.string().nullable(), isEmriNo: z.string().nullable(),
    })),
    kisaDuruslar: z.object({ adet: z.number().int(), saniye: z.number().int() }),
    toplamDurusSaniye: z.number().int(),
    // Terminalde karşılığı olmayan duruş; terminal duruş kaydı okunamıyorsa null.
    kayitsizDurusSaniye: z.number().int().nullable(),
    // Alarm okunamıyorsa nedeni (ör. kumanda desteklemiyor); okunuyorsa null.
    alarmTani: z.string().nullable(),
  })),
  enSikAlarmlar: z.array(z.object({ cihazAdi: z.string(), kod: z.string().nullable(), metin: z.string(), adet: z.number().int(), saniye: z.number().int() })),
  alarmOlaylari: z.array(z.object({
    cihazAdi: z.string(), kod: z.string().nullable(), metin: z.string(), baslangic: zamanSemasi, bitis: zamanSemasi.nullable(), isEmriNo: z.string().nullable(),
  })),
});
export type TezgahDurusCevabi = z.output<typeof tezgahDurusCevabi>;

/* ---------------- OEE ---------------- */
const oranlar = z.object({
  kullanilabilirlik: z.number().nullable(), performans: z.number().nullable(), kalite: z.number().nullable(), oee: z.number().nullable(),
});
export const tezgahOeeCevabi = z.object({
  pencere: pencereSemasi,
  eksikler: eksiklerSemasi,
  makineler: z.array(z.object({
    cihazAdi: z.string(),
    makine: makineSemasi,
    tezgah: oranlar,
    // OEE modülünün aynı penceredeki değeri; okunamazsa null.
    modul: oranlar.nullable(),
    calismaSaniye: z.number().int().nullable(),
    planliSaniye: z.number().int().nullable(),
    // Ardışık sayaç artışları arasındaki sürelerin ortancası; içinde eşikten uzun duruş olan aralık sayılmaz. Örnek azsa null.
    gercekCevrimSaniye: z.number().nullable(),
    // Gerçek çevrim için yeterli artış ya da aralık yok (CEVRIM_ESIKLERI).
    cevrimOrnekAz: z.boolean(),
    // Standart ile gerçek çevrim arasında CEVRIM_ESIKLERI.standartSupheKati'ndan büyük fark var: performans güvenilmez.
    standartSupheli: z.boolean(),
    standartCevrimSaniye: z.number().nullable(),
    // Önerilir, yazılmaz.
    onerilenStandartSaniye: z.number().nullable(),
    hizDusurmeSaniye: z.number().int().nullable(),
  })),
});
export type TezgahOeeCevabi = z.output<typeof tezgahOeeCevabi>;

/* ---------------- Geçiş hazırlığı ---------------- */
export const tezgahGecisCevabi = z.object({
  pencere: pencereSemasi,
  makineler: z.array(z.object({
    cihazAdi: z.string(),
    makine: makineSemasi,
    olcutler: z.array(z.object({
      olcut: z.enum(GECIS_OLCUTLERI),
      tamam: z.boolean(),
      // Kaynak bu bilgiyi vermiyor (ör. Heidenhain alarmı); eksik sayılmaz, tamam da değildir.
      olculemez: z.boolean(),
      // Ölçülen değer metni ("%0,4", "3 iş") ve eksikse nedeni.
      deger: z.string().nullable(),
      neden: z.string().nullable(),
    })),
    // Ölçülemeyen alarm için seçilen başka kaynak; seçilince ölçüt hazırlığı düşürmez.
    alarmKaynagi: z.enum(ALARM_KAYNAKLARI).nullable(),
    hazir: z.boolean(),
    // SmartES'ten okunan makine OEE geçişi alamaz (4400).
    smartes: z.boolean(),
    // Makinenin açık OEE geçişi (4400): açıkken makine OEE'sinde çalışma süresi tezgâhtan gelir; kapalıyken null.
    oeeGecisi: z.object({ baslangic: zamanSemasi, acan: z.string().nullable() }).nullable(),
  })),
});
export type TezgahGecisCevabi = z.output<typeof tezgahGecisCevabi>;

// Örnek makine terminali komutları (4289): Üretim Terminali'nin üretim emri komutlarıyla yazar; tezgâha hiçbir şey gönderilmez.
const ADET = z.number().int().positive().max(1_000_000);
const KIMLIK = z.number().int().positive().max(2147483647);
// İstemci gördüğü farkı gönderir; sunucu farkı yeniden hesaplar, değiştiyse yazmaz (Risk t3).
export const terminalSayimOnayGovdesi = z.object({ fark: ADET });
export const terminalFireGovdesi = z.object({ adet: ADET, hurdaNedeniId: KIMLIK });
// Duruşun anı gövdede yoktur: sunucu kendi okumasından alır (Risk t5).
export const terminalDurdurGovdesi = z.object({ durusNedeniId: KIMLIK });
export const terminalKomutCevabi = z.object({ emirId: z.number().int(), isEmriId: z.number().int() });
export type TerminalKomutCevabi = z.output<typeof terminalKomutCevabi>;
// Örnek terminalin yazma durumu (4289): sunucunun farkı (Risk t1-t2) ve makinedeki işin hâli; düğmeler bunu okur.
export const terminalDurumCevabi = z.object({
  is: z.object({ emirId: z.number().int(), isEmriId: z.number().int(), durdu: z.boolean() }).nullable(),
  fark: z.number().int().nullable(),
  tezgah: z.number().int().nullable(),
  terminal: z.number().int().nullable(),
  neden: z.string().nullable(),
  // 4289 D3: sayım yazımı kipi (Sistem Ayarları) ve Doğrudan kipte makinenin bekleme nedeni; bekleme yoksa null.
  kip: z.enum(['kapali', 'onayla', 'dogrudan']),
  bekleme: z.enum(SAYIM_BEKLEMELERI).nullable(),
  beklemeMetni: z.string().nullable(),
  hata: z.string().nullable(),
  // 4623 A: makinenin üretim kaynağı ve çalışmanın sahibi terminalin saymasına izin vermiyorsa nedeni (düğmeler kapalı); açıksa null.
  kaynakReddi: z.string().nullable(),
});
export type TerminalDurumCevabi = z.output<typeof terminalDurumCevabi>;
export const terminalYenidenDeneCevabi = z.object({ bekleme: z.string().nullable() });

// 4399: Üretim Terminali tezgâh şeridi. Terminal makineyi koduyla bilir; onaylı eşleme yoksa şerit yoktur. Değerler yalnız okunur,
// tezgâha hiçbir şey gönderilmez. Tezgâhın okuması yoksa durum null'dır ve şerit çizilmez. Süreler sunucunun anına göre saniyedir.
export const makineKoduParametresi = z.object({ makineKodu: z.string().min(1).max(100) });
export const makineSeridiCevabi = z.object({
  esli: z.boolean(),
  cihazAdi: z.string().nullable(),
  durum: z.enum(TEZGAH_DURUMLARI).nullable(),
  program: z.string().nullable(),
  alarm: z.string().nullable(),
  tezgah: z.number().int().nullable(),
  terminal: z.number().int().nullable(),
  fark: z.number().int().nullable(),
  // Şimdiki durumun süresi (durum örneği okumayla aynı durumu söylüyorsa), son okumanın yaşı ve okuma eskidiyse eski.
  durumSn: z.number().int().nonnegative().nullable(),
  okunduSn: z.number().int().nonnegative().nullable(),
  eski: z.boolean(),
  // Okuma kesikken şerit çizilsin mi (ayar uyari-tezgah-okuma-yok); okuma varken false.
  okumaUyarisi: z.boolean().optional(),
  // Son iki üretim artışı arası (yükleme ve bekleme dahil); sıfırlama arada kaldıysa ya da iki artış yoksa null.
  sonCevrimSn: z.number().int().nonnegative().nullable(),
  // Farkın ait olduğu iş (makinede süren adım); terminal farkı yalnız ekranındaki iş buysa yazar.
  isEmriId: z.number().int().nullable(),
  // Fark pozitif ve sayım yazımı bu makinede onaya açık (kip Onayla ya da Doğrudan kipte onay bekleyen makine; SmartES'ten sayılan değil).
  yazilabilir: z.boolean(),
  // Fark eksi (terminal tezgâhtan fazla saymış), iş durmamış, sayım yazımı kapalı değil ve SmartES'ten sayılmıyor: terminalin
  // sayım düzeltmesiyle (prod.fix) fark kadar düşülebilir (4399 N düş).
  dusulebilir: z.boolean(),
  // 4398: tezgâh eşleme eşiğinden uzun süredir çalışmıyor (bekliyor/alarm), okuma taze, makinede iş var ve makine SmartES'ten
  // okunmuyor: terminal duruş nedenini sorar (nedenli duruşta sormaz, karar terminalin). sn duruşun süresi (durdur komutuyla aynı
  // duruş başından), alarmlı alarm hâli ya da açık alarm iletisi; basladi duruş başı (terminal duruş başına tek amir çağrısı, D2).
  durus: z.object({ sn: z.number().int().nonnegative(), alarmli: z.boolean(), basladi: z.string() }).nullable(),
  // 4623 B4b: makinede SmartES'te çalışan ama CORE'da emri olmayan iş (no'su giden kutusunda ve aynada yok); taze okuma, en yeni başlayan.
  smartesEmirsiz: z.object({ isEmriNo: z.string(), baslangic: zamanSemasi.nullable() }).nullable().optional(),
  // 4851: makinede terminal işi çalışırken SmartES'in gösterdiği başka iş; emri CORE'da yoksa emirNo ve opNo null.
  smartesBaska: z.object({ isEmriNo: z.string(), emirNo: z.string().nullable(), opNo: z.number().int().nullable() }).nullable().optional(),
});
export type MakineSeridiCevabi = z.output<typeof makineSeridiCevabi>;
