import type { Islem } from '#paylasilan/islemler.ts';
import type { AyniDosyaYeri, DosyaTuru } from '#paylasilan/sozlesme/dosya.ts';
import { AZAMI_AD, KLASOR_DUZEYLERI } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import type { FihristBicimi, KlasorDuzeyi, VerilenDuzey } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import { tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';

// Kurallar ADR 0030'dandır; OD numaraları KURAL-TEST.md'de testine bağlanır.

export const ILETILER = {
  klasorYok: 'Klasör bulunamadı.',
  dosyaYok: 'Dosya bulunamadı.',
  surumYok: 'Sürüm bulunamadı.',
  yetkiYok: 'Bu klasörde bu işlem için yetkiniz yok.',
  kokYalnizYonetici: 'Üst düzey klasörü yalnız yönetici açar.',
  klasorAdiVar: 'Bu klasörde aynı adlı bir klasör var.',
  dosyaAdiVar: 'Bu klasörde aynı adlı etkin bir dosya var; önce onu arşive kaldırın ya da yeni sürüm yükleyin.',
  kokOzelOlmali: 'Üst düzey klasör yetkisini kendisi taşır; üst klasöre bağlanamaz.',
  yoneticiSatiri: 'Sistem Yöneticisi rolü her klasörü yönetir; satırı yazılmaz.',
  rolYok: 'Rol bulunamadı.',
  zatenArsivde: 'Dosya zaten arşivde.',
  arsivdeDegil: 'Dosya arşivde değil.',
  uzantiUyusmuyor: 'Dosya adının uzantısı içeriğiyle uyuşmuyor; dosyayı kendi uzantısıyla yükleyin.',
  musteriYok: 'Müşteri bulunamadı.',
  musteriDegil: 'Seçilen firma müşteri değil; yalnız müşteri ya da ikisi türündeki firma seçilir.',
  projeYok: 'Proje bulunamadı.',
  projeMusteriUyusmuyor: 'Seçilen proje bu müşterinin değil.',
  secimYetkisiYok: 'Müşteri ve proje seçme yetkiniz yok; dosyayı müşteri ve proje seçmeden yükleyin.',
  silmeArsivde: 'Yalnız arşivdeki dosya kalıcı silinir; önce arşive kaldırın.',
  silmeAdUyusmuyor: 'Yazılan ad dosyanın adıyla aynı değil.',
  silmeDortGozAcik: 'Dört göz açık: kalıcı silme için istek açın; başka bir kişi onaylar.',
  silmeDortGozKapali: 'Dört göz kapalı: istek açılmaz, dosya doğrudan silinir.',
  silmeIstegiVar: 'Bu dosya için açık bir silme isteği var.',
  silmeIstegiYok: 'Bu dosya için açık silme isteği yok.',
  silmeKendiIstegi: 'Kendi silme isteğinizi onaylayamazsınız; başka bir Yönetir kişi onaylar.',
  silmeGeriCekmeKendi: 'Silme isteğini yalnız açan kişi geri çeker.',
  silmeIstegiEski: 'Dosya istekten sonra değişti; istek geçersiz, yeniden isteyin.',
  belgeTuruYok: 'Belge türü bulunamadı.',
  belgeTuruKapali: 'Bu belge türü kapatılmış; başka bir tür seçin.',
  bilgiAlaniYok: 'Alan bulunamadı.',
  alanTurdeYok: 'Bu alan seçilen belge türünde yok.',
  turSizAlan: 'Belge türü seçilmeden alan yazılmaz.',
  zorunluAlan: 'Zorunlu alan boş bırakılamaz.',
  listeDisi: 'Değer bu alanın seçeneklerinden biri olmalı.',
  kayitAlaniDegil: 'Bu alan kayıttan seçilmez; elle yazın.',
  kayitTuruUyusmuyor: 'Seçilen kayıt bu alanın kayıt türünden değil.',
  kayitBulunamadi: 'Seçilen kayıt bulunamadı ya da onu görme yetkiniz yok.',
  belgeTuruAdiVar: 'Aynı adlı bir belge türü var.',
  bilgiAlaniAdiVar: 'Aynı adlı bir alan var.',
  kapaliAlan: 'Kapatılmış alan türe eklenemez.',
  alanTuruDegismez: 'Kullanılan alanın türü değiştirilemez; yeni alan açın.',
} as const;

// OD-40 (5357): müşteri ve projeyi, projeleri okuyabilen seçer; seçim listeleri ve yükleme aynı kuralı kullanır.
export const musteriProjeSecebilir = (k: { islemler: readonly Islem[] }): boolean => k.islemler.includes('projeler.oku');

// OD-30 (3443 a, 1): müşteri yalnız müşteri ya da ikisi türündeki firmadır; proje varsa firması seçilen müşteriyle aynıdır.
export const musteriTuruMu = (tur: string): boolean => tur === 'musteri' || tur === 'ikisi';
export type SecimReddi = 'musteriDegil' | 'projeMusteriUyusmuyor';
export function secimReddi(s: { firmaTuru: string | null; firmaId: number | null; projeFirmaId: number | null | undefined }): SecimReddi | null {
  if (s.firmaTuru !== null && !musteriTuruMu(s.firmaTuru)) return 'musteriDegil';
  // Proje seçildi, müşteri de seçildiyse proje o müşterinin olmalı; müşteri boşsa projenin müşterisi yazılır.
  if (s.projeFirmaId !== undefined && s.firmaId !== null && s.projeFirmaId !== s.firmaId) return 'projeMusteriUyusmuyor';
  return null;
}

// OD-31 (3443 a, 3): kayda bağlı klasörün zincirinden müşteri ve proje. Zincirde firma, sipariş ya da proje klasörü yoksa
// klasör serbesttir (null): yükleyen seçer. Firma en yakın firma klasöründen, proje en yakın proje klasöründendir.
export function kayitSecimiCoz(zincir: readonly { kaynakTur: string | null; kaynakId: number | null }[]): { firmaId: number | null; projeId: number | null } | null {
  let firmaId: number | null = null;
  let projeId: number | null = null;
  let kayitli = false;
  for (const k of zincir) {
    if (k.kaynakTur === 'firma' || k.kaynakTur === 'siparis' || k.kaynakTur === 'proje') kayitli = true;
    if (k.kaynakTur === 'firma') firmaId = k.kaynakId;
    if (k.kaynakTur === 'proje') projeId = k.kaynakId;
  }
  return kayitli ? { firmaId, projeId } : null;
}

// OD-32 (3443 a, 4; Risk S7): kalıcı silmede yazılan ad dosyanın adıdır (büyük-küçük harf duyarsız, baştaki ve sondaki boşluk sayılmaz).
export const silmeAdiUyarMi = (yazilan: string, dosyaAdi: string): boolean => adAnahtari(yazilan) === adAnahtari(dosyaAdi);

// OD-33 (3443 a, 6): dört gözde isteyen kendi isteğini onaylayamaz; geri çekmeyi yalnız isteyen yapar.
export const silmeOnaylayabilirMi = (isteyenId: number, kisiId: number): boolean => isteyenId !== kisiId;
export const silmeGeriCekebilirMi = (isteyenId: number, kisiId: number): boolean => isteyenId === kisiId;

// OD-1: düzeyler sıralıdır, üstteki alttakini içerir.
export const duzeySirasi = (d: KlasorDuzeyi): number => KLASOR_DUZEYLERI.indexOf(d);
export const enAzMi = (var_: KlasorDuzeyi, gereken: KlasorDuzeyi): boolean => duzeySirasi(var_) >= duzeySirasi(gereken);

export interface KlasorDugumu {
  id: number;
  ustId: number | null;
  ozelYetki: boolean;
}

export interface KisiRolu {
  id: number;
  yonetici: boolean;
}

// OD-2 (miras): özel yetkisi olmayan klasör, en yakın özel yetkili üst klasörün satırlarını kullanır. Döngü ya da kopuk zincir
// (veri bozuk) yetki vermez: null döner.
export function yetkiKaynagi(id: number, klasorler: ReadonlyMap<number, KlasorDugumu>): number | null {
  const gorulen = new Set<number>();
  let k = klasorler.get(id);
  while (k !== undefined && !gorulen.has(k.id)) {
    if (k.ozelYetki) return k.id;
    gorulen.add(k.id);
    k = k.ustId === null ? undefined : klasorler.get(k.ustId);
  }
  return null;
}

// OD-3: kişinin düzeyi rollerinin en yükseğidir; yönetici her klasörde `yonetir`. OD-4: bilinmeyen klasör `yok`.
export function duzeyCoz(
  id: number,
  klasorler: ReadonlyMap<number, KlasorDugumu>,
  yetkiler: ReadonlyMap<number, ReadonlyMap<number, VerilenDuzey>>,
  roller: readonly KisiRolu[],
): KlasorDuzeyi {
  if (!klasorler.has(id)) return 'yok';
  if (roller.some((r) => r.yonetici)) return 'yonetir';
  const kaynak = yetkiKaynagi(id, klasorler);
  if (kaynak === null) return 'yok';
  const satirlar = yetkiler.get(kaynak);
  let en: KlasorDuzeyi = 'yok';
  for (const r of roller) {
    const d = satirlar?.get(r.id);
    if (d !== undefined && duzeySirasi(d) > duzeySirasi(en)) en = d;
  }
  return en;
}

// OD-39 (3571, ADR 0030 seçici eki): yönetici olmayan rollerden en az biri klasörü göremiyorsa klasör dardır; oradan başka modülün
// kaydına eklenen dosya o kaydı görenlerin hepsine açılır (seçicide uyarı).
export function darKlasorMu(
  id: number,
  klasorler: ReadonlyMap<number, KlasorDugumu>,
  yetkiler: ReadonlyMap<number, ReadonlyMap<number, VerilenDuzey>>,
  roller: readonly KisiRolu[],
): boolean {
  return roller.some((r) => !r.yonetici && !gorunurMu(id, klasorler, (k) => duzeyCoz(k, klasorler, yetkiler, [r])));
}

// OD-5 (görünmezlik): bir klasör, kendisi ve bütün üstleri en az `gorur` ise görünür. Üstü görünmeyen alt klasör ağaçta asılı
// kalmasın diye gizlenir (özel yetkiyle açılmış olsa da: ADR 0030, 5 klasörün varlığını sızdırmaz).
export function gorunurMu(id: number, klasorler: ReadonlyMap<number, KlasorDugumu>, duzey: (id: number) => KlasorDuzeyi): boolean {
  const gorulen = new Set<number>();
  let k = klasorler.get(id);
  if (k === undefined) return false;
  while (k !== undefined) {
    if (gorulen.has(k.id) || !enAzMi(duzey(k.id), 'gorur')) return false;
    gorulen.add(k.id);
    if (k.ustId === null) return true;
    k = klasorler.get(k.ustId);
  }
  return false;
}

// OD-6: ad tekilliği tr-TR, büyük-küçük harf duyarsız; Unicode biçimi birleştirilir (aynı görünen iki ad aynı anahtarı alır).
export const adAnahtari = (ad: string): string => ad.trim().normalize('NFC').toLocaleLowerCase('tr-TR');

// OD-7 (ADR 0030, 9): ortak klasörün kabul ettiği türler. CAD türleri (STEP, IGES, STL, DXF) müşteriden gelen çizim ve model içindir;
// yalnız indirilir, sunucuda açılmaz. Makrolu tür ve çalıştırılabilir dosya `dosya` modülünce tanınmaz, reddedilir.
export const ORTAK_DOSYA_TURLERI = [
  'pdf', 'png', 'jpeg', 'webp', 'docx', 'xlsx', 'pptx', 'txt', 'csv', 'step', 'iges', 'stl', 'dxf',
] as const satisfies readonly DosyaTuru[];
export type OrtakDosyaTuru = (typeof ORTAK_DOSYA_TURLERI)[number];

// OD-18: indirilen dosya yükleyenin verdiği adla kaydedilir; içerikle uyuşmayan uzantı (ör. `.bat` adlı düz metin) açılınca çalışabilir.
// Ad, içerikten bulunan türün uzantılarından biriyle bitmelidir (büyük-küçük harf duyarsız).
const UZANTILAR: Readonly<Record<OrtakDosyaTuru, readonly string[]>> = {
  pdf: ['pdf'], png: ['png'], jpeg: ['jpg', 'jpeg', 'jpe', 'jfif'], webp: ['webp'],
  docx: ['docx'], xlsx: ['xlsx'], pptx: ['pptx'], txt: ['txt', 'csv'], csv: ['csv', 'txt'],
  step: ['step', 'stp'], iges: ['iges', 'igs'], stl: ['stl'], dxf: ['dxf'],
};
const ortakTurMu = (tur: string): tur is OrtakDosyaTuru => (ORTAK_DOSYA_TURLERI as readonly string[]).includes(tur);

export function uzantiUyarMi(ad: string, tur: string): boolean {
  if (!ortakTurMu(tur)) return false;
  const nokta = ad.lastIndexOf('.');
  if (nokta <= 0 || nokta === ad.length - 1) return false;
  return UZANTILAR[tur].includes(ad.slice(nokta + 1).toLowerCase());
}

// Fihrist (kart 5362). OD-40: kabul edilen her dosya türü bir biçim süzgecine girer; yeni tür eklenince burası derlenmez.
const TUR_BICIMI: Readonly<Record<OrtakDosyaTuru, FihristBicimi>> = {
  pdf: 'pdf', png: 'resim', jpeg: 'resim', webp: 'resim', docx: 'ofis', xlsx: 'ofis', pptx: 'ofis',
  txt: 'diger', csv: 'diger', step: 'cizim', iges: 'cizim', stl: 'cizim', dxf: 'cizim',
};
const bicimUzantilari = (uyar: (b: FihristBicimi) => boolean): string[] =>
  ORTAK_DOSYA_TURLERI.filter((t) => uyar(TUR_BICIMI[t])).flatMap((t) => [...UZANTILAR[t]]);
// `diger`, öteki biçimlerin dışında kalan her uzantıdır: tanınmayan uzantı da bir süzgeçte görünür.
export const bicimSuzgeci = (b: FihristBicimi): { uzantilar: string[]; icinde: boolean } =>
  (b === 'diger' ? { uzantilar: bicimUzantilari((x) => x !== 'diger'), icinde: false } : { uzantilar: bicimUzantilari((x) => x === b), icinde: true });

export interface FihristKlasoru { id: number; ustId: number | null; ad: string }
export interface FihristSayisi { id: number; kendi: number; dosya: number; klasor: number; son: string | null }

// OD-41: klasör yolu sadeleşmiş adlardan kurulur. `gorunen` yalnız kişinin gördüğü klasörlerdir; görünen klasörün bütün üstleri de
// görünür (OD-5), yolda görünmeyen ad bulunmaz.
function sadeYollar(gorunen: readonly FihristKlasoru[]): Map<number, string> {
  const harita = new Map(gorunen.map((k) => [k.id, k]));
  const yollar = new Map<number, string>();
  const yol = (k: FihristKlasoru): string => {
    const var_ = yollar.get(k.id);
    if (var_ !== undefined) return var_;
    const ust = k.ustId === null ? undefined : harita.get(k.ustId);
    const y = `${ust === undefined ? '' : `${yol(ust)}/`}${aramaSade(k.ad.normalize('NFC'))}`;
    yollar.set(k.id, y);
    return y;
  };
  for (const k of gorunen) yol(k);
  return yollar;
}

// Kelime başına, yolunda o kelime geçen görünen klasörler: bu klasörlerdeki dosyada kelime ayrıca adda aranmaz.
export function kelimeKlasorleri(gorunen: readonly FihristKlasoru[], kelimeler: readonly string[]): { kelime: string; klasorler: number[] }[] {
  const yollar = [...sadeYollar(gorunen)];
  return kelimeler.map((kelime) => ({ kelime, klasorler: yollar.filter(([, y]) => y.includes(kelime)).map(([id]) => id) }));
}

// OD-42: sayılar ve son yükleme alttan üste yalnız görünen klasörlerden toplanır; görünmeyen alt klasör üstünün sayısını değiştirmez.
// Süzgeç varken dosyası uymayan klasör düşer; yalnız arama varken adı uyan boş klasör kalır.
export function fihristSayilari(
  gorunen: readonly FihristKlasoru[], sayim: ReadonlyMap<number, { dosya: number; son: string }>, suzgec: { kelimeler: readonly string[]; bicim: boolean },
): FihristSayisi[] {
  const yollar = sadeYollar(gorunen);
  const altlar = new Map<number, FihristKlasoru[]>();
  for (const k of gorunen) if (k.ustId !== null) altlar.set(k.ustId, [...(altlar.get(k.ustId) ?? []), k]);
  const suzulu = suzgec.kelimeler.length > 0 || suzgec.bicim;
  const sonuc: FihristSayisi[] = [];
  const topla = (k: FihristKlasoru): FihristSayisi | null => {
    const kendi = sayim.get(k.id);
    const s: FihristSayisi = { id: k.id, kendi: kendi?.dosya ?? 0, dosya: kendi?.dosya ?? 0, klasor: 0, son: kendi?.son ?? null };
    for (const a of altlar.get(k.id) ?? []) {
      const alt = topla(a);
      if (alt === null) continue;
      s.dosya += alt.dosya;
      s.klasor += 1 + alt.klasor;
      if (alt.son !== null && (s.son === null || Date.parse(alt.son) > Date.parse(s.son))) s.son = alt.son;
    }
    const adUyar = !suzgec.bicim && suzgec.kelimeler.every((w) => yollar.get(k.id)?.includes(w) === true);
    if (suzulu && s.dosya === 0 && s.klasor === 0 && !adUyar) return null;
    sonuc.push(s);
    return s;
  };
  for (const k of gorunen) if (k.ustId === null) topla(k);
  return sonuc;
}

// Kayda bağlı klasörler (kart 3288; 2067-4 a, ADR 0030 eki). KK numaraları KURAL-TEST.md'de testine bağlanır.

export const KAYIT_ILETILERI = {
  kokYok: '"Müşteriler" klasörü açılmamış; yönetici Ortak Dosyalar ayarlarından açar.',
  kokVar: '"Müşteriler" klasörü zaten açık.',
  kokAdiDolu: 'Üst düzeyde "Müşteriler" adlı başka bir klasör var; adını değiştirmeden sistem klasörü açılmaz.',
  adCakisti: 'Aynı yerde bu adla başka bir klasör var.',
  kaynakYok: 'Kayıt bulunamadı.',
  kaynakSaglayiciYok: 'Mevcut kayıtlar okunamıyor: kayıt kaynağı bağlı değil.',
  sablonAdiTekrar: 'Şablonda aynı ad iki kez olamaz.',
  topluIsYok: 'Bu toplu işle açılmış klasör yok.',
  beklenenFarkli: 'Klasörsüz kayıt sayısı siz onaylarken değişti; sayıyı yenileyip yeniden onaylayın.',
  gkkKokAdiDolu: 'Üst düzeyde "Giriş kontrolü (GKK)" adlı başka bir klasör var; adını değiştirmeden sistem klasörü açılmaz.',
  satinAlmaKokAdiDolu: 'Üst düzeyde "Satın alma" adlı başka bir klasör var; adını değiştirmeden sistem klasörü açılmaz.',
  formKokAdiDolu: 'Üst düzeyde "Form şablonları" adlı başka bir klasör var; adını değiştirmeden sistem klasörü açılmaz.',
  formKlasoruYok: 'Bu form bölümünün Ortak Dosyalar klasörü yok.',
  toplantiKokAdiDolu: 'Üst düzeyde "Toplantılar" adlı başka bir klasör var; adını değiştirmeden sistem klasörü açılmaz.',
  toplantiKlasoruYok: 'Bu toplantının Ortak Dosyalar klasörü yok.',
  toplantiTarihi: 'Toplantı tarihi YYYY-AA-GG biçiminde olmalı.',
} as const;

export const KOK_ADI = 'Müşteriler';
export const FIRMASIZ_PROJELER_ADI = 'Firmasız projeler';
export const SIPARISSIZ_PROJELER_ADI = 'Siparişsiz projeler';
export const SATIS_RFQ_ADI = 'Satış RFQ';
export const RFQ_ANLASMA_ADI = 'Anlaşmalar';
export const FIYATLI_FORMLAR_ADI = 'Fiyatlı formlar';

// 3829 (Soru Merkezi A, 29.11; genel müdür ve yardımcısı müdür gibi): RFQ'nun "Anlaşmalar" alt klasörü (NDA, çerçeve fiyat) özel
// düzeylidir, üstten miras almaz; listede olmayan rol göremez, yönetici her klasörde `yonetir`dir. Açılırken bir kez yazılır; sonra
// Yetkiler sekmesinden değişir.
export const RFQ_ANLASMA_DUZEYLERI: Readonly<Record<string, VerilenDuzey>> = {
  satis: 'yonetir', mudur: 'yonetir', genel_mudur: 'yonetir', genel_mudur_yardimcisi: 'yonetir',
};

// 4026 a (30.11): fiyatlı teklif ve sipariş PDF'leri kayıt klasörünün "Fiyatlı formlar" alt klasöründedir; özel düzeylidir, üstten
// miras almaz. Liste satış fiyatını gören rollerdir (siparisler.fiyat-oku; yetki-beklentisi ile test denetler); listede olmayan rol
// göremez, yönetici her klasörde `yonetir`dir. Açılırken bir kez yazılır; sonra Yetkiler sekmesinden değişir.
export const FIYATLI_FORMLAR_DUZEYLERI: Readonly<Record<string, VerilenDuzey>> = {
  satis: 'yonetir', mudur: 'yonetir', genel_mudur: 'yonetir', genel_mudur_yardimcisi: 'yonetir', muhasebe_finans: 'gorur',
};
export const FIYATLI_FORMLAR_KAYNAGI = 'fiyatli-formlar';
export const FIYATLI_FORMLAR_ISLEMI = 'siparisler.fiyat-oku';

// 4038 (ADR 0030 karar 5 K3; 4026 a): "Fiyatlı formlar"ın kitlesi kişinin o anki satış fiyatı hakkıdır, açılışta yazılan rol listesi
// değil. Hakkı rolünden ya da kişiden alınan kişi klasörü hemen göremez; hakkı sonradan alan kişi (yeni rol, kişiye ek işlem) satırı
// yoksa `gorur` alır, varsa satırdaki düzeyi. Yetkiler sekmesi düzeyi değiştirir, kitleyi fiyat hakkının dışına genişletemez.
export function fiyatliFormlarDuzeyi(satirDuzeyi: KlasorDuzeyi, fiyatGorur: boolean, yonetici: boolean): KlasorDuzeyi {
  if (yonetici) return 'yonetir';
  if (!fiyatGorur) return 'yok';
  return satirDuzeyi === 'yok' ? 'gorur' : satirDuzeyi;
}

// 4102-5 b (01.12; ADR 0030 eki): yayınlanan form PDF'leri kökteki "Form şablonları" klasörünün bölüm alt klasörlerine sistemce
// eklenir. Kök özel düzeylidir; altı miras alır. Kitle (kullanıcı kararı b): Ortak Dosyalar sayfası olan herkes görür, kalite rolü
// ekler ve yönetir (satırla), yönetici yönetir. Görme tabanı satırdan değil kuraldan gelir: Yetkiler sekmesi düzeyi yükseltir,
// kimseyi görmenin altına indiremez; sonradan açılan rol de görür.
export const FORM_SABLONLARI_ADI = 'Form şablonları';
export const FORM_SABLONLARI_KAYNAGI = 'form-sablonlari';
export const FORM_BOLUMU_KAYNAGI = 'form-bolumu';
export const FORM_SABLONLARI_DUZEYLERI: Readonly<Record<string, VerilenDuzey>> = { kalite: 'yonetir' };

export function formSablonlariDuzeyi(satirDuzeyi: KlasorDuzeyi, yonetici: boolean): KlasorDuzeyi {
  if (yonetici) return 'yonetir';
  return satirDuzeyi === 'yok' ? 'gorur' : satirDuzeyi;
}

// Klasör ya da üstlerinden biri "Form şablonları" köküyse ağaçtadır (kişinin altında açtığı klasör de). Döngü ağaç dışı sayılır.
export function formAgacindaMi(id: number, klasorler: ReadonlyMap<number, KlasorDugumu & { kaynakTur: string | null }>): boolean {
  const gorulen = new Set<number>();
  let k = klasorler.get(id);
  while (k !== undefined && !gorulen.has(k.id)) {
    if (k.kaynakTur === FORM_SABLONLARI_KAYNAGI) return true;
    gorulen.add(k.id);
    k = k.ustId === null ? undefined : klasorler.get(k.ustId);
  }
  return false;
}

// 4517 a (15.12; ADR 0030 eki): satın alma belgeleri (Teklif Talep Formu, Sipariş Emri, proforma) kökteki "Satın alma" klasörünün
// talep alt klasörlerine sistemce yazılır. Kök özel düzeylidir; altı miras alır. Kitle kişinin o anki satın alma fiyat hakkıdır
// (Sipariş Emri ve proforma fiyat taşır): hakkı olmayan göremez, hakkı sonradan alınan da hemen göremez; yönetici yönetir. Satır
// listesi açılışta bir kez yazılır; Yetkiler sekmesi düzeyi değiştirir, kitleyi fiyat hakkının dışına genişletemez.
export const SATIN_ALMA_ADI = 'Satın alma';
export const SATIN_ALMA_KOK_KAYNAGI = 'satin-alma-kok';
export const SATIN_ALMA_TALEBI_KAYNAGI = 'satin-alma-talebi';
export const SATIN_ALMA_DUZEYLERI: Readonly<Record<string, VerilenDuzey>> = { satin_alma: 'yonetir', satin_alma_muduru: 'yonetir' };
// Satın alma modülünün fiyat gören işlemleri (satin-alma FIYAT_GOREN_ISLEMLER ile aynı; satin-alma-klasoru.test.ts SA-9 denetler).
export const SATIN_ALMA_FIYAT_ISLEMLERI = ['satin-alma.fiyat-oku', 'satin-alma.yaz', 'satin-alma.onayla'] as const;

// 4589 b (17.12): GKK formu PDF'i kökteki "Giriş kontrolü (GKK)" klasörünün ay alt klasörüne (yyyy-aa) sistemce yazılır. Kök özel
// düzeylidir, altı miras alır; satır listesi açılışta bir kez yazılır, sonra Yetkiler sekmesinden değişir. Formda fiyat yoktur.
export const GKK_KOK_ADI = 'Giriş kontrolü (GKK)';
export const GKK_KOK_KAYNAGI = 'kalite-gkk-kok';
export const GKK_AY_KAYNAGI = 'kalite-gkk-ay';
export const GKK_ACILAMAYAN = 'kalite-gkk';
export const GKK_DUZEYLERI: Readonly<Record<string, VerilenDuzey>> = {
  kalite: 'yonetir', satin_alma: 'gorur', satin_alma_muduru: 'gorur', depo: 'gorur', planlama_proje: 'gorur', uretim_muduru: 'gorur', mudur: 'gorur',
  genel_mudur: 'gorur',
};
export const gkkAyAnahtari = (yil: number, ay: number): number => yil * 100 + ay;
export const gkkAyKlasorAdi = (yil: number, ay: number): string => `${String(yil)}-${String(ay).padStart(2, '0')}`;

// Klasör ya da üstlerinden biri verilen sistem kaynağıysa o ağaçtadır (kişinin altında açtığı klasör de). Döngü ağaç dışı sayılır.
export function kaynakAgacindaMi(id: number, klasorler: ReadonlyMap<number, KlasorDugumu & { kaynakTur: string | null }>, kaynakTur: string): boolean {
  const gorulen = new Set<number>();
  let k = klasorler.get(id);
  while (k !== undefined && !gorulen.has(k.id)) {
    if (k.kaynakTur === kaynakTur) return true;
    gorulen.add(k.id);
    k = k.ustId === null ? undefined : klasorler.get(k.ustId);
  }
  return false;
}

// KK-1 ile aynı ad kuralı: talep no zaten yol ayırıcısı taşımaz; boşsa yedek ad.
export const satinAlmaTalebiKlasorAdi = (t: { id: string; no: string }): string => sistemAdi(t.no, `Talep ${t.id.slice(0, 8)}`);

// Kullanıcı kararı 2067-5 a: "Müşteriler" kökünün rol düzeyleri; alt klasörler miras alır (ADR 0030, 4). Listede olmayan rol `yok`tur,
// yönetici her klasörde `yonetir`dir. Kök açılırken bir kez yazılır; sonra Yetkiler sekmesinden değişir.
export const KOK_DUZEYLERI: Readonly<Record<string, VerilenDuzey>> = {
  genel_mudur: 'yonetir', genel_mudur_yardimcisi: 'yonetir', mudur: 'yonetir', satis: 'yonetir', planlama_muduru: 'yonetir', planlama_proje: 'yonetir',
  uretim_muduru: 'ekler', kalite: 'ekler', cam: 'ekler', satin_alma_muduru: 'ekler', satin_alma: 'ekler', sevkiyat: 'ekler',
  depo: 'gorur', muhasebe_finans: 'gorur',
};

// 4146 (4129-5; KARAR 4129 md1 a, ADR 0030 eki): toplantının işaretli çizim kopyaları toplantının ana kaydının klasöründeki
// "Toplantılar" altında, ana kaydı ya da klasörü yoksa üst düzeydeki "Toplantılar" > <yıl> altında "<tarih> <başlık>" klasörüne düşer.
// Üst düzey kök özel düzeylidir ve "Müşteriler" kökünün varsayılan rol düzeyleriyle açılır; altındakiler miras alır. Açılırken bir kez
// yazılır; sonra Yetkiler sekmesinden değişir.
export const TOPLANTILAR_ADI = 'Toplantılar';
export const TOPLANTILAR_KAYNAGI = 'toplantilar';
export const TOPLANTI_YILI_KAYNAGI = 'toplanti-yili';
export const TOPLANTI_KAYNAGI = 'toplanti';
export const TOPLANTILAR_DUZEYLERI: Readonly<Record<string, VerilenDuzey>> = KOK_DUZEYLERI;

// Tarih takvimde geçerli bir gün olmalıdır; yıl klasörü buradan gelir.
export function toplantiYili(tarih: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tarih);
  if (m === null) return null;
  const [y, a, g] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(y, a - 1, g));
  return d.getUTCFullYear() === y && d.getUTCMonth() === a - 1 && d.getUTCDate() === g ? y : null;
}
// Aynı gün aynı başlıklı iki toplantı aynı yerde çakışmasın diye ikinci ad toplantı numarasını taşır.
export const toplantiKlasorAdi = (t: { toplantiId: number; tarih: string; baslik: string }, numarali = false): string => {
  const yedek = `${t.tarih} Toplantı ${t.toplantiId}`;
  const ad = sistemAdi(`${t.tarih} ${t.baslik}`, yedek);
  return numarali ? sistemAdi(`${[...ad].slice(0, AZAMI_AD - 12).join('').trim()} (${t.toplantiId})`, yedek) : ad;
};

