import { z } from 'zod';
import { DONUS_KONTROLLERI, FASON_KONTROLLERI, FASON_TURLERI, KONTROL_BEKLEME_EN_COK_GUN } from '../fason-kontrol.ts';
import { muayeneTanimiSemasi } from './muayene-tanimi.ts';
import { ILK_PARCA_SECIMLERI } from './rota.ts';
import { GORUNEN_TALEP_DURUMLARI } from './satin-alma.ts';
import { bekleyenHataliSemasi } from './uretim-emirleri.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// Reçete ve Rota Motoru prototipi TMI içinde değiştirilmeden çalışır. Prototip durumunu tarayıcının yerel deposunda tutar (ana
// durum, plan stüdyosu senaryoları, operatör ve menü tercihleri); çerçevedeki köprü bu depoyu TMI'ye bağlar: anahtar başına bir
// kayıt, atölyede ortak, sürüm denetimli.
// Gövde prototipin biçimidir ve TMI'de yorumlanmaz: olduğu gibi saklanır (jsonb), olduğu gibi döner.

// Kalıcı tutulan anahtarlar bu önekle başlar: ana durum `recete-rota-motoru-v1`, ötekiler `recete-rota-motoru-v1:<alt>`
// (`:studio`, `:studio:<senaryo>`, `:op`, `:side`).
export const ANAHTAR_ONEKI = 'recete-rota-motoru-v1';
export const ANAHTAR_BICIMI = /^recete-rota-motoru-v1(?::[A-Za-z0-9_.:-]{1,80})?$/;
// Planlama çalışması ve sayfa tercihleri (`:planlama`, `:planlama-ui4` ...) plan modülünün tablosundadır (658 b, 662 a); Reçete ve Rota
// kayıt uçları bu önekli her anahtarı reddeder. İkisi de göçlerdeki denetimlerle aynı biçimdir.
export const PLANLAMA_ANAHTARI_BICIMI = /^recete-rota-motoru-v1:planlama(?:[-:][A-Za-z0-9_.:-]{1,80})?$/;
export const planlamaAnahtariMi = (anahtar: string): boolean => /^recete-rota-motoru-v1:planlama(?:[-:]|$)/.test(anahtar);
// json: değer JSON metniydi, ayrıştırılmış saklanır; metin: JSON olmayan düz metin, dize olarak saklanır.
export const DEGER_BICIMLERI = ['json', 'metin'] as const;

const anahtar = z.string().regex(ANAHTAR_BICIMI, 'Geçersiz anahtar.');

export const kayitSemasi = z.object({
  anahtar: z.string(),
  bicim: z.enum(DEGER_BICIMLERI),
  deger: z.unknown(),
  surum: z.number().int(),
});

export const kayitlarCevabi = z.object({ kayitlar: z.array(kayitSemasi) });

export const kisiSemasi = z.object({ id: z.number().int(), ad: z.string() });
export const benCevabi = z.object({ kisi: kisiSemasi, yazabilir: z.boolean() });

export const yazGovdesi = z.object({
  anahtar,
  bicim: z.enum(DEGER_BICIMLERI),
  deger: z.unknown().refine((d) => d !== undefined, 'Değer zorunlu.'),
  // Kayıt bu sürümde değilse yazma olmaz (null: kayıt hiç yoksa). Ortak kayıtta başkasının yazdığının üstüne yazılmaz.
  beklenenSurum: z.number().int().nullable(),
});
export const yazCevabi = z.object({ kayit: kayitSemasi });

export const silGovdesi = z.object({ anahtar, beklenenSurum: z.number().int() });
export const silCevabi = z.object({ silindi: z.boolean() });

// Bağlı durum (Aşama 2, kart #1104): prototipin `st` biçimindeki bağlı dilimler, sahibi modüllerin okuma işlevlerinden çevrilir.
// Kimlikler prototipin dize kimlikleridir (kaydın sayı kimliğinin metni; `kayitNo` sayıdır). Karşılığı olmayan alan null'dır,
// sıfır uydurulmaz. Koleksiyon boşsa boş dizidir (sahibinde kayıt yok); bir dilimin kaynağı hiç yoksa null'dır.
const kimlikMetni = z.string();
const sayiAlani = z.number().nullable();

export const DURUM_MALZEME_TURLERI = ['ham', 'yari', 'mamul', 'sarf', 'demirbas', 'hizmet'] as const;

export const durumMalzemeSemasi = z.object({
  id: kimlikMetni,
  kayitNo: z.number().int(),
  code: z.string(),
  name: z.string(),
  type: z.enum(DURUM_MALZEME_TURLERI),
  unit: z.string().nullable(),
  // Birim maliyetin sahibi yok.
  cost: z.null(),
  // Serbest (statüsüz) stok: statülü miktar üretimdeki yarı parçadır, statülü kartlarda görünür. Stoku ve kritik seviyesi olmayan kartta null.
  stock: sayiAlani,
  // 4889: açık işlerin adıyla fasonda duran miktar; serbestte sayılmaz, plan arz olarak okur. Yoksa ya da stok okuma yetkisi yoksa alan gelmez.
  disarida: z.number().optional(),
  min: sayiAlani,
  aktif: z.boolean(),
  kategori: z.string().nullable(),
  kategoriAdi: z.string().nullable(),
  // Yarı mamul kartının parça tipi; aynı üründen çıkan yarı mamulleri seçicide ayırır (5784). Başka türde ve boşsa alan gelmez.
  parcaTipi: z.string().optional(),
  // Reçetede girdi olarak seçilebilir mi (ticari mal ve hizmet olamaz; kural rota modülünde).
  girdiOlabilir: z.boolean(),
});

