import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { kmOlcumGovdesi } from './kalite-merkezi-studyo.ts';
import { OPERATOR_HAZIRLIK_TURLERI } from '../operator-hazirligi.ts';
import { kuralGecisiEngeli, kuralGecisiSemasi, makineDoluAyrintisi } from './uretim-emirleri.ts';
import { GONDERME_MADDELERI } from './gonderme-kurallari.ts';
import { TERMINAL_ETKILERI } from './kural-gecisi-sabitleri.ts';

// Arkon MES, TMI içinde değiştirilmeden çalışır; kendi sunucu sözleşmesini istemcideki bağlantı katmanı bu uçlara çevirir.
// Belge gövdeleri Arkon'un biçimidir ve TMI'de yorumlanmaz: olduğu gibi saklanır, olduğu gibi döner.

export const ARKON_ROLLERI = ['admin', 'plan', 'prep', 'quality', 'maint', 'lead', 'operator'] as const;
export const ARKON_DEPOLARI = ['pkgs', 'results', 'requests', 'draws', 'downs', 'maint', 'gauges', 'logi', 'kv'] as const;
export const ARKON_KAYIT_TURLERI = ['events', 'counts', 'meas', 'calls', 'audit'] as const;

// Dosya içeriği JSON gövdesinde parça parça taşınır: her parça gövde sınırının (1 MB) altında kalır.
export const DOSYA_PARCASI = 512 * 1024;
export const AZAMI_DOSYA = 200 * 1024 * 1024;
const AZAMI_PARCA_SAYISI = Math.ceil(AZAMI_DOSYA / DOSYA_PARCASI);

// Arkon belge ve kayıt okumasını açan sayfa işlemleri (biri yeter); Üretim akışının Gönderim satırları da bu listeyle (4248 G4c).
export const ARKON_SAYFA_ISLEMLERI = ['sayfa.arkon', 'sayfa.uretim-terminali', 'sayfa.kuyruk'] as const;
export const arkonRolu = z.enum(ARKON_ROLLERI);
export const arkonDeposu = z.enum(ARKON_DEPOLARI);
export const arkonKayitTuru = z.enum(ARKON_KAYIT_TURLERI);

const belgeKimligi = z.string().min(1).max(200);
const ozet = z.string().regex(/^[0-9a-f]{64}$/, 'Özet 64 haneli onaltılık olmalı.');
// Arkon her isteğe cihaz kimliğini ekler; anlık iletide cihaz kendi iletisini geri almaz.
const kaynak = z.string().min(1).max(80);
const sayi = (alan: string) => z.coerce.number<number>({ message: `${alan} sayı olmalı.` }).int().nonnegative();

export const arkonKisiSemasi = z.object({
  kimlik: z.string(),
  ad: z.string(),
  rol: arkonRolu,
  // 4911: rollerinden biri amir ya da yönetici; bütün ekip çağrılarını görür ve üstlenir. Yalnız kişinin kendi kaydında gelir.
  cagriAmiri: z.boolean().optional(),
  isMerkezleri: z.array(z.string()),
  // Kişinin TMI'de en yüksek yüzdeyle atandığı aktif istasyonun kodu; operatör ekranı kayıtlı istasyon yoksa bununla açılır.
  istasyon: z.string().nullable(),
  // Kişinin çalışabildiği aktif istasyonların kodları: Vardiya ataması ve Reçete ve Rota yetkinliği (istasyonlar modülü) birlikte.
  istasyonlar: z.array(z.string()).optional(),
  // 2046 a: kişinin bugün çalışabildiği aktif makinelerin kodları (makine yetkinliği; kaydı olmayan makine açıktır). Alan yoksa
  // (yönetici ya da eski sunucu) terminal makine listesini süzmez; son söz başlatma komutundadır.
  makineler: z.array(z.string()).optional(),
  aktif: z.boolean(),
});
export const arkonBenCevabi = z.object({ kisi: arkonKisiSemasi });
// 4471: Hazırlık gönderirken eksik bilgi satırlarının etkisini buradan okur (Üretim kuralları; satır yazılmamışsa kurulum Uyarır).
export const gondermeKurallariCevabi = z.object({ etkiler: z.record(z.enum(GONDERME_MADDELERI), z.enum(TERMINAL_ETKILERI)) });
export type GondermeKurallariCevabi = z.infer<typeof gondermeKurallariCevabi>;
export const arkonKisilerCevabi = z.object({ kisiler: z.array(arkonKisiSemasi) });

export const depoParametresi = z.object({ depo: arkonDeposu });
// 4214: yeni ekran paket listesini hazır çizim verisi (`derived`) olmadan ister; açılan paketin hazır verisi tek belge okumasıyla gelir.
export const belgelerSorgusu = z.object({ hazirsiz: z.literal('1').optional() });
export const belgeParametresi = z.object({ depo: arkonDeposu, kimlik: belgeKimligi });
// 798: terminalin ortak kalite formu numunenin ölçüsünü yazar; üretim emri ve numune istekten çözülür, istemciden alınmaz.
export const numuneParametresi = z.object({ kimlik: belgeKimligi });
export const numuneOlcumuGovdesi = z.object({ olcumler: kmOlcumGovdesi.shape.olcumler, parcaSayisi: kmOlcumGovdesi.shape.parcaSayisi, kaynak });
export type NumuneOlcumuGovdesi = z.input<typeof numuneOlcumuGovdesi>;

const belgeSemasi = z.object({ kimlik: z.string(), surum: z.number().int(), govde: z.unknown() });
export const belgelerCevabi = z.object({ belgeler: z.array(belgeSemasi) });
export const belgeCevabi = z.object({ belge: z.object({ surum: z.number().int(), govde: z.unknown() }).nullable() });

// taban: istemcinin bildiği sürüm; null ilk yazımdır. Sunucudaki sürüm farklıysa yazılmaz, güncel belge döner.
// Belge gövdesi Arkon'undur; yalnız TMI'nin okuduğu ve kural kurduğu alanlar türüyle denetlenir, öteki alanlar olduğu gibi kalır.
// Sonuç: işin hâli ve sayaçları (rapor, OEE, biten iş kilidi); paket: emir no, istasyon, sürüm (kapsam, yayın günlüğü).
export const ARKON_IS_DURUMLARI = ['queued', 'setup', 'running', 'paused', 'stopped', 'done'] as const;
const belgeAdedi = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const arkonBelgeAlanlari: Partial<Record<ArkonDeposu, z.ZodType>> = {
  results: z.object({
    no: z.string().optional(), state: z.enum(ARKON_IS_DURUMLARI).optional(),
    good: belgeAdedi.optional(), scrap: belgeAdedi.optional(), baseGood: belgeAdedi.optional(),
  }).passthrough(),
  pkgs: z.object({
    no: z.string().optional(), machine: z.string().nullable().optional(), version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    fpRe: z.object({ on: z.boolean(), key: z.string().max(200), why: z.enum(['red', 'revizyon', 'degisiklik']) }).passthrough().nullable().optional(),
  }).passthrough(),
};
export const belgeYazGovdesi = z.object({ taban: z.number().int().nonnegative().nullable(), govde: z.unknown(), kaynak });
export const belgeYazCevabi = z.discriminatedUnion('sonuc', [
  z.object({ sonuc: z.literal('yazildi'), surum: z.number().int() }),
  z.object({ sonuc: z.literal('cakisma'), guncel: z.object({ surum: z.number().int(), govde: z.unknown() }) }),
]);
// taban: Arkon silmede sürüm göndermez (store.ts DB.del); verilirse belgenin sürümüyle eşleşmelidir.
export const belgeSilGovdesi = z.object({ kaynak, taban: z.number().int().nonnegative().optional() });

