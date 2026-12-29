import { z } from 'zod';
import { kayitIziSemasi, kayitOnaylariSemasi } from '../kayit-izi.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { dosyaOzeti } from './dosya.ts';
import { KM_MSA_DURUMLARI } from './kalite-merkezi-msa.ts';
import { durumSemasi as kalibrasyonDurumu } from './kalibrasyon.ts';
import { kmPfmeaZinciri } from './kalite-merkezi-studyo.ts';
import { kmYeterlilikBalonu, kmYeterlilikEsikleri } from './kalite-merkezi-yeterlilik.ts';

// PPAP dosyası (3975; 1 b Klasör, 2 a parça ve revizyon başına Kalite Merkezi'nde). Dosya bir resmin (parça revizyonunun) sunumudur.
// Okuma `kalite-merkezi.oku`; dosya açma, seviye ve öğe işareti `kalite-merkezi.yaz`; PSW durumu `kalite-merkezi.onayla`.

export const PPAP_OGE_SAYISI = 18;
export const PPAP_SEVIYE_VARSAYILAN = 3;
export const PPAP_NEDENLERI = ['yeni-parca', 'muhendislik-degisikligi', 'proses-degisikligi', 'malzeme-tedarikci', 'tezgah-tasima', 'diger'] as const;
export const PPAP_PSW_DURUMLARI = ['hazirlaniyor', 'gonderildi', 'onaylandi', 'sartli', 'ret'] as const;
// Elle işaret: kaynağı olmayan öğe bununla kapanır; "gerekmez" her öğede geçerlidir.
export const PPAP_ELLE_DURUMLARI = ['bekliyor', 'tamam', 'gerekmez'] as const;
// Okunan durum: kaynaktan ya da elle; bilinmiyorsa null.
export const PPAP_OGE_DURUMLARI = ['tamam', 'eksik', 'bekliyor', 'gerekmez'] as const;
// Seviyenin öğe başına gereği: gönder (müşteriye sunulur), sakla (atölyede tutulur, istenince gösterilir). Seviye 4'te müşteri belirler;
// belirlenmemiş öğe `musteri` döner.
export const PPAP_GEREKLERI = ['gonder', 'sakla', 'musteri'] as const;
export const PPAP_MUSTERI_GEREKLERI = ['gonder', 'sakla'] as const;
export const PPAP_KAYNAKLARI = ['resim', 'proses', 'pfmea', 'msa', 'psw', 'elle'] as const;

const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
const istegeMetin = (azami: number) =>
  z.string().max(azami, `En çok ${String(azami)} karakter.`).nullish().transform((m) => {
    const kirpik = m?.trim();
    return kirpik ? kirpik : null;
  });

export const ppapSeviyeSemasi = z.number().int().min(1, 'Seviye 1-5 arasıdır.').max(5, 'Seviye 1-5 arasıdır.');
export const ppapDosyaParametresi = z.object({ id: kimlik });
export const ppapOgeParametresi = ppapDosyaParametresi.extend({ oge: z.coerce.number<number>().int().min(1).max(PPAP_OGE_SAYISI) });
export const ppapListeSorgusu = z.object({ malzemeNo: kimlik.optional() });

export const ppapAcGovdesi = z.object({
  resimId: z.number().int().positive().max(2147483647),
  seviye: ppapSeviyeSemasi.default(PPAP_SEVIYE_VARSAYILAN),
  neden: z.enum(PPAP_NEDENLERI),
  aciklama: istegeMetin(500),
});
export const ppapSeviyeGovdesi = z.object({ seviye: ppapSeviyeSemasi, ...beklenenSurum });
export const ppapPswGovdesi = z.object({ durum: z.enum(PPAP_PSW_DURUMLARI), ...beklenenSurum });
// Elle işaret ve seviye 4 gereği birlikte yazılır; null işareti kaldırır.
export const ppapOgeGovdesi = z.object({
  durum: z.enum(PPAP_ELLE_DURUMLARI).nullable(),
  musteriGeregi: z.enum(PPAP_MUSTERI_GEREKLERI).nullable(),
  aciklama: istegeMetin(500),
  ...beklenenSurum,
});