export const durumOperasyonSemasi = z.object({
  id: kimlikMetni,
  code: z.string(),
  abbr: z.string().nullable(),
  name: z.string(),
  group: z.string(),
  groupName: z.string(),
  stationId: kimlikMetni.nullable(),
  setup: sayiAlani,
  cycle: sayiAlani,
  aktif: z.boolean(),
  // 5526: işaretli tipin adımında nerede ve kimin muayene edeceği seçilir; istenen belgeler tipten dolu gelir.
  kaynaktaMuayene: z.boolean().optional(),
  belgeler: z.array(z.string()).optional(),
});

export const durumIsMerkeziSemasi = z.object({
  id: kimlikMetni,
  code: z.string(),
  name: z.string(),
  // Haftalık vardiya düzeninin (iş merkezi, gün, vardiya) vardiya modülünde okuma işlevi yok.
  week: z.null(),
  aktif: z.boolean(),
});

export const durumIstasyonSemasi = z.object({
  id: kimlikMetni,
  code: z.string(),
  name: z.string(),
  wcId: kimlikMetni,
  eff: sayiAlani,
  opPer: sayiAlani,
  // Aktif makine sayısı.
  count: z.number().int(),
  cost: z.null(),
  aktif: z.boolean(),
});

export const durumMakineSemasi = z.object({
  id: kimlikMetni,
  code: z.string(),
  name: z.string(),
  stationId: kimlikMetni.nullable(),
  status: z.enum(['aktif', 'bakim', 'ariza']),
  aktif: z.boolean(),
});

export const durumKisiSemasi = z.object({
  id: kimlikMetni,
  name: z.string(),
  code: z.string().nullable(),
  role: z.null(),
  // Atama istasyonu, yoksa yetkin olduğu ilk aktif istasyon (stationAtama false); iş merkezi bu istasyonunkidir.
  stationId: kimlikMetni.nullable(),
  stationAtama: z.boolean(),
  wcId: kimlikMetni.nullable(),
  // Kişinin vardiyasının vardiya modülünde okuma işlevi yok.
  shiftId: z.null(),
  skills: z.array(kimlikMetni),
  cost: z.null(),
  active: z.boolean(),
  // 563 c: kişinin baktığı makineler (yalnız bugün geçerli istasyon yetkinliğiyle); alan yok ya da boş = kayıt yok. 563 2 a: aynı anda en çok
  // tezgâh, null sınırsız.
  machines: z.array(kimlikMetni).optional(),
  maxMachines: z.number().int().positive().nullable().optional(),
});

export const durumVardiyaSemasi = z.object({
  id: kimlikMetni,
  name: z.string(),
  start: z.string(),
  end: z.string(),
  breaks: z.array(z.object({ start: z.string(), end: z.string() })),
  netDakika: z.number().int(),
});

// Stok hareketi (kart #1186): prototipin `moves` biçimi; miktar işaretlidir (giriş +, çıkış -), `t` ms. Statü atlatması iki satırdır.
// Geri alınmış hareket ve geri alma satırı listede yoktur; konum taşıması stok miktarını değiştirmediği için yoktur.
export const durumHareketSemasi = z.object({
  id: z.string(),
  t: z.number(),
  itemId: z.string(),
  qty: z.number(),
  note: z.string(),
  batch: z.null(),
  status: z.string(),
});

