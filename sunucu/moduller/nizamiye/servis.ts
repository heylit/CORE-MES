import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { UygulamaHatasi, bulunamadi, cokIstek, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { agAraliklariniCoz } from '#paylasilan/ag-araligi.ts';
import type {
  AcilDurumCevabi, BelirsizPersonel, BenimZiyaretcim, CikanPersonel, EvSahipleriCevabi, GecmisCevabi, KapiCevabi, Kart, KartlarCevabi, OnerilerCevabi, PdksAktarCevabi, PdksCihaz, PdksCihazAnahtarCevabi,
  PdksCihazHareketiCevabi, PdksCihazlarCevabi, PdksPersonel,
  Ziyaret, ZiyaretcilerimCevabi,
} from '#paylasilan/sozlesme/nizamiye.ts';
import { YOKLAMA_PLANLARI } from '#paylasilan/sozlesme/nizamiye.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { z } from 'zod';
import type {
  cikisGovdesi, girisGovdesi, habersizGovdesi, kartBildirGovdesi, kartEkleGovdesi, onKayitGovdesi, pdksAktarGovdesi, pdksCihazDurumGovdesi,
  pdksCihazEkleGovdesi, pdksCihazHareketiGovdesi,
} from '#paylasilan/sozlesme/nizamiye.ts';
import { numaraAl, sistemAyariOku } from '../ayarlar/disari.ts';
import { kisiAdlari, kisiSecenekleri } from '../kisiler/disari.ts';
import {
  KAPIDA_GECIKEN_EN_COK_SAAT, YOKLAMA_GERI_GUN, ayniGirisMi, cikisHatasi, geriAlma, girisHatasi, iptalHatasi, kartBildirHatasi, kartVerilemezse, kapidanGec, kimlikDogru, kimlikHatasi, onKayitZamaniHatasi, pdksCihazGovdesiniCoz,
  pdksDosyasiniCoz, personelKartNoDuzelt, personelKartOzeti, rafaAlmaHatasi, yoklamaGrubu, yoklamaPlani, yoklanacaklar, type KapiDurumu, type KisiPlani, type PdksSatiri,
} from './kurallar.ts';
import { anahtarDogruMu, anahtarOzeti, anahtarUret } from './anahtar.ts';
import { adresiSadelestir, cihazAgiOku, cihazAginda, hamSaklamaGunuOku, kurumIciAralikMi } from './ag.ts';
import * as sorgu from './sorgular.ts';
import type { KartSatiri, ZiyaretSatiri } from './sorgular.ts';

type Govde<S extends z.ZodTypeAny> = z.output<S>;

const ZIYARET_YOK = 'Ziyaret bulunamadı.';
const KART_YOK = 'Kart bulunamadı.';
const KART_KISITLARI = {
  nizamiye_kart_no_benzersiz: { ileti: 'Bu kart numarası rafta zaten var.', alan: 'kartNo' },
  nizamiye_ziyaret_kart_icerde: { ileti: 'Bu kart içerideki başka bir ziyaretçide.', alan: 'kartId' },
  nizamiye_ziyaret_ev_sahibi: { ileti: 'Ziyaret edilecek kişi bulunamadı.', alan: 'evSahibiKisiId' },
  nizamiye_ziyaret_kimlik_butun: { ileti: 'Kimlik hanesi yazıldıysa kimlik türü de seçilmeli.', alan: 'kimlikTuru' },
  nizamiye_ziyaret_kart: { ileti: 'Kart bulunamadı.', alan: 'kartId' },
} as const;

async function adlarlaDoldur(db: Db, satirlar: ZiyaretSatiri[]): Promise<Ziyaret[]> {
  const adlar = await kisiAdlari(db, satirlar.flatMap((s) => [s.evSahibiKisiId, s.girenKisiId ?? 0, s.cikaranKisiId ?? 0]).filter((id) => id > 0));
  return satirlar.map(({ girenKisiId, cikaranKisiId, ...s }) => ({
    ...s,
    evSahibiAd: adlar.get(s.evSahibiKisiId) ?? null,
    girenAd: girenKisiId === null ? null : (adlar.get(girenKisiId) ?? null),
    cikaranAd: cikaranKisiId === null ? null : (adlar.get(cikaranKisiId) ?? null),
  }));
}

async function ziyaretCevabi(db: Db, id: number): Promise<Ziyaret> {
  const satir = await sorgu.ziyaretOku(db, id);
  if (satir === null) throw bulunamadi(ZIYARET_YOK);
  return (await adlarlaDoldur(db, [satir]))[0]!;
}

async function kilitliZiyaret(db: Db, id: number, surum: number): Promise<ZiyaretSatiri> {
  const z = await sorgu.ziyaretKilitle(db, id);
  if (z === null) throw bulunamadi(ZIYARET_YOK);
  if (z.surum !== surum) throw eskiSurum();
  return z;
}

const ms = (zaman: string | null): number | null => (zaman === null ? null : Date.parse(zaman));
// Kullanıcının yazdığı metin LIKE deseni olarak değil, düz metin olarak aranır.
const desenKacir = (metin: string): string => metin.replace(/[\\%_]/g, (h) => `\\${h}`);

function kartGorunumu(k: KartSatiri): Kart {
  return {
    id: k.id, kartNo: k.kartNo, tur: k.tur, izinliBolge: k.izinliBolge, durumNotu: k.durumNotu, surum: k.surum,
    durum: k.ziyaretId !== null ? 'kullanimda' : k.kayitDurumu,
    ziyaret: k.ziyaretId === null ? null : { id: k.ziyaretId, ziyaretNo: k.ziyaretNo!, ad: k.ziyaretAd, giris: k.ziyaretGiris! },
  };
}

async function kartiVer(db: Db, kartId: number): Promise<void> {
  const kart = await sorgu.kartKilitle(db, kartId);
  const hata = kartVerilemezse(kart === null ? null : { durum: kart.kayitDurumu, icerideMi: kart.ziyaretId !== null, tur: kart.tur });
  if (hata !== null) throw gecersiz(hata);
}

async function ziyaretNoAl(db: Db): Promise<string> {
  return numaraAl(db, 'nizamiye.ziyaret-no', { varMi: (no) => sorgu.ziyaretNoVarMi(db, no) });
}

export async function kapi(db: Db): Promise<KapiCevabi> {
  return {
    simdi: await sorgu.simdi(db),
    beklenen: await adlarlaDoldur(db, await sorgu.beklenenleriOku(db, KAPIDA_GECIKEN_EN_COK_SAAT)),
    iceride: await adlarlaDoldur(db, await sorgu.icerdekileriOku(db)),
    bosKartlar: await sorgu.bosKartlariOku(db),
  };
}

export async function gecmis(db: Db, istek: { gun?: string | undefined; ara?: string | undefined }): Promise<GecmisCevabi> {
  const gun = istek.gun ?? (await sorgu.bugun(db));
  const ara = istek.ara === undefined || istek.ara === '' ? null : desenKacir(istek.ara);
  return { gun, ziyaretler: await adlarlaDoldur(db, await sorgu.gunKayitlariniOku(db, gun, ara)) };
}

// Vardiya nizamiyeden üst katmandadır (ADR 0006): kişinin vardiya saatleri ve iş günleri sunucu/kablolama/nizamiye.ts'nin bağladığı
// çözücülerden gelir. Bağ kurulmadıysa plan bilinmez.
interface PlanAraligi { baslangic: string; bitis: string }
export type YoklamaVardiyaCozucusu = (db: Db, kisiler: readonly { tur: 'kisi'; id: number }[], aralik: PlanAraligi) => Promise<ReadonlyMap<string,
  ReadonlyMap<string, { araliklar: readonly { baslangic: string; bitis: string }[] }> | null>>;
export type YoklamaIsGunuCozucusu = (db: Db, kisiIdleri: readonly number[], aralik: PlanAraligi) => Promise<ReadonlyMap<number, {
  gunler: readonly string[]; izinliGunler: readonly string[]; kaynak: string; vardiyaId: number | null;
}>>;
let vardiyaCozucu: YoklamaVardiyaCozucusu | null = null;
let isGunuCozucu: YoklamaIsGunuCozucusu | null = null;
export function yoklamaVardiyaCozucusu(c: YoklamaVardiyaCozucusu): void { vardiyaCozucu = c; }
export function yoklamaIsGunuCozucusu(c: YoklamaIsGunuCozucusu): void { isGunuCozucu = c; }
// İK'da çalışan personel, hesabı olmasa da (İK üst katmandadır, aynı ters bağ).
export type YoklamaPersonelCozucusu = (db: Db) => Promise<readonly { no: number; kisiId: number | null; ad: string; sicilNo: string | null }[]>;
let personelCozucu: YoklamaPersonelCozucusu | null = null;
export function yoklamaPersonelCozucusu(c: YoklamaPersonelCozucusu): void { personelCozucu = c; }

async function yoklamaPlanlari(db: Db, kisiIdleri: readonly number[], simdi: number): Promise<Map<number, KisiPlani>> {
  const planlar = new Map<number, KisiPlani>();
  if (vardiyaCozucu === null || isGunuCozucu === null || kisiIdleri.length === 0) return planlar;
  const aralik = { baslangic: tesisGunu(simdi - YOKLAMA_GERI_GUN * 86_400_000), bitis: tesisGunu(simdi) };
  const vardiyalar = await vardiyaCozucu(db, kisiIdleri.map((id) => ({ tur: 'kisi', id })), aralik);
  for (const [id, g] of await isGunuCozucu(db, kisiIdleri, aralik)) {
    // Hiçbir vardiya düzenine bağlı olmayan kişide tesisin genel iş günleri kişinin planı sayılmaz.
    if (g.kaynak === 'ik-ayari') continue;
    // Vardiyası seçilmemiş kişide takvim, iş merkezinin bütün vardiyalarını verir: kişinin saati bilinmez, yalnız günü bilinir.
    const takvim = vardiyalar.get(`kisi:${String(id)}`) ?? null;
    const saatler = [...(takvim?.values() ?? [])].filter((v) => v.araliklar.length > 0)
      .map((v) => ({ baslangic: Date.parse(v.araliklar[0]!.baslangic), bitis: Date.parse(v.araliklar.at(-1)!.bitis) }));
    planlar.set(id, { isGunleri: g.gunler, izinliGunler: g.izinliGunler, vardiyalar: g.vardiyaId === null || takvim === null ? null : saatler, olasiVardiyalar: saatler });
  }
  return planlar;
}

export async function acilDurum(db: Db, kullanici: Kullanici, gunluk: Pick<Gunluk, 'uyar'>): Promise<AcilDurumCevabi> {
  const zaman = await sorgu.simdi(db);
  const ziyaretler = await adlarlaDoldur(db, await sorgu.icerdekileriOku(db));
  const pdksSonAktarim = await sorgu.pdksSonAktarim(db);
  const eslesmeyenKayit = await sorgu.sonGunEslesmeyen(db);
  return { zaman, yazdiran: kullanici.ad, ziyaretler, pdksSonAktarim, eslesmeyenKayit, ...(await personelYoklamasi(db, Date.parse(zaman), gunluk)) };
}

// İpucu okumaları listeyi bekletmez: bozulan ya da bu sürede bitmeyen okuma olmadan liste gelir. Uç transaction dışıdır; içeride olsaydı
// tek veritabanı hatası sonraki bütün sorguları da düşürürdü.
const YOKLAMA_EK_OKUMA_MS = 2000;
async function sureli<T>(is: Promise<T>): Promise<T> {
  let sayac: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([is, new Promise<never>((_, red) => { sayac = setTimeout(() => { red(new Error('Okuma süresinde bitmedi')); }, YOKLAMA_EK_OKUMA_MS); })]);
  } finally {
    clearTimeout(sayac);
  }
}