export const ppapOgeSemasi = z.object({
  oge: z.number().int(),
  ad: z.string(),
  gerek: z.enum(PPAP_GEREKLERI),
  kaynak: z.enum(PPAP_KAYNAKLARI),
  durum: z.enum(PPAP_OGE_DURUMLARI).nullable(),
  // Kaynağın kısa özeti ("Rev B, 42 balon"); bilinmiyorsa null.
  ozet: z.string().nullable(),
  // Kaynak sayfası; elle öğede null.
  yol: z.string().nullable(),
  elleDurum: z.enum(PPAP_ELLE_DURUMLARI).nullable(),
  musteriGeregi: z.enum(PPAP_MUSTERI_GEREKLERI).nullable(),
  aciklama: z.string().nullable(),
  guncelleyenAd: z.string().nullable(),
  guncelleme: zamanSemasi.nullable(),
});

const dosyaOzetiAlanlari = {
  id: z.number().int(),
  resimId: z.number().int(),
  malzemeNo: z.number().int(),
  parcaKodu: z.string().nullable(),
  parcaAdi: z.string().nullable(),
  revizyon: z.string().nullable(),
  seviye: z.number().int(),
  neden: z.enum(PPAP_NEDENLERI),
  pswDurumu: z.enum(PPAP_PSW_DURUMLARI),
  acilis: zamanSemasi,
};
// `iz` yalnız listede vardır.
export const ppapDosyaOzetiSemasi = z.object({ ...dosyaOzetiAlanlari, iz: kayitIziSemasi.optional(), onaylar: kayitOnaylariSemasi.optional() });
export const ppapListeCevabi = z.object({ dosyalar: z.array(ppapDosyaOzetiSemasi) });

export const ppapDosyaCevabi = z.object({
  dosya: z.object({
    ...dosyaOzetiAlanlari,
    aciklama: z.string().nullable(),
    acanAd: z.string().nullable(),
    // 4206 D4: PSW alanları (KURGU 22); paket hazırlanınca içerikle donar. Müşteri adı firmadan okunur.
    musteriFirmaId: z.number().int().nullable(),
    musteriAd: z.string().nullable(),
    siparisNo: z.string().nullable(),
    parcaAgirligiKg: z.string().nullable(),
    surum: surumSemasi,
    // Onaylanan ya da reddedilen dosya kapalıdır: seviye ve öğe yazılmaz.
    kapali: z.boolean(),
    // Gönderilecek öğelerden (gerekmez dışında) hazır olanlar; seviye 4'te belirlenmemiş öğe sayılmaz.
    gonderilecek: z.number().int(),
    hazir: z.number().int(),
  }),
  ogeler: z.array(ppapOgeSemasi),
});

// Dosya açılacak resimler: etkin, eski olmayan teknik resimler ve açık dosyası (varsa).
export const ppapAdayCevabi = z.object({
  resimler: z.array(z.object({
    resimId: z.number().int(),
    malzemeNo: z.number().int(),
    parcaKodu: z.string().nullable(),
    parcaAdi: z.string().nullable(),
    revizyon: z.string().nullable(),
    acikDosyaId: z.number().int().nullable(),
  })),
});

