import type { AyniDosyaYeri, DosyaTuru } from '#paylasilan/sozlesme/dosya.ts';
import { ONIZLEME_SINIRLARI } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { BelgeTuru, RevizyonDurumu } from '#paylasilan/sozlesme/belge-merkezi.ts';

export const ILETILER = {
  arsivde: 'Arşivdeki belge değişmez; önce arşivden çıkarın.',
  yayindaYok: 'Yayınlanacak revizyon yok.',
  zatenYayinda: 'Bu revizyon zaten yayında.',
  yayindaDegilIndirme: 'Yayında olmayan revizyonun dosyasını yalnız belge yazma ya da yayınlama yetkisi olan indirir.',
  taslakDegil: 'Yalnız taslak revizyon silinir.',
  sonRevizyon: 'Belgenin tek revizyonu silinemez; belgeyi arşivleyin.',
  yayinlanmisBelge: 'Yayına girmiş belge silinmez; izlenebilirlik kaydıdır. Belgeyi arşivleyin.',
  kaliteResmi: 'Belge Kalite Merkezi\'nde resim olarak alınmış; silinemez. Belgeyi arşivleyin.',
  ayniDosya: 'Bu dosya bu belgede zaten bir revizyon.',
  bagVar: 'Bu kayıt zaten bağlı.',
  hedefYok: 'Bağlanacak kayıt bulunamadı.',
  malzemeDisi: 'Merkezden yalnız malzeme kartına ve istasyona bağ kurulur; öbür kayıtlar kendi ekranından bağlanır.',
  malKabulBagi: 'İrsaliye mal kabulden kaldırılır; buradan bağı kaldırılamaz.',
  irsaliyeMalKabulden: 'İrsaliye mal kabulden eklenir; burada yeni irsaliye açılmaz.',
  irsaliyeMalzemeyeBaglanmaz: 'İrsaliye malzeme kartına bağlanmaz; malzemenin mal kabullerinden açılır.',
  istasyonaModelDisi: 'İstasyona merkezden yalnız 3B model belgesi bağlanır.',
  onizlemeTaslak: 'Önizleme yalnız yayındaki revizyon ve taslak 3B model için üretilir.',
  onizlemeTuru: 'Bu dosya türünden önizleme üretilmez.',
  onizlemeKareSayisi: 'Önizleme 1 ile 16 kare arasında olmalı.',
  onizlemeKareSirasi: 'Önizleme kareleri 0\'dan başlayıp sırayla gelmeli.',
  onizlemeKareTuru: 'Önizleme karesi PNG, JPEG ya da WEBP olmalı.',
  onizlemeKareBuyuk: 'Önizleme karesi 64 KiB sınırını aşıyor.',
  onizlemeToplamBuyuk: 'Önizleme kareleri toplamda 512 KiB sınırını aşıyor.',
  malzemeYok: 'Malzeme kartı bulunamadı.',
  malzemeyeBagliDegil: 'Belge bu malzeme kartına bağlı değil.',
  kapakTaslak: 'Yayına girmiş revizyonu olmayan belge kapak olamaz.',
  turevKaynakYok: 'Kaynak belge bulunamadı.',
  turevKendisi: 'Belge kendi türevi olamaz.',
  turevTuruFarkli: 'Türev, kaynağıyla aynı belge türünde olmalı.',
  turevinTurevi: 'Türevin türevi olmaz; kaynağın orijinal belgesini seçin.',
  turevKaynakArsivde: 'Arşivdeki belgeden türev çıkmaz.',
  turevRevizyonYok: 'Kaynak revizyon bu belgede yok.',
  turevRevizyonTaslak: 'Türev yalnız yayına girmiş revizyondan çıkar.',
  turevliBelge: 'Türevi olan belge türev olamaz.',
  turevDegil: 'Bu belge bir türev değil.',
} as const;