// Her çalışan üç gruptan tam birine girer. Ne etkin hesabı ne çalışan İK kartı olan girmez: işten ayrılanın son girişi onu içeride göstermemeli.
async function personelYoklamasi(
  db: Db, simdi: number, gunluk: Pick<Gunluk, 'uyar'>,
): Promise<Pick<AcilDurumCevabi, 'personel' | 'belirsiz' | 'cikan' | 'planOkunamadi' | 'ikOkunamadi'>> {
  const sonlar = new Map((await sorgu.pdksSonHareketler(db)).map((h) => [h.kisiId, h]));
  const hesaplar = await kisiSecenekleri(db);
  const [calisanlar, ikOkunamadi] = await sureli(personelCozucu?.(db) ?? Promise.resolve([])).then((c) => [c, false] as const, (hata: unknown) => {
    gunluk.uyar('Acil durum listesi İK personeli olmadan verildi', hata);
    return [[], true] as const;
  });
  const kisiler = yoklanacaklar(hesaplar, calisanlar);
  const [planlar, planOkunamadi] = await sureli(yoklamaPlanlari(db, kisiler.flatMap((k) => k.kisiId ?? []), simdi)).then((p) => [p, false] as const, (hata: unknown) => {
    gunluk.uyar('Acil durum listesi vardiya planı olmadan verildi', hata);
    return [new Map<number, KisiPlani>(), true] as const;
  });
  const personel: PdksPersonel[] = [];
  const belirsiz: BelirsizPersonel[] = [];
  const cikan: CikanPersonel[] = [];
  for (const k of kisiler) {
    const son = k.kisiId === null ? null : sonlar.get(k.kisiId) ?? null;
    const plan = k.kisiId === null ? null : planlar.get(k.kisiId) ?? null;
    const grup = yoklamaGrubu(son === null ? null : { yon: son.yon, zaman: Date.parse(son.zaman) }, plan, simdi);
    if (grup === 'iceride') personel.push({ ...k, giris: son!.zaman });
    else if (grup === 'cikan') cikan.push({ ...k, cikis: son!.zaman });
    else belirsiz.push({ ...k, sonHareket: son === null ? null : { yon: son.yon, zaman: son.zaman }, plan: yoklamaPlani(plan, simdi) });
  }
  const sira = (b: BelirsizPersonel) => YOKLAMA_PLANLARI.indexOf(b.plan.durum);
  return { personel, belirsiz: belirsiz.sort((a, b) => sira(a) - sira(b)), cikan, planOkunamadi, ikOkunamadi };
}