// 4206 D1a, D1b: öğe ayrıntısında o adımın gerçek verisi (Kalite Merkezi'nin kendi kayıtları): 1 balonlu resim, 7 kontrol planı yayını,
// 8 MSA, 9 boyutsal sonuçlar, 11 ilk proses çalışmaları (Cpk), 14 örnek parçalar. D2a: 5 proses akışı (rota), 6 PFMEA ve 16 kontrol
// aparatları (balonların ölçü aletleri + bağlama halkası) Kalite Merkezi'ne bağlı çözücülerden; öteki öğeler `yok` döner (sonraki dilimler).
export const PPAP_ICERIKLI_OGELER = {
  1: 'resim', 2: 'degisiklik', 3: 'ek', 4: 'ek', 5: 'akis', 6: 'pfmea', 7: 'kontrol-plani', 8: 'msa', 9: 'boyutsal', 10: 'malzeme', 11: 'yeterlilik', 12: 'ek', 13: 'ek',
  14: 'numune', 15: 'ek', 16: 'aparat', 17: 'ek',
} as const;
// 4206 D2c: sistemde kaynağı olmayan öğelerin kanıtı ek dosyadır (müşteri onayı, DFMEA, laboratuvar belgesi, görünüş raporu, usta numune,
// müşteri istekleri). Öğe başına birden çok ek; "gerekmez" işaretinde gerekçe zorunludur.
export const PPAP_EK_OGELERI = [3, 4, 12, 13, 15, 17] as const;
export const ppapEkParametresi = ppapOgeParametresi.extend({ ozet: dosyaOzeti });
export const ppapEkGovdesi = z.object({
  ozet: dosyaOzeti,
  ad: z.string().trim().min(1, 'Dosya adı boş olamaz.').max(200, 'Dosya adı en çok 200 karakterdir.'),
  ...beklenenSurum,
});
export const ppapEkKaldirGovdesi = z.object({ ...beklenenSurum });
// 4206 D1b: pakete girecek kaynak seçimi; 7'de tam bir yayın revizyonu, 9'da bir ya da birkaç numune (en çok 50).
export const PPAP_SECIMLI_OGELER = [7, 9] as const;
export const PPAP_NUMUNE_SECIM_SINIRI = 50;
export const ppapSecimGovdesi = z.object({
  kayitlar: z.array(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)).min(1, 'En az bir kayıt seçin.')
    .max(PPAP_NUMUNE_SECIM_SINIRI, `En çok ${String(PPAP_NUMUNE_SECIM_SINIRI)} kayıt seçilir.`),
  ...beklenenSurum,
});
const ppapBalonSatiri = z.object({
  no: z.number().int(),
  nominal: z.string(),
  tolerans: z.string().nullable(),
  alt: z.string().nullable(),
  ust: z.string().nullable(),
  tur: z.string().nullable(),
  kritik: z.boolean(),
  sinif: z.string().nullable(),
});
const ppapMsaSatiri = z.object({
  id: z.number().int(),
  balonNo: z.number().int(),
  // Balon bu revizyonda kaldırıldıysa null.
  olcu: z.string().nullable(),
  alet: z.string().nullable(),
  // Sonuç okumada hesaplanır; tablo eksikse null.
  yuzdeGrr: z.number().nullable(),
  yuzdeGrrTolerans: z.number().nullable(),
  ndc: z.number().int().nullable(),
  durum: z.enum(KM_MSA_DURUMLARI).nullable(),
  guncellendi: zamanSemasi,
});
const ppapNumuneSatiri = z.object({
  id: z.number().int(),
  emirNo: z.string().nullable(),
  opNo: z.number().int(),
  neden: z.string(),
  balonSayisi: z.number().int(),
  parcaSayisi: z.number().int().nullable(),
  karar: z.enum(['onay', 'ret', 'sapma']).nullable(),
  istendi: zamanSemasi,
});
const ppapYayinSatiri = z.object({
  revizyon: z.number().int(),
  resimId: z.number().int(),
  cizimRevizyonu: z.string().nullable(),
  asama: z.string().nullable(),
  yayin: zamanSemasi,
});
// Seçim yoksa null: okumada ve pakette son yayın kullanılır.
const ppapSecimBilgisi = z.object({ secenAd: z.string().nullable(), secildi: zamanSemasi });
const ppapOlcumSatiri = z.object({
  numuneId: z.number().int(),
  balonNo: z.number().int().nullable(),
  nominal: z.string().nullable(),
  tolerans: z.string().nullable(),
  alt: z.string().nullable(),
  ust: z.string().nullable(),
  deger: z.string().nullable(),
  nitel: z.enum(['gecer', 'gecmez']).nullable(),
  uygun: z.boolean(),
  zaman: zamanSemasi,
});
// Rota adımı (Proses parça dosyasının operasyonu): olusan/kontrolEdilen karakteristik sayısı okunamazsa null.
const ppapAkisAdimi = z.object({
  opNo: z.number().int(),
  ad: z.string(),
  fason: z.boolean(),
  tezgah: z.string().nullable(),
  olusan: z.number().int().nullable(),
  kontrolEdilen: z.number().int().nullable(),
});
// 4206 D2b: balondaki alet metni Kalibrasyondaki aletle eşlenir (salt okuma): alet no ya da tek aletin adı -> o aletin durumu ve vadesi;
// tür adı ya da birden çok aletin adı -> kullanımdaki alet sayısı ve geçerli olanlar (geçerli + yaklaşan); eşleşmezse 'yok'.
export const ppapAletKalibrasyonu = z.discriminatedUnion('eslesme', [
  z.object({ eslesme: z.literal('alet'), no: z.string(), durum: kalibrasyonDurumu, vade: z.string().nullable() }),
  z.object({ eslesme: z.literal('tur'), toplam: z.number().int(), gecerli: z.number().int() }),
  z.object({ eslesme: z.literal('yok') }),
]);
const ppapAletSatiri = z.object({ alet: z.string(), balonlar: z.array(z.number().int()), kalibrasyon: ppapAletKalibrasyonu });
const ppapHalkaOzeti = z.object({ durum: z.string(), ozet: z.string().nullable() });
// 4206 D2b-2a: öğe 10, pakete giren numunelerin (öğe 9 seçimi) emirlerine sarf edilen partiler; fiyat yok.
const ppapMalzemeSatiri = z.object({
  emirNo: z.string().nullable(), malzemeKodu: z.string().nullable(), malzemeAdi: z.string().nullable(), lotNo: z.string().nullable(),
  tedarikciPartiNo: z.string().nullable(), dokumNo: z.string().nullable(), sertifikaNo: z.string().nullable(), miktar: z.string(),
  birim: z.string().nullable(),
  // 4206 D2b-2c: partinin sertifika belgeleri. Stok okuma izni olmayana yalnız sayı döner (belgeler yok); dosya Stok'un parti belge ucundan iner.
  partiId: z.number().int(), belgeSayisi: z.number().int(),
  belgeler: z.array(z.object({ belgeId: z.number().int(), ad: z.string(), revKodu: z.string().nullable() })).optional(),
});
export const PPAP_PARTI_BELGE_SINIRI = 20;
// 4206 D2b-2b: öğe 2, parçanın (malzeme kartının) değişiklik kayıtları: emir her durumda, talep yalnız açıkken. Değişiklik okuma izni
// olmayana kayıtlar dönmez, yalnız toplam. Liste en çok 50 (en yeni önce); toplam aynı kümenin sayısı.
const ppapDegisiklikSatiri = z.object({
  tur: z.enum(['emir', 'talep']), no: z.string(), baslik: z.string(), sinif: z.string().nullable(), durum: z.string(), acilis: zamanSemasi,
  kapanis: tarihSemasi.nullable(),
});
export const PPAP_DEGISIKLIK_SINIRI = 50;
const ppapEkSatiri = z.object({ ozet: z.string(), ad: z.string(), boyut: z.number().int(), tur: z.string(), ekleyenAd: z.string().nullable(), zaman: zamanSemasi });
export const ppapIcerikCevabi = z.object({
  icerik: z.discriminatedUnion('tur', [
    z.object({ tur: z.literal('resim'), resimId: z.number().int(), revizyon: z.string().nullable(), balonlar: z.array(ppapBalonSatiri) }),
    z.object({
      tur: z.literal('kontrol-plani'), yayinlar: z.array(ppapYayinSatiri), seciliRevizyon: z.number().int().nullable(), secim: ppapSecimBilgisi.nullable(),
      kapali: z.boolean(),
    }),
    z.object({
      tur: z.literal('boyutsal'), numuneler: z.array(ppapNumuneSatiri), secili: z.array(z.number().int()), secim: ppapSecimBilgisi.nullable(),
      olcumler: z.array(ppapOlcumSatiri), kapali: z.boolean(),
    }),
    z.object({ tur: z.literal('yeterlilik'), balonlar: z.array(ppapBalonSatiri), olcumler: z.array(kmYeterlilikBalonu), esikler: kmYeterlilikEsikleri }),
    z.object({ tur: z.literal('msa'), calismalar: z.array(ppapMsaSatiri) }),
    z.object({ tur: z.literal('numune'), numuneler: z.array(ppapNumuneSatiri) }),
    // bagli false: Proses çözücüsü bağlı değil (rota bilinmez); rotaRevizyonu null: yürürlükte rota yok.
    z.object({ tur: z.literal('akis'), bagli: z.boolean(), rotaRevizyonu: z.string().nullable(), adimlar: z.array(ppapAkisAdimi) }),
    // pfmea null: parçanın PFMEA'sı yok; yayinliRevizyon null: yalnız taslak.
    z.object({
      tur: z.literal('pfmea'), bagli: z.boolean(),
      pfmea: z.object({ yayinliRevizyon: z.number().int().nullable(), zincirler: z.array(kmPfmeaZinciri) }).nullable(),
    }),
    // Aleti yazılmamış balonlar ayrı sayılır; bağlama halkası Proses'ten (bağlı değilse ya da halka yoksa null).
    z.object({
      tur: z.literal('aparat'), aletler: z.array(ppapAletSatiri), aletsiz: z.array(z.number().int()), balonSayisi: z.number().int(),
      baglama: ppapHalkaOzeti.nullable(),
    }),
    // Ekler eklenme sırasıyla; kapali: gönderilen ya da kapanan dosyada ek eklenmez, kaldırılmaz.
    z.object({ tur: z.literal('ek'), ekler: z.array(ppapEkSatiri), kapali: z.boolean() }),
    // numuneSayisi: öğe 9'da seçili numune; partisizSarf: partisi olmayan net sarf satırı (listede yok, sayısı söylenir).
    z.object({ tur: z.literal('malzeme'), numuneSayisi: z.number().int(), emirSayisi: z.number().int(), satirlar: z.array(ppapMalzemeSatiri), partisizSarf: z.number().int() }),
    // bagli false: değişiklik çözücüsü bağlı değil.
    z.object({ tur: z.literal('degisiklik'), bagli: z.boolean(), toplam: z.number().int(), kayitlar: z.array(ppapDegisiklikSatiri).optional() }),
    z.object({ tur: z.literal('yok') }),
  ]),
});