// CZ-03: belge türü, kabul ettiği dosya türlerini belirler (makine ve diğer her türü alır).
export const IZINLI_DOSYA_TURLERI: Readonly<Record<BelgeTuru, readonly DosyaTuru[]>> = {
  'teknik-resim': ['pdf', 'png', 'jpeg', 'webp'],
  '3b-model': ['step', 'stl', 'iges', 'glb', 'gltf'],
  fotograf: ['png', 'jpeg', 'webp'],
  makine: ['pdf', 'png', 'jpeg', 'webp', 'step', 'stl', 'iges', 'glb', 'gltf'],
  sertifika: ['pdf', 'png', 'jpeg', 'webp'],
  irsaliye: ['pdf', 'png', 'jpeg', 'webp'],
  rapor: ['pdf', 'png', 'jpeg', 'webp'],
  kroki: ['pdf', 'png', 'jpeg', 'webp'],
  diger: ['pdf', 'png', 'jpeg', 'webp', 'step', 'stl', 'iges', 'glb', 'gltf'],
};

// CZ-09/CZ-14: merkezden kurulan bağ. Malzeme kartına her tür; istasyona (makine eşleştirmesi, kart #1196) yalnız 3B model,
// çünkü fabrika haritası istasyonun modelini buradan okur. Öbür kayıtlar kendi ekranından bağlanır.
// Mal kabul irsaliyesinin bağı yalnız Stok'un kaldırma komutundan kalkar (3058 c, 3062 a): orada yetki mal kabul yapabilendedir
// ve belge aynı işlemde arşive alınır; merkezden kaldırılsa belge sessizce mal kabulden düşerdi.
// Merkezden açılan irsaliye hiçbir mal kabule bağlanamaz (bağı yalnız stok yazar): yetim belge olmasın.
export const merkezAcmaReddi = (tur: BelgeTuru): string | null => (tur === 'irsaliye' ? ILETILER.irsaliyeMalKabulden : null);
export const merkezBagKaldirmaReddi = (hedefModul: string): string | null => (hedefModul === 'stok-mal-kabul' ? ILETILER.malKabulBagi : null);

// 3081 a: irsaliye malzemeye doğrudan bağlanmaz; malzeme ona mal kabul hareketi üzerinden dolaylı ulaşır (3082).
export function merkezBagReddi(hedefModul: string, tur: BelgeTuru): string | null {
  if (hedefModul === 'malzemeler') return tur === 'irsaliye' ? ILETILER.irsaliyeMalzemeyeBaglanmaz : null;
  if (hedefModul === 'istasyonlar') return tur === '3b-model' ? null : ILETILER.istasyonaModelDisi;
  return ILETILER.malzemeDisi;
}

// İkinci menü madde anahtarı harfle başlar (paylasilan/sayfa-tanimi.ts); sayaç anahtarı menüdekiyle aynı olmalı.
export const menuAnahtari = (tur: BelgeTuru): string => (tur === '3b-model' ? 'model-3b' : tur);

// CZ-43: listenin izi. Açan satırdan, düzenleyen defterden; defterde satırı olmayan (defterden önceki) belgede zamanı tutan revizyonun
// kişisi, o da yoksa düzenleyen yazılmaz.
interface DefterIzi { acanId: number | null; acilis: string | null; duzenleyenId: number | null; duzenleme: string | null }
export function belgeIzi(
  a: { id: number; acanId: number; acilis: string; guncellendi: string; zamandanDuzenleyenId: number | null }, defter: DefterIzi,
): DefterIzi & { id: number } {
  const deftersiz = defter.acilis === null && defter.duzenleme === null;
  const zamandan = deftersiz && a.zamandanDuzenleyenId !== null;
  return {
    id: a.id, acanId: a.acanId, acilis: a.acilis,
    duzenleyenId: zamandan ? a.zamandanDuzenleyenId : defter.duzenleyenId, duzenleme: zamandan ? a.guncellendi : defter.duzenleme,
  };
}

