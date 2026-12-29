import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { ANOMALI_OLAY_TURLERI, anomaliOlayiSatiri, EKSIK_IS_TURLERI, eksikIsSatiri } from './arkon.ts';
import { kaynakHedefiSemasi } from './gunluk-hedef.ts';
import { TAKIP_ADIM_DURUMLARI } from './is-takibi.ts';
import { hazirlikMaddesi } from './uretim-emirleri.ts';

// 4714: Üretim'in tek panosu. Makineler, açık işler ve bölümleri tek okumada. Bölüm (makine, hedef, sapma, hazirlik, bakim) bugünkü
// kaynağının işlemiyle açılır; işlemi olmayana null gelir ve özete, dikkat işaretine de girmez. Veri yoksa null; sıfır uydurulmaz.
const kimlik = z.number().int().positive();
const adet = z.number().int().nonnegative();
const sayi = z.number().int().nonnegative();
const kisi = z.object({ id: kimlik, ad: z.string() });

// Ağırlık sırasıyla: satırda yalnız ilki yazılır.
export const MAKINE_DIKKATLERI = ['ariza', 'sapma', 'cagri', 'bakim'] as const;
export const IS_DIKKATLERI = ['sapma', 'eksik', 'uyari', 'ilk-parca'] as const;

export const panoMakinesi = z.object({
  id: kimlik, kod: z.string(), ad: z.string(), istasyonId: kimlik, istasyon: z.string(), istasyonAd: z.string(),
  // Bugün makineye atanan kişiler.
  kisiler: z.array(kisi),
  // Makinenin işleri: çalışan önce, sonra kuyruk sırası, sonra plan.
  isler: z.array(kimlik),
  dikkat: z.enum(MAKINE_DIKKATLERI).nullable(),
});
export type PanoMakinesi = z.output<typeof panoMakinesi>;

// Aktif makinesi olmayan aktif istasyon (montaj, kontrol) ve çağrısı ya da arızası açık öteki makinesiz istasyon.
export const panoIstasyonu = z.object({
  id: kimlik, kod: z.string(), ad: z.string(), isler: z.array(kimlik), dikkat: z.enum(MAKINE_DIKKATLERI).nullable(),
  planliDurus: z.object({ baslik: z.string(), baslangic: zamanSemasi, bitis: zamanSemasi }).nullable(),
});
export type PanoIstasyonu = z.output<typeof panoIstasyonu>;

export const panoIsi = z.object({
  isEmriId: kimlik, emirId: kimlik, emirNo: z.string(), opNo: z.number().int(), opAd: z.string(), parcaNo: z.string().nullable(), parcaAd: z.string().nullable(),
  // null: istasyonu atanmamış, planlamada kaynak bekleyen iş; yalnız hazırlık bölümünü görene gelir.
  istasyonId: kimlik.nullable(), istasyon: z.string().nullable(),
  // Boş: iş istasyonda, makinesi belli değil. Birden çok: iş makinelere bölünmüş.
  makineler: z.array(kimlik), kisiler: z.array(kisi),
  durum: z.enum(TAKIP_ADIM_DURUMLARI), bekleme: z.string().nullable(), baslatilabilir: z.boolean(), acil: z.boolean(),
  // 5344: iş başlamadı, hazırlığı durdu; durum 'durdu'dur ama başlamamış işin eylemleri açık kalır.
  hazirlikDurdu: z.boolean().optional(),
  termin: tarihSemasi.nullable(), baslar: zamanSemasi.nullable(), biter: zamanSemasi.nullable(), gecikecek: z.boolean().nullable(),
  // kalan: henüz sayılmamış adet; hurda ve hatalı parça da işlenmiştir (terminaldeki Kalan gibi).
  adet, biten: adet, hatali: adet, kalan: adet,
  dikkat: z.enum(IS_DIKKATLERI).nullable(),
});
export type PanoIsi = z.output<typeof panoIsi>;

