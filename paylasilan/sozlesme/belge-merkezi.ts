import { z } from 'zod';
import { listeCevapSemasi, listeSorguAlanlari } from '../liste.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { DOSYA_TURLERI, dosyaOzeti } from './dosya.ts';

// Çizim ve Dosya Merkezi (kart #708): belge kartı, revizyonları ve başka modüllerin kayıtlarına bağı. İçerik `dosya`
// modülünde durur (ADR 0009); merkez dosyayı revizyona bağlar ve kendi okuma ucundan verir.

export const BELGE_TURLERI = ['teknik-resim', '3b-model', 'fotograf', 'makine', 'sertifika', 'rapor', 'kroki', 'diger', 'irsaliye'] as const;
export type BelgeTuru = (typeof BELGE_TURLERI)[number];

// 3468-2 (3468 a): türev, orijinalin bir revizyonundan bir iş için hazırlanmış ayrı belgedir (düzenlenmiş PDF, 2123-2 b). Tek
// seviye: türevin türevi olmaz. Liste sabittir; yeni kullanım küçük göçle eklenir (kısıt `belge_merkezi_belge_kullanim_degeri`).
export const KULLANIMLAR = ['ic-uretim', 'dis-uretim', 'dis-operasyon', 'kalite', 'teklif', 'diger'] as const;
export type Kullanim = (typeof KULLANIMLAR)[number];

export const REVIZYON_DURUMLARI = ['taslak', 'yayinda', 'eski'] as const;
export type RevizyonDurumu = (typeof REVIZYON_DURUMLARI)[number];

// Belgenin bağlanabildiği kayıt sahipleri; hedef kimliği o modülün sayı kimliğidir (malzemelerde kart no). Merkez bu modülleri
// ithal etmez (onlar merkezi ithal eder, ADR 0006): kimliğin varlığı bağlamada yabancı anahtarla denetlenir (UYUM-BORCU).
export const BAG_MODULLERI = ['malzemeler', 'istasyonlar', 'atolye', 'arkon', 'kalibrasyon', 'rota', 'uretim-emirleri', 'stok', 'satin-alma', 'cnc-kurulum', 'stok-mal-kabul'] as const;
export type BagModulu = (typeof BAG_MODULLERI)[number];

const zorunluMetin = (ileti: string, azami: number) => z.string().trim().min(1, ileti).max(azami);
// Boş ya da yalnız boşluk "yok" demektir; boş dizgi saklanmaz.
const istege = (azami: number) =>
  z.string().max(azami).nullish().transform((m) => {
    const kirpik = m?.trim();
    return kirpik ? kirpik : null;
  });

export const idParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const revizyonParametresi = z.object({ id: z.coerce.number<number>().int().positive(), revizyonId: z.coerce.number<number>().int().positive() });

// Revizyonun önizleme kareleri: tarayıcı üretir (3B modelde dönen 8 kare, PDF ve fotoda tek kare), dosya deposuna yükler,
// özetlerini sırayla bildirir.
export const ONIZLEME_SINIRLARI = { azamiKare: 16, kareBayt: 64 * 1024, toplamBayt: 512 * 1024 } as const;
export const onizlemeKareParametresi = z.object({
  id: z.coerce.number<number>().int().positive(),
  revizyonId: z.coerce.number<number>().int().positive(),
  kare: z.coerce.number<number>().int().min(0).max(ONIZLEME_SINIRLARI.azamiKare - 1),
});
export const onizlemeGovdesi = z.object({
  kareler: z.array(z.object({ kare: z.number().int().min(0).max(ONIZLEME_SINIRLARI.azamiKare - 1), ozet: dosyaOzeti })).min(1).max(ONIZLEME_SINIRLARI.azamiKare),
});

export const belgeListesiSorgusu = z.object({
  ...listeSorguAlanlari(['ad', 'malzeme', 'tur', 'dosya', 'revizyon', 'yuklendi', 'guncellendi']),
  ara: z.string().trim().max(80).optional(),
  tur: z.enum(BELGE_TURLERI).optional(),
  // 3B listesinin iki sekmesi: makine, bir istasyona (makineye) bağlı belge; malzeme, istasyona bağlı olmayan belge (bağsız dahil).
  makine: z.enum(['evet', 'hayir']).optional(),
  // Arşivdekiler ayrı görünümdür; varsayılan liste etkin belgelerdir.
  arsiv: z.enum(['evet', 'hayir']).prefault('hayir'),
  // 3468-2: "orijinal" türev olmayanlar; kullanım adı o kullanımdaki türevler. Verilmezse ikisi birlikte, türevler orijinalin altında.
  kullanim: z.enum(['orijinal', ...KULLANIMLAR]).optional(),
});