// Tek dosya üst sınırı `dosya` modülünün sınırıyla aynıdır; merkez ayrıca daraltmaz.
export const AZAMI_BAYT = 200 * 1024 * 1024;

// CZ-04: revizyon harfi sıradan türetilir: 1 A, 26 Z, 27 AA, 28 AB (çizim antetlerindeki alışılmış dizi).
export function revizyonHarfi(sira: number): string {
  if (!Number.isSafeInteger(sira) || sira < 1) throw new Error(`Geçersiz revizyon sırası: ${sira}`);
  let n = sira;
  let harf = '';
  while (n > 0) {
    const kalan = (n - 1) % 26;
    harf = String.fromCharCode(65 + kalan) + harf;
    n = Math.floor((n - 1) / 26);
  }
  return harf;
}

// CZ-05: yayınlanabilen revizyon taslak ya da eskidir (eski revizyon yeniden yayına alınabilir); yayındaki yeniden yayınlanmaz.
export function yayinReddi(durum: RevizyonDurumu): keyof typeof ILETILER | null {
  return durum === 'yayinda' ? 'zatenYayinda' : null;
}

// 1885 b: taslak ve eski revizyonun dosyası yalnız yazana ve yayıncıya gider; okuyucu yalnız yayındakini indirir.
export function indirmeReddi(durum: RevizyonDurumu, yazanYaDaYayinci: boolean): keyof typeof ILETILER | null {
  return durum === 'yayinda' || yazanYaDaYayinci ? null : 'yayindaDegilIndirme';
}

// CZ-07: yalnız taslak silinir ve belgenin son kalan revizyonu silinmez (belge dosyasız kalmasın).
export function silmeReddi(durum: RevizyonDurumu, revizyonSayisi: number): keyof typeof ILETILER | null {
  if (durum !== 'taslak') return 'taslakDegil';
  if (revizyonSayisi <= 1) return 'sonRevizyon';
  return null;
}

// 3324 a: belge yalnız hiç yayına girmemişse (bütün revizyonları taslak) silinir; yayına girmiş revizyon üretimde, Arkon'da ya da
// Kalite'de kullanılmış olabilir ve izlenebilirlik kaydıdır.
export function belgeSilmeReddi(durumlar: readonly RevizyonDurumu[]): keyof typeof ILETILER | null {
  return durumlar.some((d) => d !== 'taslak') ? 'yayinlanmisBelge' : null;
}

// CZ-15: önizleme yayındaki revizyona yazılır; 3B modelde taslağa da (1990 a): malzemenin resmi yüklenince oluşur, yayın yine
// merkezindir. 3B modelden dönen kareler, PDF'in ilk sayfasından ve fotodan tek kare; DXF'ten üretilmez.
export const ONIZLEME_REVIZYON_TURLERI: readonly DosyaTuru[] = ['step', 'iges', 'stl', 'glb', 'gltf', 'pdf', 'png', 'jpeg', 'webp'];
export const ONIZLEME_KARE_TURLERI: readonly DosyaTuru[] = ['png', 'jpeg', 'webp'];
export const taslakResimli = (tur: BelgeTuru): boolean => tur === '3b-model';
export function onizlemeRevizyonReddi(r: { durum: RevizyonDurumu; dosyaTuru: DosyaTuru }, belgeTuru: BelgeTuru): keyof typeof ILETILER | null {
  if (r.durum === 'eski' || (r.durum === 'taslak' && !taslakResimli(belgeTuru))) return 'onizlemeTaslak';
  if (!ONIZLEME_REVIZYON_TURLERI.includes(r.dosyaTuru)) return 'onizlemeTuru';
  return null;
}