// Yukarıdan ilk uyan; sıra kuralın sırasıdır (arkon/uretim-panosu-kurallar.ts makineDurumu). kayitsiz: tezgâh çalışıyor, terminalde açık iş yok.
export const PANO_MAKINE_DURUMLARI = ['ariza', 'calisiyor', 'planli-durus', 'bakim', 'durdu', 'durakli', 'kayitsiz', 'vardiya-disi', 'is-yok'] as const;
export type PanoMakineDurumu = (typeof PANO_MAKINE_DURUMLARI)[number];
export const oeeOranlari = z.object({
  oee: z.number().nullable(), kullanilabilirlik: z.number().nullable(), performans: z.number().nullable(), kalite: z.number().nullable(),
});
export const makineBolumu = z.object({
  durumlar: z.array(z.object({
    makineId: kimlik, durum: z.enum(PANO_MAKINE_DURUMLARI), isEmriId: kimlik.nullable(), neden: z.string().nullable(),
    // Bu durumun başladığı an; bilinmiyorsa null.
    beri: zamanSemasi.nullable(),
    // İstasyonlar'daki makine durumu (arıza kaydı da onu değiştirir).
    hal: z.enum(['calisir', 'ariza', 'bakim']),
    // Süren ya da bir gün içinde başlayacak ilk planlı duruş.
    planliDurus: z.object({ baslik: z.string(), baslangic: zamanSemasi, bitis: zamanSemasi }).nullable(),
    // Bugün makinede girilen hurda ve ret; günün neti düzeltmeyle eksiye düşebilir.
    bugunHatali: z.number().int(),
  })),
  // Bugünün sunucu OEE'si (OEE sayfasıyla aynı hesap); oranlar 0-1 arasındadır. Karar bekleyen parça kalite oranına girmez.
  // vardiyasiz: vardiyası girilmediği için tesis oranına girmeyen makine sayısı.
  oee: z.object({ tesis: oeeOranlari, vardiyasiz: z.number().int(), makineler: z.array(oeeOranlari.extend({ makineId: kimlik, kararBekleyen: z.number().int() })) }),
  // makineId null: çağrı istasyondan açıldı ve istasyonda birden çok makine var.
  cagrilar: z.array(z.object({
    id: z.string(), ekip: z.string(), istasyonId: kimlik.nullable(), makineId: kimlik.nullable(), acilis: zamanSemasi, ustlenildi: z.boolean(), yukseltildi: z.boolean(),
    acan: z.string().nullable(), ustlenen: z.string().nullable(), not: z.string().nullable(),
  })),
  // Bugün istasyonun vardiyası içinde geçen plansız duruş. Duruşu ya da vardiya tanımı olmayan istasyon listede yoktur.
  plansizDuruslar: z.array(z.object({ istasyonId: kimlik, dakika: z.number().positive() })),
});
export const sapmaBolumu = z.object({
  // İş başına en ağır açık olay; birimi dakika olmayan türde dakika null.
  isler: z.array(z.object({ isEmriId: kimlik, tur: z.enum([...ANOMALI_OLAY_TURLERI, ...EKSIK_IS_TURLERI]), dakika: z.number().nonnegative().nullable(), olay: sayi })),
  // Yalnız açık olaylar; iş emrine bağlı olmayan da gelir.
  olaylar: z.array(anomaliOlayiSatiri), eksikIsler: z.array(eksikIsSatiri),
});
export const HAZIRLIK_HALLERI = ['tamam', 'eksik', 'uyari', 'muaf', 'bilinmiyor', 'gerekmez'] as const;
export const PAKET_DURUMLARI = ['draft', 'review', 'published', 'done'] as const;
export const hazirlikBolumu = z.object({
  isler: z.array(z.object({
    isEmriId: kimlik,
    // eksik: başlatmayı durdurur; uyari: eksik ama durdurmaz.
    maddeler: z.array(z.object({ madde: hazirlikMaddesi, hal: z.enum(HAZIRLIK_HALLERI) })),
    eksik: sayi, uyari: sayi, tamam: sayi, gerekli: sayi,
    // null: Hazırlık'ta kaydedilmiş paket yok.
    paket: z.enum(PAKET_DURUMLARI).nullable(),
    // Terminalden başlamayan iş: kararı bekleyen kalite adımı Kalite Merkezi'nde kapanır, gönderilmez.
    terminaleGitmez: z.boolean().optional(),
    // Terminaldeki sürüm eskidir: paket gönderildikten sonra değişti ya da malzemenin çizimi olmadan gitti. Bölünmüş işte paylardan biri yeter.
    gonderilecek: z.enum(['degisti', 'cizimsiz']).nullable(),
    // Terminalin açtığı paketlerden (bölünmüş işte canlı paylar) kaçı gönderildi. an ve kisi son gönderimindir; yalnız hepsi gönderilmişse
    // doludur, eski kayıtta kişi bilinmeyebilir. gonderilmedenAcik: gönderilmemiş paketi de terminalde açılır (yayını elle onaylı, ya da
    // gönderilmiş operasyona sonradan gelen parça).
    gonderim: z.object({ giden: sayi, toplam: sayi, an: zamanSemasi.nullable(), kisi: z.string().nullable(), gonderilmedenAcik: z.boolean() }).optional(),
    // Terminaldeki son sürüm, tamamlanmamış maddeyle uyarı verilerek gönderildi.
    uyariylaGitti: z.boolean(),
    // Terminaldeki son sürüm, gerekçe istenen eksikle gönderildi.
    eksikleGitti: z.boolean(),
    // Operatörün resme yazdığı, henüz çözülmemiş notlar; bölünmüş işte bütün parçaların toplamı.
    acikNot: sayi,
    // Rotalı iş canlı planda değil.
    planlanmadi: z.boolean(),
    kontrolPlani: z.enum(['bagli', 'bagsiz']).nullable(),
    // null: bu iş ilk parça onayı istemez.
    ilkParca: z.enum(['bekliyor', 'onay', 'ret']).nullable(),
  })),
});
export const bakimBolumu = z.object({
  arizalar: z.array(z.object({
    id: z.string(), istasyonId: kimlik.nullable(), makineId: kimlik.nullable(), baslik: z.string(), acilis: zamanSemasi.nullable(), acan: z.string().nullable(),
    ustlenen: z.string().nullable(),
  })),
  // sonraki null: plan hiç yapılmamış.
  planlar: z.array(z.object({ id: z.string(), makineId: kimlik.nullable(), baslik: z.string(), sonraki: zamanSemasi.nullable(), kalanGun: z.number().int().nullable(), durum: z.enum(['gecikti', 'yaklasti', 'var']) })),
});