// Rota (kart #1184): sahibi rota modülüdür. Revizyon kimliği sunucu kimliğinin dizesidir; adım kimliği `o<OP no>` (kaydetten sonra da değişmez), `seq` sıradır.
// Prototipte karşılığı olmayan alanlar (kişi ve fason kaynağı, makine ve kişi adayları, termin günü) adımda aynen taşınır ki kaydet onları silmesin.
// `routes.base`, adım girdilerinin statüsü ve adım çıktısı sunucuda yoktur: null/yok gelir, prototip kayıttakini korur.
export const DURUM_ROTA_DURUMLARI = ['taslak', 'onay', 'onayli', 'yururlukte'] as const;
const sureAlani = z.object({ setup: sayiAlani, proc: sayiAlani, chg: sayiAlani, cycle: sayiAlani });
export const durumRotaAdimiSemasi = z.object({
  id: kimlikMetni,
  // Adımın sırası (10, 20, ...); OP numarası `opNo`dur ve sıra değişse de adımla kalır.
  seq: z.number().int(),
  opNo: z.number().int(),
  // İki revizyonun aynı adımını eşler; OP numarası her revizyonda sıradan dizilir.
  operasyonId: z.number().int().optional(),
  opId: kimlikMetni,
  name: z.string(),
  stationId: kimlikMetni.nullable(),
  machineId: kimlikMetni.nullable(),
  kisiId: kimlikMetni.nullable(),
  fasonId: kimlikMetni.nullable(),
  // 2681 (2682 a): adım fasondadır; fasonId null iken firma seçilmemiştir. Eski kayıtta alan yoktur (false sayılır).
  fason: z.boolean().optional(),
  terminGun: z.number().int().nullable(),
  setup: sayiAlani,
  proc: sayiAlani,
  chg: sayiAlani,
  cycle: sayiAlani,
  dep: z.enum(['bagimli', 'ortulu', 'bagimsiz']),
  depQty: sayiAlani,
  rejectPct: z.number(),
  split: z.enum(['tek', 'bol']),
  minLot: sayiAlani,
  resetup: z.boolean(),
  // Hazırlık bölümü (1310 a): setup = hazirlik + ayarDk. ayarli false ise plan hazırlığı sayar, ayarcı aramaz; alan yoksa ayarlı sayılır.
  hazirlik: sayiAlani.optional(),
  ayarli: z.boolean().optional(),
  ayarDk: sayiAlani.optional(),
  // Adımın ilk parça onayı (744 a); sunucu her adımda verir, yerel taslak adım yoksa "her kurulumda" sayar.
  ilkParca: z.enum(ILK_PARCA_SECIMLERI).optional(),
  // 3708: fason adımın kontrolü (GKK, kaynağında muayene, kontrolsüz) ve muayene süresi (saat); yerel taslak adım taşımazsa kayıtlı değer korunur.
  kontrolTuru: z.enum(FASON_KONTROLLERI).optional(),
  muayeneSuresiSaat: sayiAlani.optional(),
  // 4298: GKK ya da kaynağında muayene tipindeki adım dış kontroldür (kaynaksız, süresiz, terminGun bekleme günü). Yerel taslak taşımazsa
  // sunucu kayıtlı seçimi korur.
  kontrolDisi: z.boolean().optional(),
  // 4360: fason türü (dış üretim ya da dış muayene); yalnız fasonda anlamlı. Taşımayan taslakta sunucu kayıtlı seçimi korur.
  fasonTuru: z.enum(FASON_TURLERI).nullable().optional(),
  // 4477: fasonda dönüşte kontrol (boş = GKK) ve kontrol beklemesi (gün). Yalnız fasonda saklanır; gelmeyen alan kayıtlı değeri korur.
  donusKontrolu: z.enum(DONUS_KONTROLLERI).nullable().optional(),
  kontrolBeklemeGun: z.number().int().min(1, 'Kontrol beklemesi en az 1 gün.').max(KONTROL_BEKLEME_EN_COK_GUN, 'Kontrol beklemesi en çok 60 gün.').nullable().optional(),
  // 5526: kaynağında muayene tanımı; gelmeyen alan kayıtlı tanımı korur.
  muayene: muayeneTanimiSemasi.nullable().optional(),
  // 4366: adım bittikten sonra ardılın beklediği, adetten bağımsız süre (dk; kuruma, yaşlandırma). Tezgâhı tutmaz, takvim saatiyle akar.
  beklemeDk: sayiAlani.optional(),
  // Çok dallı rota (1248 a): dal (boş: ana hat) ve birleştirme adımında birleşen dallar. Yerel taslak adım taşımazsa ana hat sayılır.
  dal: z.string().nullable().optional(),
  birlesen: z.array(z.string()).optional(),
  // Dal çarpanı (1257 a): bir mamul için bu dal adımında kaç adet; boş 1. Yalnız dal adımında dolu olur.
  adetCarpani: z.number().int().nullable().optional(),
  // Tezgâhın bir çevrimde işlediği parça (3814 a); proc parça başıdır. Yerel taslak adım taşımazsa sunucu kayıtlı değeri korur.
  cevrimdeParca: z.number().int().optional(),
  // Kayıtlı rotanın türetilmiş öncülleri, sıra (seq) ile: null tek hatlı rota (dep kuralı), boş dizi hiçbir adımı beklemez.
  // Ekran kaydetmeden önce aynı kuralı paylasilan/sozlesme/rota-dal-kurali.ts ile kendisi hesaplar.
  onculler: z.array(z.object({ seq: z.number().int(), tur: z.enum(['bekleyen', 'akisli']) })).nullable().optional(),
  // Ara adımın çıktı kartı (3320 a): null statülü ara hâl; alan yoksa revizyon çıktı saklanmadan önce yazılmıştır, eski adım bağı okunur.
  ciktiId: kimlikMetni.nullable().optional(),
  // 4248 R: varsayılan giriş ve çıkış yeri (stok konumu); null istasyonun yeri. Yerel taslak taşımazsa sunucu kayıtlı değeri korur.
  girisYeriId: kimlikMetni.nullable().optional(),
  cikisYeriId: kimlikMetni.nullable().optional(),
  alts: z.array(kimlikMetni),
  altTimes: z.record(z.string(), z.object({ setup: sayiAlani, cycle: sayiAlani })),
  digerAdaylar: z.array(sureAlani.extend({ tur: z.enum(['makine', 'kisi']), id: kimlikMetni })),
  ins: z.array(z.object({ itemId: kimlikMetni, qty: z.number(), scrap: z.number() })),
  outs: z.array(z.object({ itemId: kimlikMetni, qty: z.number(), kind: z.literal('yan') })),
});
export const durumRotaSemasi = z.object({ base: z.null(), steps: z.array(durumRotaAdimiSemasi) });
export const durumRotaRevizyonSemasi = z.object({
  id: kimlikMetni,
  itemId: kimlikMetni,
  no: z.string(),
  status: z.enum(DURUM_ROTA_DURUMLARI),
  surum: z.number().int(),
  note: z.string(),
  created: z.number(),
  approvedAt: z.number().nullable(),
  // ROT-3: onaylayanın geri gönderme nedeni; revizyon yeniden onaya gidince boşalır. Önizleme ve örnek veride alan yoktur; yokluğu boşla aynıdır.
  geriGondermeNedeni: z.string().nullable().optional(),
  // 3247 a: revizyonun rotası; Standart dışı rotanın revizyonu `routes`a girmez, yalnız kendi sekmesinde görünür. Alan yoksa Standart.
  rotaId: kimlikMetni.optional(),
  rotaStandart: z.boolean().optional(),
  data: durumRotaSemasi,
});