export const kayitParametresi = z.object({ tur: arkonKayitTuru });
const kayitSatiri = z.record(z.string(), z.unknown());
export const kayitEkleGovdesi = z.object({ satirlar: z.array(kayitSatiri).min(1).max(500), kaynak });
// Makine başka işte doluyken reddedilen başlatma: kimin hangi işi başlattığı (`doluOlan`) ve devralınırsa başlayacak emir. Ekran kullanıcıya
// "<kişi> <iş> başlattı, önce durdurulmalı" diye sorar; onay `makineDevralGovdesi` ile gelir. Aynı işin kendi makinesinde başlaması devralınamaz,
// bu alan o ret için dolmaz.
// devralIsEmriId: reddedilen başlatmanın adımı; devralma emri değil o adımı başlatır.
export const makineDoluRedAyrintisi = z.object({
  devralEmirId: z.number().int().positive(), devralIsEmriId: z.number().int().positive().nullable().optional(), doluOlan: makineDoluAyrintisi,
});
// 4213-2: "Sorarak geç" engeli; eylem pencerenin düğmesidir (başlat ya da devam et).
export const kuralGecisiRedAyrintisi = z.object({
  emirId: z.number().int().positive(), eylem: z.enum(['baslat', 'devam']), engeller: z.array(kuralGecisiEngeli).min(1),
});
// ARK-5 b: makineli istasyonda aynı iş başkasının açık çalışmasıyla sürerken reddedilen başlatma. Ekran "<adlar> çalışıyor, devralınsın mı?"
// diye sorar; onay `calismaDevralGovdesi` ile gelir. İş durmaz; ötekilerin çalışması duraklatılmış olarak kapanır.
export const calismaDevralRedAyrintisi = z.object({
  emirId: z.number().int().positive(), isEmriId: z.number().int().positive().nullable(), adlar: z.array(z.string()).min(1),
});
export const kayitEkleCevabi = z.object({
  eklenen: z.number().int(),
  // TMI'nin bu istekte reddettiği kayıtlar (ileti TMI kuralının metni).
  // tmiDurum: reddedilen durum kaydında işin TMI'deki hâli (Arkon durumu); ekran kendi gösterdiğini buna eşitler.
  reddedilen: z.array(z.object({
    cid: z.string(), ileti: z.string(), makineDolu: makineDoluRedAyrintisi.optional(), calismaDevral: calismaDevralRedAyrintisi.optional(),
    // 4213-2: "Sorarak geç" kipli engeller; terminal gerekçe penceresini açar, gerekçeyle yeni başlatma kaydı yazar.
    kuralGecisi: kuralGecisiRedAyrintisi.optional(),
    tmiDurum: z.enum(['running', 'paused', 'stopped', 'queued', 'done']).optional(),
    // Başlamamış (`queued`) işin hazırlığı: ret duruşu kapatmaz, ekran hazırlıkta ya da durmuş kalır.
    tmiHazirlik: z.enum(['suruyor', 'durdu']).optional(),
  })),
  // TMI'nin yazdığı ama kullanıcıya söylenmesi gereken kayıtlar (insanlı istasyonda başkası da çalışıyor).
  // bitenEmirId: emrin son adımı bitti ama sonucu beklenen parçası var; terminal bunu bitiş özetinde yazar, bildirim gibi silinmez.
  uyarilar: z.array(z.object({ cid: z.string(), ileti: z.string(), bitenEmirId: z.number().int().positive().optional() })),
});
// 5479: Bitir'e basılınca sorulan eksik: sonraki operasyonun aldığı ama burada sayılmamış parça. null: soru yok (eksik yok, ya da bu bitiş
// operasyonu kapatmaz: payı ya da çalışması biten kişi).
export const bitisEksigi = z.object({
  adet: z.number().int().positive(), opNo: z.number().int(), sonrakinde: z.number().int().nonnegative(), burada: z.number().int().nonnegative(),
});
export const bitisEksigiSorgusu = z.object({ paket: z.string().min(1).max(200) });
export const bitisEksigiCevabi = z.object({ eksik: bitisEksigi.nullable() });
// Eksik adedi sayıp bitirme: iki kayıt birlikte yazılır, biri olmazsa ikisi de yazılmaz. adet operatörün gördüğüdür; arada değiştiyse
// (`degisti`) hiçbir şey yazılmaz, güncel eksik döner.
export const sayarakBitirGovdesi = z.object({ sayim: kayitSatiri, bitis: kayitSatiri, adet: z.number().int().positive(), kaynak }).strict();
export const sayarakBitirCevabi = z.discriminatedUnion('sonuc', [
  z.object({ sonuc: z.literal('yazildi'), uyari: z.string().nullable(), bitenEmirId: z.number().int().positive().optional() }),
  z.object({ sonuc: z.literal('degisti'), eksik: bitisEksigi.nullable() }),
]);
// cid: devralmayı doğuran reddedilmiş başlatma kaydı; devralma yazılınca o yansıma satırı çözülmüş sayılır.
// durdurulanEmirId: makineyi tutan iş (`doluOlan.emir.id`); verilirse onun yeni hâli de istasyonun tabletlerine iletilir.
// 4213-2: "Sorarak geç" engeline takılan başlatmanın gerekçeyle onayı. cid reddedilen başlatma kaydıdır; komut o kaydın makine ve kart
// seçimiyle yeniden yürür, yazılınca yansıma çözülmüş sayılır. Gerekçe kartsız başlatma gerekçesinden ayrıdır.
export const kuralGecisiOnayGovdesi = z.object({
  emirId: z.number().int().positive(), cid: z.string().min(1).max(200), kuralGecisi: kuralGecisiSemasi,
}).strict();
export const makineDevralGovdesi = z.object({
  emirId: z.number().int().positive(), kullanimId: z.number().int().positive(), cid: z.string().min(1).max(200).optional(),
  durdurulanEmirId: z.number().int().positive().optional(),
  // Paralel adım (639): başlatılacak ve durdurulan adım. Verilmezse emrin sıradaki adımı.
  isEmriId: z.number().int().positive().optional(), durdurulanIsEmriId: z.number().int().positive().optional(),
  // 3337-2 a: devralma işi başlatıyorsa işin refakat kartı ya da yetkilinin kartsız gerekçesi.
  refakatPartisiId: z.number().int().positive().max(2147483647).optional(), kartsizGerekce: z.string().max(500).optional(),
  // 3771 a: yetkilinin telefondan verdiği kartsız başlatma izni.
  kartsizIzinId: z.number().int().positive().max(2147483647).optional(),
  // 4213-2: "Sorarak geç" kipli engelin gerekçesi (kartsız gerekçeden ayrı).
  kuralGecisi: kuralGecisiSemasi.optional(),
}).strict();
// cid: devralmayı doğuran reddedilmiş başlatma kaydı; devralma yazılınca o yansıma satırı çözülmüş sayılır.
export const calismaDevralGovdesi = z.object({
  emirId: z.number().int().positive(), isEmriId: z.number().int().positive().optional(), cid: z.string().min(1).max(200).optional(),
}).strict();
export const kayitSorgusu = z.object({
  makine: z.string().max(60).optional(),
  isMerkezi: z.string().max(60).optional(),
  baslangic: sayi('Başlangıç').optional(),
  bitis: sayi('Bitiş').optional(),
  emirNo: z.string().max(60).optional(),
  paketId: z.string().max(200).optional(),
  madde: sayi('Madde').optional(),
  sinir: z.coerce.number<number>().int().min(1).max(20000).optional(),
  // Artımlı okuma: yalnız sunucuya bu andan (ms) sonra varan kayıtlar döner; varış anı bilinmeyen eski kayıt dönmez.
  varisSonra: sayi('Varış').optional(),
});
// kesildi: liste sınıra ulaştı (en yeniler döner); ekran daha eskisi için aralığı daraltmalıdır.
// okumaAni: sunucu saatiyle okumanın anı (ms); sonraki artımlı okuma `varisSonra`yı bundan kurar.
export const kayitlarCevabi = z.object({ satirlar: z.array(kayitSatiri), kesildi: z.boolean().optional(), okumaAni: z.number().int().optional() });