// 5338: Üretim > Canlı. Kişiye ait süre, sayım, izin nedeni ve sıralama taşımaz; alan eklemek kişi verisi kararıdır.
export const PANO_KISI_HALLERI = ['iste', 'baska-merkez', 'bugun-yok', 'bilinmiyor', 'vardiya-yok', 'acik-is-yok'] as const;
// belli: çalışanlar yazılıdır. belirsiz: iş birden çok makinede sürüyor, kimin hangisinde olduğu kayıtta yok. yok: hepsi ayrıldı, iş sürüyor.
// bilinmiyor: iş kişisiz başladı. null: süren iş yok; duran işin kişisi biliniyorsa belli ya da belirsizdir.
export const PANO_CALISAN_HALLERI = ['belli', 'belirsiz', 'yok', 'bilinmiyor'] as const;
const acikIs = {
  // Süren ya da duran işin geri alınmamış son sayımı.
  sonSayim: zamanSemasi.nullable(),
  // Sayım gecikti uyarısı: sayımsız sürenin başı. Uyarı yoksa null.
  sayimsizBeri: zamanSemasi.nullable(),
  calisanHali: z.enum(PANO_CALISAN_HALLERI).nullable(), calisanlar: z.array(kisi),
};
export const sahaBolumu = z.object({
  makineler: z.array(z.object({ makineId: kimlik, ...acikIs, tezgahCalisiyor: z.boolean() })),
  // Makinesiz istasyonun hâli, makineninkiyle aynı kuraldan.
  istasyonlar: z.array(z.object({ istasyonId: kimlik, durum: z.enum(PANO_MAKINE_DURUMLARI), isEmriId: kimlik.nullable(), neden: z.string().nullable(), beri: zamanSemasi.nullable(), ...acikIs })),
  // Birden çok makineli istasyona açılmış, makinesi yazılmamış arıza.
  arizaliIstasyonlar: z.array(kimlik),
  // Açık işi olan, terminallerinin hepsi susmuş istasyon. Cihaz ve son haber saati cevapta yoktur.
  sessizIstasyonlar: z.array(kimlik),
  kisiler: z.array(z.object({
    id: kimlik, ad: z.string(), gorev: z.string().nullable(), hal: z.enum(PANO_KISI_HALLERI),
    // Yalnız kapsamdaki işler; birden çok makinede sürdürülen iş makine başına satırdır. makineId null: makinesi yok, belli değil ya da makineye
    // başka iş geçmiş. suruyor false: iş durdu ya da duraklatıldı.
    isler: z.array(z.object({ isEmriId: kimlik, makineId: kimlik.nullable(), istasyonId: kimlik, suruyor: z.boolean() })),
    // Bugün atandığı makine ve istasyonların kodları.
    yerler: z.array(z.string()),
  })),
  // ad: siparişten açılan projenin adında müşteri adı bulunur; projeleri okuma yetkisi olmayana null. Projesiz emir listede yoktur.
  projeler: z.array(z.object({ emirId: kimlik, kod: z.string(), ad: z.string().nullable() })),
});