// Adımın emirdeki yeri: kökte opYer, düğüm adımında yer (alanların anlamı opYer'in açıklamasındadır).
export const durumFasonSiparisSemasi = z.object({ tarih: tarihSemasi, siparisNo: z.string().nullable(), firmaId: z.number().int().positive().optional() });
export const durumEmirYeriSemasi = z.object({
  fasonId: kimlikMetni.nullable(), terminGun: z.number().int().nullable(), stationId: kimlikMetni.nullable(), setup: z.number().nullable(), cycle: z.number().nullable(),
  tahminGun: z.number().positive().optional(), fasonSiparis: durumFasonSiparisSemasi.optional(),
  // 4362: dış kontrol adımı (plan motoru fason gibi gün beklemesi kurar; terminGun bekleme günü) ve beklemesinin başlangıcından geçen gün.
  kontrolDisi: z.literal(true).optional(), gecenGun: z.number().nonnegative().optional(),
  // 5186: gönderilmiş, dönmemiş fason adımın gidişi; plan motoru süreyi bundan sayar, yeni çıkış beklemez. Gönderilmemişse alan yok.
  gidis: zamanSemasi.optional(),
  // 4366 a: emirdeki adımdan sonraki bekleme (dk; null = yok). Rotadakinden ayrıysa plan emrinkini kullanır; alan yoksa rotanınki.
  bekleme: z.number().positive().nullable().optional(),
});
// Emirler (kart #1191): sahibi uretim-emirleri. `st.orders` satırları; kimlikler dize. Emir kimliği `uretim_emri.id`nin metnidir.
export const DURUM_EMIR_DURUMLARI = ['taslak', 'serbest', 'uretimde', 'tamam', 'iptal'] as const;
export const durumEmirSemasi = z.object({
  id: kimlikMetni,
  kayitNo: z.number().int(),
  no: z.string(),
  itemId: kimlikMetni,
  qty: z.number(),
  start: z.string().nullable(),
  due: z.string().nullable(),
  priority: z.number().int().min(1).max(4),
  note: z.string().nullable(),
  // Emrin açıldığı rota revizyonunun kimliği (sunucu kimliğinin metni); revizyonu olmayan emirde null.
  rev: kimlikMetni.nullable(),
  // 3755: emre sabitlenen parça (çizim) revizyonunun kodu, gösterim kuralıyla ("R00" -> "00"); ekranda "Rev" budur, rota ayrı "Rota B".
  // parcaRevId: sabitlenen çizim revizyonu; null ise seçilmemiş ("Rev —"). İsteğe bağlı: sunucu her zaman yazar.
  parcaRev: z.string().nullable().optional(),
  parcaRevId: kimlikMetni.nullable().optional(),
  status: z.enum(DURUM_EMIR_DURUMLARI),
  // Onaylı kapanışın sonucu (1082 a): yalnız kalite ve müdür onayından sonra dolu; bitmiş ama onaylanmamış emirde null ("Üretimi bitti").
  kapanisSonucu: z.enum(['tamamlandi', 'saglamsiz']).nullable().optional(),
  // 5439: bitmiş emrin sonucu belli olmamış hatalı parçaları; yoksa alan gelmez. Emir hepsi sonuçlanana kadar tamamlanmış sayılmaz.
  bekleyenHatali: bekleyenHataliSemasi.optional(),
  // 3050 a: emir bekletilmişse nedeninin adı ("Malzeme bekleniyor"); bekletme durum değil işarettir. Bekleyen olmayan emirde alan yok.
  bekletme: z.string().optional(),
  // 4282: partilere dağıtılmış ana emir (üst kayıt): üretmez; ekran adet yerine partilerini gösterir, durumu partilerinden gelir.
  ustKayit: z.literal(true).optional(),
  // Milisaniye (epoch). doneAt: bitiş zamanı, bitmemişte null.
  created: z.number(),
  doneAt: z.number().nullable(),
  // Emir türü sahibinin türüdür (seri, fai, numune, prototip, stok, rework, bakim_deneme, fason).
  tur: z.string(),
  parentId: kimlikMetni.nullable(),
  // Alt emrin ana emirdeki ayrılma adımı (1 tabanlı, ana emrin iş emri sırası) ve katılma adımı (aynı sırada); kol olmayan alt emirde null.
  kol: z.object({ n: z.number().int(), m: z.number().int() }).nullable(),
  // Birleşip kapanan alt partinin katıldığı emir.
  birlestigiId: kimlikMetni.nullable(),
  surum: z.number().int(),
  // Rotasız emir (rev null, kullanıcı kararı 14.10.2026): adımları emrin kendi iş emirleridir; ekran bunları rota yerine kullanır ve düzenler.
  rotasiz: z.boolean().optional(),
  adimlar: z.array(z.object({
    seq: z.number().int(), opNo: z.number().int(), ad: z.string(), opId: kimlikMetni.nullable(), stationId: kimlikMetni.nullable(),
    setup: z.number().nullable(), cycle: z.number().nullable(), durum: z.enum(['bekliyor', 'calisiyor', 'tamam', 'iptal']),
  })).optional(),
  // 2530 a: rotalı emre (bölünmüş ya da bölünmemiş) konan rework, tamir ya da ek adım; rotada olmadığı için opStatus anahtarı yoktur, durumu ve
  // sağlamı (bitmişse kayıtlı, sürüyorsa canlı sayaç; yoksa null) burada. Sıra op numarasını izler. Ek adımı olmayan emirde alan yok.
  ekAdimlar: z.array(z.object({
    opNo: z.number().int(), tur: z.enum(['rework', 'tamir', 'ek']), ad: z.string(), opId: kimlikMetni.nullable(),
    durum: z.enum(['bekliyor', 'calisiyor', 'tamam', 'iptal']), saglam: z.number().nullable(),
  })).optional(),
  // 1476-D: çok katmanlı emrin alt düğümleri (kök hariç); tek katmanlı emirde alan yok. dugum patlatma yolu ("0.1"), itemId düğüm ürünü,
  // carpan kök başına, birim üst düğüm başına adet (okunamazsa null), ust üst düğümün yolu ("0" kök), ustOpNo çıktıyı tüketen üst adımın
  // rotadaki op numarası (bulunamazsa null). Adımın opNo'su emirdeki, kaynakOpNo düğüm ürününün rotasındaki numaradır.
  // fasonId ve terminGun (1559 a): bitmemiş düğüm adımı emirde fasondaysa kökteki opYer gibi firması ve termin günü; değilse alan yok.
  // yer (1559 a, 4981): bitmemiş düğüm adımının emirdeki yeri, kökteki opYer satırıyla aynı biçimde; eski sunucu göndermez.
  // bitenYer (4984): açık emrin biten düğüm adımının yeri (kökteki opBitenYer gibi).
  // beklemeKalanSaat (4375 a): biten düğüm adımının adımdan sonraki beklemesinden kalan saat (kökteki opBekleme gibi); kalmadıysa alan yok.
  dugumler: z.array(z.object({
    dugum: z.string(), itemId: kimlikMetni, carpan: z.number().positive().nullable(), birim: z.number().positive().nullable(), ust: z.string(),
    ustOpNo: z.number().int().nullable(),
    adimlar: z.array(z.object({
      opNo: z.number().int(), kaynakOpNo: z.number().int(), durum: z.enum(['bekliyor', 'calisiyor', 'tamam', 'iptal']),
      fasonId: kimlikMetni.optional(), terminGun: z.number().int().nullable().optional(),
      fasonSiparis: durumFasonSiparisSemasi.optional(), yer: durumEmirYeriSemasi.optional(), bitenYer: durumEmirYeriSemasi.optional(),
      beklemeKalanSaat: z.number().positive().optional(),
    })),
  })).optional(),
  // 4498 D2: 4309 alt emri (ayrı açılan parça emri) çıktısını tüketen adım: ust tüketen emir, ustDugum o emirdeki düğüm ("0" kök),
  // ustOpNo tüketen ürünün rotasındaki op numarası, birim tüketenin bir adedi başına bu emrin adedi. Bağ okunamazsa alan yok.
  besleme: z.object({ ust: kimlikMetni, ustDugum: z.string(), ustOpNo: z.number().int(), birim: z.number().positive() }).optional(),
});
// opStatus ve opProg anahtarı `<emir>|root|<yer>`: adımın rotadaki yeri (1 tabanlı), bölünen emirde de; rotasız emirde iş emrinin sırası. Bekleyen iş emri opStatus'ta yoktur; opProg yalnız bitmemiş adımın sağlam adedidir.
// opSaglam (aynı anahtar): biten adımın kayıtlı sağlam adedi; sayısı yazılmamış adım haritada yoktur. İsteğe bağlı: eski sunucu göndermez.
// opYer (aynı anahtar): rotalı emirde adımın emirdeki iç ya da dış üretimi (UE-URY). Emirde fasona alınan ya da içeri alınan adım rotadan
// ayrılabilir; plan rotanın değil emrin seçimini kullanır. fasonId doluysa adım fasondadır (istasyon ve süre yok, terminGun firma süresi).
// tahminGun (B-2483-11): termini girilmemiş fason adımda Satın Alma'nın geçmiş teslim tahmini, takvim günü; tahmin yoksa alan yok.
// fasonSiparis (3330 a): bitmemiş fason adımın açık siparişindeki firma tarihi (birden çok siparişte en geç olan) ve o siparişin numarası
// (Satın Alma'yı göremeyene null); siparişi ya da tarihi olmayan adımda alan yok. Plan dönüşü o günün sabahına sabitler.
// firmaId (3355): siparişin firması; plan, rotada firması olmayan fason adımı ona yerleştirir. Bilinmiyorsa alan yok.
export const durumEmirlerSemasi = z.object({
  orders: z.array(durumEmirSemasi),
  opStatus: z.record(z.string(), z.enum(['calisiyor', 'tamam'])),
  opProg: z.record(z.string(), z.number()),
  opSaglam: z.record(z.string(), z.number()).optional(),
  // 5701 (aynı anahtar): çalışan fason adımda firmaya gitmiş adet; iş bölünürken ana işte kalır. Gitmemişse yok.
  opGiden: z.record(z.string(), z.number().positive()).optional(),
  opYer: z.record(z.string(), durumEmirYeriSemasi).optional(),
  // opBitenYer (4984, aynı anahtar): açık emrin biten adımının emirdeki yeri; plan yalnız maliyetini oradan sayar, adım plana girmez.
  opBitenYer: z.record(z.string(), durumEmirYeriSemasi).optional(),
  // 4366 a (aynı anahtar): bitmiş adımın adımdan sonraki beklemesinden kalan (saat, > 0); plan ardılı bu kadar bekletir. Kalmadıysa yok.
  opBekleme: z.record(z.string(), z.number().positive()).optional(),
});
// Birim maliyetler finanstadır (kart #1187). Anahtar kaydın sayı kimliğinin metnidir; satırı olmayan kalemin maliyeti bilinmiyordur (haritada yok).
// Tutar numeric metnidir; sürüm yazmada geri gönderilir (köprü tutar). yazabilir: finans.maliyet-yaz var mı (ekranın yazma alanlarını açar; uç yine denetler).
// 4675, 4897: malzemenin maliyeti Finans'ta girilmemişse Satın Alma kg fiyatından (kaynak 'satin-alma'), o da yoksa son alıştan gelir (kaynak
// 'son-alis', alisGunu teslim günü); sürüm Finans kaydınındır, kaydı yoksa null.
export const durumMalzemeMaliyeti = z.object({
  birimMaliyet: z.string(), paraBirimi: z.string(), surum: z.number().int().min(1).nullable(), kaynak: z.enum(['finans', 'satin-alma', 'son-alis', 'musteri']).optional(),
  alisGunu: z.string().optional(),
});
export const durumMaliyetGirdisi = z.object({ birimMaliyet: z.string(), paraBirimi: z.string(), surum: z.number().int().min(1) });
export const durumMaliyetSemasi = z.object({
  yazabilir: z.boolean(),
  malzeme: z.record(z.string(), durumMalzemeMaliyeti),
  istasyon: z.record(z.string(), durumMaliyetGirdisi),
  kisi: z.record(z.string(), durumMaliyetGirdisi),
});