// 243 a: sicil no etkin kişiyle eşleşir; eşleşmeyen ve okunamayan satır raporlanır, kalan satırlar yine alınır.
// Dosya aktarımı ve kart okuyucu aynı eşleştirmeyi kullanır: sicil no kişiye çevrilir, eşleşmeyen sicil ayrı sayılır.
async function sicilleEslestir(db: Db, satirlar: readonly PdksSatiri[]) {
  const sicil = new Map((await kisiSecenekleri(db)).flatMap((k) => (k.sicilNo === null ? [] : [[k.sicilNo, k.id] as const])));
  const eslesmeyen = new Set<string>();
  const hareketler = satirlar.flatMap((s) => {
    const kisiId = sicil.get(s.sicilNo);
    if (kisiId === undefined) { eslesmeyen.add(s.sicilNo); return []; }
    return [{ kisiId, zaman: new Date(s.zaman).toISOString(), yon: s.yon }];
  });
  return { hareketler, eslesmeyen };
}

export async function pdksAktar(db: Db, kullanici: Kullanici, g: Govde<typeof pdksAktarGovdesi>): Promise<PdksAktarCevabi> {
  const { satirlar, hatalar } = pdksDosyasiniCoz(g.metin, Date.parse(await sorgu.simdi(db)));
  if (satirlar.length === 0) throw gecersiz(hatalar.length > 0 ? `Dosyada okunur satır yok (ilk hata satır ${String(hatalar[0]!.satirNo)}: ${hatalar[0]!.neden})` : 'Dosyada satır yok.');
  const { hareketler, eslesmeyen } = await sicilleEslestir(db, satirlar);
  const yeni = await sorgu.pdksAktarimYaz(db, {
    dosyaAdi: g.dosyaAdi, aktaranKisiId: kullanici.id, satirSayisi: satirlar.length + hatalar.length, eslesmeyen: satirlar.length - hareketler.length,
  }, hareketler);
  return {
    satirSayisi: satirlar.length + hatalar.length, yeniHareket: yeni, zatenVardi: hareketler.length - yeni,
    eslesmeyenSicil: [...eslesmeyen].sort().slice(0, 50), hatalar: hatalar.slice(0, 50),
  };
}