export const eksikDosyaGovdesi = z.object({ ozetler: z.array(ozet).max(1000) });
// 4214 ortak çizim: yayın, terminalin aradığı hazır veri anahtarlarını (dosya özeti + okuma ayarı) sorar; bulunan kayıt yeniden işlenmez.
export const AZAMI_HAZIR_ANAHTARI = 20;
export const hazirVeriBulGovdesi = z.object({ anahtarlar: z.array(z.string().min(1).max(300)).max(AZAMI_HAZIR_ANAHTARI) });
export const hazirVeriBulCevabi = z.object({ kayitlar: z.record(z.string(), z.unknown()) });
export type HazirVeriBulCevabi = z.infer<typeof hazirVeriBulCevabi>;
export const eksikDosyaCevabi = z.object({ eksikler: z.array(z.string()) });
export const dosyaParametresi = z.object({ ozet });
export const dosyaParcasiGovdesi = z.object({
  sira: z.number().int().nonnegative().max(AZAMI_PARCA_SAYISI - 1),
  toplam: z.number().int().positive().max(AZAMI_PARCA_SAYISI),
  veri: z.string().max(Math.ceil(DOSYA_PARCASI / 3) * 4).regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Parça base64 olmalı.'),
}).refine((g) => g.sira < g.toplam, { message: 'Parça sırası toplamdan küçük olmalı.', path: ['sira'] });
// tamam: bütün parçalar geldi ve içerik özetle doğrulandı.
export const dosyaParcasiCevabi = z.object({ tamam: z.boolean() });

export const iletiSorgusu = z.object({ son: sayi('Son').optional(), kaynak: kaynak.optional() });
export const iletilerCevabi = z.object({ son: z.number().int(), iletiler: z.array(z.record(z.string(), z.unknown())) });
export const iletiGovdesi = z.object({
  ileti: z.record(z.string(), z.unknown()).refine((i) => typeof i['type'] === 'string', 'İleti türü yok.'),
  kaynak,
});

export const tamamCevabi = z.object({ tamam: z.literal(true) });
// Malzeme isteği formunun seçicisi (stoklanan aktif kartlar).
export const malzemeAramaSorgusu = z.object({ ara: z.string().trim().max(80).optional() });
export const arkonMalzemelerCevabi = z.object({
  malzemeler: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable(), birim: z.string().nullable() })),
});
export type ArkonMalzemelerCevabi = z.output<typeof arkonMalzemelerCevabi>;

// TMI üretim emrine yazılamayan Arkon kayıtları (kart #243): yazılan dışındaki her yansıma sonucu.
export const YANSIMA_SONUCLARI = ['bekliyor', 'reddedildi', 'eslenemedi', 'hatali'] as const;
export const yansimaSonucu = z.enum(YANSIMA_SONUCLARI);
// Beklenen ve kendiliğinden çözülecek satır türleri varsayılan olarak gizlenir (#199 3. tur, TA2); `gizlenenler=true` onları da listeler.
export const yansimaSorgusu = z.object({
  ...sayfaSorguAlanlari, sonuc: yansimaSonucu.optional(), gizlenenler: z.enum(['true', 'false']).optional().transform((d) => d === 'true'),
});
export const yansimaSatiri = z.object({
  id: z.number().int(),
  sonuc: yansimaSonucu,
  // Kullanıcıya yönelik neden: ret ya da eşlenememe nedeni, bekleyen satırda neden beklediği. İç hata özeti ve kişi dönmez (#243).
  neden: z.string().nullable(),
  deneme: z.number().int().nonnegative(),
  zaman: zamanSemasi,
  sonDeneme: zamanSemasi.nullable(),
  emirId: z.number().int().nullable(),
  kayit: z.object({ tur: arkonKayitTuru, cid: z.string(), zaman: zamanSemasi, paketId: z.string().nullable(), emirNo: z.string().nullable() }),
  // Satır gizlenen türlerdense türün adı; görünen satırda null.
  gizliTur: z.string().nullable(),
});
// Gizlenen türler tek tek, sayısıyla (sayı sıfır olabilir); durum süzgeci ve veri kapsamı sayıya da uygulanır.
export const yansimalarCevabi = listeCevapSemasi(yansimaSatiri).extend({
  gizlenenler: z.array(z.object({ kod: z.string(), ad: z.string(), adet: z.number().int().nonnegative() })),
});
// Yeniden kuyruğa alma (#243): satırın aynı istekteki denemeden sonraki sonucu.
export const yansimaParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
// Kişinin kendi reddedilen sayımını yeniden denemesi (3167 b): sayım kayıt kimliğiyle anılır.
export const kendiSayimParametresi = z.object({ cid: z.string().min(1).max(100) });
export const yansimaYenidenCevabi = z.object({ sonuc: z.enum([...YANSIMA_SONUCLARI, 'yazildi']), neden: z.string().nullable() });

// Son terminal olayları (kart #1122): Fabrika Haritası'nın "Son hareketler" listesi istemciden okur (atolye sunucusu Arkon'u ithal edemez, ADR 0006).
// Yoklayan son gördüğü `id`'yi `sonraId` olarak verir. `istasyonKodu` Arkon'un makine alanıdır; kod çözülemediyse `istasyonId` boştur.
export const SON_OLAY_TURLERI = ['events', 'counts', 'meas', 'calls'] as const;
export const AZAMI_SON_OLAY = 200;
export const sonOlaylarSorgusu = z.object({
  sonraId: z.coerce.number<number>().int().nonnegative().optional(),
  sayi: z.coerce.number<number>().int().min(1).max(AZAMI_SON_OLAY).prefault(50),
});
export const sonOlaylarCevabi = z.object({
  olaylar: z.array(z.object({
    id: z.number().int().positive(),
    tur: z.enum(SON_OLAY_TURLERI),
    zaman: zamanSemasi,
    istasyonKodu: z.string().nullable(),
    istasyonId: z.number().int().nullable(),
    emirNo: z.string().nullable(),
    kisi: z.object({ id: z.number().int(), ad: z.string().nullable() }),
  })),
});
export type SonOlaylarCevabi = z.output<typeof sonOlaylarCevabi>;

export type ArkonRolu = z.output<typeof arkonRolu>;
export type ArkonDeposu = z.output<typeof arkonDeposu>;
export type ArkonKayitTuru = z.output<typeof arkonKayitTuru>;
export type ArkonKisi = z.output<typeof arkonKisiSemasi>;
export type BelgelerCevabi = z.output<typeof belgelerCevabi>;
export type BelgeCevabi = z.output<typeof belgeCevabi>;
export type BelgeYazGovdesi = z.input<typeof belgeYazGovdesi>;
export type BelgeYazCevabi = z.output<typeof belgeYazCevabi>;
export type KayitSorgusu = z.input<typeof kayitSorgusu>;
export type IletilerCevabi = z.output<typeof iletilerCevabi>;
export type ArkonBenCevabi = z.output<typeof arkonBenCevabi>;
export type ArkonKisilerCevabi = z.output<typeof arkonKisilerCevabi>;
export type KayitlarCevabi = z.output<typeof kayitlarCevabi>;
export type EksikDosyaCevabi = z.output<typeof eksikDosyaCevabi>;
export type YansimaSonucu = z.output<typeof yansimaSonucu>;
export type YansimaSorgusu = z.input<typeof yansimaSorgusu>;
export type YansimaSatiri = z.output<typeof yansimaSatiri>;
export type YansimalarCevabi = z.output<typeof yansimalarCevabi>;
export type MakineDoluRedAyrintisi = z.output<typeof makineDoluRedAyrintisi>;
export type KuralGecisiRedAyrintisi = z.output<typeof kuralGecisiRedAyrintisi>;
export type KayitEkleCevabi = z.output<typeof kayitEkleCevabi>;
export type BitisEksigi = z.output<typeof bitisEksigi>;
export type BitisEksigiCevabi = z.output<typeof bitisEksigiCevabi>;
export type SayarakBitirGovdesi = z.input<typeof sayarakBitirGovdesi>;
export type SayarakBitirCevabi = z.output<typeof sayarakBitirCevabi>;
export type MakineDevralGovdesi = z.input<typeof makineDevralGovdesi>;
export type KuralGecisiOnayGovdesi = z.input<typeof kuralGecisiOnayGovdesi>;
export type CalismaDevralRedAyrintisi = z.output<typeof calismaDevralRedAyrintisi>;
export type CalismaDevralGovdesi = z.input<typeof calismaDevralGovdesi>;
export type YansimaYenidenCevabi = z.output<typeof yansimaYenidenCevabi>;

