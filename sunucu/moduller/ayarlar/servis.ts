import { crc32 } from 'node:zlib';
import type { Db } from '#cekirdek/db.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import { bulunamadi, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import { AYAR_ANAHTARLARI, AYAR_TANIMLARI, ayarAnahtariMi, ayarTanimi } from '#paylasilan/ayarlar.ts';
import { donemAnahtari, numaraDonemi, numaraKur } from '#paylasilan/numara.ts';
import type { AyarAnahtari, AyarDegeri, NumaraAnahtari } from '#paylasilan/ayarlar.ts';
import { IKINCI_MENULER, KAPATILABILIR_YOLLAR, SAYFALAR, menudeGorunur } from '#paylasilan/sayfalar.ts';
import { tarihAraliginiCoz } from '#paylasilan/tarih-araligi.ts';
import { ETKILER, gorunumCevabi, isAkisiSemasi, kurumLogosuSemasi, uzunKalipReddi, type Etki } from '#paylasilan/sozlesme/ayarlar.ts';
import type { IsAkisiTanimi, IsAkislariCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { FirmaKodlariCevabi, FirmaKodu, FirmaKoduDuzenleGovdesi, FirmaKoduEkleGovdesi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { Ayar, AyarlarCevabi, GirisSesiCevabi, NumaraSayaclariCevabi, GorunumCevabi, KapaliSayfalarCevabi, KarsilamaCevabi, KurumCevabi, KurumLogosuCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { izleriEkle } from '../kisiler/disari.ts';
import { ayarDegistiBildir } from './ayar-olaylari.ts';
import { beklenenTutarMi, degeriDogrula, gecerliDeger, isAkisiHatasi, listeDegeri, numaraSayacGorunumu, oncekiDeger } from './kurallar.ts';
import {
  ayarDegeriniOku, ayarDegeriniSil, ayarDegeriniYaz, ayarDegerleriniOku, ayarGuncellemeleriniOku, ayarKilitle, firmaKoduEkle as firmaKoduSatiriEkle, firmaKoduGuncelle,
  firmaKoduIdIleOku, firmaKoduIzleri, firmaKoduOku, firmaKodlariniKilitle, firmaKodlariniOku, numaraSayaclariniOku, sayacArtir, simdikiYilAy, varsayilanFirmaKoduOku, varsayilaniBirak,
} from './sorgular.ts';

const DEGISTIR_YOLU = '/ayarlar/:anahtar/degistir';

// Değer kurallardan doğrulanmış gelir; türü tanımın türüyle aynıdır. Geçersiz ayarın değeri yoktur (null).
function ayarGorunumu(anahtar: AyarAnahtari, deger: boolean | number | string | null, gecersiz = false): Ayar {
  const tanim = ayarTanimi(anahtar);
  const ortak = {
    anahtar, baslik: tanim.baslik, aciklama: tanim.aciklama, ...(gecersiz ? { gecersiz: true as const } : {}),
    ...(tanim.degistirenEkran === undefined ? {} : { degistirenEkran: tanim.degistirenEkran }),
  };
  if (tanim.tur === 'boolean') return { ...ortak, tur: 'boolean', deger: gecersiz ? null : deger === true, varsayilan: tanim.varsayilan };
  if (tanim.tur === 'metin') {
    return {
      ...ortak, tur: 'metin', deger: typeof deger === 'string' && !gecersiz ? deger : null, varsayilan: tanim.varsayilan, enUzun: tanim.enUzun,
      ...(tanim.bosOlabilir === true ? { bosOlabilir: true as const } : {}), ...(tanim.bicim === undefined ? {} : { bicim: tanim.bicim }),
    };
  }
  if (tanim.tur === 'secim') {
    return {
      ...ortak, tur: 'secim', deger: typeof deger === 'string' && !gecersiz ? deger : null, varsayilan: tanim.varsayilan,
      secenekler: tanim.secenekler.map((s) => ({ ...s })),
    };
  }
  if (tanim.tur === 'numara') {
    return { ...ortak, tur: 'numara', deger: typeof deger === 'string' ? deger : null, varsayilan: tanim.varsayilan, alanlar: [...tanim.alanlar] };
  }
  return {
    ...ortak, tur: 'sayi', deger: typeof deger === 'number' ? deger : null, varsayilan: tanim.varsayilan,
    enAz: tanim.enAz, enCok: tanim.enCok, ondalik: tanim.ondalik, ...('bicim' in tanim ? { bicim: tanim.bicim } : {}),
  };
}

export async function sistemAyariOku<A extends AyarAnahtari>(db: Db, anahtar: A): Promise<AyarDegeri<A>> {
  return gecerliDeger(anahtar, await ayarDegeriniOku(db, anahtar));
}

// Bir numaraya varılmadan bu kadar dolu numara atlanırsa kalıp ya da sayaç bozuktur; sonsuz döngü yerine hata.
const ATLAMA_EN_COK = 10_000;

export interface NumaraIstegi {
  // Kalıptaki belge alanlarının değeri (tanımın `alanlar` listesindekiler); boş alan numaradan düşer.
  alanlar?: Readonly<Record<string, string | null | undefined>>;
  // Numara o belgede kullanılıyor mu: kalıp değişince yeni numara eski bir numarayla çakışabilir, çakışan atlanır.
  varMi: (no: string) => Promise<boolean>;
}

// Numarayı isteyen modülün işleminde çalışır: sayaç satırı işlem bitene kadar kilitli kalır, aynı anda iki kayıt aynı
// sırayı alamaz; kayıt geri alınırsa sıra da geri alınır.
// 3399 a: kalıpta {FIRMA} varsa boş firma kodu varsayılan koda döner ve sayaç firma başına ayrı yürür.
async function numaraKurali(db: Db, anahtar: NumaraAnahtari, istek: Pick<NumaraIstegi, 'alanlar'>) {
  const kalip = await sistemAyariOku(db, anahtar);
  const { yil, ay } = await simdikiYilAy(db);
  const firmali = kalip.includes('{FIRMA}');
  const firma = firmali ? (istek.alanlar?.['FIRMA']?.trim() || (await varsayilanFirmaKoduOku(db)) || '') : '';
  const alanlar = firmali ? { ...istek.alanlar, FIRMA: firma } : istek.alanlar;
  // 4612 a: tanımın ayrı sayaç alanı kalıptaysa sayaç o değer başına yürür ({ONEK}); {FIRMA} varsa firma önceliklidir.
  const tanim = ayarTanimi(anahtar);
  const ayri = tanim.tur === 'numara' && 'ayriSayacAlani' in tanim ? tanim.ayriSayacAlani : undefined;
  const ayirici = firmali ? firma : ayri !== undefined && kalip.includes(`{${ayri}}`) ? (istek.alanlar?.[ayri]?.trim() ?? '') : '';
  return { donem: donemAnahtari(numaraDonemi(kalip), yil, ay), ayirici, kur: (sira: number) => numaraKur(kalip, { yil, ay, sira, ...(alanlar === undefined ? {} : { alanlar }) }) };
}

export async function numaraAl(db: Db, anahtar: NumaraAnahtari, istek: NumaraIstegi): Promise<string> {
  const { donem, ayirici, kur } = await numaraKurali(db, anahtar, istek);
  for (let i = 0; i < ATLAMA_EN_COK; i += 1) {
    const no = kur(await sayacArtir(db, anahtar, donem, ayirici));
    if (!(await istek.varMi(no))) return no;
  }
  throw new Error(`Numara üretilemedi: ${anahtar} kalıbında ${ATLAMA_EN_COK} dolu numara atlandı.`);
}

// 5450: sayacı ilerletmeden sıradaki numara; bilgidir, kayıt sırasında başka biri alabilir. Art arda çok dolu numara varsa null.
const ONGORU_EN_COK = 20;
export async function siradakiNumara(db: Db, anahtar: NumaraAnahtari, istek: NumaraIstegi): Promise<string | null> {
  const { donem, ayirici, kur } = await numaraKurali(db, anahtar, istek);
  const son = (await numaraSayaclariniOku(db, [anahtar], [donem])).find((x) => x.firmaKodu === ayirici)?.sonSira ?? 0;
  for (let i = 1; i <= ONGORU_EN_COK; i += 1) {
    const no = kur(son + i);
    if (!(await istek.varMi(no))) return no;
  }
  return null;
}

// 4612 a: sayaçsız sabit numara (yıllık genel proje, 26-IDR-GEN). Kalıptaki sayacın yerine ek yazılır; sayaç ilerlemez.
export async function sabitNumara(db: Db, anahtar: NumaraAnahtari, alanlar: Readonly<Record<string, string>>, ek: string): Promise<string> {
  const kalip = await sistemAyariOku(db, anahtar);
  const { yil, ay } = await simdikiYilAy(db);
  return numaraKur(kalip.replace(/\{SAYAC:\d+\}/, '\u0000'), { yil, ay, sira: 0, alanlar }).replace('\u0000', ek);
}

// 3747: her numara kalıbının kayıtlı kalıba göre bu dönemdeki sayaçları; okunamayan kalıp varsayılana dönmez, satırı sayaçsız gelir.
export async function numaraSayaclari(db: Db): Promise<NumaraSayaclariCevabi> {
  const saklananlar = await ayarDegerleriniOku(db);
  const { yil, ay } = await simdikiYilAy(db);
  const kaliplar = AYAR_ANAHTARLARI.flatMap((anahtar) => {
    const tanim = ayarTanimi(anahtar);
    if (tanim.tur !== 'numara') return [];
    const { deger } = listeDegeri(anahtar, saklananlar.find((s) => s.anahtar === anahtar) ?? null);
    return [{ anahtar, modul: tanim.modul, kalip: typeof deger === 'string' ? deger : null }];
  });
  const gorunum = numaraSayacGorunumu(kaliplar, [], yil, ay);
  const satirlar = await numaraSayaclariniOku(db, gorunum.map((g) => g.anahtar), gorunum.map((g) => g.donem));
  return { yil, ay, numaralar: numaraSayacGorunumu(kaliplar, satirlar, yil, ay).map(({ donem: _donem, ...n }) => n) };
}

// Ek yazma işlemi olmayan kişiye ayar salt okunur gider (4119): ekran düzenleme denetimi göstermez, uç zaten 403 verir.
const YAZMA_YETKISI_YOK_METNI = 'güvenlik yöneticisi yetkisi gerekir';

export async function ayarlariListele(db: Db, islemler: readonly string[]): Promise<AyarlarCevabi> {
  const saklananlar = await ayarDegerleriniOku(db);
  return {
    ayarlar: AYAR_ANAHTARLARI.map((anahtar) => {
      const { deger, gecersiz } = listeDegeri(anahtar, saklananlar.find((s) => s.anahtar === anahtar) ?? null);
      const ayar = ayarGorunumu(anahtar, deger, gecersiz);
      const gerekli = ayarTanimi(anahtar).yazmaIslemi;
      return gerekli === undefined || islemler.includes(gerekli) || ayar.degistirenEkran !== undefined ? ayar : { ...ayar, degistirenEkran: YAZMA_YETKISI_YOK_METNI };
    }),
  };
}

// Seçilen ayarların görünümü ve son değiştireni: ayarı gösteren modülün kendi ekranı için (yetkiyi çağıran modül uçta denetler).
export interface AyarSonu { ayar: Ayar; guncelleyenKisiId: number | null; zaman: string | null }
export async function ayarSonlari(db: Db, anahtarlar: readonly AyarAnahtari[]): Promise<AyarSonu[]> {
  const saklananlar = await ayarDegerleriniOku(db);
  const sonlar = await ayarGuncellemeleriniOku(db, anahtarlar);
  return anahtarlar.map((anahtar) => {
    const { deger, gecersiz } = listeDegeri(anahtar, saklananlar.find((s) => s.anahtar === anahtar) ?? null);
    const son = sonlar.find((x) => x.anahtar === anahtar);
    return { ayar: ayarGorunumu(anahtar, deger, gecersiz), guncelleyenKisiId: son?.kisiId ?? null, zaman: son?.zaman ?? null };
  });
}

// Kabuğun her oturumda okuduğu karşılama ayarları; liste ucunun yazma yetkisini istemeden yalnız bunlar verilir.
// Saat boşsa tanımdaki varsayılan geçer: karşılama hiçbir zaman saatsiz kalmaz. Gündüz mü gece mi, kişinin saatiyle istemci seçer.
export async function karsilamaOku(db: Db): Promise<KarsilamaCevabi> {
  const gunduz = await sistemAyariOku(db, 'kabuk.gunduz-baslangic');
  const gece = await sistemAyariOku(db, 'kabuk.gece-baslangic');
  return {
    acik: await sistemAyariOku(db, 'kabuk.karsilama'),
    metin: await sistemAyariOku(db, 'kabuk.karsilama-metni'),
    geceMetni: await sistemAyariOku(db, 'kabuk.karsilama-gece-metni'),
    gunduzBaslangic: gunduz ?? AYAR_TANIMLARI['kabuk.gunduz-baslangic'].varsayilan,
    geceBaslangic: gece ?? AYAR_TANIMLARI['kabuk.gece-baslangic'].varsayilan,
    sozAcik: await sistemAyariOku(db, 'kabuk.karsilama-soz'),
    gunNotuAcik: await sistemAyariOku(db, 'kabuk.karsilama-gun-notu'),
    ramazanBayrami: tarihAraliginiCoz(await sistemAyariOku(db, 'kabuk.karsilama-ramazan')).aralik,
    kurbanBayrami: tarihAraliginiCoz(await sistemAyariOku(db, 'kabuk.karsilama-kurban')).aralik,
  };
}

// Sorgular sırayla: aynı istemciye eşzamanlı sorgu verilmez.
async function etkileriOku(db: Db): Promise<NonNullable<GorunumCevabi['etkiler']>> {
  const etkiler = {} as Record<Etki, boolean>;
  for (const e of ETKILER) etkiler[e] = await sistemAyariOku(db, `kabuk.etki-${e}`);
  return etkiler;
}

// Değer tanımın seçeneklerinden gelir; seçenek listesi sözleşmedeki listeyle aynıdır (paylasilan testi denetler).
export async function gorunumOku(db: Db): Promise<GorunumCevabi> {
  return gorunumCevabi.parse({
    hareket: await sistemAyariOku(db, 'kabuk.hareket'),
    acilis: await sistemAyariOku(db, 'kabuk.acilis'),
    acilisSuresi: await sistemAyariOku(db, 'kabuk.acilis-suresi'),
    gecisHizi: await sistemAyariOku(db, 'kabuk.gecis-hizi'),
    etkiler: await etkileriOku(db),
  });
}

export async function kurumOku(db: Db): Promise<KurumCevabi> {
  return { ad: await sistemAyariOku(db, 'kabuk.kurum-adi') };
}

// Düzey listeden seçilen yüzdedir (metin); cevapta sayıdır. Okunamazsa tanımdaki varsayılan geçer.
export async function girisSesiOku(db: Db): Promise<GirisSesiCevabi> {
  const duzey = Number(await sistemAyariOku(db, 'kabuk.giris-sesi-duzeyi') ?? AYAR_TANIMLARI['kabuk.giris-sesi-duzeyi'].varsayilan);
  return { acik: await sistemAyariOku(db, 'kabuk.giris-sesi'), duzey: Number.isFinite(duzey) ? duzey : Number(AYAR_TANIMLARI['kabuk.giris-sesi-duzeyi'].varsayilan) };
}

const KAPALI_SAYFALAR_ANAHTARI = 'kabuk.kapali-sayfalar';

// Koddan kalkmış sayfanın yolu saklı kalsa da verilmez: bilinmeyen yol hiçbir şeyi kapatmaz.
export async function kapaliSayfalariOku(db: Db): Promise<KapaliSayfalarCevabi> {
  const saklanan = await ayarDegeriniOku(db, KAPALI_SAYFALAR_ANAHTARI);
  const liste: unknown[] = Array.isArray(saklanan?.deger) ? saklanan.deger : [];
  return { kapali: KAPATILABILIR_YOLLAR.filter((yol) => liste.includes(yol)) };
}

// Kapatma ayar tanımı değildir: listede görünmez, genel değiştirme ucu yazamaz. Boş liste satırı siler.
// Yeni liste kilitten sonra saklanandan kurulur: aynı anda iki değiştirme birbirinin sayfasını geri almaz.
export async function kapaliSayfalariDegistir(db: Db, kisiId: number, yol: string, kapat: boolean): Promise<KapaliSayfalarCevabi> {
  if (!KAPATILABILIR_YOLLAR.includes(yol)) throw dogrulama(`Bu sayfa kapatılamaz: ${yol}`, 'yol');
  await ayarKilitle(db, KAPALI_SAYFALAR_ANAHTARI);
  const eski = (await kapaliSayfalariOku(db)).kapali;
  const yeni = KAPATILABILIR_YOLLAR.filter((y) => (y === yol ? kapat : eski.includes(y)));
  if (eski.length === yeni.length && eski.every((y, i) => y === yeni[i])) return { kapali: yeni };
  if (yeni.length === 0) await ayarDegeriniSil(db, KAPALI_SAYFALAR_ANAHTARI);
  else await ayarDegeriniYaz(db, KAPALI_SAYFALAR_ANAHTARI, yeni, kisiId);
  // Uç katmanının kaydı yalnız yeni listeyi taşır; hangi sayfanın açılıp kapandığı eskisiyle okunur.
  await denetimYaz(db, {
    kisiId, yontem: 'POST', yol: '/kapali-sayfalar/degistir', parametre: {}, govde: { eski, yeni }, modul: 'ayarlar', yetki: 'ayarlar.yaz',
  });
  return { kapali: yeni };
}

const IS_AKISLARI_ANAHTARI = 'kabuk.is-akislari';
const IS_AKISLARI_YOLU = '/is-akislari/degistir';

// Adım olabilecek yollar: menüde görünen sayfa kökleri ve ikinci menü maddeleri (parametresiz). İstemci seçiciyi aynı listeden kurar.
const ADIM_YOLLARI: ReadonlySet<string> = new Set([
  ...SAYFALAR.filter((s) => menudeGorunur(s)).map((s) => s.yol),
  ...IKINCI_MENULER.flatMap((m) => m.gruplar.flatMap((g) => g.maddeler.map((x) => x.yol))).filter((y) => /^\/[a-z0-9/-]*$/.test(y)),
]);

// Saklanan liste bugünkü şemaya uymuyorsa (eski biçim) varsayılan geçer: bozuk tanım haritayı boşaltmaz.
export async function isAkislariniOku(db: Db): Promise<IsAkislariCevabi> {
  const saklanan = await ayarDegeriniOku(db, IS_AKISLARI_ANAHTARI);
  const sonuc = isAkisiSemasi.array().safeParse(saklanan?.deger);
  return { akislar: saklanan !== null && sonuc.success ? sonuc.data : null };
}

// Liste bütün yazılır; beklenen kilitten sonra saklananla karşılaştırılır: arada kaydeden yöneticinin işi ezilmez.
export async function isAkislariniDegistir(db: Db, kisiId: number, govde: { akislar: IsAkisiTanimi[] | null; beklenen: IsAkisiTanimi[] | null }): Promise<IsAkislariCevabi> {
  if (govde.akislar !== null) {
    const hata = isAkisiHatasi(govde.akislar, ADIM_YOLLARI);
    if (hata !== null) throw dogrulama(hata.hata, hata.alan);
  }
  await ayarKilitle(db, IS_AKISLARI_ANAHTARI);
  const eski = (await isAkislariniOku(db)).akislar;
  if (JSON.stringify(eski) !== JSON.stringify(govde.beklenen)) throw eskiSurum();
  if (JSON.stringify(eski) === JSON.stringify(govde.akislar)) return { akislar: eski };
  if (govde.akislar === null) await ayarDegeriniSil(db, IS_AKISLARI_ANAHTARI);
  else await ayarDegeriniYaz(db, IS_AKISLARI_ANAHTARI, govde.akislar, kisiId);
  await denetimYaz(db, {
    kisiId, yontem: 'POST', yol: IS_AKISLARI_YOLU, parametre: {}, govde: { eski, yeni: govde.akislar }, modul: 'ayarlar', yetki: 'ayarlar.yaz',
  });
  return { akislar: govde.akislar };
}

// Ayarı kendi ekranından değiştiren modülün komutu (2122-5 a): değişiklik kaydı o modülün yolu ve yetkisiyle düşer.
export interface AyarKaynagi {
  modul: string;
  yol: string;
  yetki: string;
}

// Tanımı ayrıca işlem isteyen ayar (güvenlik ayarları: guvenlik.yonet) yalnız o işlemi olan kişiye yazılır; ret yetki reddidir.
export function ayarYazmaYetkisiniDenetle(islemler: readonly string[], anahtar: string): void {
  if (!ayarAnahtariMi(anahtar)) return;
  const gerekli = ayarTanimi(anahtar).yazmaIslemi;
  if (gerekli !== undefined && !islemler.includes(gerekli)) throw yetkiYok('Bu ayarı değiştirme yetkiniz yok.');
}

export async function ayarDegistir(db: Db, kisiId: number, anahtar: string, ham: unknown, beklenen?: unknown, kaynak?: AyarKaynagi): Promise<Ayar> {
  if (!ayarAnahtariMi(anahtar)) throw bulunamadi('Bu ayar artık yok. Sayfayı yenileyin.');
  // 3168: başka kayıtlarla birlikte değişmesi gereken ayarı yalnız sahibi modülün komutu yazar.
  const ekran = ayarTanimi(anahtar).degistirenEkran;
  if (kaynak === undefined && ekran !== undefined) throw gecersiz(`Bu ayar ${ekran} ekranından değiştirilir.`);
  const sonuc = degeriDogrula(anahtar, ham);
  if ('hata' in sonuc) throw dogrulama(sonuc.hata, 'deger');
  const yeni = sonuc.deger;
  const tanim = ayarTanimi(anahtar);
  const uzun = tanim.tur === 'numara' && tanim.yazimdaEnUzun !== undefined ? uzunKalipReddi(String(yeni), tanim.yazimdaEnUzun) : null;
  if (uzun !== null) throw dogrulama(uzun, 'deger');
  // Eski değer kilitten sonra okunur: aynı anda iki değiştirmede ikincinin kaydı birincinin yazdığını eski değer olarak taşır.
  await ayarKilitle(db, anahtar);
  const saklanan = await ayarDegeriniOku(db, anahtar);
  const eski = oncekiDeger(anahtar, saklanan);
  // Değişmeyen değer değişiklik değildir: satır da değişiklik kaydı da yazılmaz.
  if (eski !== yeni) {
    // Ekran listede gördüğünü gönderir; karşılaştırma da listenin göstereceği değerle yapılır.
    const liste = listeDegeri(anahtar, saklanan);
    if (!beklenenTutarMi(ayarGorunumu(anahtar, liste.deger, liste.gecersiz).deger, beklenen)) throw eskiSurum();
    await ayarDegeriniYaz(db, anahtar, yeni, kisiId);
    // Uç katmanının kendi kaydı yalnız komutu ve yeni değeri taşır; eski değer burada bilinir.
    await denetimYaz(db, {
      kisiId, yontem: 'POST', yol: kaynak?.yol ?? DEGISTIR_YOLU, parametre: { anahtar }, govde: { eski, yeni },
      modul: kaynak?.modul ?? 'ayarlar', yetki: kaynak?.yetki ?? 'ayarlar.yaz',
    });
    await ayarDegistiBildir(db, { anahtar, kisiId });
  }
  return ayarGorunumu(anahtar, yeni);
}

// Modül yalnız kendi ayarını (tanımdaki `modul`) kendi komutundan değiştirir; başka modülün ayarı reddedilir.
export async function modulAyariDegistir<A extends AyarAnahtari>(
  db: Db, kisiId: number, anahtar: A, deger: AyarDegeri<A>, beklenen: AyarDegeri<A>, kaynak: AyarKaynagi,
): Promise<AyarDegeri<A>> {
  if (ayarTanimi(anahtar).modul !== kaynak.modul) throw new Error(`${kaynak.modul} modülü ${anahtar} ayarını değiştiremez.`);
  await ayarDegistir(db, kisiId, anahtar, deger, beklenen, kaynak);
  return sistemAyariOku(db, anahtar);
}

// Logo ayar tanımı değildir (açık-kapalı ya da sayı değil): ayar listesinde görünmez, genel değiştirme ucu ona yazamaz.
const LOGO_ANAHTARI = 'kabuk.logo';

export async function kurumLogosuOku(db: Db): Promise<KurumLogosuCevabi> {
  const saklanan = await ayarDegeriniOku(db, LOGO_ANAHTARI);
  if (saklanan === null) return { logo: null };
  const sonuc = kurumLogosuSemasi.safeParse(saklanan.deger);
  // Biçime uymayan saklanan değer kabuğa resim olarak verilmez; yeniden yüklemek onarır.
  return { logo: sonuc.success ? sonuc.data : null };
}

// Giriş ekranının logosu (kullanıcı kararı 2026-10-14): logo ucu oturumlu kalır; yükleme, değiştirme ve silme görselin bir kopyasını
// ayrı kayda yazar. Oturumsuz okunan tek şey bu kopyadır; başka ayar ya da veri ondan çıkmaz.
const GIRIS_LOGOSU_ANAHTARI = 'kabuk.giris-logosu';
const LOGO_VERISI = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/;

// Logo giriş ekranından oturumsuz dağıtılır: yalnız tarayıcıda yeniden çizilmiş temiz PNG alınır. Parçalar tek tek
// denetlenir; metin ve üst veri parçası, bozuk sağlama, IEND'den sonra eklenmiş bayt ve sınırı aşan en ya da boy reddedilir.
const PNG_IMZASI = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_PARCALARI = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'pHYs', 'iCCP', 'bKGD']);
export const LOGO_EN_COK_KENAR = 2048;

export function temizPngHatasi(logo: string): string | null {
  const parca = /^data:image\/png;base64,(.+)$/.exec(logo);
  if (parca === null) return 'Logo PNG olarak gönderilmeli.';
  const b = Buffer.from(parca[1] ?? '', 'base64');
  if (!b.subarray(0, 8).equals(PNG_IMZASI)) return 'Dosyanın içeriği PNG resmi değil.';
  let i = 8, ilk = true;
  while (i + 12 <= b.length) {
    const uzunluk = b.readUInt32BE(i), tur = b.subarray(i + 4, i + 8).toString('latin1'), son = i + 12 + uzunluk;
    if (son > b.length) return 'PNG dosyası eksik.';
    if (ilk !== (tur === 'IHDR')) return 'PNG dosyası IHDR ile başlamalı.';
    if (!PNG_PARCALARI.has(tur)) return `PNG dosyasında izin verilmeyen parça var: ${tur}.`;
    if (crc32(b.subarray(i + 4, i + 8 + uzunluk)) !== b.readUInt32BE(i + 8 + uzunluk)) return 'PNG dosyası bozuk.';
    if (tur === 'IHDR') {
      const en = b.readUInt32BE(i + 8), boy = b.readUInt32BE(i + 12);
      if (en < 1 || boy < 1 || en > LOGO_EN_COK_KENAR || boy > LOGO_EN_COK_KENAR) return `Logo en çok ${String(LOGO_EN_COK_KENAR)} piksel olabilir.`;
    }
    if (tur === 'IEND') return son === b.length ? null : 'PNG dosyasının sonuna veri eklenmiş.';
    ilk = false;
    i = son;
  }
  return 'PNG dosyası eksik.';
}

export async function kurumLogosuDegistir(db: Db, kisiId: number, logo: string | null): Promise<KurumLogosuCevabi> {
  const hata = logo === null ? null : temizPngHatasi(logo);
  if (hata !== null) throw dogrulama(hata, 'logo');
  await ayarKilitle(db, LOGO_ANAHTARI);
  if (logo === null) {
    await ayarDegeriniSil(db, LOGO_ANAHTARI);
    await ayarDegeriniSil(db, GIRIS_LOGOSU_ANAHTARI);
  } else {
    await ayarDegeriniYaz(db, LOGO_ANAHTARI, logo, kisiId);
    await ayarDegeriniYaz(db, GIRIS_LOGOSU_ANAHTARI, logo, kisiId);
  }
  return { logo };
}

// Kopya yoksa ya da biçime uymuyorsa logo yoktur (null, 204); giriş ekranı onsuz çizilir. Dosya adı sabittir; cevap yalnız
// görseli taşır, önbelleğe alınmaz (no-store): logo değişince giriş ekranı yenisini görür.
export async function girisLogosuOku(db: Db): Promise<IkiliCevap | null> {
  const saklanan = await ayarDegeriniOku(db, GIRIS_LOGOSU_ANAHTARI);
  const sonuc = kurumLogosuSemasi.safeParse(saklanan?.deger);
  const parca = sonuc.success ? LOGO_VERISI.exec(sonuc.data) : null;
  if (parca === null) return null;
  const [, tur = 'image/png', govde = ''] = parca;
  const veri = Buffer.from(govde, 'base64');
  return { tur, ad: `giris-logosu.${tur === 'image/jpeg' ? 'jpg' : tur.slice(6)}`, boyut: veri.length, akis: async function* () { yield veri; } };
}

// 3399 a: firma kodları. Okuma kodu seçen kayıtları yazanlara açıktır; yazma ayar yazma yetkisiyledir.
const FIRMA_KODU_YOK = 'Firma kodu bulunamadı.';
const FIRMA_KODU_KISITLARI = {
  ayar_firma_kodu_kod_tek: { ileti: 'Bu firma kodu zaten var.', alan: 'kod' },
  ayar_firma_kodu_kod_bicimi: { ileti: 'Firma kodu 2-5 büyük harf ya da rakam olmalı ve tür kısaltması olamaz.', alan: 'kod' },
  ayar_firma_kodu_varsayilan_aktif: { ileti: 'Varsayılan firma kodu pasif yapılamaz.', alan: 'aktif' },
} as const;

export async function firmaKodlari(db: Db): Promise<FirmaKodlariCevabi> {
  return { firmaKodlari: await izleriEkle(db, await firmaKodlariniOku(db), await firmaKoduIzleri(db)) };
}

export async function firmaKoduEkle(db: Db, kisiId: number, g: FirmaKoduEkleGovdesi): Promise<FirmaKodu> {
  await firmaKodlariniKilitle(db);
  // İlk kod kendiliğinden varsayılandır: {FIRMA}'lı kalıp boş kayıtta varsayılana döner.
  const varsayilan = g.varsayilan || (await varsayilanFirmaKoduOku(db)) === null;
  if (varsayilan) await varsayilaniBirak(db, null, kisiId);
  const satir = await kisitKorumali(FIRMA_KODU_KISITLARI, () => firmaKoduSatiriEkle(db, { kod: g.kod, ad: g.ad, varsayilan }, kisiId));
  if (satir === null) throw new Error('Firma kodu eklenemedi.');
  return satir;
}

export async function firmaKoduDuzenle(db: Db, kisiId: number, id: number, g: FirmaKoduDuzenleGovdesi): Promise<FirmaKodu> {
  await firmaKodlariniKilitle(db);
  const mevcut = await firmaKoduIdIleOku(db, id);
  if (mevcut === null) throw bulunamadi(FIRMA_KODU_YOK);
  if (mevcut.surum !== g.surum) throw eskiSurum();
  if (mevcut.varsayilan && !g.varsayilan) throw dogrulama('Varsayılanı kaldırmak için başka bir firma kodunu varsayılan yapın.', 'varsayilan');
  if (g.varsayilan && !g.aktif) throw dogrulama('Varsayılan firma kodu pasif yapılamaz; önce başka bir kodu varsayılan yapın.', 'aktif');
  if (g.varsayilan && !mevcut.varsayilan) await varsayilaniBirak(db, id, kisiId);
  return kisitKorumali(FIRMA_KODU_KISITLARI, () => surumluGuncelle({
    guncelle: () => firmaKoduGuncelle(db, id, { ad: g.ad, varsayilan: g.varsayilan, aktif: g.aktif }, g.surum, kisiId),
    varMi: async () => (await firmaKoduIdIleOku(db, id)) !== null,
    bulunamadiIletisi: FIRMA_KODU_YOK,
  }));
}

export function varsayilanFirmaKodu(db: Db): Promise<string | null> {
  return varsayilanFirmaKoduOku(db);
}

// Kayıt formunun gönderdiği seçim: boşsa varsayılan, doluysa listede ve aktif olmalı. Kod yoksa (liste boş) null.
// `eski` kaydın kayıtlı kodudur: pasife alınmış kod o kayıtta kalabilir, yeni seçilemez.
export async function firmaKoduSecimi(db: Db, secilen: string | null | undefined, alan: string, eski: string | null = null): Promise<string | null> {
  const kod = secilen?.trim().toUpperCase() || null;
  if (kod === null) return varsayilanFirmaKoduOku(db);
  if (kod === eski) return kod;
  const satir = await firmaKoduOku(db, kod);
  if (satir === null || !satir.aktif) throw dogrulama(`"${kod}" firma kodu Sistem Ayarları > Belge ve numaralar > Firma kodları listesinde aktif değil.`, alan);
  return satir.kod;
}

// Malzeme kartının stok kodu öneki için: kod listede var mı (pasif dahil). Eski kartın kodu pasife alınsa da tanınır.
export async function firmaKoduVarMi(db: Db, kod: string): Promise<boolean> {
  return (await firmaKoduOku(db, kod)) !== null;
}

export async function firmaKoduListesi(db: Db): Promise<string[]> {
  return (await firmaKodlariniOku(db)).map((f) => f.kod);
}

// Seçim listesi: aktif kodlar, kod ve adıyla (malzeme ekranı genel ayarla alır).
export async function firmaKoduSecenekleri(db: Db): Promise<{ kod: string; ad: string }[]> {
  return (await firmaKodlariniOku(db)).filter((f) => f.aktif).map((f) => ({ kod: f.kod, ad: f.ad }));
}