// Yanlış yazılmış ağ ya da saklama değişkeni sunucuyu açılışta durdurur; istek anında yine okunur (testler ortamı değiştirir).
cihazAgiOku(process.env);
hamSaklamaGunuOku(process.env);

const cihazSemasi = (c: sorgu.PdksCihazSatiri): PdksCihaz => c;

export async function pdksCihazlari(db: Db): Promise<PdksCihazlarCevabi> {
  return { cihazlar: (await sorgu.pdksCihazlari(db)).map(cihazSemasi) };
}

const CIHAZ_YOK = 'Kart okuyucu bulunamadı.';
const CIHAZ_KISITLARI = {
  nizamiye_pdks_cihaz_ip_tek: { ileti: 'Bu adreste kayıtlı bir kart okuyucu zaten var.', alan: 'ip' },
} as const;

export async function pdksCihazEkle(db: Db, kullanici: Kullanici, g: Govde<typeof pdksCihazEkleGovdesi>): Promise<PdksCihazAnahtarCevabi> {
  const ip = adresiSadelestir(g.ip);
  const aralik = agAraliklariniCoz(ip).araliklar[0];
  if (aralik === undefined || !kurumIciAralikMi(aralik)) throw gecersiz('Kart okuyucu kurum içi bir adreste olmalı.');
  const anahtar = anahtarUret();
  const ozet = await anahtarOzeti(anahtar);
  const id = await kisitKorumali(CIHAZ_KISITLARI, () => sorgu.pdksCihazEkle(db, { ad: g.ad, ip, ozet, kisiId: kullanici.id }));
  return { cihaz: cihazSemasi((await sorgu.pdksCihazi(db, id))!), anahtar };
}