export interface FirmaBilgisi { id: number; kod: string | null; ad: string }
export interface SiparisBilgisi { id: number; no: string; musteriSiparisNo: string | null; iptal: boolean }
export interface RfqBilgisi { id: number; no: string; musteriRfqNo: string | null; konu: string; iptal: boolean }
export interface ProjeBilgisi { id: number; kod: string; ad: string }

// Klasörü açılacak kaydın üst zinciri; adlar kaydın kendisinden gelir (kaynak modül olayla verir).
export type KayitZinciri =
  | { tur: 'firma'; firma: FirmaBilgisi }
  | { tur: 'siparis'; firma: FirmaBilgisi; siparis: SiparisBilgisi }
  | { tur: 'proje'; firma: FirmaBilgisi | null; siparis: SiparisBilgisi | null; proje: ProjeBilgisi }
  | { tur: 'rfq'; firma: FirmaBilgisi; rfq: RfqBilgisi };

export const zincirKaynagi = (z: KayitZinciri): { tur: KayitZinciri['tur']; id: number } => {
  if (z.tur === 'firma') return { tur: 'firma', id: z.firma.id };
  if (z.tur === 'siparis') return { tur: 'siparis', id: z.siparis.id };
  if (z.tur === 'rfq') return { tur: 'rfq', id: z.rfq.id };
  return { tur: 'proje', id: z.proje.id };
};