// İlk revizyonun dosyası: istemci önce `/dosyalar/:ozet/parca` ile yükler, sonra özeti burada bağlatır.
const dosyaGirdisi = {
  ozet: dosyaOzeti,
  dosyaAdi: zorunluMetin('Dosya adı zorunlu.', 120),
  not: istege(300),
  // Antetteki revizyon (`00`, `A`); boşsa malzeme eşleşmesinde merkezin harfi kullanılır.
  antetRev: istege(20),
};
// Belgenin teknik resim numarası: malzeme kartındaki "Teknik resim no" ile karşılaştırılır.
const resimNo = istege(60);

const kimlik = z.number().int().positive();
// Türevin kaynağı: orijinal belge ve yayına girmiş revizyonu, türevin kullanımı.
export const turevGirdisi = z.object({ kaynakBelgeId: kimlik, kaynakRevizyonId: kimlik, kullanim: z.enum(KULLANIMLAR) });

export const belgeOlusturGovdesi = z.object({
  ad: zorunluMetin('Belge adı zorunlu.', 120),
  tur: z.enum(BELGE_TURLERI),
  aciklama: istege(500),
  resimNo,
  ...dosyaGirdisi,
  // 3468-2: verilirse belge bu kaynağın türevi olarak açılır (PDF düzenleyici, "Türev ekle").
  turev: turevGirdisi.nullish(),
  // 4951: verilirse belge açılırken bu malzeme kartına bağlanır.
  malzemeNo: kimlik.nullish(),
});
export const belgeGuncelleGovdesi = z.object({ ad: zorunluMetin('Belge adı zorunlu.', 120), aciklama: istege(500), resimNo, ...beklenenSurum });
export const revizyonEkleGovdesi = z.object({ ...dosyaGirdisi, ...beklenenSurum });
// 4952: kişi "değişiklik emrinde yok" sorusunu gördü ve sürdürdü; ayar Uyarır değilse etkisizdir.
const emirsizOnay = z.boolean().optional();
export const surumGovdesi = z.object({ ...beklenenSurum });
export const yayinlaGovdesi = z.object({ emirsizOnay, ...beklenenSurum });
// 3468-2: var olan belgeyi türev olarak bağlar ("Türev olarak bağla"; bugüne kadar ayrı belge açılmış düzenlemeler) ya da bağı kaldırır.
export const turevBagGovdesi = turevGirdisi.extend({ ...beklenenSurum });
export const bagGovdesi = z.object({ hedefModul: z.enum(BAG_MODULLERI), hedefId: z.number().int().positive(), ...beklenenSurum });
export const bagEkleGovdesi = bagGovdesi.extend({ emirsizOnay });

// 4951: yayın penceresinin sorusu; revizyon yayınlanırsa etkilenecek açık emirler, emir numarası sırasında.
export const yayinEtkisiCevabi = z.object({
  // Emir açıldığı çizimde kalır.
  eskideKalan: z.array(z.object({ emirId: z.number().int(), emirNo: z.string(), revizyon: z.string().nullable() })),
  // Revizyonu seçilmemiş emir: etiket ve refakat kartı yayından sonra yeni revizyonu basar.
  secilmemis: z.array(z.object({ emirId: z.number().int(), emirNo: z.string() })),
});