// Arkon Planlama'dan TMI işinin sırası (A4): ekranın gördüğü canlı sıra ve yeni sıra; sonuç plan taslağıdır.
const isEmriKimlikleri = z.array(z.number().int().positive()).min(1).max(200);
export const planSiralaGovdesi = z.object({
  kaynak: z.object({ tur: z.enum(['makine', 'kisi']), id: z.number().int().positive() }).strict(),
  onceki: isEmriKimlikleri,
  yeni: isEmriKimlikleri,
  // Ekranın yüklendiği andaki canlı plan sürümü (`planSiraSurumuCevabi`): arada canlıya alınan her değişiklik, kuyruğa giren yeni iş dahil, sıralamayı reddettirir.
  planSurumu: z.number().int().nonnegative(),
}).strict();
// Rol panosu kartları (kart #489): her sayı kendi Arkon işlemiyle verilir; işlemi ya da depoyu okuma rolü olmayana null (kart görünmez ya da "Veri yok").
export const arkonOzetiCevabi = z.object({
  hazirlikBekleyen: z.number().int().nullable(),
  kaliteBekleyen: z.number().int().nullable(),
  bakimAcik: z.number().int().nullable(),
});
export type ArkonOzetiCevabi = z.output<typeof arkonOzetiCevabi>;

// Üretim anomalisi (kart #1149): plandaki sıraya göre şu ana kadar üretilebilecek adet ("beklenen") ile üretilen adet. Bilinmeyen değer null'dır
// (sıfır uydurulmaz). İşaret alanları true: anomali, false: yok, null: hüküm verilemedi ya da kural kapalı.
export const ANOMALI_DURUMLARI = ['normal', 'isaret', 'izinli', 'bilinmiyor'] as const;
const anomaliAdedi = z.number().nonnegative().nullable();
const anomaliFarki = z.number().nullable();
export const anomaliIstasyonSatiri = z.object({
  istasyonId: z.number().int().positive(),
  kod: z.string(),
  ad: z.string(),
  // Kapasiteyi makineli istasyonda makine, insanlı istasyonda kişi belirler.
  kapasiteKaynagi: z.enum(['makine', 'insan']),
  beklenen: anomaliAdedi,
  uretilen: anomaliAdedi,
  // Üretilen / beklenen; beklenen sıfırsa ya da biri bilinmiyorsa null.
  oran: z.number().nonnegative().nullable(),
  // AR-AN-1: son girişten beri geçen net aktif dakika; giriş zamanı okunamıyorsa null.
  girisYokDk: anomaliAdedi,
  girisYok: z.boolean().nullable(),
  // AR-AN-2.
  adetEksik: z.boolean().nullable(),
  // Günün net hurdası (kart #1306); eksik adedin nedeni olarak gösterilir.
  hurda: anomaliAdedi,
  // AR-AN-10: plana girmemiş iş emirlerinin sağlamı; orana girmez. İş emri sayımı bilinmiyorsa null.
  planDisi: anomaliAdedi,
});
export const anomaliMakineSatiri = z.object({
  makineId: z.number().int().positive(),
  kod: z.string(),
  ad: z.string(),
  istasyonId: z.number().int().positive(),
  beklenen: anomaliAdedi,
  uretilen: anomaliAdedi,
  hurda: anomaliAdedi,
  // AR-AN-10, istasyon satırıyla aynı ayrım (4962): üretilen plandaki işlerin sağlamıdır, plan dışı orana ve farka girmez.
  planDisi: anomaliAdedi,
  fark: anomaliFarki,
  durum: z.enum(ANOMALI_DURUMLARI),
});
export const anomaliKisiSatiri = z.object({
  kisiId: z.number().int().positive(),
  ad: z.string(),
  beklenen: anomaliAdedi,
  uretilen: anomaliAdedi,
  hurda: anomaliAdedi,
  planDisi: anomaliAdedi,
  fark: anomaliFarki,
  durum: z.enum(ANOMALI_DURUMLARI),
  // AR-AN-6: üretilen sağlamın standart süresi / çalışılan süre; çalışma kaydı yoksa null.
  performans: z.number().nonnegative().nullable(),
  // AR-AN-12 (kart #1324): standart süre / vardiya mesaisi (izinli gün hariç); mesai bilinmiyorsa null.
  emekVerimi: z.number().nonnegative().nullable(),
});
export const anomaliCevabi = z.object({
  // Tesis günü ve hesabın yapıldığı an.
  tarih: z.string(),
  hesaplama: zamanSemasi,
  esikler: z.object({
    // AR-AN-1 eşiği, net aktif dakika; boşsa kural kapalı.
    girisYokDk: z.number().nonnegative().nullable(),
    // AR-AN-2 toleransı, yüzde; boşsa kural kapalı.
    adetToleransYuzde: z.number().nonnegative().nullable(),
  }),
  // AR-AN-3: toplam üretilen / toplam plan (yalnız ikisi de bilinen istasyonlarla).
  toplam: z.object({
    beklenen: z.number().nonnegative(), uretilen: z.number().nonnegative(), oran: z.number().nonnegative().nullable(),
    hurda: z.number().nonnegative(),
    // AR-AN-6, planda ya da atamada olan kişilerin toplamı; ölçüm yoksa null.
    performans: z.number().nonnegative().nullable(),
    planDisi: z.number().nonnegative(),
  }),
  istasyonlar: z.array(anomaliIstasyonSatiri),
  makineler: z.array(anomaliMakineSatiri),
  // Kişi kırılımı yalnız arkon.anomali-kisi işlemiyle gelir (kart #1306: yalnız yönetici); işlemi olmayana null.
  kisiler: z.array(anomaliKisiSatiri).nullable(),
  // Istasyonu çözülemeyen canlı plan yerleşimi sayısı (hesaba girmez).
  atlanan: z.number().int().nonnegative(),
});
export type AnomaliCevabi = z.output<typeof anomaliCevabi>;

// Üretim anomalisi zaman olayları (kart 764): geç giriş, girdinin geç gelmesi, sonraki işe etki ve teslim riski. Dakikalar net aktif dakikadır
// (vardiya dışı ve mola sayılmaz); teslim riskinde takvim dakikası. Plan anı olayın açıldığı andaki canlı plandan donmuştur.
export const ANOMALI_OLAY_TURLERI = ['gec-giris', 'gec-teslim', 'ardil-etkisi', 'teslim-riski', 'toplu-tutarsiz', 'bitis-kaymasi', 'sure-asimi'] as const;
export type AnomaliOlayTuru = (typeof ANOMALI_OLAY_TURLERI)[number];
const olayKimligi = z.number().int().positive();
export const anomaliOlayiSatiri = z.object({
  id: olayKimligi,
  tur: z.enum(ANOMALI_OLAY_TURLERI),
  isEmriId: olayKimligi,
  uretimEmriId: olayKimligi.nullable(),
  emirNo: z.string().nullable(),
  opNo: z.number().int().nullable(),
  istasyon: z.object({ id: olayKimligi, ad: z.string() }).nullable(),
  // Kişi kaynağının adı yalnız arkon.anomali-kisi işlemiyle gelir; öbürüne null.
  kaynak: z.object({ tur: z.enum(['makine', 'kisi']), id: olayKimligi, ad: z.string().nullable() }).nullable(),
  planAni: zamanSemasi.nullable(),
  // Sabit taban plana göre: yalnız bilgi; taban plandan önce girildiyse eksi.
  tabanAni: zamanSemasi.nullable(),
  tabanDakika: z.number().nullable(),
  gercekAni: zamanSemasi.nullable(),
  dakika: z.number().nonnegative(),
  // Sonraki işe etki ve teslim riskinde etkiyi doğuran olay.
  kokOlayId: olayKimligi.nullable(),
  acilis: zamanSemasi,
  kapanis: zamanSemasi.nullable(),
});
export type AnomaliOlayiSatiri = z.output<typeof anomaliOlayiSatiri>;
export const anomaliOlaylariCevabi = z.object({
  hesaplama: zamanSemasi,
  // Boş eşik o kuralı kapatır (770 b: hepsi boş açılır).
  esikler: z.object({
    gecGirisDk: z.number().nonnegative().nullable(),
    gecTeslimDk: z.number().nonnegative().nullable(),
    bitisKaymaDk: z.number().nonnegative().nullable(),
    sureAsimYuzde: z.number().nonnegative().nullable(),
  }),
  // Açık olaylardan: aksatılan iş (açık ardıl etkisi), toplam etki dakikası, teslimi riske giren emir.
  ozet: z.object({
    acik: z.number().int().nonnegative(),
    aksatilanIs: z.number().int().nonnegative(),
    toplamEtkiDk: z.number().nonnegative(),
    riskliEmir: z.number().int().nonnegative(),
  }),
  // Açık olaylar ve bugün açılan ya da kapanan olaylar; önce açıklar, büyük dakika önce.
  olaylar: z.array(anomaliOlayiSatiri),
});
export type AnomaliOlaylariCevabi = z.output<typeof anomaliOlaylariCevabi>;