// Dilim, sahibinin okuma yetkisi olmayan kullanıcıya null gelir (kart #1104).
// Elle tanımlanan statü (prototipte `statuses`). Tablo tek kaynaktır: ekran bağlıyken listeyi durumdan okur, ekleme, değişiklik ve silme bu
// komutlarla gider (geçiş planı adım 4). Alanlar prototipin adlarıyla; kısıtlar tablonunkiyle aynıdır.
const statuTanimiKimligi = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Statü kimliği harf, rakam, - ya da _ olmalıdır.');
const statuTanimiAlanlari = z.object({
  code: z.string().trim().min(1, 'Statü kodu boş olamaz.').max(5, 'Statü kodu en çok 5 karakterdir.'),
  name: z.string().trim().min(1, 'Statü adı boş olamaz.').max(200),
  kind: z.enum(['uretim', 'kalite', 'ret', 'giris']),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Renk #RRGGBB biçiminde olmalıdır.'),
});
export const statuTanimiSemasi = statuTanimiAlanlari.extend({ id: statuTanimiKimligi, surum: z.number().int() });
export const statuTanimiParametresi = z.object({ id: statuTanimiKimligi });
// beklenenSurum null: yeni statü (kimlik varsa reddedilir).
export const statuTanimiKaydetGovdesi = statuTanimiAlanlari.extend({ beklenenSurum: z.number().int().positive().nullable() });
export const statuTanimiSilGovdesi = z.object({ beklenenSurum: z.number().int().positive() });
export const statuTanimiCevabi = z.object({ statuses: z.array(statuTanimiSemasi) });