export async function pdksCihazAnahtarYenile(db: Db, id: number, surum: number): Promise<PdksCihazAnahtarCevabi> {
  if ((await sorgu.pdksCihazi(db, id)) === null) throw bulunamadi(CIHAZ_YOK);
  const anahtar = anahtarUret();
  if (!(await sorgu.pdksCihazAnahtarYaz(db, id, surum, await anahtarOzeti(anahtar)))) throw eskiSurum();
  return { cihaz: cihazSemasi((await sorgu.pdksCihazi(db, id))!), anahtar };
}

export async function pdksCihazDurum(db: Db, id: number, g: Govde<typeof pdksCihazDurumGovdesi>): Promise<PdksCihaz> {
  if ((await sorgu.pdksCihazi(db, id)) === null) throw bulunamadi(CIHAZ_YOK);
  if (!(await sorgu.pdksCihazDurumYaz(db, id, g.surum, g.aktif))) throw eskiSurum();
  return cihazSemasi((await sorgu.pdksCihazi(db, id))!);
}

// Adres başına kapı durumu bellekte (ADR 0016): yalnız cihaz ağından gelen adresler tutulur, liste sınırlıdır; sunucu yeniden açılınca
// sıfırlanır. Kimliği doğrulanamayan istek veritabanına yazılmaz.
const KAPI_EN_COK_ADRES = 10_000;
const kapilar = new Map<string, KapiDurumu>();
const kapiYaz = (ip: string, d: KapiDurumu): void => {
  kapilar.delete(ip);
  if (kapilar.size >= KAPI_EN_COK_ADRES) kapilar.delete(kapilar.keys().next().value!);
  kapilar.set(ip, d);
};
export const pdksKapilariniSifirla = (): void => { kapilar.clear(); };

// Ret iletisi nedeni söylemez: kayıtsız adres, yanlış anahtar ve etkin olmayan cihaz aynı görünür.
const KIMLIK_REDDI = 'Kart okuyucu tanınmadı.';

export async function pdksCihazHareketi(db: Db, ipHam: string, g: Govde<typeof pdksCihazHareketiGovdesi>): Promise<PdksCihazHareketiCevabi> {
  if (!(await sistemAyariOku(db, 'nizamiye.pdks-cihaz-girisi'))) throw bulunamadi('Kart okuyucu girişi kapalı.');
  const ip = adresiSadelestir(ipHam);
  if (!cihazAginda(cihazAgiOku(process.env), ip)) throw yetkiYok(KIMLIK_REDDI);
  const simdi = Date.now();
  const gecis = kapidanGec(kapilar.get(ip), simdi);
  kapiYaz(ip, gecis.durum);
  if (!gecis.izin) throw cokIstek('Çok sık istek; biraz sonra yeniden gönderin.');
  const cihaz = await sorgu.pdksEtkinCihaz(db, ip);
  if (!(await anahtarDogruMu(g.anahtar, cihaz?.ozet ?? null)) || cihaz === null) {
    kapiYaz(ip, kimlikHatasi(gecis.durum, simdi));
    throw yetkiYok(KIMLIK_REDDI);
  }
  kapiYaz(ip, kimlikDogru(gecis.durum));
  const { satirlar, hatalar } = pdksCihazGovdesiniCoz(g.ham, Date.parse(await sorgu.simdi(db)));
  const { hareketler, eslesmeyen } = await sicilleEslestir(db, satirlar);
  const yeni = await sorgu.pdksGonderimYaz(db, {
    cihazId: cihaz.id, ip, govde: g.ham, satirSayisi: satirlar.length + hatalar.length, eslesmeyen: satirlar.length - hareketler.length,
    hatali: hatalar.length,
  }, hareketler);
  return {
    satirSayisi: satirlar.length + hatalar.length, yeniHareket: yeni, zatenVardi: hareketler.length - yeni,
    eslesmeyen: eslesmeyen.size, hatali: hatalar.length,
  };
}

export async function pdksHamTemizle(db: Db): Promise<void> {
  await sorgu.pdksHamTemizle(db, hamSaklamaGunuOku(process.env));
}