export const belgeSatiri = z.object({
  id: z.number().int(),
  ad: z.string(),
  tur: z.enum(BELGE_TURLERI),
  aktif: z.boolean(),
  // Yayındaki revizyon yoksa (yalnız taslak) null.
  yayindakiHarf: z.string().nullable(),
  sonHarf: z.string(),
  // 2138-2: ekranda gösterilen revizyon kodu (antet, yoksa bağlı malzeme kartının revizyonu); bilinmiyorsa null. Harf yalnız iç sıradır.
  yayindakiRevKodu: z.string().nullable().optional(),
  sonRevKodu: z.string().nullable().optional(),
  dosyaTuru: z.enum(DOSYA_TURLERI),
  bagSayisi: z.number().int().min(0),
  // 4854: listede yazılan bağ; önce malzeme, sonra makine, sonra ilk bağlanan kayıt. Türevin kendi bağı yoksa kaynağınınki (`kaynaktan`).
  // kod ve ad yalnız sahibinin verdiği kayıtta dolar (malzeme, makine).
  bag: z.object({
    hedefModul: z.enum(BAG_MODULLERI), hedefId: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), kaynaktan: z.boolean(),
  }).nullable().optional(),
  // 4854: gösterilen revizyonun (yayındaki, yoksa son taslak) önizlemesi; karesi yoksa null. Eski revizyonun resmi yerine konmaz.
  onizleme: z.object({ revizyonId: z.number().int(), taslak: z.boolean() }).nullable().optional(),
  // 4854: son revizyonun dosyasının yüklendiği an ve yükleyen.
  yuklendi: zamanSemasi.optional(),
  yukleyenAd: z.string().nullable().optional(),
  guncellendi: zamanSemasi,
  surum: surumSemasi,
  // 3468-2: türevde kullanım ve kaynak; orijinalde null. eski: kaynak revizyon artık yayında değil ("Kaynağı eski").
  kullanim: z.enum(KULLANIMLAR).nullable().optional(),
  kaynak: z.object({ belgeId: z.number().int(), ad: z.string(), revKodu: z.string().nullable(), eski: z.boolean() }).nullable().optional(),
  turevSayisi: z.number().int().min(0).optional(),
  iz: kayitIziSemasi.optional(),
});

export const revizyonSemasi = z.object({
  id: z.number().int(),
  sira: z.number().int().min(1),
  harf: z.string(),
  durum: z.enum(REVIZYON_DURUMLARI),
  ozet: dosyaOzeti,
  dosyaAdi: z.string(),
  dosyaTuru: z.enum(DOSYA_TURLERI),
  boyut: z.number().int().positive(),
  not: z.string().nullable(),
  yukleyenAd: z.string().nullable(),
  yuklendi: zamanSemasi,
  yayinlayanAd: z.string().nullable(),
  yayinlandi: zamanSemasi.nullable(),
  onizlemeKareSayisi: z.number().int().min(0),
  antetRev: z.string().nullable(),
  // 2138-2: ekranda gösterilen revizyon kodu: antet revizyonu, yoksa bağlı malzeme kartının revizyonu, o da yoksa null.
  revKodu: z.string().nullable().optional(),
});

export const bagSemasi = z.object({
  hedefModul: z.enum(BAG_MODULLERI),
  hedefId: z.number().int(),
  // Kaydın okunur adı (malzemede stok kodu ve adı, makinede istasyon adı); sahibi adı vermeyen ya da silinmiş kayıtta null, ekran kimliği yazar.
  hedefAdi: z.string().nullable(),
  ekleyenAd: z.string().nullable(),
  eklendi: zamanSemasi,
  kapak: z.boolean(),
});

// 3324 a: silinen belge; istemci listeye bu türün sekmesiyle döner.
export const belgeSilmeCevabi = z.object({ id: z.number().int(), ad: z.string(), tur: z.enum(BELGE_TURLERI) });

// 3468-2: orijinalin sayfasında revizyon ağacı; türev hangi revizyondan çıktıysa onun altında durur.
export const turevOzeti = z.object({
  id: z.number().int(),
  ad: z.string(),
  kullanim: z.enum(KULLANIMLAR),
  aktif: z.boolean(),
  kaynakRevizyonId: z.number().int(),
  // Türevin kendi yayındaki revizyon kodu; yayında revizyonu yoksa (yalnız taslak) null.
  yayindakiRevKodu: z.string().nullable(),
  yayindakiHarf: z.string().nullable(),
  kaynakEski: z.boolean(),
});
export const turevKaynagi = z.object({
  belgeId: z.number().int(),
  ad: z.string(),
  aktif: z.boolean(),
  revizyonId: z.number().int(),
  harf: z.string(),
  revKodu: z.string().nullable(),
  kullanim: z.enum(KULLANIMLAR),
  eski: z.boolean(),
});

