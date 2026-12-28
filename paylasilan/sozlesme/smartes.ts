import { z } from 'zod';
import { listeCevapSemasi, listeSorguAlanlari, sayfaSorguAlanlari } from '../liste.ts';
import { surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { gidenBelgeKaydi } from './giden-belge-kaydi.ts';
import { DEVREYE_DURUMLARI } from './smartes-devreye-alma.ts';
import { SMARTES_URETIM_KAYNAKLARI } from './uretim-kaynagi-sabitleri.ts';

// SmartES bağlantısı (kart #778): kod eşlemesi, okunan makine gerçekleşenleri ve iş emri giden kutusu.
export const SMARTES_ESLEME_TURLERI = ['istasyon', 'is-merkezi', 'makine', 'operasyon-tipi', 'durus-nedeni', 'kullanici'] as const;
export type SmartesEslemeTuru = (typeof SMARTES_ESLEME_TURLERI)[number];
export const SMARTES_ESLEME_TURU_ADLARI: Readonly<Record<SmartesEslemeTuru, string>> = {
  istasyon: 'İstasyon', 'is-merkezi': 'İş merkezi', makine: 'Makine', 'operasyon-tipi': 'Operasyon tipi', 'durus-nedeni': 'Duruş nedeni', kullanici: 'Kullanıcı',
};

export const SMARTES_BAGLANTI_DURUMLARI = ['kapali', 'acik', 'ortam-degiskeni-yok'] as const;
export type SmartesBaglantiDurumu = (typeof SMARTES_BAGLANTI_DURUMLARI)[number];
export const SMARTES_OKUMA_KAYNAKLARI = ['is-emri-durumu', 'durus', 'alarm'] as const;

export const durumCevabi = z.object({
  baglanti: z.enum(SMARTES_BAGLANTI_DURUMLARI),
  okumalar: z.array(z.object({
    kaynak: z.enum(SMARTES_OKUMA_KAYNAKLARI),
    sonBitis: zamanSemasi.nullable(),
    sonDeneme: zamanSemasi,
    sonSonuc: z.enum(['tamam', 'hata']),
    sonHata: z.string().nullable(),
    okunan: z.number().int().nullable(),
    kimliksiz: z.number().int().nullable(),
  })),
  sayilar: z.object({
    isEmriDurumu: z.number().int(),
    durus: z.number().int(),
    alarm: z.number().int(),
    gidenGonderilen: z.number().int(),
    gidenHatali: z.number().int(),
  }),
});

export const SMARTES_ONERI_GEREKCELERI = ['ayni-kod', 'ayni-ad', 'benzer-ad'] as const;
export type SmartesOneriGerekcesi = (typeof SMARTES_ONERI_GEREKCELERI)[number];

export const eslemeSorgusu = z.object({ tur: z.enum(SMARTES_ESLEME_TURLERI) });

export const eslemelerCevabi = z.object({
  tur: z.enum(SMARTES_ESLEME_TURLERI),
  satirlar: z.array(z.object({
    tmiId: z.number().int(),
    tmiKod: z.string(),
    tmiAd: z.string(),
    aktif: z.boolean(),
    smartesKod: z.string().nullable(),
    // Eşleme yoksa null; düzenleme ve kaldırma bu sürümle gider.
    surum: surumSemasi.nullable(),
    // Eşlenmemiş kayda SmartES listesinden bulunan aday: aynı kod, aynı ad ya da benzer ad. Kişi onaylamadan eşleme yazılmaz.
    oneri: z.object({ kod: z.string(), ad: z.string().nullable(), gerekce: z.enum(SMARTES_ONERI_GEREKCELERI) }).nullable(),
    // Yalnız operasyon tipinde: bu tipte SmartES'e gidecek açık iş emri sayısı; önek değişince bunların kodu değişir. Öteki türde null.
    acikIsEmri: z.number().int().nullable(),
    // Yalnız iş merkezinde: merkezin istasyonları ve her birinin kendi SmartES kodu (varsa merkezinkinin önüne geçer). Öteki türde null.
    altIstasyonlar: z.array(z.object({ kod: z.string(), ad: z.string(), kendiKodu: z.string().nullable() })).nullable(),
    // Yalnız istasyonda: kendi eşlemesi yokken iş merkezinin kodunu miras alıyorsa o merkez ve kod.
    miras: z.object({ merkezKodu: z.string(), smartesKod: z.string() }).nullable(),
  })),
  // SmartES'in kendi listesi (istasyon, makine, operasyon); kod buradan seçilir. Hiç okunamadıysa null: kod elle girilir.
  smartesListesi: z.array(z.object({ kod: z.string(), ad: z.string().nullable() })).nullable(),
});

// Önerilerin onayı (tek ya da toplu): yalnız ekranda görülen öneriler gider. Sunucu öneriyi yeniden hesaplar; arada eşlenmiş,
// kodu başka kayda verilmiş ya da önerisi değişmiş satır yazılmaz, sayılır.
export const onerileriOnaylaGovdesi = z.object({
  tur: z.enum(SMARTES_ESLEME_TURLERI),
  satirlar: z.array(z.object({ tmiId: z.number().int().positive(), smartesKod: z.string().min(1).max(50) })).min(1).max(500),
});
export const onerileriOnaylaCevabi = z.object({ yazilan: z.number().int(), atlanan: z.number().int() });

// SmartES kodu baştan ve sondan boşluksuz, en çok 50 karakter; boş kod "kaldır" ucuyla gider.
const smartesKodu = z.string().trim().min(1, 'SmartES kodu zorunlu.').max(50, 'SmartES kodu en çok 50 karakter.');

export const eslemeAtaGovdesi = z.object({
  tur: z.enum(SMARTES_ESLEME_TURLERI),
  tmiId: z.number().int().positive(),
  smartesKod: smartesKodu,
  // Yeni eşlemede null; var olanı değiştirirken okunan sürüm.
  surum: surumSemasi.nullable(),
});

export const eslemeKaldirGovdesi = z.object({
  tur: z.enum(SMARTES_ESLEME_TURLERI),
  tmiId: z.number().int().positive(),
  surum: surumSemasi,
});

export const eslemeCevabi = z.object({ tmiId: z.number().int(), smartesKod: z.string().nullable(), surum: surumSemasi.nullable() });

export const sayfaSorgusu = z.object({ ...sayfaSorguAlanlari });
// Sunucuda sıralanan sütunlar; "CORE'a" (hesaplanır) ve ölçüm değeri (serbest metin) sıralanmaz. `yer`: istasyon, sonra makine.
export const isEmriDurumlariSorgusu = z.object({ ...listeSorguAlanlari(['isEmriNo', 'yer', 'operasyon', 'saglam', 'red', 'zaman']) });
export const duruslarSorgusu = z.object({ ...listeSorguAlanlari(['makine', 'neden', 'isEmriNo', 'baslangic', 'bitis']) });
export const alarmlarSorgusu = z.object({ ...listeSorguAlanlari(['makine', 'kod', 'aciklama', 'baslangic', 'bitis']) });
export const fireHareketleriSorgusu = z.object({ ...listeSorguAlanlari(['isEmriNo', 'yer', 'neden', 'adet', 'zaman']) });
export const ambarHareketleriSorgusu = z.object({ ...listeSorguAlanlari(['isEmriNo', 'stokNo', 'ambar', 'tur', 'miktar', 'zaman']) });
export const kaliteOlcumleriSorgusu = z.object({ ...listeSorguAlanlari(['isEmriNo', 'yer', 'olcum', 'sonuc', 'zaman']) });
export type IsEmriDurumlariSorgusu = z.input<typeof isEmriDurumlariSorgusu>;
export type DuruslarSorgusu = z.input<typeof duruslarSorgusu>;
export type AlarmlarSorgusu = z.input<typeof alarmlarSorgusu>;
export type FireHareketleriSorgusu = z.input<typeof fireHareketleriSorgusu>;
export type AmbarHareketleriSorgusu = z.input<typeof ambarHareketleriSorgusu>;
export type KaliteOlcumleriSorgusu = z.input<typeof kaliteOlcumleriSorgusu>;

// 4622 D2: okunan satırın alınmış emrin adımına bağlanamama nedeni.
export const SMARTES_BAGLANAMAMA_NEDENLERI = ['kod-yok', 'kod-tutmuyor', 'belirsiz'] as const;
export const isEmriDurumlariCevabi = listeCevapSemasi(z.object({
  smartesId: z.number().int(),
  isEmriNo: z.string().nullable(),
  erpId: z.string().nullable(),
  istasyonKodu: z.string().nullable(),
  operasyonKodu: z.string().nullable(),
  makineKodu: z.string().nullable(),
  stokNo: z.string().nullable(),
  saglam: z.number().int().nullable(),
  red: z.number().int().nullable(),
  makineSaglam: z.number().int().nullable(),
  makineRed: z.number().int().nullable(),
  baslangic: zamanSemasi.nullable(),
  bitis: zamanSemasi.nullable(),
  sonOkuma: zamanSemasi,
  // Satırın adet onayı (3173 b): bekleyeni varsa bekliyor, yoksa son kararı. Onaya hiç girmemiş satırda (istasyon terminalden sayılıyor
  // ya da satır SmartES'e geçilmeden önce başlamış) null.
  onay: z.enum(['bekliyor', 'onaylandi', 'reddedildi', 'yazildi', 'hata', 'kapandi']).nullable().optional(),
  // 4622 D2: SmartES'ten alınmış emrin satırı adıma bağlanamadıysa nedeni (CORE'a yazılmaz); bağlandıysa ya da emir alınmamışsa null.
  baglanamadi: z.enum(SMARTES_BAGLANAMAMA_NEDENLERI).nullable().optional(),
})).extend({
  // Bütün listede adıma bağlanamayan satır sayısı (sayfadan bağımsız).
  baglanamayan: z.number().int().nonnegative().optional(),
  // Sayımın CORE'a nasıl yazıldığı, bugünkü ayarla tek cümle; anlatan her ekran bunu gösterir.
  sayimIslenisi: z.string().optional(),
});

export const duruslarCevabi = listeCevapSemasi(z.object({
  smartesId: z.number().int(),
  makineKodu: z.string().nullable(),
  nedenKodu: z.string().nullable(),
  isEmriNo: z.string().nullable(),
  baslangic: zamanSemasi.nullable(),
  bitis: zamanSemasi.nullable(),
}));

export const alarmlarCevabi = listeCevapSemasi(z.object({
  smartesId: z.number().int(),
  makineKodu: z.string().nullable(),
  alarmKodu: z.string().nullable(),
  aciklama: z.string().nullable(),
  baslangic: zamanSemasi.nullable(),
  bitis: zamanSemasi.nullable(),
}));

export const gidenCevabi = listeCevapSemasi(z.object({
  isEmriId: z.number().int(),
  smartesIsEmriNo: z.string(),
  durum: z.enum(['gonderildi', 'hata', 'kapandi']),
  denemeSayisi: z.number().int(),
  sonDeneme: zamanSemasi,
  sonHata: z.string().nullable(),
  sonrakiDeneme: zamanSemasi.nullable(),
}));

// 3313: bağlantı izleme, SmartES'e gidemeyen iş emirleri. Kesin retten sonra iş emri durur (durdu); öteki hatalar kendiliğinden yinelenir.
export const smartesGidenIzlemeCevabi = z.object({
  belgeler: z.array(z.object({
    isEmriId: z.number().int(),
    smartesIsEmriNo: z.string(),
    denemeSayisi: z.number().int(),
    sonDeneme: zamanSemasi,
    neden: z.string().nullable(),
    sonrakiDeneme: zamanSemasi.nullable(),
    durdu: z.boolean(),
    // 4947: CORE'daki emir; yol yalnız emri görebilene gelir.
    kayit: gidenBelgeKaydi.nullable(),
  }).strict()),
  kesildi: z.boolean(),
});
export type SmartesGidenIzlemeCevabi = z.output<typeof smartesGidenIzlemeCevabi>;

// Duran iş emrini yeniden sıraya koyma; Logo'daki gibi bir istekte en çok 200 iş emri.
// 4529 D2: 16.12'de numarasız gitmiş SmartES iş emirlerinin bir kerelik CORE numarasına çevrilmesi (önizleme, sonra çevir).
export const SMARTES_NUMARA_DURUMLARI = ['cevrilecek', 'smartes-cevrilmis', 'eslesmedi', 'coklu'] as const;
export const smartesNumaraOnizlemesiCevabi = z.object({
  hazir: z.boolean(),
  ileti: z.string().nullable(),
  adimlar: z.array(z.object({
    isEmriId: z.number().int(), hedefNo: z.string(), smartesNo: z.string().nullable(), durum: z.enum(SMARTES_NUMARA_DURUMLARI),
    neden: z.string().nullable(), sirada: z.boolean(), sonDeneme: z.string().nullable(),
  })),
});
export type SmartesNumaraOnizlemesiCevabi = z.output<typeof smartesNumaraOnizlemesiCevabi>;
// Önizlemede görülen SmartES numarasıyla: çevirme anında SmartES kaydı başkaysa çevrilmez (önizlemeden sonra değişmiş).
export const smartesNumaraCevirGovdesi = z.object({
  adimlar: z.array(z.object({ isEmriId: z.number().int().positive(), smartesNo: z.string().trim().min(1).max(200) }).strict()).min(1).max(200),
}).strict();
export const smartesNumaraCevirCevabi = z.object({ sirada: z.number().int(), atlanan: z.number().int() });
export type SmartesNumaraCevirCevabi = z.output<typeof smartesNumaraCevirCevabi>;

export const SMARTES_YENIDEN_GONDER_AZAMI = 200;
export const smartesYenidenGonderGovdesi = z.object({
  isEmirleri: z.array(z.number().int().positive()).min(1).max(SMARTES_YENIDEN_GONDER_AZAMI),
}).strict();
export type SmartesYenidenGonderGovdesi = z.input<typeof smartesYenidenGonderGovdesi>;
// sirada: yeniden sıraya giren; durmayan: durmadığı için (gönderilmiş ya da kendiliğinden yinelenecek) dokunulmayan.
// listeDisi: gönderim listesinde olmadığı (bitmiş, taslak, fason) için atlanan; tek adımlı istekte bu durum 409'dur.
export const smartesYenidenGonderCevabi = z.object({ sirada: z.number().int(), durmayan: z.number().int(), listeDisi: z.number().int() });
export type SmartesYenidenGonderCevabi = z.output<typeof smartesYenidenGonderCevabi>;

export type DurumCevabi = z.output<typeof durumCevabi>;
export type EslemelerCevabi = z.output<typeof eslemelerCevabi>;
export type EslemeAtaGovdesi = z.input<typeof eslemeAtaGovdesi>;
export type EslemeKaldirGovdesi = z.input<typeof eslemeKaldirGovdesi>;
export type EslemeCevabi = z.output<typeof eslemeCevabi>;
export type IsEmriDurumlariCevabi = z.output<typeof isEmriDurumlariCevabi>;
export type DuruslarCevabi = z.output<typeof duruslarCevabi>;
export type AlarmlarCevabi = z.output<typeof alarmlarCevabi>;
export type GidenCevabi = z.output<typeof gidenCevabi>;

// Bağlantı hazırlığı ve canlı kontrol (Sistem Ayarları > Bağlantılar > Hazırlık). Durum adları logo sözleşmesindekiyle aynıdır.
export const SMARTES_AKIS_DURUMLARI = ['hazir', 'kapali', 'ayar-eksik', 'baglanmadi', 'kodda-yok'] as const;
export const SMARTES_AKIS_YONLERI = ['tmi-smartes', 'smartes-tmi'] as const;

export const smartesHazirlikCevabi = z.object({
  baglanti: z.enum(SMARTES_BAGLANTI_DURUMLARI),
  ortam: z.object({
    // Servisin tam adresi (kurum içi); tanımlı değilse null.
    adres: z.string().nullable(),
    adAlani: z.string().nullable(),
  }),
  akislar: z.array(z.object({
    anahtar: z.string(),
    yon: z.enum(SMARTES_AKIS_YONLERI),
    baslik: z.string(),
    aciklama: z.string(),
    // Servisteki komut adları; ekranda "Ayrıntı" altında durur.
    teknik: z.string().nullable().optional(),
    durum: z.enum(SMARTES_AKIS_DURUMLARI),
    // Akışın kendi Sistem Ayarları anahtarı; yoksa yalnız ana bağlantı anahtarına bağlıdır. Alan sonradan eklendi, eski istemci görmezden gelir.
    ayar: z.string().nullable().optional(),
    // İşlenen ve hatalı kayıt sayısı, son deneme; akışın kaydı yoksa null.
    islenen: z.number().int().nullable(),
    hatali: z.number().int().nullable(),
    sonDeneme: zamanSemasi.nullable(),
    // Son okumanın hatası (yalnız okuma akışlarında).
    sonHata: z.string().nullable(),
  })),
});

export const smartesKontrolCevabi = z.object({
  zaman: zamanSemasi,
  ulasildi: z.boolean(),
  adimlar: z.array(z.object({
    ad: z.string(),
    sonuc: z.enum(['tamam', 'hata', 'atlandi']),
    sureMs: z.number().int().nullable(),
    ileti: z.string(),
  })),
});

export type SmartesHazirlikCevabi = z.output<typeof smartesHazirlikCevabi>;
export type SmartesKontrolCevabi = z.output<typeof smartesKontrolCevabi>;

// Canlı makine panosu (3176): SmartES'ten makine başına anlık bilgi; CORE'un okuma zamanı ve durum değişimleriyle.
// "bilinmiyor": SmartES'in durum kodunun karşılığı henüz bilinmiyor; kod ham haliyle gösterilir, uydurulmaz.
export const SMARTES_MAKINE_DURUMLARI = ['calisiyor', 'bekliyor', 'alarm', 'kapali', 'baglanti-yok', 'bilinmiyor'] as const;
export type SmartesMakineDurumu = (typeof SMARTES_MAKINE_DURUMLARI)[number];

const durumDilimi = z.object({ durum: z.enum(SMARTES_MAKINE_DURUMLARI), baslangic: zamanSemasi, bitis: zamanSemasi.nullable() });

export const canliMakinelerCevabi = z.object({
  baglanti: z.enum(SMARTES_BAGLANTI_DURUMLARI),
  // Canlı makine okumasının kendi anahtarı (varsayılan kapalı); kapalıyken istek atılmaz, eski kayıtlar gösterilmez.
  okumaAcik: z.boolean(),
  // SmartES bu metodu sunmuyorsa false; pano "bu bilgiyi vermiyor" der, bağlantı hata sayılmaz.
  destekleniyor: z.boolean(),
  aralikSaniye: z.number().int(),
  sonOkuma: zamanSemasi.nullable(),
  makineler: z.array(z.object({
    makineKodu: z.string(),
    makineAdi: z.string().nullable(),
    // SmartES makine listesindeki tanım bilgisi; liste okunmadıysa ya da alan boşsa null.
    marka: z.string().nullable(),
    model: z.string().nullable(),
    kontrolUnitesi: z.string().nullable(),
    istasyonKodu: z.string().nullable(),
    istasyonAdi: z.string().nullable(),
    durum: z.enum(SMARTES_MAKINE_DURUMLARI),
    durumKodu: z.string().nullable(),
    durumBaslangic: zamanSemasi.nullable(),
    mod: z.string().nullable(),
    alarm: z.string().nullable(),
    uyari: z.string().nullable(),
    programNo: z.string().nullable(),
    programAdi: z.string().nullable(),
    sayac: z.number().int().nullable(),
    spindleYuku: z.number().nullable(),
    okundu: zamanSemasi,
    calisanIs: z.object({
      emirId: z.number().int(), emirNo: z.string(), opNo: z.number().int(), opAdi: z.string(),
      // SmartES'in kendi hesabı (WorkordersList): adetçe tamamlanma yüzdesi ve tahmini bitiş. SmartES vermediyse null.
      tamamlananYuzde: z.number().nullable(), tahminiBitis: zamanSemasi.nullable(),
    }).nullable(),
    bugun: z.array(durumDilimi),
  })),
});

// SmartES eksen bilgisini makine başına tek değer verir (eksen başına ayrı değer yoktur); takım için yalnız o anki cep numarası gelir.
export const canliMakineAyrintisiCevabi = z.object({
  makineKodu: z.string(),
  okundu: zamanSemasi,
  mod: z.string().nullable(),
  uyari: z.string().nullable(),
  sayacToplam: z.number().int().nullable(),
  eksenHizi: z.number().int().nullable(),
  eksenOrani: z.number().int().nullable(),
  spindle: z.object({ hiz: z.number().int().nullable(), yuk: z.number().int().nullable(), oran: z.number().int().nullable() }),
  takimCebi: z.number().int().nullable(),
  degisimler: z.array(z.object({ zaman: zamanSemasi, eski: z.enum(SMARTES_MAKINE_DURUMLARI).nullable(), yeni: z.enum(SMARTES_MAKINE_DURUMLARI), aciklama: z.string().nullable() })),
});
export const canliMakineParametresi = z.object({ kod: z.string().min(1).max(200) });
export type CanliMakinelerCevabi = z.output<typeof canliMakinelerCevabi>;
export type CanliMakineAyrintisiCevabi = z.output<typeof canliMakineAyrintisiCevabi>;

/* ---------------- Makine bulguları (kart 3192): makine verisiyle çalışanın girdiği karşılaştırılır; yalnız gösterilir ---------------- */

export const MAKINE_BULGU_TURLERI = ['durum', 'durus', 'sayim', 'program', 'cevrim', 'bitis', 'oee', 'oran', 'yuk', 'alarm'] as const;
export type MakineBulguTuru = (typeof MAKINE_BULGU_TURLERI)[number];
export const MAKINE_BULGU_TONLARI = ['tamam', 'uyari', 'hata', 'pasif'] as const;
export const MAKINE_CIZELGE_TURLERI = ['calisiyor', 'nedenli', 'nedensiz', 'alarm', 'kapali'] as const;

const bulguSerisi = z.object({ ad: z.string(), degerler: z.array(z.number().nullable()) });
const kategori = z.object({ etiket: z.string(), deger: z.number() });

export const makineBulgulariCevabi = z.object({
  okumaAcik: z.boolean(),
  sonOkuma: zamanSemasi.nullable(),
  // Tür henüz hesaplanmıyorsa (sonraki adımlar) kutu "veri yok" der: deger null.
  kutular: z.array(z.object({ tur: z.enum(MAKINE_BULGU_TURLERI), deger: z.string().nullable(), alt: z.string().nullable(), ton: z.enum(MAKINE_BULGU_TONLARI) })),
  bulgular: z.array(z.object({
    id: z.string(), tur: z.enum(MAKINE_BULGU_TURLERI), ton: z.enum(MAKINE_BULGU_TONLARI), makineKodu: z.string(), makineAdi: z.string().nullable(),
    emirNo: z.string().nullable(), opNo: z.number().int().nullable(), baslik: z.string(), hesap: z.string(), ne: z.string(), zaman: zamanSemasi,
  })),
  karne: z.array(z.object({
    makineKodu: z.string(), makineAdi: z.string().nullable(),
    hucreler: z.record(z.enum(MAKINE_BULGU_TURLERI), z.object({ metin: z.string().nullable(), ton: z.enum(MAKINE_BULGU_TONLARI) })),
  })),
  grafikler: z.object({
    cizelge: z.object({
      baslangic: zamanSemasi, bitis: zamanSemasi, simdi: zamanSemasi,
      satirlar: z.array(z.object({
        makineKodu: z.string(),
        parcalar: z.array(z.object({ baslangic: zamanSemasi, bitis: zamanSemasi, tur: z.enum(MAKINE_CIZELGE_TURLERI), not: z.string() })),
      })),
    }),
    duruslar: z.array(kategori),
    // Makine sayacı SmartES'ten, operatörün adedi CORE terminalinden; makine CORE'da eşlenmemişse yalnız makine serisi gelir.
    sayim: z.object({ makineKodu: z.string(), etiketler: z.array(z.string()), seriler: z.array(bulguSerisi) }).nullable(),
  }).nullable(),
});
export type MakineBulgulariCevabi = z.output<typeof makineBulgulariCevabi>;
// Fire ve duruş adı eşlemesi (3174): liste SmartES'in tanım listesinden gelir (RejectsList, DownTimeList); her ad bir CORE nedenine bağlanır.
// "yok": eşlenmiş ad son okumada SmartES listesinde bulunmadı (silinmiş ya da adı değişmiş). "yeni": ilk listeden sonra gelmiş, eşlenmemiş ad.
export const SMARTES_GELEN_AD_TURLERI = ['fire', 'durus'] as const;
export type SmartesGelenAdTuru = (typeof SMARTES_GELEN_AD_TURLERI)[number];
export const SMARTES_AD_DURUMLARI = ['eslendi', 'eslenmedi', 'yok', 'yeni'] as const;
// Fire eşlemesinde: hatalı kaydı (kalite kararına), doğrudan hurda (stoktan fire çıkışı) ya da sağlamdan düşen sayım düzeltmesi
// (3760: "Fazla M30" gibi parça fazla saymadır, hurda değil).
export const SMARTES_FIRE_SONUCLARI = ['hatali', 'hurda', 'sayim-duzeltme'] as const;
export type SmartesFireSonucu = (typeof SMARTES_FIRE_SONUCLARI)[number];

const nedenOzeti = z.object({ id: z.number().int(), kod: z.string(), ad: z.string() });
// SmartES kimliği ('id:<n>') ya da kimlik gelmediyse ad ('ad:<ad>').
const adAnahtari = z.string().min(4).max(210);

export const gelenAdSorgusu = z.object({ tur: z.enum(SMARTES_GELEN_AD_TURLERI) });

export const gelenAdlarCevabi = z.object({
  tur: z.enum(SMARTES_GELEN_AD_TURLERI),
  // SmartES listesinin son başarılı okuması; hiç okunmadıysa null.
  sonOkuma: zamanSemasi.nullable(),
  // Son deneme hata verdiyse iletisi; liste eski haliyle gösterilir.
  sonHata: z.string().nullable(),
  // Okunan kayıtların üretim ve duruş kaydına işlenmesi bağlı mı. Bağlı değilken eşleme yalnız saklanır, kayıt işlenmez.
  islemeBagli: z.boolean(),
  satirlar: z.array(z.object({
    anahtar: adAnahtari,
    smartesId: z.string().nullable(),
    ad: z.string(),
    grup: z.string().nullable(),
    operatorKaynakli: z.boolean().nullable(),
    // SmartES fire tanımında "yeniden işlenir" alanı yoktur; ileride gelirse dolar.
    rework: z.boolean().nullable(),
    durum: z.enum(SMARTES_AD_DURUMLARI),
    neden: nedenOzeti.nullable(),
    sonuc: z.enum(SMARTES_FIRE_SONUCLARI).nullable(),
    // Bu adla okunmuş, adı eşlenmediği için bekleyen kayıt sayısı.
    bekleyen: z.number().int(),
    // Eşlenmemiş ada adı aynı ya da çok benzeyen CORE nedeni; kişi onaylamadan eşleme yazılmaz.
    oneri: nedenOzeti.nullable(),
    ilkBekleyen: zamanSemasi.nullable(),
    surum: surumSemasi.nullable(),
  })),
  nedenler: z.array(nedenOzeti),
});

export const gelenAdEsleGovdesi = z.object({
  tur: z.enum(SMARTES_GELEN_AD_TURLERI),
  anahtar: adAnahtari,
  nedenId: z.number().int().positive(),
  // Firede zorunlu, duruşta null.
  sonuc: z.enum(SMARTES_FIRE_SONUCLARI).nullable(),
  // Yeni eşlemede null; var olanı değiştirirken okunan sürüm.
  surum: surumSemasi.nullable(),
});
export const gelenAdKaldirGovdesi = z.object({ tur: z.enum(SMARTES_GELEN_AD_TURLERI), anahtar: adAnahtari, surum: surumSemasi });
export const gelenAdOnerileriOnaylaGovdesi = z.object({
  tur: z.enum(SMARTES_GELEN_AD_TURLERI),
  satirlar: z.array(z.object({ anahtar: adAnahtari, nedenId: z.number().int().positive() })).min(1).max(500),
});

// SmartES listesini CORE'a aktarma (3655 B): önizleme ne eklenecek, ne eşlenecek, hangi eşlemenin adı SmartES'te değişmiş gösterir; aktarım aynı hesabı yazar.
export const SMARTES_AKTARIM_EYLEMLERI = ['ekle', 'esle', 'eslenmis', 'ad-farkli', 'atla'] as const;
export type SmartesAktarimEylemi = (typeof SMARTES_AKTARIM_EYLEMLERI)[number];
export const gelenAdAktarimCevabi = z.object({
  tur: z.enum(SMARTES_GELEN_AD_TURLERI),
  // SmartES listesi hiç okunamadıysa false; sayılar sıfırdır.
  listeVar: z.boolean(),
  eklenecek: z.number().int(),
  eslenecek: z.number().int(),
  zatenEslenmis: z.number().int(),
  adFarkli: z.number().int(),
  atlanan: z.number().int(),
  satirlar: z.array(z.object({
    anahtar: z.string(),
    ad: z.string(),
    eylem: z.enum(SMARTES_AKTARIM_EYLEMLERI),
    kod: z.string().nullable(),
    kategori: z.enum(['planli', 'plansiz']).nullable(),
    aktif: z.boolean(),
    // Eşlenen ya da eşlenecek CORE nedeninin adı; eklenecekte SmartES adıdır, atlananda neden.
    coreAdi: z.string().nullable(),
    not: z.string().nullable(),
  })),
});
export type GelenAdAktarimCevabi = z.output<typeof gelenAdAktarimCevabi>;
export const gelenAdAktarGovdesi = z.object({ tur: z.enum(SMARTES_GELEN_AD_TURLERI) });
export const gelenAdAktarSonucu = z.object({ eklenen: z.number().int(), eslenen: z.number().int(), atlanan: z.number().int() });
export type GelenAdAktarSonucu = z.output<typeof gelenAdAktarSonucu>;

// "Şimdi oku": SmartES'in tanım listeleri (istasyon, makine, operasyon, fire, duruş) yeniden okunur. Okunamayan liste eski haliyle kalır.
export const SMARTES_LISTE_TURLERI = ['istasyon', 'makine', 'operasyon', 'fire', 'durus', 'kullanici'] as const;
export const listeOkuCevabi = z.object({ okunan: z.array(z.enum(SMARTES_LISTE_TURLERI)), hatali: z.array(z.enum(SMARTES_LISTE_TURLERI)) });
export type ListeOkuCevabi = z.output<typeof listeOkuCevabi>;

// SmartES'ten gelen her şeyin özeti: hangi bilgi okunuyor, en son ne zaman, kaç kayıt, CORE'da nerede kullanılıyor.
// okunuyor: düzenli okunur. kapali: bağlantı ya da o okumanın anahtarı kapalı. okunmuyor: CORE bu bilgiyi henüz okumuyor.
export const SMARTES_GELEN_DURUMLARI = ['okunuyor', 'kapali', 'okunmuyor'] as const;
export const gelenlerCevabi = z.object({
  kalemler: z.array(z.object({
    anahtar: z.string(),
    baslik: z.string(),
    durum: z.enum(SMARTES_GELEN_DURUMLARI),
    sonOkuma: zamanSemasi.nullable(),
    sayi: z.number().int().nullable(),
    kullanim: z.string(),
    yol: z.string().nullable(),
  })),
});

const gelenSatir = { smartesId: z.number().int(), isEmriNo: z.string().nullable(), stokNo: z.string().nullable(), zaman: zamanSemasi.nullable() };
export const fireHareketleriCevabi = listeCevapSemasi(z.object({
  ...gelenSatir, istasyonKodu: z.string().nullable(), makineKodu: z.string().nullable(), adet: z.number().int().nullable(), neden: z.string().nullable(),
}));
export const ambarHareketleriCevabi = listeCevapSemasi(z.object({
  ...gelenSatir, ambarKodu: z.string().nullable(), hareketTuru: z.string().nullable(), miktar: z.number().nullable(),
}));
export const kaliteOlcumleriCevabi = listeCevapSemasi(z.object({
  ...gelenSatir, istasyonKodu: z.string().nullable(), makineKodu: z.string().nullable(), olcumAdi: z.string().nullable(),
  olcumDegeri: z.string().nullable(), sonuc: z.string().nullable(),
}));

// Satırın SmartES'ten geldiği haliyle bütün alanları (saklanan ham kayıt).
export const SMARTES_HAM_TURLERI = ['uretim', 'durus', 'alarm', 'fire', 'ambar', 'kalite'] as const;
export type SmartesHamTuru = (typeof SMARTES_HAM_TURLERI)[number];
export const hamKayitParametresi = z.object({ tur: z.enum(SMARTES_HAM_TURLERI), id: z.coerce.number<number>().int().positive() });
export const hamKayitCevabi = z.object({ alanlar: z.array(z.object({ ad: z.string(), deger: z.string().nullable() })) });

// SmartES'in kendi hesapladığı değerler; CORE'un hesabının yerine geçmez, yanında gösterilir. Oranlar yüzde (0-100).
export const hesaplarCevabi = z.object({
  oee: z.array(z.object({
    vardiyaTarihi: tarihSemasi, vardiya: z.number().int(), makineKodu: z.string(),
    kullanilabilirlik: z.number().nullable(), performans: z.number().nullable(), kalite: z.number().nullable(), oee: z.number().nullable(),
    // Aynı makine ve günün CORE hesabı; hesaplanamadıysa (veri eksik, makine eşlenmemiş, OEE'yi görme yetkisi yok) null.
    coreOee: z.number().nullable(),
  })),
  cevrim: z.array(z.object({
    stokNo: z.string().nullable(), operasyonKodu: z.string().nullable(), makineKodu: z.string().nullable(),
    // SmartES'in ölçtüğü çevrim, geldiği haliyle; birimi belli biçimdeyse saniyesi (değilse null). CORE'da tanımlı birim süre (saniye).
    gercekMetni: z.string().nullable(), gercekSaniye: z.number().nullable(), tanimliSaniye: z.number().nullable(),
    parcaSayisi: z.number().int().nullable(), gunSayisi: z.number().int().nullable(),
  })),
});
export type HesaplarCevabi = z.output<typeof hesaplarCevabi>;

export type GelenlerCevabi = z.output<typeof gelenlerCevabi>;
export type FireHareketleriCevabi = z.output<typeof fireHareketleriCevabi>;
export type AmbarHareketleriCevabi = z.output<typeof ambarHareketleriCevabi>;
export type KaliteOlcumleriCevabi = z.output<typeof kaliteOlcumleriCevabi>;
export type HamKayitCevabi = z.output<typeof hamKayitCevabi>;

export type OnerileriOnaylaGovdesi = z.input<typeof onerileriOnaylaGovdesi>;
export type OnerileriOnaylaCevabi = z.output<typeof onerileriOnaylaCevabi>;
export type GelenAdlarCevabi = z.output<typeof gelenAdlarCevabi>;
export type GelenAdEsleGovdesi = z.input<typeof gelenAdEsleGovdesi>;
export type GelenAdKaldirGovdesi = z.input<typeof gelenAdKaldirGovdesi>;
export type GelenAdOnerileriOnaylaGovdesi = z.input<typeof gelenAdOnerileriOnaylaGovdesi>;

// Adet onayı (3173 b, 3193 a; ADR 0013 eki): SmartES'ten okunan adet onaylanınca üretim emrine yazılır; red CORE'a yazmaz, SmartES'e dokunmaz.
// 4277: doğrudan kipte satır kendiliğinden yazılır (yazildi) ya da CORE reddiyle yeniden denenir (hata).
// 4850: kapandi, CORE'a devralınan emirde yazılmayacak adet; hiçbir listede ve sayaçta çıkmaz.
export const SMARTES_ADET_ONAY_DURUMLARI = ['bekliyor', 'onaylandi', 'reddedildi', 'yazildi', 'hata', 'kapandi'] as const;
export type SmartesAdetOnayDurumu = (typeof SMARTES_ADET_ONAY_DURUMLARI)[number];

// 3760: tür onaylanınca yazılacak kaydı söyler. Hurda türleri SmartES red kaydından gelir; fireAdi o kaydın SmartES fire adıdır.
export const SMARTES_ONAY_TURLERI = ['saglam', 'red', 'hurda', 'sayim-duzeltme', 'hatali'] as const;
export type SmartesOnayTuru = (typeof SMARTES_ONAY_TURLERI)[number];

// 4277: bekliyor kişi kararı isteyenler (kipe göre), yazilamayan doğrudan kipte CORE'un reddettiği ya da kişi eşlemesi bekleyen adetler.
// 4676: cakisan, beklerken aynı adıma elle ya da terminalden sayım girilmiş ve son 30 günde yazılmış adetler.
export const SMARTES_ONAY_GORUNUMLERI = ['bekliyor', 'karar', 'yazilamayan', 'cakisan'] as const;
// 4761: emir verilirse yalnız o üretim emrinin adımlarına ait satırlar.
export const adetOnaySorgusu = z.object({
  ...sayfaSorguAlanlari, gorunum: z.enum(SMARTES_ONAY_GORUNUMLERI).prefault('bekliyor'), emir: z.coerce.number().int().positive().max(2_147_483_647).optional(),
});
export const SMARTES_SAYIM_BEKLEMELERI = ['kisi-eslenmedi', 'fire-eslenmedi', 'eksi-fark', 'terminal-isi', 'bag-oncesi'] as const;

// 4894: sayım aktarımı açılmadan (ya da istasyon SmartES'e geçmeden) önce başlamış, sonrasında da çalışmış işler; adetleri CORE'a girmez.
export const surenIslerCevabi = z.object({
  // Bütün satırlar; liste en yeni başlayan 200 satırla sınırlıdır.
  toplam: z.number().int().nonnegative(),
  satirlar: z.array(z.object({
    smartesId: z.number().int(),
    isEmriNo: z.string(),
    emirId: z.number().int().nullable(),
    emirNo: z.string().nullable(),
    opNo: z.number().int().nullable(),
    istasyonKodu: z.string().nullable(),
    makineKodu: z.string().nullable(),
    baslangic: zamanSemasi,
    // Sürüyorsa null.
    bitis: zamanSemasi.nullable(),
    smartesSaglam: z.number().int().nullable(),
    // Sınırdan sonra terminalden, elle ya da geçmiş girişle yazılan sağlam; giriş yoksa ya da iş emri eşleşmediyse null.
    coredaGirilen: z.number().int().nullable(),
  })),
});
export type SurenIslerCevabi = z.output<typeof surenIslerCevabi>;

export const adetOnaylariCevabi = listeCevapSemasi(z.object({
  id: z.number().int(),
  smartesId: z.number().int(),
  tur: z.enum(SMARTES_ONAY_TURLERI),
  adet: z.number().int(),
  // SmartES'te sonradan değişen adedin farkı.
  duzeltme: z.boolean(),
  durum: z.enum(SMARTES_ADET_ONAY_DURUMLARI),
  // 4277: satır doğrudan kipte doğdu; bekleme yazılmayı bekleme nedeni, hata CORE'un ret iletisi.
  dogrudan: z.boolean(),
  bekleme: z.enum(SMARTES_SAYIM_BEKLEMELERI).nullable(),
  hata: z.string().nullable(),
  olusma: zamanSemasi,
  isEmriNo: z.string().nullable(),
  // CORE iş emri eşleşmediyse null: onaylanamaz.
  emirId: z.number().int().nullable(),
  emirNo: z.string().nullable(),
  opNo: z.number().int().nullable(),
  // 4851: adet üretilmiş olabilirken tezgâhta çalışan terminal işi; çakışma yoksa null.
  terminalIsi: z.object({ emirNo: z.string(), opNo: z.number().int() }).nullable(),
  // SmartES satırının şimdiki operatör sağlamı ve makine sayacı: tutmuyorsa onaylayan görsün diye. Gelmediyse null.
  smartesSaglam: z.number().int().nullable(),
  makineSaglam: z.number().int().nullable(),
  istasyonKodu: z.string().nullable(),
  makineKodu: z.string().nullable(),
  baslangic: zamanSemasi.nullable(),
  kararVeren: z.string().nullable(),
  kararZamani: zamanSemasi.nullable(),
  redNedeni: z.string().nullable(),
  fireAdi: z.string().nullable(),
  // 4676: SmartES kullanıcısının adı (gelmediyse kodu ya da numarası); satırda kullanıcı yoksa null.
  smartesKullanici: z.string().nullable(),
})).extend({
  // 4277 D5: ekran metni ve "Yazılamayan sayımlar" kartı kipe göredir ("SmartES: sayım yazımı").
  kip: z.enum(['dogrudan', 'onayla']),
  sayimIslenisi: z.string().optional(),
});

const onayKimlikleri = z.array(z.number().int().positive()).min(1).max(200);
// turler: ekranın gördüğü tür (satır kimliği -> tür); fire satırında yazılacak türle tutmazsa onay çakışmayla döner.
export const adetOnaylaGovdesi = z.object({ idler: onayKimlikleri, turler: z.record(z.string().regex(/^\d+$/), z.enum(SMARTES_ONAY_TURLERI)).optional() });
export const adetReddetGovdesi = z.object({ idler: onayKimlikleri, neden: z.string().trim().min(1, 'Red nedeni zorunlu.').max(500, 'Red nedeni en çok 500 karakter.') });
// Toplu karar satır satır işlenir: işlenemeyen satır (adım çalışmıyor, emir kapalı, arada karar verilmiş) nedeniyle döner, ötekiler işlenir.
export const adetKarariCevabi = z.object({
  islenen: z.number().int(),
  hatalar: z.array(z.object({ id: z.number().int(), ileti: z.string() })),
});
export type AdetOnaylariCevabi = z.output<typeof adetOnaylariCevabi>;
// 4277: "Yeniden dene" doğrudan kipte yazılamayan adetleri bekleme süresine bakmadan dener; Onayla kipinde hiçbir şey yazmaz.
export const sayimYenidenDeneCevabi = z.object({ yazilan: z.number().int(), bekleyen: z.number().int(), hatali: z.number().int() });
export type SayimYenidenDeneCevabi = z.output<typeof sayimYenidenDeneCevabi>;
export type AdetKarariCevabi = z.output<typeof adetKarariCevabi>;

// 3346: üretim emrinde SmartES gönderim rozeti. Yalnız CORE'daki iz okunur; emir başına adımların toplamı ve adım başına rozet.
// 4619: SmartES'ten alınan emir SmartES'e gitmez; adımı SmartES satırına bağlıysa 'smartesten' (emir toplamı da), bağsızsa gönderilmez
// nedeni 'core-adimi' (CORE'da sayılır).
// 4850: CORE'a devralınan emrin toplamı 'core-yonetir' (SmartES sayımı durmuş) ya da 'core-yonetir-al'; adımları 'smartesten' kalır.
export const SMARTES_ROZET_DURUMLARI = ['gonderildi', 'gonderilmedi', 'degisti', 'pasif', 'sirada', 'yeniden-denenecek', 'guncelleme-bekliyor', 'proje-bekliyor', 'durdu', 'kopuk', 'acik-kaldi', 'smartesten', 'core-yonetir', 'core-yonetir-al'] as const;
export type SmartesRozetDurumu = (typeof SMARTES_ROZET_DURUMLARI)[number];
export const SMARTES_GONDERILMEZ_NEDENLERI = ['esleme-yok', 'adim-disi', 'baglanti-kapali', 'beklemede', 'core-adimi'] as const;
export const SMARTES_EMIR_DURUMU_AZAMI = 200;
export const smartesEmirDurumlariSorgusu = z.object({
  emir: z.string().regex(/^[1-9]\d{0,9}(,[1-9]\d{0,9})*$/, 'Emir kimlikleri virgülle ayrılmış sayılar olmalı.')
    .transform((m) => m.split(',').map(Number))
    .refine((l) => l.length <= SMARTES_EMIR_DURUMU_AZAMI, `En çok ${SMARTES_EMIR_DURUMU_AZAMI} emir.`),
}).strict();
const rozetDurumu = z.enum(SMARTES_ROZET_DURUMLARI).nullable();
const gonderilmez = z.enum(SMARTES_GONDERILMEZ_NEDENLERI).nullable();
// 4761: adımın SmartES'ten okunup CORE'a yazılamayan adetleri; yoksa null. Net adet sıfır olabilir, satır sayısı bu yüzden taşınır.
// duzeltme sağlamdan düşecek adettir. kisa nedenin ilk yargısı, metin tamamıdır.
const yazilamayanSayim = z.object({
  saglam: z.number().int(), hatali: z.number().int(), duzeltme: z.number().int(), satir: z.number().int().positive(),
  nedenler: z.array(z.object({ kisa: z.string(), metin: z.string() }).strict()).min(1),
}).strict();
export const smartesEmirDurumlariCevabi = z.object({
  emirler: z.array(z.object({
    emirId: z.number().int(),
    toplam: z.object({
      durum: rozetDurumu, gonderilmez, gonderilen: z.number().int(), toplam: z.number().int(), opNo: z.number().int().nullable(), neden: z.string().nullable(),
    }).strict(),
    // 4760: SmartES'te ilerlemiş emir CORE'a eşitlenmeyi ya da eşitlemenin onayını bekliyor; ikisi de değilse null.
    devreye: z.enum(DEVREYE_DURUMLARI).nullable(),
    adimlar: z.array(z.object({
      isEmriId: z.number().int(), opNo: z.number().int(), ad: z.string(), durum: rozetDurumu, gonderilmez, smartesNo: z.string().nullable(), neden: z.string().nullable(),
      // Emri beklemede ve adım başlamamış: gönderilmez.
      beklemede: z.literal(true).optional(),
      yazilamayan: yazilamayanSayim.nullable(),
    }).strict()),
  }).strict()),
}).strict();
export type SmartesEmirDurumlariCevabi = z.output<typeof smartesEmirDurumlariCevabi>;

// 3658: iş emri gönderimi, üretim emri başına gruplu ve operasyon operasyon. Gönderilen alanlar giden kutusundaki özetten, eşleme kaynağı
// bugünkü eşlemeden okunur; adım henüz gönderilmediyse alanlar boştur ve durum nedenini söyler.
export const SMARTES_ESLEME_KAYNAKLARI = ['istasyon', 'is-merkezi'] as const;
export const SMARTES_KOD_KAYNAKLARI = ['onek', 'tip-kodu'] as const;
// Bugünkü kuralla kod kurulamayan adımın nedeni (3705); ekran bağlantı hedefini bundan seçer.
export const SMARTES_KOD_NEDENLERI = ['tip-yok', 'onek-yok', 'smartes-kodu-yok', 'liste-disi'] as const;
export const SMARTES_GIDEN_EMIR_SAYFA_BOYU = 20;
export const gidenEmirleriCevabi = z.object({
  toplam: z.number().int(),
  sayfa: z.number().int(),
  sayfaBoyu: z.number().int(),
  // Sayfadaki emirlerden sorunlu (durdu ya da yeniden denenecek adımı olan) sayısı; sorunlu emirler her sayfada önce gelir.
  sorunlu: z.number().int(),
  emirler: z.array(z.object({
    emirId: z.number().int(),
    emirNo: z.string(),
    sorunlu: z.boolean(),
    gonderilen: z.number().int(),
    adimSayisi: z.number().int(),
    adimlar: z.array(z.object({
      isEmriId: z.number().int(),
      opNo: z.number().int(),
      ad: z.string(),
      durum: z.enum(SMARTES_ROZET_DURUMLARI).nullable(),
      gonderilmez: z.enum(SMARTES_GONDERILMEZ_NEDENLERI).nullable(),
      kapandi: z.boolean(),
      smartesIsEmriNo: z.string().nullable(),
      coreIstasyonKodu: z.string().nullable(),
      smartesIstasyonKodu: z.string().nullable(),
      istasyonEslemesi: z.enum(SMARTES_ESLEME_KAYNAKLARI).nullable(),
      operasyonTipi: z.string().nullable(),
      operasyonOneki: z.string().nullable(),
      operasyonKodu: z.string().nullable(),
      kodKaynagi: z.enum(SMARTES_KOD_KAYNAKLARI).nullable(),
      // 3705: bugünkü kuralla gidecek kod (gönderilen kod `operasyonKodu`dur); kurulamıyorsa null ve nedeni. Eski kuralla alınmış hata: durmuş ya da
      // yeniden denenecek adımda gönderilmeye çalışılan kod gidecek koddan farklıysa true.
      gidecekKod: z.string().nullable(),
      gidecekNedenKodu: z.enum(SMARTES_KOD_NEDENLERI).nullable(),
      gidecekNeden: z.string().nullable(),
      eskiKural: z.boolean(),
      makineKodu: z.string().nullable(),
      adet: z.number().nullable(),
      denemeSayisi: z.number().int().nullable(),
      sonDeneme: zamanSemasi.nullable(),
      sonrakiDeneme: zamanSemasi.nullable(),
      neden: z.string().nullable(),
      alanlar: z.array(z.object({ ad: z.string(), deger: z.string() })),
    })),
  })),
});
export type GidenEmirleriCevabi = z.output<typeof gidenEmirleriCevabi>;

// 3760: Geçiş tablosu. Üretim kaynağı makine başına seçilir, istasyon varsayılanı verir; makinenin seçimi null ise "istasyona uy".
// Satırlar istasyon başınadır, makineleri altındadır; izleme sütunları makinenin SmartES kayıtlarından (makine eşlemesiyle) gelir.
export { SMARTES_URETIM_KAYNAKLARI, type SmartesUretimKaynagi } from './uretim-kaynagi-sabitleri.ts';
const gecisIzlemesi = {
  sonHareket: z.object({ zaman: zamanSemasi, tur: z.string() }).nullable(),
  sonSayim: z.object({ zaman: zamanSemasi, adet: z.number().int() }).nullable(),
  sonHurda: z.object({ zaman: zamanSemasi, adet: z.number().int() }).nullable(),
  sonDurus: z.object({ zaman: zamanSemasi, ad: z.string().nullable() }).nullable(),
  bekleyenOnay: z.number().int(),
  kisiBekleyen: z.number().int(),
  hataliHareket: z.number().int(),
};
export const gecisCevabi = z.object({
  aktarimAcik: z.boolean(),
  satirlar: z.array(z.object({
    istasyonId: z.number().int(), kod: z.string(), ad: z.string(),
    kaynak: z.enum(SMARTES_URETIM_KAYNAKLARI), elle: z.boolean(), gecerlilik: zamanSemasi.nullable(),
    makineler: z.array(z.object({
      id: z.number().int(), kod: z.string(), ad: z.string(), smartesKodu: z.string().nullable(),
      secim: z.enum(SMARTES_URETIM_KAYNAKLARI).nullable(), secimElle: z.boolean().nullable(), etkin: z.enum(SMARTES_URETIM_KAYNAKLARI), etkinElle: z.boolean(),
      gecerlilik: zamanSemasi.nullable(),
      ...gecisIzlemesi,
    })),
  })),
  smartesMakine: z.number().int(),
  bekleyenOnay: z.object({ saglam: z.number().int(), hurda: z.number().int(), duzeltme: z.number().int(), hatali: z.number().int() }),
  eslenmemisDurus: z.number().int(),
  eslenmemisFire: z.number().int(),
  eslenmemisKullanici: z.number().int(),
  kisiBekleyenHareket: z.number().int(),
});
export type GecisCevabi = z.output<typeof gecisCevabi>;
// makineId null: istasyonun kaynağı (kaynak null olamaz). Makinede kaynak null: istasyona uy (elle de). onizleme: yazmadan etkileneni döner.
// elle verilmezse kaynağın varsayılanı (terminal ve yok'ta açık); 'yok' elle kapalıyken reddedilir.
export const gecisDegistirGovdesi = z.object({
  istasyonId: z.number().int().positive(), makineId: z.number().int().positive().nullable(),
  kaynak: z.enum(SMARTES_URETIM_KAYNAKLARI).nullable(), elle: z.boolean().nullable().optional(), onizleme: z.boolean().prefault(false),
}).strict();
export type GecisDegistirGovdesi = z.input<typeof gecisDegistirGovdesi>;
export const gecisDegistirCevabi = z.object({
  uygulandi: z.boolean(),
  gecerlilik: zamanSemasi.nullable(),
  etkilenen: z.array(z.object({
    makineId: z.number().int(), kod: z.string(), once: z.enum(SMARTES_URETIM_KAYNAKLARI), sonra: z.enum(SMARTES_URETIM_KAYNAKLARI),
    elleOnce: z.boolean(), elleSonra: z.boolean(), calisanIs: z.string().nullable(),
  })),
  bekleyenOnay: z.number().int(),
});
export type GecisDegistirCevabi = z.output<typeof gecisDegistirCevabi>;
export const hareketYenidenDeneCevabi = z.object({ yazilan: z.number().int(), bekleyen: z.number().int(), hatali: z.number().int() });
export type HareketYenidenDeneCevabi = z.output<typeof hareketYenidenDeneCevabi>;

// 4556: Üretim Emirleri "SmartES'te eksik" sekmesi. Grup = Takip No (yoksa SmartES no); yalnız bekleyen gruplar (alınan, CORE'un gönderdiği
// ve kapanmış eski işler yok). Eksik kodu alım kuralındandır (sıra: malzeme, operasyon, rota, adet, kişi); metni istemci verir.
// 4597: arama ve eksik süzgeci bütün listeye sunucuda uygulanır (liste sayfalıdır). `eksik`: küme (sirada, kart, rota, core, diger, yok-say)
// ya da tek eksik kodu (kart-yok gibi); verilmezse yok sayılmayan bütün gruplar.
export const eksikEmirlerSorgusu = z.object({
  ...sayfaSorguAlanlari,
  ara: z.string().trim().max(100).optional(),
  eksik: z.string().trim().max(40).regex(/^[a-z-]*$/).optional(),
});
const eksikRotaAdimi = z.object({ opNo: z.number().int(), ad: z.string(), sira: z.number().int(), sayimsiz: z.boolean(), smartesKodu: z.string().nullable() });
export const eksikEmirlerCevabi = z.object({
  // Senkron (smartes.is-emri-senkronu) kapalıysa sekme yoktur.
  durum: z.enum(['acik', 'kapali']),
  // 4597: süzgeçten (ara, eksik) geçen grup sayısı; sayfalama bunu kullanır. Süzgeçsiz istekte yok sayılmayan bekleyen grup sayısıdır
  // (sekme sayacı). yokSayilan aramadan geçen yok sayılan grup sayısı; kumeler aramadan geçen grupların küme sayıları (çipler).
  toplam: z.number().int(),
  yokSayilan: z.number().int().default(0),
  kumeler: z.array(z.object({ deger: z.string(), sayi: z.number().int() })).default([]),
  sayfa: z.number().int(),
  sayfaBoyu: z.number().int(),
  gruplar: z.array(z.object({
    // 4584: grup SmartES iş emri numarasıdır; takip numarası yalnız bilgi. Stok kodu stok listesinden (STOCK_ID), adı ayrı.
    grup: z.string(),
    // 4584: son kararı "Yok say" olan grup; turda alınmaz, ayrı süzgeçte. Değilse null.
    yokSayildi: z.object({ gerekce: z.string(), kisi: z.string().nullable(), zaman: z.string() }).nullable(),
    takipNo: z.string().nullable(),
    stok: z.string().nullable(),
    stokAdi: z.string().nullable(),
    // 4584 md4: grubun SmartES proje kodu, kodla eşleşen aktif CORE projesi ve eşleşmeme bilgisi (eksik değildir, alımı durdurmaz).
    smartesProje: z.string().nullable(),
    coreProje: z.object({ id: z.number().int(), kod: z.string(), ad: z.string() }).nullable(),
    projeBilgisi: z.string().nullable(),
    // SmartES koduyla bulunan kart; yoksa null.
    kart: z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable() }).nullable(),
    // 4598: alımı durduran (SmartES'e hiç gitmemiş) aynı parçanın açık CORE emirleri; yoksa boş.
    acikEmirler: z.array(z.object({ id: z.number().int(), no: z.string(), adet: z.number(), durum: z.string(), teslim: z.string().nullable() })).default([]),
    adet: z.number().nullable(),
    termin: z.string().nullable(),
    eksikler: z.array(z.string()),
    // 4619: CORE'a alınmış grubun açık emri (geçmiş sayım okunamadı ya da SmartES ile CORE arasında fark kaldı); alınmamış grupta null.
    // Bu grupta CORE'a al, kart ve yok say yoktur; fark emirde elle geçmiş girişle kapatılır.
    alinanEmir: z.object({ id: z.number().int() }).nullable().default(null),
    // 4583: SmartES'ten okunan bilgiler (satırlardan: tekil, en erken/en geç, en çok); okunmadıysa boş liste ya da null.
    istasyonlar: z.array(z.string()),
    makineler: z.array(z.string()),
    uretilen: z.number().nullable(),
    ilerleme: z.number().nullable(),
    tahminiBitis: z.string().nullable(),
    isEmriTarihi: z.string().nullable(),
    ilkGorulme: z.string().nullable(),
    sonGuncelleme: z.string().nullable(),
    rota: z.array(eksikRotaAdimi).nullable(),
    satirlar: z.array(z.object({
      smartesId: z.number().int(),
      no: z.string(),
      operasyon: z.string().nullable(),
      istasyon: z.string().nullable(),
      makine: z.string().nullable(),
      adet: z.number().nullable(),
      uretilen: z.number().nullable(),
      bitti: z.boolean(),
      // Kuralla bağlanabildiği rota adımı; bağlanamadıysa null.
      opNo: z.number().int().nullable(),
      eksikler: z.array(z.string()),
    })),
  })),
});
export type EksikEmirlerCevabi = z.output<typeof eksikEmirlerCevabi>;
// 4584 md4: CORE'a al penceresinin proje seçenekleri (yalnız aktif projeler; emir yalnız aktif projeyle açılır).
export const eksikProjeSecenekleriCevabi = z.object({ projeler: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })) });
export const eksikEmirAlParametresi = z.object({ grup: z.string().trim().min(1).max(200) });
export const eksikEmirAlGovdesi = z.object({
  elle: z.array(z.object({ smartesId: z.number().int().positive(), opNo: z.number().int().positive() })).max(100).default([]),
  // 4584: genel stoklu (aparat) grupta elle seçilen kart; yalnız bu alım için, kartın SmartES koduna yazılmaz.
  malzemeId: z.number().int().positive().nullable().default(null),
  // 4584 md4: elle seçilen CORE projesi (null: projesiz); verilmezse SmartES projesi kodla eşlenir.
  projeId: z.number().int().positive().nullable().optional(),
  // 4598 (karar a): "Bu ayrı bir iş; yine de aç": yalnız aynı parçanın açık CORE emri eksiğini bu istekte geçer. Gerekçe en az 10 karakter
  // (sunucu 422 verir, hiçbir şey yazılmaz); iz denetim kaydında ve açılan emrin açıklamasında.
  ayriIs: z.object({ gerekce: z.string().max(500) }).nullable().default(null),
});
export const eksikEmirAlCevabi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('acildi'), emir: z.object({ id: z.number().int(), no: z.string() }), uyarilar: z.array(z.string()) }),
  z.object({ tur: z.literal('bekle'), eksikler: z.array(z.string()) }),
]);
export type EksikEmirAlCevabi = z.output<typeof eksikEmirAlCevabi>;
export const eksikGrubuYokSayGovdesi = z.object({ gerekce: z.string().trim().min(1).max(500) });
export const eksikGrubuKarariCevabi = z.object({ tur: z.enum(['yok-say', 'geri-al']) });
export const eksikGrubuKartaBaglaGovdesi = z.object({ malzemeId: z.number().int().positive() });
export const eksikGrubuKartaBaglaCevabi = z.object({ smartesKodu: z.string() });