export async function evSahipleri(db: Db): Promise<EvSahipleriCevabi> {
  const sayilar = new Map((await sorgu.evSahibiSayilari(db)).map((s) => [s.kisiId, s.sayi]));
  const kisiler = (await kisiSecenekleri(db)).map((k) => ({ id: k.id, ad: k.ad, ziyaretSayisi: sayilar.get(k.id) ?? 0 }));
  return { kisiler: kisiler.sort((a, b) => b.ziyaretSayisi - a.ziyaretSayisi || a.ad.localeCompare(b.ad, 'tr') || a.id - b.id) };
}

export async function oneriler(db: Db, ara: string): Promise<OnerilerCevabi> {
  return { oneriler: await sorgu.oncekiZiyaretler(db, desenKacir(ara)) };
}

export async function menuSayaclari(db: Db): Promise<Record<string, number | null>> {
  const s = await sorgu.menuSayilari(db);
  return { kapi: s.iceride, kartlar: s.sorunluKart };
}

// İdari İşler yemek hesabı için: tarih tesis günüdür (YYYY-AA-GG); o gün beklenen ya da giren, yemeğe kalacak işaretli ziyaretçi.
export function yemegeKalanZiyaretci(db: Db, tarih: string): Promise<number> {
  return sorgu.yemegeKalanSayisi(db, tarih);
}

// Ev sahibi kendi adına açar (217 a); kişi oturumdan gelir, gövdede ev sahibi yoktur.
export async function onKayitAc(db: Db, kullanici: Kullanici, g: Govde<typeof onKayitGovdesi>): Promise<BenimZiyaretcim> {
  const hata = onKayitZamaniHatasi(Date.parse(g.beklenenZaman), Date.parse(await sorgu.simdi(db)));
  if (hata !== null) throw gecersiz(hata);
  const id = await sorgu.ziyaretEkle(db, {
    ziyaretNo: await ziyaretNoAl(db), ad: g.ad, firmaAdi: g.firmaAdi, telefon: g.telefon, neden: g.neden, aciklama: g.aciklama,
    plaka: null, evSahibiKisiId: kullanici.id, beklenenZaman: g.beklenenZaman, ogleYemegi: g.ogleYemegi, olusturanKisiId: kullanici.id,
  });
  return benimGorunum((await sorgu.ziyaretOku(db, id))!);
}

function benimGorunum(z: ZiyaretSatiri): BenimZiyaretcim {
  return {
    id: z.id, ziyaretNo: z.ziyaretNo, ad: z.ad, firmaAdi: z.firmaAdi, neden: z.neden, aciklama: z.aciklama, beklenenZaman: z.beklenenZaman,
    ogleYemegi: z.ogleYemegi, durum: z.durum, giris: z.giris, cikis: z.cikis, kartNo: z.kartNo, surum: z.surum,
  };
}

export async function ziyaretcilerim(db: Db, kullanici: Kullanici): Promise<ZiyaretcilerimCevabi> {
  return { ziyaretler: (await sorgu.evSahibininZiyaretleri(db, kullanici.id)).map(benimGorunum) };
}