export const belgeAyrintisi = z.object({
  id: z.number().int(),
  ad: z.string(),
  tur: z.enum(BELGE_TURLERI),
  aciklama: z.string().nullable(),
  resimNo: z.string().nullable(),
  aktif: z.boolean(),
  olusturanAd: z.string().nullable(),
  olusturuldu: zamanSemasi,
  guncellendi: zamanSemasi,
  surum: surumSemasi,
  revizyonlar: z.array(revizyonSemasi),
  baglar: z.array(bagSemasi),
  // 3468-2: türevde kaynak (orijinalde null); orijinalde türevleri (türevde boş).
  kaynak: turevKaynagi.nullable().optional(),
  turevler: z.array(turevOzeti).optional(),
});

export const belgeListesiCevabi = listeCevapSemasi(belgeSatiri);

// "Malzeme kartına bağla" seçicisi: stok kodu, ad ya da kart no ile aranır; yalnız aktif kartlar döner.
export const malzemeSecimiSorgusu = z.object({ ara: z.string().trim().max(80).prefault('') });
export const malzemeSecimiCevabi = z.object({
  malzemeler: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable(), birim: z.string().nullable() })),
});

/* ---------------- Malzeme kartından yükleme ve küçük resim (kart #688) ---------------- */

// Malzeme kartından açılan belge türleri. Foto doğrudan, teknik resim yalnız yayınlayabilen kişide yayına girer (4951 a); 3B model taslak girer, resmi
// yüklenince üretilir, yayını merkez yapar (1990 a; yayındaki çizim atölyeye gider).
export const MALZEME_BELGE_TURLERI = ['fotograf', 'teknik-resim', '3b-model'] as const;
export type MalzemeBelgeTuru = (typeof MALZEME_BELGE_TURLERI)[number];

export const malzemeParametresi = z.object({ no: z.coerce.number<number>().int().positive() });
export const malzemeBelgeParametresi = z.object({ no: z.coerce.number<number>().int().positive(), id: z.coerce.number<number>().int().positive() });
export const malzemeRevizyonParametresi = z.object({
  no: z.coerce.number<number>().int().positive(), id: z.coerce.number<number>().int().positive(), revizyonId: z.coerce.number<number>().int().positive(),
});

export const malzemeBelgeEkleGovdesi = z.object({
  ad: zorunluMetin('Belge adı zorunlu.', 120),
  tur: z.enum(MALZEME_BELGE_TURLERI),
  resimNo,
  // 4343 a: malzeme açılışındaki çizim rafı; ilk 3B model teknik resim gibi doğrudan yayına girer.
  acilis: z.boolean().optional(),
  emirsizOnay,
  ...dosyaGirdisi,
});
export const malzemeRevizyonEkleGovdesi = z.object({ ...dosyaGirdisi, emirsizOnay, ...beklenenSurum });
// Kapak ve öneriden bağlama belgenin beklenen sürümüyle yapılır.
export const malzemeBelgeSurumGovdesi = z.object({ ...beklenenSurum });
export const oneriBaglaGovdesi = z.object({ emirsizOnay, ...beklenenSurum });

// Listelerin küçük resmi: kayıt başına seçilmiş revizyon ve kare sayısı. revUyumu: true kartın revizyonuna uyuyor, false uymuyor
// (resim yine gösterilir, uyarıyla), null karşılaştırılacak bilgi yok. taslak: true resim yayına girmemiş 3B modelin karesidir (yoksa yayına girmiş).
// antetRev: seçilen revizyonun antet revizyonu; kartla yalnız bu karşılaştırılır (2138-1 a), harf merkezin yükleme sırasıdır.
export const kucukResim = z.object({
  hedefId: z.number().int(),
  belgeId: z.number().int(),
  revizyonId: z.number().int(),
  harf: z.string(),
  antetRev: z.string().nullable().optional(),
  // 2138-2: ekranda gösterilen revizyon kodu (antet, yoksa kartın revizyonu); bilinmiyorsa null.
  revKodu: z.string().nullable().optional(),
  kareSayisi: z.number().int().min(1),
  revUyumu: z.boolean().nullable(),
  taslak: z.boolean().optional(),
});