// KK-1: sistem klasörünün adı kayıttan üretilir. Yol ayırıcısı ve denetim karakteri tireye döner (ad indirmede ve yolda görünür),
// boşluklar teke iner, ad 120 karakterde kesilir (CHECK ortak_dosyalar_klasor_ad_bicimi). Boş kalan ad yedeğe düşer.
export function sistemAdi(ham: string, yedek: string): string {
  const temiz = ham.normalize('NFC').replace(/[\\/\u0000-\u001f\u007f]/g, '-').replace(/\s+/g, ' ').trim();
  const ad = (temiz === '' || /^\.+$/.test(temiz) ? yedek : temiz);
  return [...ad].slice(0, AZAMI_AD).join('').trim();
}

// 4517: sistemin yazdığı dosyanın adı; sistemAdi gibi temizlenir, 120 karakteri aşarsa uzantı korunarak gövde kısalır (uzantı içerik
// türüyle eşleşmek zorundadır).
export function sistemDosyaAdi(ham: string, yedek: string): string {
  const ad = sistemAdi(ham, yedek);
  const tam = ham.normalize('NFC').replace(/[\\/\u0000-\u001f\u007f]/g, '-').replace(/\s+/g, ' ').trim();
  if ([...tam].length <= AZAMI_AD) return ad;
  const nokta = tam.lastIndexOf('.');
  const uzanti = nokta > 0 && tam.length - nokta <= 10 ? tam.slice(nokta) : '';
  return `${[...tam.slice(0, tam.length - uzanti.length)].slice(0, AZAMI_AD - [...uzanti].length).join('').trim()}${uzanti}`;
}