// Kare sayısı ve sırası: 1..16 adet, sırayla 0..n-1 (boşluk ya da yineleme olmaz).
export function onizlemeKareReddi(kareler: readonly { kare: number }[]): keyof typeof ILETILER | null {
  if (kareler.length < 1 || kareler.length > ONIZLEME_SINIRLARI.azamiKare) return 'onizlemeKareSayisi';
  return kareler.every((k, i) => k.kare === i) ? null : 'onizlemeKareSirasi';
}

// Bağlanan dosyalar üzerinde: her kare PNG, JPEG ya da WEBP (foto karesi PNG'de 64 KiB'ı aşar) ve en çok 64 KiB, hepsi birlikte
// en çok 512 KiB.
export function onizlemeBoyutReddi(dosyalar: readonly { tur: DosyaTuru; boyut: number }[]): keyof typeof ILETILER | null {
  if (dosyalar.some((d) => !ONIZLEME_KARE_TURLERI.includes(d.tur))) return 'onizlemeKareTuru';
  if (dosyalar.some((d) => d.boyut > ONIZLEME_SINIRLARI.kareBayt)) return 'onizlemeKareBuyuk';
  return dosyalar.reduce((t, d) => t + d.boyut, 0) > ONIZLEME_SINIRLARI.toplamBayt ? 'onizlemeToplamBuyuk' : null;
}

// CZ-18: malzeme kartından açılan belge. Foto doğrudan yayına girer. Teknik resim yalnız yükleyen `belge-merkezi.yayinla` taşıyorsa
// yayına girer (4951 a): yayındaki PDF atölyede geçerli revizyondur. 3B model taslak girer (1990 a). Taslağın yayınını merkez yapar.
export const malzemedenYayinda = (tur: BelgeTuru, yayinlayabilir: boolean): boolean => tur === 'fotograf' || (tur === 'teknik-resim' && yayinlayabilir);

// CZ-21: malzeme kartından açılan belgenin teknik resim no'su boşsa kartınkidir (3242); fotoğrafın numarası olmaz.
export const malzemeBelgesiResimNo = (girilen: string | null | undefined, tur: BelgeTuru, kartResimNo: string | null | undefined): string | null =>
  girilen?.trim() || (tur === 'fotograf' ? null : kartResimNo?.trim() || null);

// CZ-19: kapak seçilmemişse küçük resim bu öncelikle seçilir; eşitse ilk bağlanan, o da eşitse küçük belge kimliği.
const TUR_ONCELIGI: Readonly<Partial<Record<BelgeTuru, number>>> = { '3b-model': 0, fotograf: 1, 'teknik-resim': 2 };
const oncelik = (tur: BelgeTuru): number => TUR_ONCELIGI[tur] ?? 3;

// Revizyon ve resim numarası büyük-küçük harf ve kenar boşluğu gözetmeden karşılaştırılır.
export const anahtarMetni = (m: string | null | undefined): string | null => {
  const k = m?.trim().toLocaleUpperCase('tr-TR');
  return k ? k : null;
};

// 2138-2: ekranda gösterilen revizyon kodu. Merkezin harfi yükleme sırasıdır, gösterilmez; kod antet revizyonudur, yoksa bağlı
// malzeme kartlarının revizyonu (4013: kartın bugünkü kodu yalnız yayındaki revizyona yazılır; bkz. revizyonKodu). Kartlar farklı revizyon taşıyorsa hangisinin geçerli olduğu bilinmez, kod null kalır.
export function kartRevizyonu(revizyonlar: readonly (string | null)[]): string | null {
  const farkli = new Map<string, string>();
  for (const r of revizyonlar) {
    const k = anahtarMetni(r);
    if (k !== null && r !== null && !farkli.has(k)) farkli.set(k, r.trim());
  }
  return farkli.size === 1 ? [...farkli.values()][0] ?? null : null;
}