export type PpapAletKalibrasyonu = z.infer<typeof ppapAletKalibrasyonu>;
export type PpapNedeni = (typeof PPAP_NEDENLERI)[number];
export type PpapPswDurumu = (typeof PPAP_PSW_DURUMLARI)[number];
export type PpapElleDurumu = (typeof PPAP_ELLE_DURUMLARI)[number];
export type PpapOgeDurumu = (typeof PPAP_OGE_DURUMLARI)[number];
export type PpapGeregi = (typeof PPAP_GEREKLERI)[number];
export type PpapMusteriGeregi = (typeof PPAP_MUSTERI_GEREKLERI)[number];
export type PpapKaynagi = (typeof PPAP_KAYNAKLARI)[number];
export type PpapOgesi = z.output<typeof ppapOgeSemasi>;
export type PpapDosyaOzeti = z.output<typeof ppapDosyaOzetiSemasi>;
export type PpapListeCevabi = z.output<typeof ppapListeCevabi>;
export type PpapDosyaCevabi = z.output<typeof ppapDosyaCevabi>;
export type PpapAdayCevabi = z.output<typeof ppapAdayCevabi>;
export type PpapAcGovdesi = z.input<typeof ppapAcGovdesi>;
export type PpapOgeGovdesi = z.input<typeof ppapOgeGovdesi>;
export type PpapIcerikCevabi = z.output<typeof ppapIcerikCevabi>;
export type PpapIcerik = PpapIcerikCevabi['icerik'];
export type PpapSecimGovdesi = z.input<typeof ppapSecimGovdesi>;
export type PpapEkGovdesi = z.input<typeof ppapEkGovdesi>;