// KK-2: firma klasörü "<kod> <ad>"; kodsuz firmada "M-<no>". Kod tekil olduğundan kardeş adı çakışmaz (Kurgu 2).
export const firmaKlasorAdi = (f: FirmaBilgisi): string => {
  const kod = f.kod?.trim() ? f.kod.trim() : `M-${f.id}`;
  return sistemAdi(`${kod} ${f.ad}`, kod);
};
// KK-3: sipariş klasörü "<sipariş no>", müşteri sipariş no varsa "<no> (<müşteri no>)".
export const siparisKlasorAdi = (s: SiparisBilgisi): string =>
  sistemAdi(s.musteriSiparisNo?.trim() ? `${s.no} (${s.musteriSiparisNo.trim()})` : s.no, `S-${s.id}`);
// KK-4: proje klasörü "<kod> <ad>".
export const formBolumuKlasorAdi = (b: { id: number; ad: string }): string => sistemAdi(b.ad, `Bölüm ${b.id}`);
export const projeKlasorAdi = (p: ProjeBilgisi): string => sistemAdi(`${p.kod} ${p.ad}`, p.kod.trim() || `P-${p.id}`);
// 3829: RFQ klasörü "<RFQ no> · <konu>"; numara tekil olduğundan kardeş adı çakışmaz.
// Müşterinin RFQ numarası varsa kendi numaramızdan sonra gelir: dosyalar müşterinin numarasıyla da bulunur (3902).
export const rfqKlasorAdi = (r: RfqBilgisi): string =>
  sistemAdi([r.no, r.musteriRfqNo ?? '', r.konu].map((p) => p.trim()).filter((p) => p !== '').join(' · '), `RFQ-${r.id}`);