// Eksik iş (2421 c): plandan bağımsız "yapılması gereken ama yapılmayan, girilmeyen ya da geciken" iş. Olaylar 15 dakikalık işte yazılır;
// sürerken değeri güncellenir, kendiliğinden giderilince kapanır. Değerin birimi türündedir: plan gerisi net dakika, kayıtsız gün iş günü,
// yarım iş, plansız iş ve bayat plan vardiya saati, geciken emir ve ölçülmeyen süre (2567) gün, geride kalan önceki adım (2769) adet.
export const EKSIK_IS_TURLERI = ['plan-gerisi', 'kayitsiz-gun', 'yarim-is', 'plansiz-is', 'geciken-emir', 'bayat-plan', 'geride-onceki', 'olcumsuz-is'] as const;
export type EksikIsTuru = (typeof EKSIK_IS_TURLERI)[number];
export const EKSIK_IS_KONULARI = ['is_emri', 'istasyon', 'uretim_emri', 'plan'] as const;
export type EksikIsKonusu = (typeof EKSIK_IS_KONULARI)[number];
// Süre ölçülmedi (2567): biten iş emrinin terminal ölçümü neden yazılmadı. Ayar basılmadı (hazırlık yok), sayım yok (işlem yok), sayım var
// ama sağlam ya da hurda değil (ilk parça ya da kalite onayı bekliyor; işlem yok), emrin iş emri yok, adım rotada yok.
export const OLCUM_NEDENLERI = ['ayar-yok', 'sayim-yok', 'saglam-yok', 'is-emirsiz', 'rotada-yok'] as const;
export type OlcumNedeni = (typeof OLCUM_NEDENLERI)[number];
export const eksikIsSatiri = z.object({
  id: olayKimligi,
  tur: z.enum(EKSIK_IS_TURLERI),
  konu: z.enum(EKSIK_IS_KONULARI),
  isEmriId: olayKimligi.nullable(),
  uretimEmriId: olayKimligi.nullable(),
  emirNo: z.string().nullable(),
  opNo: z.number().int().nullable(),
  istasyon: z.object({ id: olayKimligi, ad: z.string() }).nullable(),
  kaynak: z.object({ tur: z.enum(['makine', 'kisi']), id: olayKimligi, ad: z.string().nullable() }).nullable(),
  deger: z.number().nonnegative(),
  // Geride kalan adet (plan gerisi, yarım iş; geride kalan önceki adımda akışlı devir için eksik); bilinmiyorsa boş.
  kalanAdet: z.number().int().nonnegative().nullable(),
  // Geciken emirde: teslim günü henüz gelmedi ama plandaki bitiş teslimden sonra.
  planaGore: z.boolean(),
  // Olaya bakılan an: plan bitişi, son hareket, son giriş, son canlıya alma, teslim günü ya da bitiş.
  dayanakAni: zamanSemasi.nullable(),
  // Yalnız ölçülmeyen sürede dolu; öteki türlerde boş liste.
  nedenler: z.array(z.enum(OLCUM_NEDENLERI)),
  acilis: zamanSemasi,
  kapanis: zamanSemasi.nullable(),
});
export type EksikIsSatiri = z.output<typeof eksikIsSatiri>;
const eksikIsEsigi = z.number().nonnegative().nullable();
export const eksikIslerCevabi = z.object({
  hesaplama: zamanSemasi,
  // Boş eşik o kuralı kapatır.
  esikler: z.object({
    planGerisiDk: eksikIsEsigi, kayitsizGun: eksikIsEsigi, yarimIsSaat: eksikIsEsigi, plansizIsSaat: eksikIsEsigi, gecikenEmirGun: eksikIsEsigi, bayatPlanSaat: eksikIsEsigi,
    olcumsuzIsGun: eksikIsEsigi,
  }),
  ozet: z.record(z.enum(EKSIK_IS_TURLERI), z.number().int().nonnegative()),
  olaylar: z.array(eksikIsSatiri),
});
export type EksikIslerCevabi = z.output<typeof eksikIslerCevabi>;
// Terminal (2421 c, saha görünümü): kişinin kendi tezgahlarında ve kendi işlerinde açık eksik işler.
export const eksikIslerimCevabi = z.object({ hesaplama: zamanSemasi, olaylar: z.array(eksikIsSatiri) });
export type EksikIslerimCevabi = z.output<typeof eksikIslerimCevabi>;