// 4013: kart bugünkü parça revizyonunu taşır; antetsiz eski ya da taslak revizyona yazılırsa iki farklı revizyon aynı kodla görünür.
// Bu yüzden kartın kodu yalnız yayındaki revizyona düşer; antetsiz öbür revizyonların kodu bilinmez (null).
export function revizyonKodu(antetRev: string | null | undefined, kartRev: string | null | undefined, durum: RevizyonDurumu): string | null {
  return antetRev?.trim() || (durum === 'yayinda' ? kartRev?.trim() : null) || null;
}

export interface AdayRevizyon {
  id: number;
  durum: RevizyonDurumu;
  sira: number;
  antetRev: string | null;
  kareSayisi: number;
}
export interface AdayBelge {
  belgeId: number;
  tur: BelgeTuru;
  resimNo: string | null;
  kapak: boolean;
  // Bağın eklenme zamanı (ISO metin; sıralama için).
  eklendi: string;
  revizyonlar: readonly AdayRevizyon[];
}
export interface KartAnahtari {
  resimNo: string | null;
  revizyon: string | null;
}
export interface KucukResimSecimi {
  belgeId: number;
  revizyonId: number;
  sira: number;
  antetRev: string | null;
  kareSayisi: number;
  revUyumu: boolean | null;
  taslak: boolean;
}

// CZ-20: kaydın küçük resmi. Kapak, yoksa CZ-19 sırası; ilk resmi olan belge seçilir. Belgede antet revizyonu kartın revizyonuna
// uyan yayına girmiş (yayında ya da eski) revizyon, yoksa yayındaki revizyon gösterilir. 2138-1 a: kartla yalnız antet revizyonu
// karşılaştırılır; merkezin harfi (A, B) yükleme sırasıdır, parça revizyonu değildir (1608 a). Yayındakinin anteti kartınkinden
// farklıysa ya da resim numarası kartınkiyle çelişirse revUyumu false olur (resim yine gösterilir, ekran uyarır); anteti boşsa ya da
// kartta revizyon yoksa revizyon karşılaştırılmaz (null).
// Taslak yalnız 3B modelde ve belgenin yayına girmiş resimli revizyonu yokken seçilir (en yeni taslak, 1990 a); taslak=true döner,
// ekran işaretler. Taslakta revizyon karşılaştırması yapılmaz (null).
export function kucukResimSec(belgeler: readonly AdayBelge[], kart: KartAnahtari | null): KucukResimSecimi | null {
  const sirali = [...belgeler].sort((a, b) =>
    Number(b.kapak) - Number(a.kapak) || oncelik(a.tur) - oncelik(b.tur) || a.eklendi.localeCompare(b.eklendi) || a.belgeId - b.belgeId);
  const kartRev = anahtarMetni(kart?.revizyon);
  const kartResim = anahtarMetni(kart?.resimNo);
  for (const b of sirali) {
    const resimli = b.revizyonlar.filter((r) => r.durum !== 'taslak' && r.kareSayisi > 0);
    const yayinda = resimli.find((r) => r.durum === 'yayinda');
    const resimCeliskili = kartResim !== null && anahtarMetni(b.resimNo) !== null && anahtarMetni(b.resimNo) !== kartResim;
    const uyan = kartRev === null ? undefined
      : resimli.filter((r) => anahtarMetni(r.antetRev) === kartRev).sort((x, y) => y.sira - x.sira)[0];
    const secilen = uyan ?? yayinda;
    const revCeliskili = kartRev !== null && uyan === undefined && anahtarMetni(secilen?.antetRev) !== null;
    const uyum = resimCeliskili || revCeliskili ? false : uyan !== undefined ? true : null;
    if (secilen !== undefined) {
      return { belgeId: b.belgeId, revizyonId: secilen.id, sira: secilen.sira, antetRev: secilen.antetRev?.trim() || null, kareSayisi: secilen.kareSayisi, revUyumu: uyum, taslak: false };
    }
    if (resimli.length === 0 && taslakResimli(b.tur)) {
      const t = b.revizyonlar.filter((r) => r.durum === 'taslak' && r.kareSayisi > 0).sort((x, y) => y.sira - x.sira)[0];
      if (t !== undefined) {
        return { belgeId: b.belgeId, revizyonId: t.id, sira: t.sira, antetRev: t.antetRev?.trim() || null, kareSayisi: t.kareSayisi, revUyumu: resimCeliskili ? false : null, taslak: true };
      }
    }
  }
  return null;
}