// KK-5: yükleme adı önerisi "<no>_<alt klasör>_r1.<uzantı>". Önerinin öneki en yakın sipariş ya da proje klasörünün ilk sözcüğüdür
// (sipariş no, proje kodu); alt klasör adı boşluksuz yazılır. Zorunlu değildir (Kurgu 6).
export function adOneki(yol: readonly { ad: string; kaynakTur: string | null }[]): { onek: string; altKlasor: string | null } | null {
  for (let i = yol.length - 1; i >= 0; i -= 1) {
    const k = yol[i];
    if (k === undefined || (k.kaynakTur !== 'siparis' && k.kaynakTur !== 'proje')) continue;
    const onek = k.ad.split(' ')[0] ?? '';
    if (onek === '') return null;
    const alt = i === yol.length - 1 ? null : (yol[yol.length - 1]?.ad ?? null);
    return { onek, altKlasor: alt === null ? null : alt.replace(/\s+/g, '-') };
  }
  return null;
}

// KK-6: şablon adları tekil (tr-TR), boş değil; sıra verildiği gibidir.
export function sablonDenetle(adlar: readonly string[]): string | null {
  const anahtarlar = adlar.map(adAnahtari);
  return new Set(anahtarlar).size === anahtarlar.length ? null : KAYIT_ILETILERI.sablonAdiTekrar;
}