// Operatör Özetim (kart #1295): kişinin kendi üretimi uretim-emirleri sayımından okunur. Kişi verilmezse oturumdaki kişi; başkasını yalnız
// amir, yalnız kendi iş merkezi kapsamındaki kişi için ister. Veri yoksa alan boş gelir: sıfır uydurulmaz.
export const OZET_DONEMLERI = ['gun', 'hafta', 'ay'] as const;
export const operatorOzetiSorgusu = z.object({
  donem: z.enum(OZET_DONEMLERI).prefault('gun'),
  kisiId: z.coerce.number<number>().int().positive().optional(),
});
const ozetAdedi = z.number().int().nullable();
export const operatorOzetiCevabi = z.object({
  kisi: z.object({ id: z.number().int().positive(), ad: z.string() }),
  donem: z.enum(OZET_DONEMLERI),
  // Tesis günleri, ikisi de dahil.
  baslangic: z.string(),
  bitis: z.string(),
  hesaplama: zamanSemasi,
  saglam: ozetAdedi,
  hurda: ozetAdedi,
  // sağlam / (sağlam + hurda), 0-1; sayım yoksa boş.
  kalite: z.number().min(0).max(1).nullable(),
  // Katılım aralıklarından çalışılan süre (saniye); açık iş şimdiye kadar.
  calismaSn: z.number().int().nonnegative().nullable(),
  saatlikSaglam: z.number().nonnegative().nullable(),
  // Plana göre başarı. Bugün Üretim Anomalisi'nin kişi hesabıdır; geçmiş gün, kişinin çalıştığı iş emirlerinin plan yerleşiminden
  // (yerleşimi olmayan iş emri katılım süresi / birim süreyle: `standartla`). Beklenen adedi bilinmeyen kayıtlı gün hesaba girmez (`eksikGun`).
  basari: z.object({
    uretilen: z.number().nonnegative(), beklenen: z.number().nonnegative(), oran: z.number().nonnegative(),
    eksikGun: z.number().int().nonnegative(), standartla: z.number().int().nonnegative(),
  }).nullable(),
  // Standart süreye göre verim: sağlam x birim süre / çalışılan süre. Birim süresi olmayan işteki sağlam verime girmez (`suresizSaglam`).
  verim: z.object({ oran: z.number().nonnegative(), suresizSaglam: z.number().int() }).nullable(),
  // Emek verimi (kart #1324, Anomali ile aynı hesap `emekVerimleri`): dönemde girilen sağlamın standart süresi / vardiya mesaisi (izinli gün hariç,
  // şimdiye kadar). Mesai bilinmiyorsa oran boş. Yalnız kişinin kendisi; ekip ortalaması yok.
  emekVerimi: z.object({
    oran: z.number().nonnegative().nullable(), standartSn: z.number().nonnegative(), mesaiSn: z.number().nonnegative().nullable(),
  }),
  // Dönemde sayımı ya da katılımı olan işler, en son çalışılan önce.
  isler: z.array(z.object({
    isEmriId: z.number().int().nullable(), emirNo: z.string(), parca: z.string(), opNo: z.number().int().nullable(), adimAdi: z.string().nullable(),
    durum: z.enum(['bekliyor', 'calisiyor', 'tamam', 'iptal']), saglam: ozetAdedi, hurda: ozetAdedi, saniye: z.number().int().nonnegative().nullable(),
  })),
  // Dönemin net hurdası neden başına, çoktan aza.
  hurdaNedenleri: z.array(z.object({ kod: z.string().nullable(), ad: z.string(), adet: z.number().int() })),
  // İsimsiz ekip ortalaması (aynı iş merkezi, başarısı hesaplanan en az 3 kişi), yalnız bugün; tek sayı, kişi listesi gelmez.
  ekipOrtalamasi: z.number().nonnegative().nullable(),
  // Son 7 tesis günü; kaydı olmayan günde sayılar boş.
  gunler: z.array(z.object({ tarih: z.string(), saglam: ozetAdedi, hurda: ozetAdedi, beklenen: z.number().nonnegative().nullable() })),
  rozetler: z.array(z.object({ kod: z.string(), baslik: z.string(), aciklama: z.string() })),
  // Kişinin bugün atandığı (yetkili olduğu) istasyonlar ve makineler; makine istasyon koduyla.
  yetkiler: z.object({
    istasyonlar: z.array(z.object({ id: z.number().int().positive(), kod: z.string(), ad: z.string() })),
    makineler: z.array(z.object({ id: z.number().int().positive(), kod: z.string(), ad: z.string(), istasyonKodu: z.string().nullable() })),
  }),
  // Bugünden başlayan 7 günün planlı mesaisi (Vardiya takvimi; gerçek giriş-çıkış değil). Kişi iş merkezine bağlanamıyorsa null.
  // baslangic/bitis o gün başlayan vardiyanın ilk ve son anı (mola dahil); çalışma yoksa null.
  mesailer: z.array(z.object({
    tarih: tarihSemasi, dakika: z.number().int().nonnegative(),
    kapali: z.object({ tur: z.enum(['tatil', 'kapali']), ad: z.string().nullable() }).nullable(),
    baslangic: zamanSemasi.nullable(), bitis: zamanSemasi.nullable(),
  })).nullable(),
  // İK fazla mesai kaydı (onaylı ve bekleyen). Toplamlar saati girilmemiş satır varsa null; kişinin İK kaydı yoksa tümü null.
  fazlaMesai: z.object({
    aySaat: z.number().nonnegative().nullable(),
    yilSaat: z.number().nonnegative().nullable(),
    bekleyenSaat: z.number().nonnegative().nullable(),
    yillikSinirSaat: z.number().nonnegative().nullable(),
    // Bu ayın satırları, yeniden eskiye.
    satirlar: z.array(z.object({
      tarih: tarihSemasi, tur: z.string(), saat: z.number().nonnegative().nullable(), onay: z.enum(['Onaylandı', 'Beklemede']).nullable(),
    })),
  }).nullable(),
  // İK izin kaydı: kalan yıllık izin ve bugünden sonraki 180 gündeki onaylı ya da bekleyen izinler. İK kaydı yoksa null.
  izinler: z.object({
    hakGun: z.number().nullable(), kalanGun: z.number().nullable(), kullanilanGun: z.number(), bekleyenGun: z.number(),
    sonrakiHakTarihi: tarihSemasi.nullable(), sonrakiHakGun: z.number().nullable(),
    yaklasan: z.array(z.object({
      tur: z.string(), baslangic: tarihSemasi, bitis: tarihSemasi, gun: z.number().nullable(), durum: z.enum(['Beklemede', 'Onaylandı']),
    })),
  }).nullable(),
  // Amirin özetini görebildiği kişiler (kendi iş merkezi kapsamı); amir olmayana boş.
  ekip: z.array(z.object({ id: z.number().int().positive(), ad: z.string() })),
});
export type OperatorOzetiCevabi = z.output<typeof operatorOzetiCevabi>;
export type OzetDonemi = (typeof OZET_DONEMLERI)[number];
export type AnomaliIstasyonSatiri = z.output<typeof anomaliIstasyonSatiri>;
export type AnomaliMakineSatiri = z.output<typeof anomaliMakineSatiri>;
export type AnomaliKisiSatiri = z.output<typeof anomaliKisiSatiri>;