// Reçete ve Rota'nın kendi durumu (GET /recete-rota/durum): planın alanları (ayar, canlı özeti, başlamış adımlar) burada yoktur (658 b).
export const receteRotaDurumCevabi = z.object({
  items: z.array(durumMalzemeSemasi).nullable(),
  // Ölçü birimi kodları (pasif olan eski kartta durur, yeni kayıtta seçilemez).
  units: z.array(z.object({ kod: z.string(), aktif: z.boolean() })).nullable(),
  opdefs: z.array(durumOperasyonSemasi).nullable(),
  wcs: z.array(durumIsMerkeziSemasi).nullable(),
  stations: z.array(durumIstasyonSemasi).nullable(),
  machines: z.array(durumMakineSemasi).nullable(),
  people: z.array(durumKisiSemasi).nullable(),
  // Ürün kimliği -> yürürlükteki revizyonun rotası; revizyonlar iptal hariç hepsidir.
  routes: z.record(z.string(), durumRotaSemasi).nullable(),
  routeRevs: z.array(durumRotaRevizyonSemasi).nullable(),
  // Aktif fason firmalar (adımın "Fason firma" seçicisi); rota okuma yetkisi yoksa null. Alan eski sürümde yoktu (isteğe bağlı).
  fasonFirms: z.array(z.object({ id: kimlikMetni, code: z.string().nullable(), name: z.string() })).nullable().optional(),
  // 4248 R: rota adımının giriş/çıkış yeri seçicisi (kullanımdaki istasyon, ara alan, raf gözü, depo zemini); rota okuma yetkisi yoksa null.
  adimYerleri: z.array(z.object({ id: kimlikMetni, code: z.string(), name: z.string().nullable(), tur: z.string() })).nullable().optional(),
  cal: z.object({ shifts: z.array(durumVardiyaSemasi), holidays: z.array(z.string()) }),
  // Emir yetkisi yoksa null; alan eski sürümde yoktu (isteğe bağlı), sunucu her zaman yazar.
  emirler: durumEmirlerSemasi.nullable().optional(),
  // Bitmemiş adımın işleyeceği adet emir adedinden farklıysa (önceki biten adımın hurdası düşülmüş, tek kaynak uretim-emirleri adimAdedi):
  // anahtar `emirNo|opNo`. Farksız adım gelmez. Emir yetkisi yoksa null.
  adimAdetleri: z.record(z.string(), z.number().int().nonnegative()).nullable().optional(),
  // finans.maliyet-oku yoksa null.
  maliyet: durumMaliyetSemasi.nullable(),
  // Elle tanımlanan statüler, sırasıyla (tablodan). Alan eski sürümde yoktu.
  statuses: z.array(statuTanimiSemasi).optional(),
  // Son stok hareketleri, eskiden yeniye; stok okuma yetkisi yoksa null.
  moves: z.array(durumHareketSemasi).nullable(),
  // Malzeme listesi üst sınırda kesildiyse true (kalan kartlar okunmadı).
  malzemeKesildi: z.boolean(),
});