// 4206 D3a: paket = dosyanın o anki içeriğinin donmuş sürümü (P1, P2...). İçerik gevşek döner: okuma ucunun şeması ileride değişirse
// eski paket yine okunur; istemci öğe içeriğini bugünkü şemayla dener, uymayan alanı "—" çizer (KURGU 18, Risk 17:10Z madde 3).
export const PPAP_PAKET_BICIMI = 1;
export const ppapPaketParametresi = ppapDosyaParametresi.extend({ no: kimlik });
export const ppapPaketEkParametresi = ppapPaketParametresi.extend({ oge: ppapOgeParametresi.shape.oge, ozet: dosyaOzeti });
export const ppapPaketGovdesi = z.object({ ...beklenenSurum });
// 4206 D3c: paketin PDF'i istemcide üretilir, dosya modülüne yüklenir; sunucu özeti bir kez pakete yazar.
export const ppapPaketPdfGovdesi = z.object({ ozet: dosyaOzeti });
const ppapPaketOzeti = z.object({
  no: z.number().int(), hazirlayanAd: z.string().nullable(), hazirlama: zamanSemasi, pdfOzeti: z.string().nullable(),
  // 4206 D4: elektronik onay (karar 11). Unvan kişi kartındaki görevdir, o anda pakete yazılır; görevsiz kişide null.
  hazirlayanUnvan: z.string().nullable(), onaylayanAd: z.string().nullable(), onaylayanUnvan: z.string().nullable(), onaylandi: zamanSemasi.nullable(),
  // 4206 D5: gönderim ve müşteri kararı (KURGU 23); gönderilmemiş pakette null, müşteri imzalı PSW yoksa false.
  gonderenAd: z.string().nullable(), gonderme: zamanSemasi.nullable(),
  musteriKarari: z.enum(['onaylandi', 'sartli', 'ret']).nullable(), musteriKararNotu: z.string().nullable(),
  kararVerenAd: z.string().nullable(), kararZamani: zamanSemasi.nullable(), musteriPswVar: z.boolean(),
});
// 4206 D4: PSW alanları. Ağırlık kg, en çok 4 ondalık, sıfırdan büyük (metin: numeric sütun). Boş değer alanı temizler.
export const PPAP_SIPARIS_NO_SINIRI = 60;
export const ppapPswAlanlariGovdesi = z.object({
  musteriFirmaId: kimlik.nullable(),
  siparisNo: z.string().trim().min(1).max(PPAP_SIPARIS_NO_SINIRI).nullable(),
  parcaAgirligiKg: z.string().regex(/^\d{1,8}(\.\d{1,4})?$/, 'Ağırlık sayı olmalı, en çok 4 ondalık.').refine((x) => Number(x) > 0, 'Ağırlık sıfırdan büyük olmalı.').nullable(),
  ...beklenenSurum,
});
export const ppapMusteriSorgusu = z.object({ ara: z.string().trim().max(60).default('') });
export const ppapMusteriCevabi = z.object({ musteriler: z.array(z.object({ id: z.number().int(), ad: z.string(), kod: z.string().nullable() })) });
export const ppapPaketOnayGovdesi = z.object({});
// 4206 D5 (KURGU 23): gönderim son paketi müşteriye giden olarak işaretler; karar gönderilen pakete yazılır. İmzalı PSW isteğe bağlıdır,
// içerik önce ortak dosya şeridiyle yüklenir (D2c ek kalıbı).
export const PPAP_MUSTERI_KARARLARI = ['onaylandi', 'sartli', 'ret'] as const;
export type PpapMusteriKarari = (typeof PPAP_MUSTERI_KARARLARI)[number];
export const PPAP_KARAR_NOTU_SINIRI = 500;
export const ppapGonderGovdesi = z.object({ ...beklenenSurum });
export const ppapMusteriKarariGovdesi = z.object({
  karar: z.enum(PPAP_MUSTERI_KARARLARI),
  not: z.string().trim().min(1).max(PPAP_KARAR_NOTU_SINIRI).nullable(),
  ek: z.object({ ozet: dosyaOzeti, ad: z.string().trim().min(1).max(200) }).nullable(),
  ...beklenenSurum,
});
export type PpapMusteriKarariGovdesi = z.input<typeof ppapMusteriKarariGovdesi>;
export type PpapPswAlanlariGovdesi = z.input<typeof ppapPswAlanlariGovdesi>;
export type PpapMusteriCevabi = z.output<typeof ppapMusteriCevabi>;
export const ppapPaketListesiCevabi = z.object({ paketler: z.array(ppapPaketOzeti) });
export const ppapPaketCevabi = z.object({ paket: ppapPaketOzeti, icerik: z.record(z.string(), z.unknown()) });
export type PpapPaketOzeti = z.output<typeof ppapPaketOzeti>;
export type PpapPaketListesiCevabi = z.output<typeof ppapPaketListesiCevabi>;
export type PpapPaketCevabi = z.output<typeof ppapPaketCevabi>;
export type PpapPaketGovdesi = z.input<typeof ppapPaketGovdesi>;
export type PpapPaketPdfGovdesi = z.input<typeof ppapPaketPdfGovdesi>;