// KK-7: arşivdeki klasör ve altındaki her klasör görünmez (ADR 0030 eki). Döngü görünmez sayılır.
export function arsivdeMi(id: number, klasorler: ReadonlyMap<number, KlasorDugumu & { arsiv: boolean }>): boolean {
  const gorulen = new Set<number>();
  let k = klasorler.get(id);
  while (k !== undefined) {
    if (k.arsiv || gorulen.has(k.id)) return true;
    gorulen.add(k.id);
    k = k.ustId === null ? undefined : klasorler.get(k.ustId);
  }
  return false;
}

const GUN_ADLARI = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'] as const;

// Plan listesindeki başlangıç saati ('Sal 17.11 09:00'): sayfadaki kısa tarihle aynı; yedi günlük listede gün adı okunur.
export function planSaati(an: number | Date): string {
  const [yil, ay, gun] = tesisGunu(an).split('-') as [string, string, string];
  const haftaGunu = new Date(Date.UTC(Number(yil), Number(ay) - 1, Number(gun))).getUTCDay();
  return `${GUN_ADLARI[haftaGunu] ?? ''} ${gun}.${ay} ${tesisSaati(an).slice(11)}`;
}

// 3468-1: aynı dosya uyarısında Ortak Dosyalar satırı. Başlık klasör yolu, ayrıntı dosya adı ve sürüm; son sürüm ayrıca yazılır
// (aynı adla yüklemede "son sürümle aynı" bunu okur).
export function ayniDosyaKlasorYeri(r: { klasorId: number; ad: string; sira: number; son: boolean }, yol: readonly string[]): AyniDosyaYeri {
  return {
    kaynak: 'ortak-dosyalar',
    baslik: yol.join(' / '),
    ayrinti: `Ortak dosyalar · ${r.ad} · sürüm ${String(r.sira)}`,
    yol: `/ortak-dosyalar?klasor=${String(r.klasorId)}`,
    durum: r.son ? 'Son sürüm' : 'Eski sürüm',
  };
}