// Rotanın statülü adımından kendiliğinden açılan statü tanımı (kart #1107). Statülü stok miktarı stok tarafındadır.
export const STATU_TURLERI = ['HM', 'YM', 'MM'] as const;
export const statuSemasi = z.object({
  id: z.number().int(),
  malzemeNo: z.string(),
  ad: z.string(),
  kaynakAdim: z.string(),
  // Statü hangi mamülün adımıdır: kaynak adımın ürününün stok kodu (aynı HM farklı mamüllerde ayrı statü olur). Eski biçimli adımda null.
  urunKodu: z.string().nullable(),
  // Aynı ürünün adı: ara stok ekranda ham malzemeyle değil ürünle başlar (4660). Ürün kartı okunamazsa null.
  urunAd: z.string().nullable(),
  // Statünün açıldığı rota revizyonunun harfi (her revizyon kendi statüsünü açar); revizyonsuz rotada null.
  revizyon: z.string().nullable(),
  renk: z.string(),
  tur: z.enum(STATU_TURLERI),
  zaman: zamanSemasi,
});
export const statulerCevabi = z.object({ statuler: z.array(statuSemasi) });

// Planın termini girilmemiş fason adımı için geçmiş teslimattan süre tahmini (satın alma). Sorgu "malzeme-operasyonTipi-firma-adet"
// dörtlülerinin virgüllü listesidir; cevap aynı sırada gün (ondalık olabilir) ya da veri yoksa null.
const FASON_TAHMIN_DORTLUSU = String.raw`\d{1,10}-\d{1,10}-\d{1,10}-\d{1,9}(?:\.\d{1,6})?`;
export const fasonTahminSorgusu = z.object({
  s: z.string().regex(new RegExp(`^${FASON_TAHMIN_DORTLUSU}(?:,${FASON_TAHMIN_DORTLUSU}){0,99}$`), 'Sorgu malzeme-operasyon-firma-adet dörtlülerinin virgüllü listesi olmalı (en çok 100).')
    .transform((t) => t.split(',').map((d) => { const [m, o, f, a] = d.split('-'); return { malzemeNo: Number(m), operasyonTipiId: Number(o), firmaId: Number(f), adet: Number(a) }; })),
});
export const fasonTahminCevabi = z.object({ gunler: z.array(z.number().nonnegative().nullable()) });