// Üretim anomalisi gün, hafta, ay istatistiği (kart #1306): kaydedilmiş günlerden. Kaydı olmayan gün boş satırdır (durum null), sıfır sayılmaz.
export const ANOMALI_DONEM_ADLARI = ['gun', 'hafta', 'ay'] as const;
export const anomaliIstatistikSorgusu = z.object({ donem: z.enum(ANOMALI_DONEM_ADLARI), tarih: tarihSemasi });
const donemOlcusu = {
  beklenen: z.number().nonnegative(),
  uretilen: z.number().nonnegative(),
  hurda: z.number().nonnegative(),
  // Σ üretilen / Σ beklenen; plan yoksa null.
  oran: z.number().nonnegative().nullable(),
  // Σ standart süre / Σ çalışılan süre; ölçüm yoksa null.
  performans: z.number().nonnegative().nullable(),
};
const donemKirilimi = { ...donemOlcusu, isaretliGun: z.number().int().nonnegative(), gun: z.number().int().nonnegative() };
export const anomaliIstatistikCevabi = z.object({
  donem: z.enum(ANOMALI_DONEM_ADLARI),
  bas: tarihSemasi,
  bit: tarihSemasi,
  gunler: z.array(z.object({
    tarih: tarihSemasi,
    // acik: gün sürüyor (son hesap); kesin: kapandı; null: kayıt yok.
    durum: z.enum(['acik', 'kesin']).nullable(),
    beklenen: z.number().nonnegative().nullable(),
    uretilen: z.number().nonnegative().nullable(),
    hurda: z.number().nonnegative().nullable(),
    oran: z.number().nonnegative().nullable(),
    performans: z.number().nonnegative().nullable(),
    planDisi: z.number().nonnegative().nullable(),
    isaretliIstasyon: z.number().int().nonnegative().nullable(),
  })),
  // Plan dışı yalnız istasyon kırılımında ve toplamda vardır (AR-AN-10); makine ve kişinin gün kaydı yalnız plandaki üretimi tutar (4962).
  // Plan dışı, iş emri sayımı olmayan eski kayıtta bilinmez, toplama girmez.
  toplam: z.object({ ...donemOlcusu, planDisi: z.number().nonnegative(), kayitliGun: z.number().int().nonnegative() }),
  istasyonlar: z.array(z.object({ istasyonId: z.number().int().positive(), kod: z.string(), ad: z.string(), ...donemKirilimi, planDisi: z.number().nonnegative() })),
  makineler: z.array(z.object({ makineId: z.number().int().positive(), kod: z.string(), ad: z.string(), istasyonId: z.number().int().positive().nullable(), ...donemKirilimi })),
  // Yalnız arkon.anomali-kisi işlemiyle; işlemi olmayana null.
  kisiler: z.array(z.object({ kisiId: z.number().int().positive(), ad: z.string(), ...donemKirilimi, emekVerimi: z.number().nonnegative().nullable() })).nullable(),
});
export type AnomaliIstatistikSorgusu = z.input<typeof anomaliIstatistikSorgusu>;
export type AnomaliIstatistikCevabi = z.output<typeof anomaliIstatistikCevabi>;
// 393 d sonrası terminalin makine seçicisi: emrin istasyonundaki makinelerden başlatmayı reddettirecek ayrımı olanlar (makine başına ilki,
// uretim-emirleri'nin başlatma denetimiyle aynı kural). `planMakinesi` emrin başlatılacak iş emrinin makinesidir; kodlar TMI makine kodlarıdır.
// `bozuklar`: işin istasyonunun arızalı ve bakımdaki makineleri; yalnız işi o istasyonda başlatabilen kişiye dolar. `paket` terminaldeki işin
// kimliğidir: paralel ya da bölünmüş adımda işin istasyonu emrinkinden ayrı olabilir.
export const makineAyrimlariSorgusu = z.object({ emirId: z.coerce.number<number>().int().positive(), paket: z.string().trim().min(1).max(200).optional() });
export const makineAyrimlariCevabi = z.object({
  planMakinesi: z.string().nullable(),
  ayrimlar: z.array(z.object({ mc: z.string(), emirNo: z.string(), opNo: z.number().int(), baslangic: zamanSemasi })),
  bozuklar: z.array(z.object({ mc: z.string(), durum: z.enum(['ariza', 'bakim']), aciklama: z.string().nullable() })),
});
export type MakineAyrimlariCevabi = z.infer<typeof makineAyrimlariCevabi>;
// 2125-1 b: terminal çarkının "İşlerim" şeridi. Oturumdaki kişinin şu an içinde olduğu (açık katılımlı) işleri, makine başına bir satır;
// makinesiz işte `mc` null. Kodlar TMI istasyon ve makine kodlarıdır (terminalin istasyon ve makine kimlikleri); `giris` kişinin işe girişidir.
export const islerimCevabi = z.object({
  isler: z.array(z.object({
    emirId: z.number().int(), emirNo: z.string(), isEmriId: z.number().int().nullable(), opNo: z.number().int().nullable(),
    istasyon: z.string(), istasyonAd: z.string(), mc: z.string().nullable(), makineAd: z.string().nullable(), giris: zamanSemasi,
    // Satırın kendi operasyonunun işleyeceği ve sayılan adedi; makinelere bölünmüş işte operasyonun bütünüdür (terminal payı gösterir). Operasyonu bilinmeyen işte null.
    hedef: z.number().int().nullable().optional(), yapilan: z.number().int().nullable().optional(),
    // İş planda makinelere bölünmüş: hedef ve yapılan bütün payların toplamıdır, ekran bunu yazar.
    bolunmus: z.boolean().optional(),
  })),
});
export type IslerimCevabi = z.infer<typeof islerimCevabi>;
// Refakat kartları (kart #156, Soru 134): Arkon'da okutma yoktur; terminal sıradaki işlerin kartlarını tek okumada alır, iş "Aç" ile kartla
// açılır. `istasyon` terminalin istasyon kodudur (kartın o istasyonda satırı var mı); `emirler` en çok 50 üretim emri kimliği.
export const refakatKartlariSorgusu = z.object({
  istasyon: z.string().min(1).max(64),
  emirler: z.string().regex(/^[1-9]\d{0,9}(,[1-9]\d{0,9}){0,49}$/, 'Emirler virgülle ayrılmış kimlikler olmalı (en çok 50).')
    .transform((metin) => [...new Set(metin.split(',').map(Number))])
    .refine((l) => l.every((id) => id <= 2147483647), 'Emir kimliği geçersiz.'),
});
// İstisna kartının lotu yoktur (null). `sayilan` ve `sinir` (Soru 132) hesaplanamıyorsa null: sınır gösterilmez.
export const refakatKartiSemasi = z.object({
  id: z.number().int(), uretimEmriId: z.number().int(), etiket: z.string(), lotNo: z.string().nullable(),
  malzemeKod: z.string().nullable(), malzemeAd: z.string().nullable(), birim: z.string().nullable(), verilen: z.string(),
  istasyondaSatirVar: z.boolean(), sayilan: z.number().nullable(), sinir: z.number().nullable(),
  // 3337-3 a: kartın sabit adedi ve bu adımdaki dağılımı (toplam = adet); eski kartta null.
  adet: z.number().int().nullable(),
  dagilim: z.object({ adet: z.number().int(), saglam: z.number().int(), hurda: z.number().int(), kolda: z.number().int(), islemde: z.number().int() }).nullable(),
  // Numaralı üretim lotunun kartı: malzemesi yalnız kendi lotundadır, istasyondaki satır başka emrin olamaz.
  uretimLotu: z.boolean(),
});
export const refakatKartlariCevabi = z.object({ kartlar: z.array(refakatKartiSemasi) });
export type ArkonRefakatKarti = z.infer<typeof refakatKartiSemasi>;
export type RefakatKartlariCevabi = z.infer<typeof refakatKartlariCevabi>;
export const planSiraSurumuCevabi = z.object({ planSurumu: z.number().int().nonnegative() });
export const planSiralaCevabi = z.object({ taslakId: z.number().int(), taslakAcildi: z.boolean() });

// Üretim Hazırlık kuyruk sırası (kart 527, 519 1 c): bir istasyonun TMI iş emri paketleri (kimlikleriyle). `onceki` ekranın gördüğü sıradır;
// arada başka biri sıraladıysa ya da kuyruğa iş girip çıktıysa 409. Plan değişmez; plana göndermek ayrı komuttur (`/arkon/plan-sira/sirala`).
const paketKimlikleri = z.array(z.string().min(1).max(80)).min(1).max(200);
export const kuyrukSiralaGovdesi = z.object({
  istasyon: z.string().min(1).max(40),
  onceki: paketKimlikleri,
  yeni: paketKimlikleri,
  kaynak,
}).strict();
export const kuyrukSiralaCevabi = z.object({ surum: z.number().int() });
export const kuyrukPlanaDonGovdesi = z.object({ istasyon: z.string().min(1).max(40), kaynak }).strict();
export const kuyrukPlanaDonCevabi = z.object({ silinen: z.number().int().nonnegative() });
export type KuyrukSiralaGovdesi = z.output<typeof kuyrukSiralaGovdesi>;
export type KuyrukSiralaCevabi = z.output<typeof kuyrukSiralaCevabi>;
export type KuyrukPlanaDonCevabi = z.output<typeof kuyrukPlanaDonCevabi>;

// Saha ataması (kart 3784, karar B): Hazırlık işi planı ezerek aynı istasyonda başka makineye ya da kişiye verir; neden zorunlu, "Diğer"de
// açıklama zorunlu. Plan değişmez. Cevap, çalışan işin duraklatılıp duraklatılmadığını söyler.
export const SAHA_ATAMASI_NEDENLERI = ['ariza', 'operator-yok', 'aparat', 'oncelik', 'diger'] as const;
export const SAHA_ATAMASI_NEDEN_ADLARI: Record<(typeof SAHA_ATAMASI_NEDENLERI)[number], string> = {
  ariza: 'Makine arızalı', 'operator-yok': 'Operatör yok', aparat: 'Aparat ya da malzeme orada', oncelik: 'Öncelik', diger: 'Diğer',
};
export const sahaAtamasiGovdesi = z.object({
  isEmriId: z.number().int().positive(),
  tur: z.enum(['makine', 'kisi']),
  // Makinede makine kodu (Arkon tesisindeki kimlik), kişide kişi kimliği.
  hedef: z.string().trim().min(1).max(40),
  neden: z.enum(SAHA_ATAMASI_NEDENLERI),
  aciklama: z.string().trim().min(1).max(200).optional(),
  // Başka istasyondaki makineye verme ekranda onaylanır; onaysız istek reddedilir.
  onay: z.literal(true).optional(),
  // Bölünmüş işte verilen parça (plandaki numarası); bölünmemiş işte yok.
  parcaNo: z.number().int().positive().optional(),
  kaynak,
}).strict();
export const sahaAtamasiPlanaDonGovdesi = z.object({ isEmriId: z.number().int().positive(), parcaNo: z.number().int().positive().optional(), kaynak }).strict();
export const sahaAtamasiCevabi = z.object({ duraklatildi: z.boolean() });
export type SahaAtamasiGovdesi = z.output<typeof sahaAtamasiGovdesi>;
export type SahaAtamasiCevabi = z.output<typeof sahaAtamasiCevabi>;