export const uretimPanosuCevabi = z.object({
  an: zamanSemasi, tarih: tarihSemasi,
  makineler: z.array(panoMakinesi), istasyonlar: z.array(panoIstasyonu), isler: z.array(panoIsi),
  makine: makineBolumu.nullable(), saha: sahaBolumu.nullable(),
  // Günlük hedef ucuyla aynı satırlar: makine ve kişi.
  hedef: z.object({ kaynaklar: z.array(kaynakHedefiSemasi) }).nullable(),
  sapma: sapmaBolumu.nullable(), hazirlik: hazirlikBolumu.nullable(), bakim: bakimBolumu.nullable(),
  // Üstteki kutular; bütün kümeden sayılır.
  ozet: z.object({
    makine: z.object({ toplam: sayi, calisiyor: sayi, plansizDurus: sayi, planliDurus: sayi, acikCagri: sayi, yukseltilenCagri: sayi, arizali: sayi }).nullable(),
    // Kişi satırları girmez: makinedeki iş iki kez sayılırdı. Hedefi olan makine yoksa planlanan null.
    // Yapılan yalnız hedefi olan plandaki işlerindir; plan dışı ve hedefi çıkmayan işin adedi ayrıdır, hedefle karşılaştırılmaz.
    // Günün neti düzeltmeyle eksiye düşebilir.
    hedef: z.object({ planlanan: adet.nullable(), yapilan: z.number().int(), planDisi: z.number().int(), hedefsiz: z.number().int() }).nullable(),
    sapma: z.object({ is: sayi, olay: sayi }).nullable(),
    hazirlik: z.object({ eksikIs: sayi, uyariliIs: sayi }).nullable(),
    bakim: z.object({ ariza: sayi, geciken: sayi }).nullable(),
  }),
});
export type UretimPanosuCevabi = z.output<typeof uretimPanosuCevabi>;
export type MakineBolumu = z.output<typeof makineBolumu>;
export type SahaBolumu = z.output<typeof sahaBolumu>;
export type SapmaBolumu = z.output<typeof sapmaBolumu>;
export type HazirlikBolumu = z.output<typeof hazirlikBolumu>;
export type BakimBolumu = z.output<typeof bakimBolumu>;
export type OeeOranlari = z.output<typeof oeeOranlari>;