// Emir malzeme ihtiyacı (2486-8, 461 b): emir verilirse yalnız o emir, verilmezse plandaki bütün emirler; stok her durumda bütün plan
// sırasıyla paylaştırılır. emirId emrin kayıt numarasıdır (durumdaki kayitNo; kol emirleri dahil). malzemeNo kartın kayıt numarasıdır;
// kod, ad ve birim karttan, kart bulunamazsa null. Sayılar ondalık metin. stokGorunur false: stok okuma yetkisi yok; serbest stok durumdaki
// kuralla (yetkisize 0) sayılır, ara adım stoğu düşülmez.
export const malzemeIhtiyaciSorgusu = z.object({ emir: z.coerce.number<number>().int().positive().optional() });
const ihtiyacKarti = { malzemeNo: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable() };
// 3175: rezerve emre ayrılmış miktar (ayrılan yoksa 0; stok okuma yoksa ya da tek emir okunmuyorsa null). satinAlma malzemenin bu emir için en ileri satın alma
// aşaması: sipariş (no, termin), talep (no, talep durumu) ya da ön talep (no yok), müşterinin göndereceği malzemede musteriden; yoksa ya da satın alma okuması yoksa null.
// digerleri: aynı malzemenin bu emre açık öteki talep ve siparişleri; yoksa alan gelmez. Fiyat ve tedarikçi yok.
export const EMIR_SATIN_ALMA_ASAMALARI = ['musteriden', 'on_talep', 'talep', 'siparis'] as const;
const emirAlimiSemasi = z.object({
  asama: z.enum(EMIR_SATIN_ALMA_ASAMALARI), no: z.string().nullable(), talepDurumu: z.enum(GORUNEN_TALEP_DURUMLARI).nullable(), termin: z.string().nullable(),
});
export const ihtiyacSatinAlmaSemasi = emirAlimiSemasi.extend({ digerleri: z.array(emirAlimiSemasi).optional() });
// disaridan: stoktan'ın işlerin fasonda duran malzemesinden karşılanan kısmı (4889).
export const malzemeIhtiyaciSatiri = z.object({
  ...ihtiyacKarti, brut: z.string(), verilen: z.string(), stoktan: z.string(), disaridan: z.string(), alinacak: z.string(),
  rezerve: z.string().nullable(), satinAlma: ihtiyacSatinAlmaSemasi.nullable(),
  // Emirde istenen kart yerine bu kart kullanılıyorsa iki kartın kodu; onay, koşul ve müşteri bilgisi gitmez. Yalnız tek emir okunurken gelir.
  ikame: z.object({ kod: z.string(), istenenKod: z.string() }).optional(),
});
export const malzemeIhtiyaciCevabi = z.object({
  stokGorunur: z.boolean(),
  // 3175: satın alma ya da açık sipariş okuması var; yoksa satinAlma her satırda null.
  satinAlmaGorunur: z.boolean(),
  emirler: z.array(z.object({
    emirId: z.number().int(),
    hammadde: z.array(malzemeIhtiyaciSatiri),
    yanUrun: z.array(z.object({ ...ihtiyacKarti, miktar: z.string() })),
    eksikler: z.array(malzemeIhtiyaciSatiri),
    uyarilar: z.array(z.string()),
  })),
});

export type FasonTahminCevabi = z.output<typeof fasonTahminCevabi>;
export type MalzemeIhtiyaciCevabi = z.output<typeof malzemeIhtiyaciCevabi>;
export type MalzemeIhtiyaciSatiri = z.output<typeof malzemeIhtiyaciSatiri>;
export type IhtiyacSatinAlma = z.output<typeof ihtiyacSatinAlmaSemasi>;
export type Statu = z.output<typeof statuSemasi>;
export type StatulerCevabi = z.output<typeof statulerCevabi>;
export type StatuTanimi = z.output<typeof statuTanimiSemasi>;
export type StatuTanimiKaydetGovdesi = z.output<typeof statuTanimiKaydetGovdesi>;
export type StatuTanimiCevabi = z.output<typeof statuTanimiCevabi>;

export type Kayit = z.output<typeof kayitSemasi>;
export type KayitlarCevabi = z.output<typeof kayitlarCevabi>;
export type BenCevabi = z.output<typeof benCevabi>;
export type YazGovdesi = z.output<typeof yazGovdesi>;
export type YazCevabi = z.output<typeof yazCevabi>;
export type SilCevabi = z.output<typeof silCevabi>;
export type ReceteRotaDurumCevabi = z.output<typeof receteRotaDurumCevabi>;
export type DurumRotaAdimi = z.output<typeof durumRotaAdimiSemasi>;
export type DurumRotaRevizyonu = z.output<typeof durumRotaRevizyonSemasi>;
export type DurumMaliyeti = z.output<typeof durumMaliyetSemasi>;
export type DurumMalzemesi = z.output<typeof durumMalzemeSemasi>;
export type DurumEmirleri = z.output<typeof durumEmirlerSemasi>;