export const malzemeBelgesi = z.object({
  id: z.number().int(),
  ad: z.string(),
  tur: z.enum(BELGE_TURLERI),
  resimNo: z.string().nullable(),
  surum: surumSemasi,
  kapak: z.boolean(),
  revizyonlar: z.array(revizyonSemasi),
});
export const malzemeBelgeleriCevabi = z.object({
  belgeler: z.array(malzemeBelgesi),
  // Kartın "Teknik resim no"suna uyan ama bu karta bağlı olmayan etkin belgeler (bağlama önerisi).
  oneriler: z.array(z.object({ id: z.number().int(), ad: z.string(), tur: z.enum(BELGE_TURLERI), surum: surumSemasi })),
  // Kart başına seçilen küçük resim; yoksa null.
  kucukResim: kucukResim.nullable(),
  // Kartın revizyonu (mamul ve yarı mamulde); yükleme formunda antet revizyonunun ön değeri (2138-1 a).
  kartRevizyon: z.string().nullable().optional(),
  // Kartın teknik resim numarası (3242); yükleme formunda teknik resim no'nun ön değeri.
  kartResimNo: z.string().nullable().optional(),
});

export const KUCUK_RESIM_AZAMI_KAYIT = 200;
export const kucukResimSorgusu = z.object({
  hedefModul: z.enum(BAG_MODULLERI),
  // Virgülle ayrılmış kimlikler: `?idler=3,7,12`.
  idler: z.string().trim().min(1).max(2000).transform((m, ctx) => {
    const idler = [...new Set(m.split(',').map((p) => Number(p.trim())))];
    if (idler.length > KUCUK_RESIM_AZAMI_KAYIT || idler.some((n) => !Number.isSafeInteger(n) || n < 1)) {
      ctx.addIssue({ code: 'custom', message: `En çok ${KUCUK_RESIM_AZAMI_KAYIT} pozitif kimlik.` });
      return z.NEVER;
    }
    return idler;
  }),
});
export const kucukResimlerCevabi = z.object({ resimler: z.array(kucukResim) });
export const kucukResimKareParametresi = z.object({
  revizyonId: z.coerce.number<number>().int().positive(),
  kare: z.coerce.number<number>().int().min(0).max(ONIZLEME_SINIRLARI.azamiKare - 1),
});

export type MalzemeBelgeEkleGovdesi = z.input<typeof malzemeBelgeEkleGovdesi>;
export type MalzemeRevizyonEkleGovdesi = z.input<typeof malzemeRevizyonEkleGovdesi>;
export type MalzemeBelgesi = z.output<typeof malzemeBelgesi>;
export type MalzemeBelgeleriCevabi = z.output<typeof malzemeBelgeleriCevabi>;
export type KucukResim = z.output<typeof kucukResim>;
export type KucukResimSorgusu = z.input<typeof kucukResimSorgusu>;
export type KucukResimlerCevabi = z.output<typeof kucukResimlerCevabi>;

export type BelgeListesiSorgusu = z.input<typeof belgeListesiSorgusu>;
export type BelgeListesiSuzgeci = z.output<typeof belgeListesiSorgusu>;
export type BelgeOlusturGovdesi = z.input<typeof belgeOlusturGovdesi>;
export type BelgeGuncelleGovdesi = z.input<typeof belgeGuncelleGovdesi>;
export type RevizyonEkleGovdesi = z.input<typeof revizyonEkleGovdesi>;
export type SurumGovdesi = z.input<typeof surumGovdesi>;
export type OnizlemeGovdesi = z.input<typeof onizlemeGovdesi>;
export type BagGovdesi = z.input<typeof bagGovdesi>;
export type TurevGirdisi = z.input<typeof turevGirdisi>;
export type TurevBagGovdesi = z.input<typeof turevBagGovdesi>;
export type TurevOzeti = z.output<typeof turevOzeti>;
export type TurevKaynagi = z.output<typeof turevKaynagi>;
export type YayinEtkisiCevabi = z.output<typeof yayinEtkisiCevabi>;
export type BelgeSatiri = z.output<typeof belgeSatiri>;
export type Revizyon = z.output<typeof revizyonSemasi>;
export type Bag = z.output<typeof bagSemasi>;
export type BelgeAyrintisi = z.output<typeof belgeAyrintisi>;
export type BelgeSilmeCevabi = z.output<typeof belgeSilmeCevabi>;
export type BelgeListesiCevabi = z.output<typeof belgeListesiCevabi>;
export type MalzemeSecimiCevabi = z.output<typeof malzemeSecimiCevabi>;