// 4945: emrin ve atölyenin çizimi. Küçük resimden ayrı seçilir: önizleme üretilememiş yeni revizyon da çizimdir. Yayına girmiş revizyonu
// olmayan belge atlanır (taslak model yayındaki resmi gölgelemez). Aynı türde kapak, sonra kartın resim numarasıyla çelişmeyen, sonra ilk
// bağlanan. Teknik resmi ya da modeli bağlı kartta fotoğraf çizim sayılmaz; ikisi de yoksa küçük resmin belgesi kullanılır.
export const CIZIM_TURLERI: readonly BelgeTuru[] = ['teknik-resim', '3b-model'];
export function parcaCizimiSec(belgeler: readonly AdayBelge[], kart: KartAnahtari | null): number | null {
  const cizimler = belgeler.filter((b) => CIZIM_TURLERI.includes(b.tur));
  if (cizimler.length === 0) {
    const s = kucukResimSec(belgeler, kart);
    return s === null || s.taslak ? null : s.belgeId;
  }
  const kartResim = anahtarMetni(kart?.resimNo);
  const celisir = (b: AdayBelge): boolean => kartResim !== null && anahtarMetni(b.resimNo) !== null && anahtarMetni(b.resimNo) !== kartResim;
  return cizimler.filter((b) => b.revizyonlar.some((r) => r.durum !== 'taslak')).sort((a, b) =>
    CIZIM_TURLERI.indexOf(a.tur) - CIZIM_TURLERI.indexOf(b.tur) || Number(b.kapak) - Number(a.kapak) || Number(celisir(a)) - Number(celisir(b))
    || a.eklendi.localeCompare(b.eklendi) || a.belgeId - b.belgeId)[0]?.belgeId ?? null;
}

// 4951: revizyon yayınlanırsa açık emirlere ne olur. Belgeye sabit emir açıldığı revizyonda kalır. Yayından sonra bu belge kartın çizimi
// oluyorsa (`cizimiOlan`) kartın başka belgeye sabit emirleri de eskide kalır, seçilmemiş emirler yeni revizyonu basmaya başlar.
export interface AcikEmirCizimi { id: number; emirNo: string; malzemeNo: number | null; belgeId: number | null; revizyonId: number | null; kod: string | null }
export function yayinEtkisi(emirler: readonly AcikEmirCizimi[], belgeId: number, revizyonId: number, cizimiOlan: ReadonlySet<number>): {
  eskideKalan: { emirId: number; emirNo: string; revizyon: string | null }[]; secilmemis: { emirId: number; emirNo: string }[];
} {
  const kartin = (e: AcikEmirCizimi): boolean => e.malzemeNo !== null && cizimiOlan.has(e.malzemeNo);
  return {
    eskideKalan: emirler.filter((e) => e.revizyonId !== null && e.revizyonId !== revizyonId && (e.belgeId === belgeId || kartin(e)))
      .map((e) => ({ emirId: e.id, emirNo: e.emirNo, revizyon: e.kod })),
    secilmemis: emirler.filter((e) => e.revizyonId === null && kartin(e)).map((e) => ({ emirId: e.id, emirNo: e.emirNo })),
  };
}