// 4179 a: dosyanın alan değerleri seçilen türe göre denetlenir. Saf: tür ve alan tanımı çağırandan gelir. Türün sormadığı alan
// yazılmaz, zorunlu alan boş kalmaz, liste alanı yalnız seçeneğini, kayıt alanı yalnız kendi türündeki kaydı alır (kayıt alanına elle
// de yazılır). Hata, ILETILER anahtarı ve alanın kimliğidir.
export interface TurTanimi { etkin: boolean; alanlar: readonly { alanId: number; zorunlu: boolean }[] }
export interface AlanTanimi { id: number; tur: 'metin' | 'kayit' | 'liste'; kayitTuru: string | null; secenekler: readonly string[] }
export interface DegerGirdisi { alanId: number; metin?: string | undefined; kayitTuru?: string | undefined }
export type BilgiReddi = { neden: 'belgeTuruKapali' | 'turSizAlan' } | { neden: 'alanTurdeYok' | 'bilgiAlaniYok' | 'zorunluAlan' | 'listeDisi' | 'kayitAlaniDegil' | 'kayitTuruUyusmuyor'; alanId: number };
export function bilgiReddi(tur: TurTanimi | null, oncekiTurId: number | null, turId: number | null, alanlar: ReadonlyMap<number, AlanTanimi>, degerler: readonly DegerGirdisi[]): BilgiReddi | null {
  if (tur === null) return degerler.length > 0 ? { neden: 'turSizAlan' } : null;
  // Kapatılan tür yeni dosyaya verilmez; zaten o türdeki dosyanın alanları yine düzenlenir.
  if (!tur.etkin && oncekiTurId !== turId) return { neden: 'belgeTuruKapali' };
  const turAlanlari = new Map(tur.alanlar.map((a) => [a.alanId, a]));
  for (const d of degerler) {
    if (!turAlanlari.has(d.alanId)) return { neden: 'alanTurdeYok', alanId: d.alanId };
    const a = alanlar.get(d.alanId);
    if (a === undefined) return { neden: 'bilgiAlaniYok', alanId: d.alanId };
    if (d.kayitTuru !== undefined && a.tur !== 'kayit') return { neden: 'kayitAlaniDegil', alanId: d.alanId };
    if (d.kayitTuru !== undefined && d.kayitTuru !== a.kayitTuru) return { neden: 'kayitTuruUyusmuyor', alanId: d.alanId };
    if (a.tur === 'liste' && d.metin !== undefined && !a.secenekler.includes(d.metin)) return { neden: 'listeDisi', alanId: d.alanId };
  }
  const dolu = new Set(degerler.map((d) => d.alanId));
  const eksik = tur.alanlar.find((a) => a.zorunlu && !dolu.has(a.alanId));
  return eksik === undefined ? null : { neden: 'zorunluAlan', alanId: eksik.alanId };
}

// Genel aramanın anahtarı "tur#kayit" biçimindedir (sunucu/cekirdek/kayit-aramasi.ts satirlariSuz).
export function aramaAnahtariniAyir(anahtar: string): { tur: string; kayit: string } | null {
  const i = anahtar.indexOf('#');
  if (i <= 0 || i === anahtar.length - 1) return null;
  return { tur: anahtar.slice(0, i), kayit: anahtar.slice(i + 1) };
}