// Ev sahibi yalnız kendi ziyaretçisini iptal eder (NZ-08); başkasının kaydı yokmuş gibi 404 döner, varlığı sızmaz.
export async function kendiZiyaretiniIptalEt(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<BenimZiyaretcim> {
  const z = await sorgu.ziyaretKilitle(db, id);
  if (z === null || z.evSahibiKisiId !== kullanici.id) throw bulunamadi(ZIYARET_YOK);
  if (z.surum !== surum) throw eskiSurum();
  const hata = iptalHatasi(z.durum);
  if (hata !== null) throw gecersiz(hata);
  await sorgu.iptalYaz(db, id, kullanici.id);
  return benimGorunum((await sorgu.ziyaretOku(db, id))!);
}

export async function girisYap(db: Db, kullanici: Kullanici, id: number, g: Govde<typeof girisGovdesi>): Promise<Ziyaret> {
  const kayit = await sorgu.ziyaretKilitle(db, id);
  if (kayit !== null && ayniGirisMi(kayit, { surum: g.surum, kartId: g.kartId, kisiId: kullanici.id })) return ziyaretCevabi(db, id);
  const z = await kilitliZiyaret(db, id, g.surum);
  const hata = girisHatasi({ durum: z.durum, neden: z.neden, kimlikGoruldu: g.kimlikGoruldu, kimlikTuru: g.kimlikTuru, atolye: g.atolye });
  if (hata !== null) throw gecersiz(hata);
  await kartiVer(db, g.kartId);
  await kisitKorumali(KART_KISITLARI, () => sorgu.girisYaz(db, id, { ...g, girenKisiId: kullanici.id }));
  return ziyaretCevabi(db, id);
}

export async function habersizGiris(db: Db, kullanici: Kullanici, g: Govde<typeof habersizGovdesi>): Promise<Ziyaret> {
  const hata = girisHatasi({ durum: 'beklenen', neden: g.neden, kimlikGoruldu: g.kimlikGoruldu, kimlikTuru: g.kimlikTuru, atolye: g.atolye });
  if (hata !== null) throw gecersiz(hata);
  if (!(await kisiSecenekleri(db)).some((k) => k.id === g.evSahibiKisiId)) throw gecersiz('Ziyaret edilecek kişi bulunamadı ya da pasif.');
  await kartiVer(db, g.kartId);
  const ziyaretNo = await ziyaretNoAl(db);
  const id = await kisitKorumali(KART_KISITLARI, () => sorgu.habersizEkle(db, {
    ziyaretNo, ad: g.ad, firmaAdi: g.firmaAdi, telefon: g.telefon, neden: g.neden, aciklama: g.aciklama, plaka: g.plaka,
    evSahibiKisiId: g.evSahibiKisiId, beklenenZaman: null, ogleYemegi: g.ogleYemegi, olusturanKisiId: kullanici.id,
  }, { ...g, girenKisiId: kullanici.id }));
  return ziyaretCevabi(db, id);
}

export async function cikisYap(db: Db, kullanici: Kullanici, id: number, g: Govde<typeof cikisGovdesi>): Promise<Ziyaret> {
  const z = await kilitliZiyaret(db, id, g.surum);
  const hata = cikisHatasi({ durum: z.durum, dizustu: z.dizustu, ekipmanKontrol: g.ekipmanKontrol });
  if (hata !== null) throw gecersiz(hata);
  await sorgu.cikisYaz(db, id, { kartTeslim: g.kartTeslim, ekipmanKontrol: g.ekipmanKontrol, cikaranKisiId: kullanici.id });
  // Geri alınmayan kart rafta yoktur: kayıp sayılır, idari işler bulunca rafa alır.
  if (!g.kartTeslim && z.kartId !== null) await sorgu.kartDurumuYaz(db, z.kartId, 'kayip', `${z.ziyaretNo} çıkışında teslim edilmedi.`);
  return ziyaretCevabi(db, id);
}

export async function iptalEt(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<Ziyaret> {
  const z = await kilitliZiyaret(db, id, surum);
  const hata = iptalHatasi(z.durum);
  if (hata !== null) throw gecersiz(hata);
  await sorgu.iptalYaz(db, id, kullanici.id);
  return ziyaretCevabi(db, id);
}

export async function geriAl(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<Ziyaret> {
  const z = await kilitliZiyaret(db, id, surum);
  const sonuc = geriAlma(
    { durum: z.durum, giris: ms(z.giris), cikis: ms(z.cikis), beklenenZaman: ms(z.beklenenZaman) },
    Date.parse(await sorgu.simdi(db)),
  );
  if ('hata' in sonuc) throw gecersiz(sonuc.hata);
  if (sonuc.tur === 'cikis') {
    // Çıkışta teslim edilmeyip kayıp sayılan kart, çıkış geri alınınca yine ziyaretçidedir.
    if (z.kartTeslim === false && z.kartId !== null) await sorgu.kartDurumuYaz(db, z.kartId, 'bos', null);
    await kisitKorumali(KART_KISITLARI, () => sorgu.cikisiGeriAl(db, id));
  } else if (sonuc.habersiz) {
    await sorgu.habersizGirisiIptalEt(db, id, kullanici.id);
  } else {
    await sorgu.girisiGeriAl(db, id);
  }
  return ziyaretCevabi(db, id);
}

export async function kartlar(db: Db): Promise<KartlarCevabi> {
  return { kartlar: (await sorgu.kartlariOku(db)).map(kartGorunumu) };
}

async function kartCevabi(db: Db, id: number): Promise<Kart> {
  const kart = await sorgu.kartKilitle(db, id);
  if (kart === null) throw bulunamadi(KART_YOK);
  return kartGorunumu(kart);
}

async function kilitliKart(db: Db, id: number, surum: number): Promise<KartSatiri> {
  const kart = await sorgu.kartKilitle(db, id);
  if (kart === null) throw bulunamadi(KART_YOK);
  if (kart.surum !== surum) throw eskiSurum();
  return kart;
}

export async function kartEkle(db: Db, g: Govde<typeof kartEkleGovdesi>): Promise<Kart> {
  const id = await kisitKorumali(KART_KISITLARI, () => sorgu.kartEkle(db, g));
  return kartCevabi(db, id);
}

export async function kartBildir(db: Db, id: number, g: Govde<typeof kartBildirGovdesi>): Promise<Kart> {
  const kart = await kilitliKart(db, id, g.surum);
  const hata = kartBildirHatasi({ durum: kart.kayitDurumu, icerideMi: kart.ziyaretId !== null });
  if (hata !== null) throw gecersiz(hata);
  await sorgu.kartDurumuYaz(db, id, g.durum, g.not);
  return kartCevabi(db, id);
}

export async function rafaAl(db: Db, id: number, surum: number): Promise<Kart> {
  const kart = await kilitliKart(db, id, surum);
  const hata = rafaAlmaHatasi(kart.kayitDurumu);
  if (hata !== null) throw gecersiz(hata);
  await sorgu.kartDurumuYaz(db, id, 'bos', null);
  return kartCevabi(db, id);
}

/* ---------------- personel kartı (1326, karar 1327 a) ---------------- */

const PERSONEL_KART_YOK = 'Etkin personel kartı bulunamadı.';
const PERSONEL_KART_KISITLARI = {
  nizamiye_personel_kart_etkin_kart: { ileti: 'Bu kart başka bir kişiye kayıtlı; önce oradan kaldırın.', alan: 'kartNo' },
  nizamiye_personel_kart_etkin_kisi: { ileti: 'Kişinin kayıtlı bir kartı var; önce onu kaldırın.', alan: 'kisiId' },
  nizamiye_personel_kart_kisi: { ileti: 'Kişi bulunamadı.', alan: 'kisiId' },
} as const;

// Personel giriş kartı (1902 b, 1903 b): kartı yalnız İK verir ve kaldırır, kayıt burada durur; İK uçları bu üçünü `disari.ts` ile
// çağırır, yetkiyi İK ucu denetler. Kişi başına tek etkin kart, kart başına tek kişi (kısıtlar).
export async function kisininPersonelKarti(db: Db, kisiId: number): Promise<sorgu.PersonelKartSatiri | null> {
  return (await sorgu.personelKartlari(db)).find((k) => k.kisiId === kisiId) ?? null;
}

export function etkinPersonelKartlari(db: Db): Promise<sorgu.PersonelKartSatiri[]> {
  return sorgu.personelKartlari(db);
}

export async function personelKartiVer(db: Db, kaydeden: number, kisiId: number, kartNo: string): Promise<sorgu.PersonelKartSatiri> {
  const no = personelKartNoDuzelt(kartNo);
  if (no === null) throw new UygulamaHatasi('DOGRULAMA', 'Kart numarası okunamadı; kartı yeniden okutun.', { alan: 'kartNo' });
  if (!(await kisiSecenekleri(db)).some((k) => k.id === kisiId)) throw new UygulamaHatasi('DOGRULAMA', 'Kişi bulunamadı ya da etkin değil.', { alan: 'kisiId' });
  const id = await kisitKorumali(PERSONEL_KART_KISITLARI, () =>
    sorgu.personelKartEkle(db, { kisiId, ozet: personelKartOzeti(no), son4: no.slice(-4), kaydeden }));
  const kart = await sorgu.personelKarti(db, id);
  if (kart === null) throw bulunamadi(PERSONEL_KART_YOK);
  return kart;
}

export async function personelKartiniKaldir(db: Db, kapatan: number, kisiId: number, surum: number): Promise<{ tamam: true }> {
  const kart = await kisininPersonelKarti(db, kisiId);
  if (kart === null) throw bulunamadi(PERSONEL_KART_YOK);
  if (!(await sorgu.personelKartKapat(db, kart.id, surum, kapatan))) throw eskiSurum();
  return { tamam: true };
}

// Okunan kartın etkin sahibi; biçimsiz ya da kayıtsız kart null. Kişinin etkinliğine ve PIN'ine çağıran bakar.
export async function personelKartSahibi(db: Db, kartNo: string): Promise<number | null> {
  const no = personelKartNoDuzelt(kartNo);
  return no === null ? null : sorgu.personelKartSahibi(db, personelKartOzeti(no));
}