// 3468-1: aynı dosya uyarısında çizimin satırı. Revizyon antetteki koduyla, yoksa harfiyle yazılır; arşivdeki belge "Arşivde".
const REVIZYON_DURUM_METNI: Record<RevizyonDurumu, string> = { taslak: 'Taslak', yayinda: 'Yayında', eski: 'Eski' };
export function ayniDosyaCizimYeri(r: {
  belgeId: number; ad: string; resimNo: string | null; aktif: boolean; sira: number; antetRev: string | null; durum: RevizyonDurumu;
}): AyniDosyaYeri {
  const rev = r.antetRev ?? revizyonHarfi(r.sira);
  return {
    kaynak: 'cizimler',
    baslik: r.ad,
    ayrinti: ['Çizim merkezi', `Rev ${rev}`, r.resimNo].filter((m): m is string => m !== null && m !== '').join(' · '),
    yol: `/cizimler/belge/${String(r.belgeId)}`,
    durum: r.aktif ? REVIZYON_DURUM_METNI[r.durum] : 'Arşivde',
  };
}

// 3468-2: türev bağı. Kaynak orijinal (türev değil), etkin ve revizyonu yayına girmiş olmalı; türevi olan belge türev olamaz
// (tek seviye; göçteki tetikleyici de aynı kuralı korur); türev kaynağıyla aynı belge türündedir (3609). Aynı belge yeniden bağlanabilir (kaynak revizyonu ya da kullanımı değişir).
export function turevReddi(t: {
  hedefId: number | null;
  hedefTur: BelgeTuru;
  hedefTurevSayisi: number;
  kaynak: { id: number; tur: BelgeTuru; aktif: boolean; turevMi: boolean } | null;
  revizyonDurumu: RevizyonDurumu | null;
}): keyof typeof ILETILER | null {
  if (t.kaynak === null) return 'turevKaynakYok';
  if (t.hedefId === t.kaynak.id) return 'turevKendisi';
  if (t.hedefTur !== t.kaynak.tur) return 'turevTuruFarkli';
  if (t.kaynak.turevMi) return 'turevinTurevi';
  if (!t.kaynak.aktif) return 'turevKaynakArsivde';
  if (t.revizyonDurumu === null) return 'turevRevizyonYok';
  if (t.revizyonDurumu === 'taslak') return 'turevRevizyonTaslak';
  if (t.hedefTurevSayisi > 0) return 'turevliBelge';
  return null;
}

// "Kaynağı eski": türevin çıktığı revizyon artık yayında değil. Türev kendiliğinden eskiye düşmez; eski revizyonla üretilen
// parçanın izi kalır, kullanıcı yenisini çıkarır.
export const kaynakEskiMi = (kaynakDurumu: RevizyonDurumu): boolean => kaynakDurumu !== 'yayinda';

// 3571 K2: başka modülün seçicisi merkezin okuma işlemiyle (uçlardaki OKUMA ile aynı liste) açılır; yetkisiz kişiye liste de dönmez.
export const CIZIM_OKUYAN_ISLEMLER = ['sayfa.cizimler', 'belge-merkezi.oku'] as const;
export const cizimOkurMu = (islemler: readonly string[]): boolean => CIZIM_OKUYAN_ISLEMLER.some((i) => islemler.includes(i));

// 4854: liste satırının önizlemesi gösterilen revizyonundur (yayındaki, yoksa son taslak). Karesi yoksa null: eski revizyonun resmi
// güncel çizim sanılmasın.
export function satirOnizlemesi(
  s: { yayindakiRevizyonId: number | null; sonRevizyonId: number }, kareli: ReadonlySet<number>,
): { revizyonId: number; taslak: boolean } | null {
  const revizyonId = s.yayindakiRevizyonId ?? s.sonRevizyonId;
  return kareli.has(revizyonId) ? { revizyonId, taslak: s.yayindakiRevizyonId === null } : null;
}

// 4966: 3B modelin yayını bekliyor mu; revizyon durumları yeniden eskiye. Yayındakinden sonra eklenen taslak da bekler.
export const modelYayinBekliyorMu = (aktif: boolean, durumlar: readonly RevizyonDurumu[]): boolean => aktif && durumlar[0] === 'taslak';