// Çizim Merkezi'nden dosya alma (kart #800): Arkon yalnız yayındaki belgeyi, yalnız okuyabildiği türde (PDF, 3B model) alır.
// Alınan dosya Arkon'un kendi dosya deposuna kopyalanır (özetle tekil); paketin dosya kaydını ekran kurar.
export const MERKEZ_DOSYA_TIPLERI = ['pdf', 'model'] as const;
// malzeme: paketin malzeme kartı; verilirse her satır o malzemeye bağlı mı diye işaretlenir (başka parçanın resmi uyarısı).
export const merkezBelgeSorgusu = z.object({ ara: z.string().trim().max(80).optional(), malzeme: z.coerce.number<number>().int().positive().optional() });
export const merkezBelgeSatiri = z.object({
  id: z.number().int().positive(),
  ad: z.string(),
  tur: z.string(),
  harf: z.string(),
  // 2138-2: gösterilen revizyon kodu (resmin kodu, yoksa bağlı malzeme kartının revizyonu); harf merkezin iç sırasıdır, gösterilmez.
  revKodu: z.string().nullable().optional(),
  tip: z.enum(MERKEZ_DOSYA_TIPLERI),
  dosyaAdi: z.string(),
  ozet,
  malzemeninMi: z.boolean().optional(),
});
export const merkezBelgelerCevabi = z.object({ belgeler: z.array(merkezBelgeSatiri) });
export const merkezBelgeParametresi = z.object({ belgeId: z.coerce.number<number>().int().positive() });
// `kayit` paketin `files` listesine girer (bayt hariç: ekran içeriği özetle depodan okur).
export const merkezEkleCevabi = z.object({
  ozet,
  boyut: z.number().int().positive(),
  kayit: z.object({ kind: z.enum(MERKEZ_DOSYA_TIPLERI), name: z.string(), merkez: z.number().int().positive(), merkezOzet: ozet }),
});
// Okuma ucu (GET): `dosyalar=<belgeId>:<ozet>,<belgeId>:<ozet>` en çok 50 çift.
export const merkezKontrolSorgusu = z.object({
  dosyalar: z.string().regex(/^[1-9]\d{0,9}:[0-9a-f]{64}(,[1-9]\d{0,9}:[0-9a-f]{64}){0,49}$/, 'Dosyalar belgeNo:özet çiftleri olmalı (en çok 50).')
    .transform((metin) => metin.split(',').map((cift) => {
      const [belgeId, ozet] = cift.split(':');
      return { belgeId: Number(belgeId), ozet: String(ozet) };
    })),
});
export const MERKEZ_DURUMLARI = ['guncel', 'yeni-revizyon', 'yayindan-kalkti'] as const;
export const merkezKontrolCevabi = z.object({
  durumlar: z.array(z.object({
    belgeId: z.number().int().positive(),
    durum: z.enum(MERKEZ_DURUMLARI),
    // Merkezdeki yayındaki dosyanın özeti; belge yayında değilse null.
    ozet: ozet.nullable(),
  })),
});
export type MerkezBelgeSatiri = z.output<typeof merkezBelgeSatiri>;
export type MerkezBelgelerCevabi = z.output<typeof merkezBelgelerCevabi>;
export type MerkezEkleCevabi = z.output<typeof merkezEkleCevabi>;
export type MerkezKontrolCevabi = z.output<typeof merkezKontrolCevabi>;
export type MerkezDurumu = (typeof MERKEZ_DURUMLARI)[number];

// 2227-1 b: Üretim Hazırlık'ın iş emrine özel hazırlık maddesi. Hazırlık matrisinde "Ek madde" olarak yalnız uyarır.
export const AZAMI_HAZIRLIK_MADDESI = 30;
export const HAZIRLIK_MADDESI_OLAYLARI = ['tamamla', 'geri-al', 'kaldir'] as const;
const isEmriKimligi = z.coerce.number<number>({ message: 'İş emri sayı olmalı.' }).int().positive().max(2147483647);
export const hazirlikMaddeleriSorgusu = z.object({ isEmriId: isEmriKimligi });
// 3392 a madde 11: ortak cihazın istasyon ve makine bağı; cihaz tarayıcının ürettiği rastgele UUID'dir. Makine boş: sabit değil.
export const cihazBagiGovdesi = z.object({
  cihaz: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, 'Cihaz kimliği geçersiz.'),
  istasyon: z.string().trim().min(1).max(60),
  makine: z.string().trim().min(1).max(60).nullable(),
});
export type CihazBagiGovdesi = z.infer<typeof cihazBagiGovdesi>;
export const hazirlikMaddesiEkleGovdesi = z.object({
  isEmriId: isEmriKimligi,
  ad: z.string().trim().min(1, 'Madde adı boş olamaz.').max(120, 'Madde adı en çok 120 karakter olur.'),
});
export const hazirlikMaddesiParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export const hazirlikMaddesiIsaretleGovdesi = z.object({ olay: z.enum(HAZIRLIK_MADDESI_OLAYLARI) });
export const hazirlikMaddeleriCevabi = z.object({
  isEmriId: z.number().int().positive(),
  // İş emri bitmişse madde eklenmez, işaretlenmez.
  kapali: z.boolean(),
  maddeler: z.array(z.object({
    id: z.number().int().positive(),
    ad: z.string(),
    ekleyenAdi: z.string().nullable(),
    eklenme: zamanSemasi,
    tamam: z.boolean(),
    tamamlayanAdi: z.string().nullable(),
    tamamlanma: zamanSemasi.nullable(),
  })),
});
export type HazirlikMaddeleriCevabi = z.output<typeof hazirlikMaddeleriCevabi>;
export type HazirlikMaddesiOlayi = (typeof HAZIRLIK_MADDESI_OLAYLARI)[number];

// 4272 (karar 07.12 madde 1, 2): "Sıradaki işe hazırlan" penceresindeki operatör hazırlığı. Liste istasyon türüne göredir (türde açık madde
// yoksa genel liste, tür null); işaret iş emri düzeyinde son olaydır. Planlama hazırlığına bağlanmaz, başlatmayı durdurmaz.
export const AZAMI_OPERATOR_HAZIRLIK_ISI = 50;
export const operatorHazirlikMaddesi = z.object({
  id: z.number().int().positive(),
  ad: z.string(),
  aciklama: z.string().nullable(),
  simge: z.string(),
  sira: z.number().int(),
  acik: z.boolean(),
  tur: z.enum(OPERATOR_HAZIRLIK_TURLERI).nullable(),
  surum: z.number().int().positive(),
});
export type OperatorHazirlikMaddesi = z.output<typeof operatorHazirlikMaddesi>;
const operatorHazirlikIsareti = z.object({
  maddeId: z.number().int().positive(),
  isaretli: z.boolean(),
  // Son olayın kimliği: işaret yazarken beklenen olarak geri gelir (iki cihaz).
  sonOlay: z.number().int().positive(),
  kisi: z.string().nullable(),
  zaman: zamanSemasi,
});
export type OperatorHazirlikIsareti = z.output<typeof operatorHazirlikIsareti>;
export const operatorHazirligiSorgusu = z.object({
  isEmriIdleri: z.string().regex(/^(\d{1,10}(,\d{1,10}){0,49})?$/, 'İş emri listesi geçersiz.')
    .transform((x) => (x === '' ? [] : [...new Set(x.split(',').map(Number))])).pipe(z.array(z.number().int().positive().max(2147483647)).max(AZAMI_OPERATOR_HAZIRLIK_ISI)),
});
// Açık maddelerin hepsi (türlü ve genel) bir kez gelir; iş başına yalnız işaretler. Hangi listenin gösterileceğini paketin türü seçer.
export const operatorHazirligiCevabi = z.object({
  maddeler: z.array(operatorHazirlikMaddesi),
  isler: z.array(z.object({ isEmriId: z.number().int().positive(), isaretler: z.array(operatorHazirlikIsareti) })),
});
export type OperatorHazirligiCevabi = z.output<typeof operatorHazirligiCevabi>;
export const operatorHazirlikParametresi = z.object({ isEmriId: isEmriKimligi });
export const operatorHazirlikIsaretleGovdesi = z.object({
  maddeId: z.number().int().positive().max(2147483647),
  isaretli: z.boolean(),
  // Ekranın gördüğü son olay (yoksa null). Hâl zaten istenen ise yazılmaz (yeniden gönderim); başka cihaz değiştirdiyse 409.
  beklenen: z.number().int().positive().max(2147483647).nullable(),
});
export type OperatorHazirlikIsaretleGovdesi = z.infer<typeof operatorHazirlikIsaretleGovdesi>;
export const operatorHazirlikIsaretleCevabi = z.object({ isEmriId: z.number().int().positive(), isaretler: z.array(operatorHazirlikIsareti) });
export type OperatorHazirlikIsaretleCevabi = z.output<typeof operatorHazirlikIsaretleCevabi>;
