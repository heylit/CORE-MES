import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cokBuyuk } from '#cekirdek/hata.ts';
import { uygulananSayfaBoyu } from '#cekirdek/liste.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
// 4248 G4c: paket belgesini okuyabilen (Arkon belge uçlarıyla aynı liste) Gönderim satırlarını görür.
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import { ARKON_SAYFA_ISLEMLERI } from '#paylasilan/sozlesme/arkon.ts';
import type {
  UretimAkisiCevabi, UretimAkisiCsvCevabi, UretimAkisiEmirKapsami, UretimAkisiImleci, UretimAkisiPenceresi, UretimAkisiSatiri, UretimAkisiSorgusu, UretimAkisiYerleriCevabi, UretimAkisiYerleriSorgusu,
} from '#paylasilan/sozlesme/uretim-akisi.ts';
import {
  URETIM_AKISI_ARALIK_SAATI, URETIM_AKISI_CSV_SINIRI, URETIM_AKISI_KAYNAK_BUTCESI, URETIM_AKISI_PARTI, URETIM_AKISI_SAYFA_BOYU, URETIM_AKISI_SAYIM_SINIRI, URETIM_AKISI_SURE_BUTCESI_MS,
} from '#paylasilan/sozlesme/uretim-akisi.ts';
import { uretimAkisiPaketYayinlari } from '../denetim/disari.ts';
import type { PaketYayinSatiri } from '../denetim/disari.ts';
import { durusNedenleriniListele, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { istasyonAdlari, makineler } from '../istasyonlar/disari.ts';
import { uretimAkisiKaliteKayitlari, uretimAkisiUygunsuzluklari } from '../kalite-merkezi/disari.ts';
import type { KaliteAkisSatiri, UygunsuzlukAkisSatiri } from '../kalite-merkezi/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeAdlari } from '../malzemeler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { uretimAkisiSevkleri } from '../sevkiyat/disari.ts';
import type { SevkAkisSatiri } from '../sevkiyat/disari.ts';
import { KAYNAK_DEGISTI_ILETISI, sayimYazilamamaNedeni, uretimAkisiHareketleri, smartesYedekKisiNotu, uretimAkisiSayimlari, yedekliHareketler, yedekliSayimlar } from '../smartes/disari.ts';
import type { SmartesAkisSatiri, SmartesSayimAkisSatiri } from '../smartes/disari.ts';
import {
  adimGirdisi, adimNeredenYerleri, adimRotaYerleri, adimYerOzetleri, akisGonderilecek, akisHedefKonumlari, akisKartNolari, akisKonumlariOku, istasyonKonumuOku, kartAkisSatirlari, stokAkisKayitlari,
} from '../stok/disari.ts';
import type { KartAkisSatiri, StokAkisSatiri } from '../stok/disari.ts';
import {
  adimSaglamlari, akisBekletmeOlaylari, akisSureOlaylari, emirAdimlari, hazirlikDuruslariGetir, isEmriOzeti, isEmriOzetleri, KAPANIS_KILITLI, KAPANIS_OKUMA_ISLEMLERI, netHazirlikMs, sayimlarinKartlari, SMARTES_URETIMI, uretimAkisiAsamaKayitlari, uretimAkisiEkHareketleri, uretimAkisiEmirleri,
  uretimAkisiKatilimlari, uretimAkisiKayitlari, uretimAkisiKuralGecisleri,
} from '../uretim-emirleri/disari.ts';
import type { AkisKaynakSatiri, AsamaKaynakSatiri, EkHareketSatiri, KatilimAkisSatiri, KuralGecisiAkisSatiri } from '../uretim-emirleri/disari.ts';
import { bekletmeSureleri, kayitSureleri, sureyiYaz } from './kayit-sureleri.ts';
import type { SatirSuresi } from './kayit-sureleri.ts';
import {
  adimYerleri, akisSatiri, akisSayaci, akisiSirala, asamaAkisSatiri, ekHareketSatiri, gonderimAkisSatiri, kartAkisSatiri, katilimAkisSatiri, konumYeri, kuralGecisiAkisSatiri, sevkAkisSatiri, smartesAkisSatiri, smartesSayimAkisSatiri, stokAkisSatiri, stokDuzeltmesi,
  uygunsuzlukAkisSatiri, yansimaAkisSatiri,
} from './uretim-akisi-kurallar.ts';
import type { AdliKimlik } from './uretim-akisi-kurallar.ts';
import * as sorgular from './sorgular.ts';

const SAAT = 3_600_000;
// Stok sayfasının okuma yetkisi (stok uçlarının OKUMA kümesiyle aynı).
const STOK_OKUMA_ISLEMLERI = ['sayfa.stok', ...STOK_ISLEMLERI] as const;
const ILETILER = { smartes: SMARTES_URETIMI, terminal: KAYNAK_DEGISTI_ILETISI };
const tekil = (d: readonly (number | null)[]): number[] => [...new Set(d.filter((x): x is number => x !== null))];
const adli = (adlar: ReadonlyMap<number, string>, id: number | null, yedek: string): AdliKimlik | null =>
  (id === null ? null : { id, ad: adlar.get(id) ?? `${yedek} ${String(id)}` });

// 4248 G4: terminal yansımaları Arkon'dadır; Arkon akışla aynı kattadır (ADR 0006), okuyucuyu kablolama.ts kaydeder. Arkon'un kapsam
// ve gizli tür süzgeci okuyucunun içindedir; yetkiyi (arkon.yansima-oku) akış denetler.
export interface UretimAkisiYansimasi {
  id: number; tur: string; sonuc: 'bekliyor' | 'reddedildi' | 'eslenemedi' | 'hatali'; neden: string | null;
  emirId: number | null; emirNo: string | null; istasyonId: number | null; istasyonKodu: string | null; makineKodu: string | null;
  kisiId: number; zaman: string; imlecAni: string; imlecId: string;
}
export type UretimAkisiYansimaOkuyucusu = (db: Db, kullanici: Kullanici, p: UretimAkisiPenceresi) => Promise<UretimAkisiYansimasi[]>;
let yansimaOkuyucusu: UretimAkisiYansimaOkuyucusu | null = null;
export function uretimAkisiYansimaOkuyucusuKaydet(o: UretimAkisiYansimaOkuyucusu | null): void { yansimaOkuyucusu = o; }
function yansimalariOku(db: Db, kullanici: Kullanici, p: UretimAkisiPenceresi): Promise<UretimAkisiYansimasi[]> {
  // Bağsız süreçte satırları sessizce düşürmek yetkili kişiye eksik akış gösterirdi.
  if (yansimaOkuyucusu === null) throw new Error('Üretim akışı: terminal yansıması okuyucusu kablolanmadı');
  return yansimaOkuyucusu(db, kullanici, p);
}

// 4276 (Risk k1-k9): her kaynak en yeniden geriye parti parti okunur (imleç: an, kimlik metni); partiler kaynaklar arasında ana göre
// birleştirilir (eşit anda kaynak sırası: üretim, aşılan engel, stok, aşama, kalite, terminal, SmartES), her satır kurulur ve aynı süzgeçten geçer
// (akisSayaci, tek eşleme). Bellekte yalnız istenen sayfanın satırları ve sayılar kalır (sütun sırası istenmişse eşleşenler, en çok SAYIM_SINIRI). Eşleşen satır SAYIM_SINIRI'nı aşınca okuma durur;
// kaynak başına KAYNAK_BUTCESI satır ya da SURE_BUTCESI ms aşılınca da durur (seçici süzgeçle Tümü'de bütün tablo okunmasın). İki durumda
// toplam okunanın sayısıdır ve cevap `toplamSinirli` der. Okuma ucu tek görüntüde (REPEATABLE READ, db.ts) koşar: partiler birbirini tutar;
// her ifadenin süre sınırı okuma transaction'ınındır (k4).
// 4248 G1: kapanış defteri (onay, ret, muafiyet gerekçesi) kapanışı okuyamayan kişiye gelmez; aşama sayısına da girmez.
// 4248 G3: ilk parça ve numune satırları Kalite Merkezi'ni okuyamayan kişiye gelmez (numune ekranlarıyla aynı yetki); hatalı parça
// satırları hatalı parça listesiyle aynı yetkidedir (akışı okuyan görür).
// 4248 G4: CORE'a yazılamayan terminal kayıtları yalnız TMI yansımalarını okuyabilene (arkon.yansima-oku), o ekranın kapsamı ve gizli
// türleriyle; yetkisizde kaynak okunmaz, sayılara girmez. SmartES hareketleri (kullanıcı adı taşır) yalnız SmartES sayfasını görene.
export interface AkisOkumaAyari { parti: number; sayimSiniri: number; kaynakButcesi: number; sureButcesiMs: number }
export const AKIS_OKUMA_AYARI: AkisOkumaAyari = {
  parti: URETIM_AKISI_PARTI, sayimSiniri: URETIM_AKISI_SAYIM_SINIRI, kaynakButcesi: URETIM_AKISI_KAYNAK_BUTCESI, sureButcesiMs: URETIM_AKISI_SURE_BUTCESI_MS,
};

interface Kurulan { an: string; id: string; satir: UretimAkisiSatiri | null }
interface Okuyucu { tampon: Kurulan[]; i: number; bitti: boolean; okunan: number; doldur: () => Promise<void> }

// Kaynak satırları imleç anahtarıyla okunur; `gor` dışında kalan satır (yetki) imleci ilerletir ama kurulmaz. `kur` girdiyle hizalı döner.
function okuyucu<K extends UretimAkisiImleci>(
  pencere: Pick<UretimAkisiPenceresi, 'bas' | 'bit' | 'emir'>, parti: number,
  oku: (p: UretimAkisiPenceresi) => Promise<K[]>, kur: (k: readonly K[]) => Promise<(UretimAkisiSatiri | null)[]>, gor: (k: K) => boolean = () => true,
): Okuyucu {
  let imlec: { an: string; id: string } | null = null;
  const o: Okuyucu = {
    tampon: [], i: 0, bitti: false, okunan: 0,
    doldur: async () => {
      const ham = await oku({ ...pencere, imlec, sinir: parti });
      o.okunan += ham.length;
      if (ham.length < parti) o.bitti = true;
      const son = ham.at(-1);
      if (son !== undefined) imlec = { an: son.imlecAni, id: son.imlecId };
      const gorunen = ham.filter(gor);
      const satirlar = await kur(gorunen);
      o.tampon = gorunen.map((k, j) => ({ an: k.imlecAni, id: k.imlecId, satir: satirlar[j] ?? null }));
      o.i = 0;
    },
  };
  return o;
}

// a, b'den önce mi (daha yeni): an azalan, eşitte kaynak sırası, kaynak içinde kimlik metni bayt sırasıyla azalan (SQL COLLATE "C").
const dahaYeni = (a: Kurulan, ak: number, b: Kurulan, bk: number): boolean =>
  (a.an !== b.an ? a.an > b.an : ak !== bk ? ak < bk : a.id > b.id);

async function pencereSinirlari(db: Db, sorgu: UretimAkisiSorgusu): Promise<{ bas: string | null; bit: string | null }> {
  if (sorgu.aralik === 'tumu') return { bas: null, bit: null };
  if (sorgu.aralik === 'ozel') {
    // Şema iki tarihi ister; buraya tarihsiz gelen istek şemadan geçmemiştir.
    if (sorgu.bas === undefined || sorgu.bit === undefined) throw new Error('Özel aralık tarihsiz');
    return sorgular.gunAraligi(db, sorgu.bas, sorgu.bit);
  }
  const simdi = Date.parse(await sorgular.simdi(db));
  return { bas: new Date(simdi - URETIM_AKISI_ARALIK_SAATI[sorgu.aralik] * SAAT).toISOString(), bit: null };
}

// 5425: tek emrin kayıtları. Olmayan emir boş liste değil 404'tür; adımı olmayan emirde adımla süzen kaynaklar satır vermez.
async function emirKapsami(db: Db, emirId: number | undefined): Promise<(UretimAkisiEmirKapsami & { no: string }) | null> {
  if (emirId === undefined) return null;
  const emir = (await uretimAkisiEmirleri(db, [emirId]))[0];
  if (emir === undefined) throw bulunamadi('Üretim emri bulunamadı.');
  return { id: emirId, no: emir.emirNo, isEmriIdleri: (await emirAdimlari(db, [emirId])).map((a) => a.isEmriId) };
}

export async function uretimAkisi(
  db: Db, sorgu: UretimAkisiSorgusu, kullanici: Kullanici, ayar: AkisOkumaAyari = AKIS_OKUMA_AYARI,
): Promise<UretimAkisiCevabi> {
  const sayfaBoyu = uygulananSayfaBoyu(sorgu.sayfaBoyu, { varsayilan: URETIM_AKISI_SAYFA_BOYU, azami: URETIM_AKISI_SAYFA_BOYU });
  const atla = (sorgu.sayfa - 1) * sayfaBoyu;
  const o = await akisOku(db, sorgu, kullanici, ayar, atla, sayfaBoyu);
  const toplam = Math.min(o.eslesen, ayar.sayimSiniri);
  const tasan = !o.sinirli && toplam > 0 && atla >= toplam;
  return {
    satirlar: await satirlariTamamla(db, tasan ? o.sonSayfa : o.sayfa),
    toplam, sayfa: tasan ? Math.ceil(toplam / sayfaBoyu) : sorgu.sayfa, sayfaBoyu,
    ...(o.sinirli ? { toplamSinirli: true } : {}),
    asamalar: o.asamalar,
  };
}

// 4276-3 (Risk k5): CSV ekrandaki süzgeçle bütün eşleşen satırları alır (sayfa yok); sınırı ya da okuma bütçesini aşan istek 413 ile
// "daraltın" der (yarım dosya verilmez). Yetki ve kapsam listeyle aynı okuyuculardan.
export async function uretimAkisiCsv(
  db: Db, sorgu: UretimAkisiSorgusu, kullanici: Kullanici, ayar: AkisOkumaAyari = AKIS_OKUMA_AYARI, sinir = URETIM_AKISI_CSV_SINIRI,
): Promise<UretimAkisiCsvCevabi> {
  const o = await akisOku(db, sorgu, kullanici, { ...ayar, sayimSiniri: sinir }, 0, sinir);
  if (o.sinirli) throw cokBuyuk(`Bu süzgeçle ${sinir.toLocaleString('tr-TR')} kayıttan çok kayıt var ya da okuma süresi doldu; aralığı ya da süzgeci daraltın.`);
  return { satirlar: await satirlariTamamla(db, o.sayfa) };
}

async function akisOku(
  db: Db, sorgu: UretimAkisiSorgusu, kullanici: Kullanici, ayar: AkisOkumaAyari, atla: number, sayfaBoyu: number,
): Promise<{ sayfa: UretimAkisiSatiri[]; sonSayfa: UretimAkisiSatiri[]; eslesen: number; sinirli: boolean; asamalar: UretimAkisiCevabi['asamalar'] }> {
  const pencere = { ...await pencereSinirlari(db, sorgu), emir: await emirKapsami(db, sorgu.emirId) };
  const ad = adBaglami(db);
  const kapanisOkur = KAPANIS_OKUMA_ISLEMLERI.some((i) => islemVarMi(kullanici, i));
  const stokOkur = STOK_OKUMA_ISLEMLERI.some((i) => islemVarMi(kullanici, i));
  const okuyucular: Okuyucu[] = [
    okuyucu(pencere, ayar.parti, (p) => uretimAkisiKayitlari(db, p), (x) => uretimSatirlari(db, x, ad)),
    // 4248 G6: geçiş, geçtiği komutla aynı transaction'da aynı anı taşır; eşit anda komutun satırı üstte, geçiş altında kalır.
    okuyucu(pencere, ayar.parti, (p) => uretimAkisiKuralGecisleri(db, p), (x) => kuralGecisiSatirlari(db, x, ad)),
    // 4500 U4: emirsiz üretim yeri satırı yalnız stok okuyabilene (sayılara da girmez).
    okuyucu(pencere, ayar.parti, (p) => stokAkisKayitlari(db, p), (x) => stokSatirlari(db, x), (x) => stokOkur || x.emirId !== null),
    okuyucu(pencere, ayar.parti, (p) => uretimAkisiAsamaKayitlari(db, p), (x) => asamaSatirlari(db, x, ad),
      (x) => kapanisOkur || !x.tur.startsWith('kapanis_')),
    okuyucu(pencere, ayar.parti, (p) => uretimAkisiKatilimlari(db, p), (x) => katilimSatirlari(db, x), (x) => !x.komutunKaydi),
    okuyucu(pencere, ayar.parti, (p) => uretimAkisiEkHareketleri(db, p), (x) => ekHareketSatirlari(db, x, ad)),
    okuyucu(pencere, ayar.parti, (p) => kartAkisSatirlari(db, p), (x) => kartSatirlari(db, x),
      // Birleşen kartların yeni numarası ayrı hareket değildir: birleşme satırı yazar.
      (x) => x.tur !== 'kart_ayrildi' || x.ayrilma !== 'birlesme'),
    ...(islemVarMi(kullanici, 'kalite-merkezi.oku')
      ? [okuyucu(pencere, ayar.parti, (p) => uretimAkisiKaliteKayitlari(db, p), (x) => kaliteSatirlari(db, x)),
        okuyucu(pencere, ayar.parti, (p) => uretimAkisiUygunsuzluklari(db, p, pencere.emir?.no ?? null), (x) => uygunsuzlukSatirlari(db, x))] : []),
    // Sevk satırları yalnız sevkiyatı okuyabilene (Risk Ş1); yetkisizde kaynak okunmaz, sayılara girmez.
    ...(islemVarMi(kullanici, 'sevkiyat.oku')
      ? [okuyucu(pencere, ayar.parti, (p) => uretimAkisiSevkleri(db, p), (x) => sevkSatirlari(db, x))] : []),
    ...(islemVarMi(kullanici, 'arkon.yansima-oku')
      ? [okuyucu(pencere, ayar.parti, (p) => yansimalariOku(db, kullanici, p), (x) => yansimaSatirlari(db, x, ad))] : []),
    ...(islemVarMi(kullanici, 'sayfa.smartes')
      ? [okuyucu(pencere, ayar.parti, (p) => uretimAkisiHareketleri(db, p), (x) => smartesSatirlari(db, x, ad)),
        okuyucu(pencere, ayar.parti, (p) => uretimAkisiSayimlari(db, p), (x) => smartesSayimSatirlari(db, x, ad))] : []),
    ...(ARKON_SAYFA_ISLEMLERI.some((i) => islemVarMi(kullanici, i))
      ? [okuyucu(pencere, ayar.parti, (p) => uretimAkisiPaketYayinlari(db, p), (x) => gonderimSatirlari(db, x))] : []),
  ];
  const sayac = akisSayaci(sorgu);
  const kartlariYaz = sorgu.ara === undefined || sorgu.ara === '' ? null : kartArayici(db);
  // En yeni üstte okuma sırasıdır. Başka sıra bütün eşleşenleri ister: sayım sınırına kadar tutulur, sonra sayfa kesilir.
  const siralanan = sorgu.sirala === undefined || (sorgu.sirala === 'zaman' && sorgu.yon === 'azalan') ? null : sorgu.sirala;
  const hepsi: UretimAkisiSatiri[] = [];
  const sayfa: UretimAkisiSatiri[] = [];
  // Taşan sayfa (daralan süzgeç) son sayfaya çekilir (sayfaliListe ile aynı): son tam ya da yarım sayfa ayrıca tutulur.
  let sonSayfa: UretimAkisiSatiri[] = [];
  let eslesen = 0;
  let sinirli = false;
  const baslangic = Date.now();
  okuma: for (;;) {
    let en = -1;
    for (const [j, o] of okuyucular.entries()) {
      // Boş tamponlu kaynak okunmadan birleşim sürmez: sıradaki satırı ondan da yeni olabilir. Bütün satırları görünmeyen (yetkisiz)
      // parti boş tampon bırakır; görünen satır ya da kaynağın sonu gelene kadar okunur.
      while (o.i >= o.tampon.length && !o.bitti) {
        if (o.okunan >= ayar.kaynakButcesi || Date.now() - baslangic > ayar.sureButcesiMs) { sinirli = true; break okuma; }
        await o.doldur();
        // Kart numarası satırda yazar, arama da onu bulur; öteki satırlarda kart yalnız gösterilecek sayfaya okunur.
        if (kartlariYaz !== null) await kartlariYaz(o.tampon);
      }
      const b = okuyucular[en];
      if (o.i < o.tampon.length && (b === undefined || dahaYeni(o.tampon[o.i]!, j, b.tampon[b.i]!, en))) en = j;
    }
    const o = okuyucular[en];
    if (o === undefined) break;
    const s = o.tampon[o.i++]!.satir;
    if (s === null || !sayac.ekle(s)) continue;
    eslesen += 1;
    if (eslesen > ayar.sayimSiniri) { sinirli = true; break; }
    if (siralanan !== null) { hepsi.push(s); continue; }
    if (eslesen > atla && eslesen <= atla + sayfaBoyu) sayfa.push(s);
    if ((eslesen - 1) % sayfaBoyu === 0) sonSayfa = [];
    sonSayfa.push(s);
  }
  if (siralanan !== null) {
    const sirali = siralanan === 'sure' ? await sureyeGoreSirala(db, hepsi, sorgu.yon) : akisiSirala(hepsi, siralanan, sorgu.yon);
    const son = Math.max(0, Math.ceil(sirali.length / sayfaBoyu) - 1) * sayfaBoyu;
    return { sayfa: sirali.slice(atla, atla + sayfaBoyu), sonSayfa: sirali.slice(son), eslesen, sinirli, asamalar: sayac.asamalar };
  }
  return { sayfa, sonSayfa, eslesen, sinirli, asamalar: sayac.asamalar };
}

// Kişi ve istasyon adları her partide okunur; makine listesi ve neden adları istekte bir kez (gerekince).
interface AdBaglami {
  makineler: () => Promise<readonly { id: number; kod: string; ad: string; istasyonId: number | null }[]>;
  durusNedenleri: () => Promise<ReadonlyMap<number, string>>;
  hurdaNedenleri: () => Promise<ReadonlyMap<number, string>>;
}
function adBaglami(db: Db): AdBaglami {
  const bir = <T>(f: () => Promise<T>): (() => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f()); };
  return {
    makineler: bir(() => makineler(db, { pasiflerDahil: true })),
    durusNedenleri: bir(async () => new Map((await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]))),
    hurdaNedenleri: bir(async () => new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]))),
  };
}

// 4676 (kullanıcı kararı 22.12): ayardaki yedek kişiyle yazılmış SmartES kaydının notu. Üreten yedek kişi göründüğü için SmartES
// kullanıcısının adını akışı okuyan herkes görür (Üretim satırı; yazılmamış SmartES satırları yalnız SmartES sayfasını görenedir).
async function yedekKisiNotlari(db: Db, kaynaklar: readonly AkisKaynakSatiri[]): Promise<(k: AkisKaynakSatiri) => string | null> {
  const sayimlar = await yedekliSayimlar(db, tekil(kaynaklar.map((k) => k.kaynakKimligi)));
  const olaylar = kaynaklar.filter((k) => k.id.startsWith('k') || k.id.startsWith('o'));
  const hareketAnahtari = (isEmriId: number, tur: string, an: number): string => `${String(isEmriId)}:${tur}:${String(an)}`;
  const hareketler = new Map((await yedekliHareketler(db, tekil(olaylar.map((k) => k.isEmriId)), olaylar.map((k) => k.zaman)))
    .map((h) => [hareketAnahtari(h.isEmriId, h.tur, h.an.getTime()), h.ad]));
  return (k) => {
    const kullaniciAdi = k.kaynakKimligi !== null ? sayimlar.get(k.kaynakKimligi)
      : k.isEmriId === null ? undefined : hareketler.get(hareketAnahtari(k.isEmriId, k.tur, Date.parse(k.zaman)));
    return kullaniciAdi === undefined ? null : smartesYedekKisiNotu(kullaniciAdi);
  };
}

async function uretimSatirlari(db: Db, kaynaklar: readonly AkisKaynakSatiri[], ad: AdBaglami): Promise<UretimAkisiSatiri[]> {
  if (kaynaklar.length === 0) return [];
  const yedekNotu = await yedekKisiNotlari(db, kaynaklar);
  const kisiler = await kisiAdlari(db, tekil(kaynaklar.map((k) => k.kisiId)));
  const istasyonlar = await istasyonAdlari(db, tekil(kaynaklar.map((k) => k.istasyonId)));
  const makineAdlari = kaynaklar.some((k) => k.makineId !== null) ? new Map((await ad.makineler()).map((m) => [m.id, m.ad])) : new Map<number, string>();
  const durusNedenleri = kaynaklar.some((k) => k.durusNedeniId !== null) ? await ad.durusNedenleri() : new Map<number, string>();
  const hurdaNedenleri = kaynaklar.some((k) => k.hurdaNedeniId !== null) ? await ad.hurdaNedenleri() : new Map<number, string>();
  const nedenAdi = (k: AkisKaynakSatiri): string | null =>
    (k.durusNedeniId !== null ? durusNedenleri.get(k.durusNedeniId) ?? null : k.hurdaNedeniId !== null ? hurdaNedenleri.get(k.hurdaNedeniId) ?? null : null);
  return kaynaklar.map((k) => akisSatiri({
    id: k.id, tur: k.tur, zaman: k.zaman,
    emir: k.emirId === null || k.emirNo === null ? null : { id: k.emirId, no: k.emirNo },
    parca: k.parcaNo === null || k.parcaAd === null ? null : { no: k.parcaNo, ad: k.parcaAd },
    adim: k.isEmriId === null || k.opNo === null || k.isEmriAd === null ? null : { id: k.isEmriId, opNo: k.opNo, ad: k.isEmriAd },
    makine: adli(makineAdlari, k.makineId, 'Makine'),
    istasyon: adli(istasyonlar, k.istasyonId, 'İstasyon'),
    ureten: adli(kisiler, k.kisiId, 'Kişi'),
    adet: k.adet, kaynak: k.kaynak, bekleyen: k.bekleyen, azaltilan: k.azaltilan, adimBaslama: k.adimBaslama, saatsiz: k.saatsiz, nedenAdi: nedenAdi(k), notrNedeni: k.notrNedeni, bitisGeriAlindi: k.bitisGeriAlindi, yedekKisiNotu: yedekNotu(k),
    ret: k.tur === 'ret' && k.retKodu !== null && k.retNedeni !== null && k.retModulu !== null && k.retYolu !== null
      ? { kod: k.retKodu, neden: k.retNedeni, modul: k.retModulu, yol: k.retYolu, girilen: k.retGirilen } : null,
  }, ILETILER));
}

// 4248 G6: aşılan engel; makine izdeki ilk makinedir (engelin konusu), istasyon adımınkidir.
async function kuralGecisiSatirlari(db: Db, gecisler: readonly KuralGecisiAkisSatiri[], ad: AdBaglami): Promise<UretimAkisiSatiri[]> {
  if (gecisler.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(gecisler.map((k) => k.kisiId)));
  const istasyonlar = await istasyonAdlari(db, tekil(gecisler.map((k) => k.istasyonId)));
  const makineAdlari = gecisler.some((k) => k.makineId !== null) ? new Map((await ad.makineler()).map((m) => [m.id, m.ad])) : new Map<number, string>();
  return gecisler.map((k) => kuralGecisiAkisSatiri({
    id: k.id, zaman: k.zaman, kural: k.kural, kip: k.kip, eylem: k.eylem, gerekce: k.gerekce, ayrinti: k.ayrinti,
    emir: { id: k.emirId, no: k.emirNo },
    parca: k.parcaNo === null || k.parcaAd === null ? null : { no: k.parcaNo, ad: k.parcaAd },
    adim: k.isEmriId === null || k.opNo === null || k.isEmriAd === null ? null : { id: k.isEmriId, opNo: k.opNo, ad: k.isEmriAd },
    makine: adli(makineAdlari, k.makineId, 'Makine'), istasyon: adli(istasyonlar, k.istasyonId, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
  }));
}

// 4248 G2: stok satırı yalnız emir ve iş emri kimliği taşır; emir no, parça ve adım üretim emirlerinden adlandırılır.
async function stokSatirlari(db: Db, stoklar: readonly StokAkisSatiri[]): Promise<UretimAkisiSatiri[]> {
  if (stoklar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(stoklar.map((k) => k.kisiId)));
  const istasyonlar = await istasyonAdlari(db, tekil(stoklar.flatMap((k) => [k.istasyonId, k.kaynakIstasyonId])));
  const emirler = new Map((await uretimAkisiEmirleri(db, tekil(stoklar.map((k) => k.emirId)))).map((e) => [e.id, e]));
  const adimlar = await isEmriOzetleri(db, tekil(stoklar.map((k) => k.isEmriId)));
  return stoklar.map((k) => {
    const e = k.emirId === null ? undefined : emirler.get(k.emirId);
    const a = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    return stokAkisSatiri({
      ...k,
      emirsiz: k.emirId === null,
      lotunTamami: k.akisDisi && k.girisKaynagi === 'mal_kabul',
      duzelt: stokDuzeltmesi(k.duzelt, e?.kapanisTamam === true ? KAPANIS_KILITLI : null),
      emir: e === undefined ? null : { id: e.id, no: e.emirNo },
      parca: e?.parcaNo == null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      adim: a === undefined ? null : { id: a.id, opNo: a.opNo, ad: a.ad },
      ureten: adli(kisiler, k.kisiId, 'Kişi'),
      istasyon: adli(istasyonlar, k.istasyonId, 'İstasyon'),
      kaynakIstasyon: adli(istasyonlar, k.kaynakIstasyonId, 'İstasyon'),
    });
  });
}

// 4248 G1: Emir, Hazırlık, Fason ve Kapanış satırları; fason firması adıyla.
async function asamaSatirlari(db: Db, asamalar: readonly AsamaKaynakSatiri[], ad: AdBaglami): Promise<UretimAkisiSatiri[]> {
  if (asamalar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(asamalar.map((k) => k.kisiId)));
  const istasyonlar = await istasyonAdlari(db, tekil(asamalar.map((k) => k.istasyonId)));
  const hurdaNedenleri = asamalar.some((k) => k.hurdaNedeniId !== null) ? await ad.hurdaNedenleri() : new Map<number, string>();
  const firmaIdleri = tekil(asamalar.map((k) => k.firmaId));
  const firmalar = firmaIdleri.length === 0 ? new Map<number, string>() : await firmaAdlari(db, firmaIdleri);
  return asamalar.map((k) => asamaAkisSatiri({
    id: k.id, tur: k.tur, zaman: k.zaman, emir: { id: k.emirId, no: k.emirNo },
    parca: k.parcaNo === null || k.parcaAd === null ? null : { no: k.parcaNo, ad: k.parcaAd },
    adim: k.isEmriId === null || k.opNo === null || k.isEmriAd === null ? null : { id: k.isEmriId, opNo: k.opNo, ad: k.isEmriAd },
    istasyon: adli(istasyonlar, k.istasyonId, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
    adet: k.adet, hurda: k.hurda, madde: k.madde, gerekce: k.gerekce, firma: adli(firmalar, k.firmaId, 'Firma'),
    nedenAdi: k.hurdaNedeniId === null ? null : hurdaNedenleri.get(k.hurdaNedeniId) ?? null,
  }));
}

// 5425: katılım ve öteki defterler emir ve adım kimliği taşır; adlar tek okumada.
async function emirAdimBaglami(db: Db, kayitlar: readonly { emirId: number; isEmriId: number | null }[]) {
  const emirler = new Map((await uretimAkisiEmirleri(db, tekil(kayitlar.map((k) => k.emirId)))).map((e) => [e.id, e]));
  const adimlar = await isEmriOzetleri(db, tekil(kayitlar.map((k) => k.isEmriId)));
  return (k: { emirId: number; isEmriId: number | null }) => {
    const e = emirler.get(k.emirId);
    if (e === undefined) return null;
    const a = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    return {
      emir: { id: e.id, no: e.emirNo },
      parca: e.parcaNo === null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      adim: a === undefined ? null : { id: a.id, opNo: a.opNo, ad: a.ad },
    };
  };
}
async function katilimSatirlari(db: Db, katilimlar: readonly KatilimAkisSatiri[]): Promise<(UretimAkisiSatiri | null)[]> {
  if (katilimlar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(katilimlar.map((k) => k.kisiId)));
  const istasyonlar = await istasyonAdlari(db, tekil(katilimlar.map((k) => k.istasyonId)));
  const baglam = await emirAdimBaglami(db, katilimlar);
  return katilimlar.map((k) => {
    const b = baglam(k);
    return b === null ? null : katilimAkisSatiri({ id: k.id, tur: k.tur, giris: k.giris, zaman: k.zaman, ...b, istasyon: adli(istasyonlar, k.istasyonId, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi') });
  });
}
async function ekHareketSatirlari(db: Db, kayitlar: readonly EkHareketSatiri[], ad: AdBaglami): Promise<(UretimAkisiSatiri | null)[]> {
  if (kayitlar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(kayitlar.flatMap((k) => [k.kisiId, k.eskiKisiId])));
  const istasyonlar = await istasyonAdlari(db, tekil(kayitlar.map((k) => k.istasyonId)));
  const makineAdlari = kayitlar.some((k) => k.makineId !== null) ? new Map((await ad.makineler()).map((m) => [m.id, m.ad])) : new Map<number, string>();
  const firmaIdleri = tekil(kayitlar.flatMap((k) => [k.eskiFirmaId, k.yeniFirmaId]));
  const firmalar = firmaIdleri.length === 0 ? new Map<number, string>() : await firmaAdlari(db, firmaIdleri);
  const malzemeler = await malzemeAdlari(db, tekil(kayitlar.flatMap((k) => [k.anaMalzemeId, k.alternatifMalzemeId])));
  const nedenAdi = async (k: EkHareketSatiri): Promise<string | null> =>
    (k.nedenId === null ? null : (await (k.tur.startsWith('hatali_') ? ad.hurdaNedenleri() : ad.durusNedenleri())).get(k.nedenId) ?? null);
  const baglam = await emirAdimBaglami(db, kayitlar);
  const malzeme = (id: number | null): string | null => adli(malzemeler, id, 'Malzeme')?.ad ?? null;
  return Promise.all(kayitlar.map(async (k) => {
    const b = baglam(k);
    return b === null ? null : ekHareketSatiri({
      id: k.id, tur: k.tur, zaman: k.zaman, ...b,
      makine: adli(makineAdlari, k.makineId, 'Makine'), istasyon: adli(istasyonlar, k.istasyonId, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
      adet: k.adet, hurda: k.hurda, eski: k.eski, yeni: k.yeni, gerekce: k.gerekce, nedenAdi: await nedenAdi(k),
      eskiFirma: adli(firmalar, k.eskiFirmaId, 'Firma'), yeniFirma: adli(firmalar, k.yeniFirmaId, 'Firma'), eskiKisi: adli(kisiler, k.eskiKisiId, 'Kişi'),
      anaMalzeme: malzeme(k.anaMalzemeId), alternatifMalzeme: malzeme(k.alternatifMalzemeId),
      bagliEmir: k.bagliEmirId === null || k.bagliEmirNo === null ? null : { id: k.bagliEmirId, no: k.bagliEmirNo }, baslangic: k.baslangic,
    });
  }));
}

async function kartSatirlari(db: Db, kayitlar: readonly KartAkisSatiri[]): Promise<(UretimAkisiSatiri | null)[]> {
  if (kayitlar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(kayitlar.map((k) => k.kisiId)));
  const baglam = await emirAdimBaglami(db, kayitlar);
  return kayitlar.map((k) => { const b = baglam(k); return b === null ? null : kartAkisSatiri({ ...k, ...b, ureten: adli(kisiler, k.kisiId, 'Kişi') }); });
}
async function sevkSatirlari(db: Db, kayitlar: readonly SevkAkisSatiri[]): Promise<(UretimAkisiSatiri | null)[]> {
  if (kayitlar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(kayitlar.map((k) => k.kisiId)));
  const baglam = await emirAdimBaglami(db, kayitlar.map((k) => ({ emirId: k.emirId, isEmriId: null })));
  return kayitlar.map((k) => { const b = baglam({ emirId: k.emirId, isEmriId: null }); return b === null ? null : sevkAkisSatiri({ ...k, ...b, ureten: adli(kisiler, k.kisiId, 'Kişi') }); });
}
// Emri CORE'da olmayan uygunsuzluk akışta satır olmaz; Kalite Merkezi'nde durur.
async function uygunsuzlukSatirlari(db: Db, kayitlar: readonly UygunsuzlukAkisSatiri[]): Promise<(UretimAkisiSatiri | null)[]> {
  if (kayitlar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(kayitlar.map((k) => k.kisiId)));
  const baglam = await emirAdimBaglami(db, kayitlar.flatMap((k) => (k.emirId === null ? [] : [{ emirId: k.emirId, isEmriId: null }])));
  return kayitlar.map((k) => {
    const b = k.emirId === null ? null : baglam({ emirId: k.emirId, isEmriId: null });
    return b === null ? null : uygunsuzlukAkisSatiri({ ...k, ...b, ureten: adli(kisiler, k.kisiId, 'Kişi') });
  });
}

// 4248 G3: Kalite Merkezi satırı emir ve adım kimliği (numunede OP no) taşır; emir no, parça, adım ve istasyon üretim emirlerinden.
async function kaliteSatirlari(db: Db, kayitlar: readonly KaliteAkisSatiri[]): Promise<(UretimAkisiSatiri | null)[]> {
  if (kayitlar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(kayitlar.map((k) => k.kisiId)));
  const emirIdleri = tekil(kayitlar.map((k) => k.emirId));
  const emirler = new Map((await uretimAkisiEmirleri(db, emirIdleri)).map((e) => [e.id, e]));
  const adimlar = await isEmriOzetleri(db, tekil(kayitlar.map((k) => k.isEmriId)));
  // Emirde OP numarası tekildir (uretim_emirleri_is_emri_op_tekil): emir ve OP adımı tek başına belirler.
  const oplar = new Map<string, { id: number; opNo: number; ad: string; istasyonId: number | null }>();
  if (kayitlar.some((k) => k.isEmriId === null && k.opNo !== null)) {
    for (const a of await emirAdimlari(db, tekil(kayitlar.filter((k) => k.isEmriId === null).map((k) => k.emirId)))) {
      oplar.set(`${String(a.uretimEmriId)}:${String(a.opNo)}`, { id: a.isEmriId, opNo: a.opNo, ad: a.ad, istasyonId: a.istasyonId });
    }
  }
  const istasyonlar = await istasyonAdlari(db, tekil([...adimlar.values(), ...oplar.values()].map((a) => a.istasyonId)));
  return kayitlar.map((k) => {
    const e = emirler.get(k.emirId);
    if (e === undefined) return null;
    const a = k.isEmriId !== null ? adimlar.get(k.isEmriId) : k.opNo === null ? undefined : oplar.get(`${String(k.emirId)}:${String(k.opNo)}`);
    return asamaAkisSatiri({
      id: k.id, tur: k.tur, zaman: k.zaman, emir: { id: e.id, no: e.emirNo },
      parca: e.parcaNo === null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      adim: a === undefined ? null : { id: a.id, opNo: a.opNo, ad: a.ad },
      istasyon: adli(istasyonlar, a?.istasyonId ?? null, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
      adet: k.adet, hurda: null, madde: null, gerekce: k.gerekce, firma: null, balon: k.balon, kritik: k.kritik,
    });
  });
}

// 4248 G4: terminal kaydının makinesi Arkon kodudur (CORE makine koduyla aynı); emir kimlikle adlandırılır. Emri ya da makinesi
// bulunamayan kaydın Arkon'daki emir numarası ve makine kodu nedenin başına yazılır (eşlenemeyen kaydın en önemli bilgisi).
async function yansimaSatirlari(db: Db, yansimalar: readonly UretimAkisiYansimasi[], ad: AdBaglami): Promise<UretimAkisiSatiri[]> {
  if (yansimalar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(yansimalar.map((k) => k.kisiId)));
  const tumMakineler = yansimalar.some((k) => k.makineKodu !== null) ? await ad.makineler() : [];
  const emirler = new Map((await uretimAkisiEmirleri(db, tekil(yansimalar.map((k) => k.emirId)))).map((e) => [e.id, e]));
  const kodla = new Map(tumMakineler.map((m) => [m.kod, m]));
  const istasyonIdsi = (k: UretimAkisiYansimasi): number | null =>
    k.istasyonId ?? (k.makineKodu === null ? null : kodla.get(k.makineKodu)?.istasyonId ?? null);
  const istasyonlar = await istasyonAdlari(db, tekil(yansimalar.map(istasyonIdsi)));
  return yansimalar.map((k) => {
    const e = k.emirId === null ? undefined : emirler.get(k.emirId);
    const m = k.makineKodu === null ? undefined : kodla.get(k.makineKodu);
    // CORE'da karşılığı bulunamayan kod uydurma kimlikle değil, metniyle Neden'de söylenir.
    const bulunamayan = [
      e === undefined && k.emirNo !== null ? `Emir ${k.emirNo}` : null,
      k.istasyonId === null && k.istasyonKodu !== null ? `İstasyon ${k.istasyonKodu}` : null,
      m === undefined && k.makineKodu !== null ? `Makine ${k.makineKodu}` : null,
    ];
    return yansimaAkisSatiri({
      id: `ty${String(k.id)}`, tur: k.tur, sonuc: k.sonuc, zaman: k.zaman,
      neden: [...bulunamayan, k.neden].filter((x): x is string => x !== null && x !== '').join(' · ') || null,
      emir: e === undefined ? null : { id: e.id, no: e.emirNo },
      parca: e?.parcaNo == null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      makine: m === undefined ? null : { id: m.id, ad: m.ad },
      istasyon: adli(istasyonlar, istasyonIdsi(k), 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
    });
  });
}

// 4248 G4: SmartES hareketinin adımı giden kutusundaki iş emridir (emir, parça, istasyon oradan); makine SmartES kodundan.
async function smartesSatirlari(db: Db, hareketler: readonly SmartesAkisSatiri[], ad: AdBaglami): Promise<UretimAkisiSatiri[]> {
  if (hareketler.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(hareketler.map((k) => k.kisiId)));
  const tumMakineler = hareketler.some((k) => k.makineKodu !== null) ? await ad.makineler() : [];
  const adimlar = await isEmriOzetleri(db, tekil(hareketler.map((k) => k.isEmriId)));
  const emirler = new Map((await uretimAkisiEmirleri(db, tekil([...adimlar.values()].map((a) => a.uretimEmriId)))).map((e) => [e.id, e]));
  const kodla = new Map(tumMakineler.map((m) => [m.kod, m]));
  const istasyonlar = await istasyonAdlari(db, tekil(hareketler.map((k) => {
    const a = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    return a?.istasyonId ?? (k.makineKodu === null ? null : kodla.get(k.makineKodu)?.istasyonId ?? null);
  })));
  return hareketler.map((k) => {
    const a = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    const e = a === undefined ? undefined : emirler.get(a.uretimEmriId);
    const m = k.makineKodu === null ? undefined : kodla.get(k.makineKodu);
    return smartesAkisSatiri({
      id: `sh${String(k.smartesId)}-${String(k.sira)}`, tur: k.tur, durum: k.durum, durusEslenmemis: k.durusEslenmemis,
      aktiviteAdi: k.aktiviteAdi, smartesKullanici: k.smartesKullanici, zaman: k.zaman,
      emir: e === undefined ? null : { id: e.id, no: e.emirNo },
      parca: e?.parcaNo == null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      adim: a === undefined ? null : { id: a.id, opNo: a.opNo, ad: a.ad },
      makine: m === undefined ? null : { id: m.id, ad: m.ad },
      istasyon: adli(istasyonlar, a?.istasyonId ?? m?.istasyonId ?? null, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
    });
  });
}

// 4277 D4: yazılamayan SmartES sayımının adımı giden kutusundaki tek iş emridir; makine SmartES kodundan, istasyon adımdan ya da makineden.
async function smartesSayimSatirlari(db: Db, sayimlar: readonly SmartesSayimAkisSatiri[], ad: AdBaglami): Promise<UretimAkisiSatiri[]> {
  if (sayimlar.length === 0) return [];
  const tumMakineler = sayimlar.some((k) => k.makineKodu !== null) ? await ad.makineler() : [];
  const adimlar = await isEmriOzetleri(db, tekil(sayimlar.map((k) => k.isEmriId)));
  const emirler = new Map((await uretimAkisiEmirleri(db, tekil([...adimlar.values()].map((a) => a.uretimEmriId)))).map((e) => [e.id, e]));
  const kodla = new Map(tumMakineler.map((m) => [m.kod, m]));
  const istasyonlar = await istasyonAdlari(db, tekil(sayimlar.map((k) => {
    const a = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    return a?.istasyonId ?? (k.makineKodu === null ? null : kodla.get(k.makineKodu)?.istasyonId ?? null);
  })));
  return sayimlar.map((k) => {
    const a = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    const e = a === undefined ? undefined : emirler.get(a.uretimEmriId);
    const m = k.makineKodu === null ? undefined : kodla.get(k.makineKodu);
    return smartesSayimAkisSatiri({
      id: `so${String(k.id)}`, tur: k.tur, adet: k.adet, hataMi: k.durum === 'hata', neden: sayimYazilamamaNedeni(k.bekleme, k.hata),
      smartesKullanici: k.smartesKullanici, fireAdi: k.fireAdi, zaman: k.zaman,
      emir: e === undefined ? null : { id: e.id, no: e.emirNo },
      parca: e?.parcaNo == null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      adim: a === undefined ? null : { id: a.id, opNo: a.opNo, ad: a.ad },
      makine: m === undefined ? null : { id: m.id, ad: m.ad },
      istasyon: adli(istasyonlar, a?.istasyonId ?? m?.istasyonId ?? null, 'İstasyon'),
    });
  });
}

// 4248 G4c: paket yayınının adımı denetim ekindeki iş emridir (yazım anında paket kimliğinden çözülmüş); emir, parça, istasyon oradan.
async function gonderimSatirlari(db: Db, yayinlar: readonly PaketYayinSatiri[]): Promise<UretimAkisiSatiri[]> {
  if (yayinlar.length === 0) return [];
  const kisiler = await kisiAdlari(db, tekil(yayinlar.map((k) => k.kisiId)));
  const adimlar = await isEmriOzetleri(db, tekil(yayinlar.map((k) => k.isEmriId)));
  const emirler = new Map((await uretimAkisiEmirleri(db, tekil([...adimlar.values()].map((a) => a.uretimEmriId)))).map((e) => [e.id, e]));
  const istasyonlar = await istasyonAdlari(db, tekil([...adimlar.values()].map((a) => a.istasyonId)));
  return yayinlar.map((k) => {
    const a = adimlar.get(k.isEmriId);
    const e = a === undefined ? undefined : emirler.get(a.uretimEmriId);
    return gonderimAkisSatiri({
      id: `py${String(k.id)}-${String(k.ekSira)}`, yayinda: k.yayinda, zaman: k.zaman,
      emir: e === undefined ? null : { id: e.id, no: e.emirNo },
      parca: e?.parcaNo == null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      adim: a === undefined ? null : { id: a.id, opNo: a.opNo, ad: a.ad },
      istasyon: adli(istasyonlar, a?.istasyonId ?? null, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
    });
  });
}

// 4248 G5: yalnız sayfadaki üretim satırlarına adım düzeyinde Giren/Nereden/Çıkan/Nereye yazılır (stok okuması sayfa başına).
// Yalnız gösterilecek satırlar için okunan bilgiler: süre, refakat kartı ve adımın yerleri. Süzgeçler bunlara bakmaz; arama kartı, süre sırası süreyi önceden okur.
async function satirlariTamamla(db: Db, satirlar: UretimAkisiSatiri[]): Promise<UretimAkisiSatiri[]> {
  const { sureli, sureler } = await sureleriDoldur(db, satirlar);
  return adimYerleriniDoldur(db, await kartlariDoldur(db, sureli, sureler));
}

const kayitNo = (kalip: RegExp, id: string): number | null => { const e = kalip.exec(id); return e === null ? null : Number(e[1]); };
const URETIM_OLAYI = /^[ko](\d+)$/;
const BEKLETME = /^eb(\d+)$/;

// 5425: çalışma, ayar, duraklama ve bekletme süreleri (kayit-sureleri.ts); adımın bütün olayları okunur, pencere süreyi kısaltmaz.
async function sureleriDoldur(db: Db, satirlar: UretimAkisiSatiri[]): Promise<{ sureli: UretimAkisiSatiri[]; sureler: Map<string, SatirSuresi> }> {
  const emirleri = (kalip: RegExp): number[] => tekil(satirlar.map((x) => (kayitNo(kalip, x.id) === null ? null : x.emir?.id ?? null)));
  const olaylar = await akisSureOlaylari(db, emirleri(URETIM_OLAYI));
  const duruslar = await hazirlikDuruslariGetir(db, tekil(olaylar.filter((x) => x.olay === 'ayar').map((x) => x.isEmriId)));
  const sureler = new Map([
    ...bekletmeSureleri(await akisBekletmeOlaylari(db, emirleri(BEKLETME))),
    ...kayitSureleri(olaylar, (isEmriId, bas, son) => netHazirlikMs(Date.parse(bas), Date.parse(son), duruslar.filter((d) => d.isEmriId === isEmriId))),
  ]);
  return { sureli: satirlar.map((x) => sureyiYaz(x, sureler.get(x.id))), sureler };
}

// Süre satıra okunduktan sonra yazılır. Sıra yazılmış süreyle kurulur, satırın kendisi süresiz döner: sayfa tamamlanırken bir kez yazılır.
async function sureyeGoreSirala(db: Db, satirlar: UretimAkisiSatiri[], yon: 'artan' | 'azalan'): Promise<UretimAkisiSatiri[]> {
  const { sureli } = await sureleriDoldur(db, satirlar);
  const asil = new Map(sureli.map((x, i) => [x, satirlar[i]!]));
  return akisiSirala(sureli, 'sure', yon).map((x) => asil.get(x)!);
}

// Başlatmanın kartı bitiş satırında da yazar; bitişin hangi başlatmaya ait olduğunu süre hesabı bilir. Emrin olayları istekte bir kez okunur.
function kartArayici(db: Db): (tampon: readonly Kurulan[]) => Promise<void> {
  const okunan = new Set<number>();
  const sureler = new Map<string, SatirSuresi>();
  return async (tampon) => {
    const dolu = tampon.filter((x) => x.satir !== null);
    const satirlar = dolu.map((x) => x.satir!);
    const yeni = satirlar.filter((x) => URETIM_OLAYI.test(x.id) && x.bitis !== null && x.emir !== null && !okunan.has(x.emir.id));
    if (yeni.length > 0) for (const [id, sure] of (await sureleriDoldur(db, yeni)).sureler) sureler.set(id, sure);
    for (const x of yeni) okunan.add(x.emir!.id);
    const kartli = await kartlariDoldur(db, satirlar, sureler);
    dolu.forEach((x, i) => { x.satir = kartli[i]!; });
  };
}

// 5425: refakat kartının numarası: başlatma ve o başlatmanın bitişi, kartla yazılan sayım, stok hareketi ve teslim. İçeriği yazılmaz.
async function kartlariDoldur(db: Db, satirlar: UretimAkisiSatiri[], sureler: ReadonlyMap<string, SatirSuresi>): Promise<UretimAkisiSatiri[]> {
  const stokNo = (kalip: RegExp, x: UretimAkisiSatiri): number | null => (x.asama === 'stok' || x.asama === 'malzeme' ? kayitNo(kalip, x.id) : null);
  const HAREKET = /^sh(\d+)$/, TESLIM = /^t[gk](\d+)$/, SAYIM = /^[sw](\d+)$/, BIRAKMA = /^fb(\d+)$/, DEVIR = /^fo(\d+)$/;
  const baslatma = (x: UretimAkisiSatiri): { id: string; zaman: string } | null => {
    if (x.asama !== 'uretim' || !/^k\d+$/.test(x.id)) return null;
    if (x.bitis === null) return { id: x.id, zaman: x.zaman };
    const s = sureler.get(x.id);
    return s?.baslatmaId == null || s.baslangic === null ? null : { id: s.baslatmaId, zaman: s.baslangic };
  };
  const sayimKartlari = await sayimlarinKartlari(db, tekil(satirlar.map((x) => (x.asama === 'uretim' || x.asama === 'kalite' ? kayitNo(SAYIM, x.id) : null))));
  const no = await akisKartNolari(db, {
    baslatmalar: satirlar.flatMap((x) => { const b = baslatma(x); return b === null || x.adim === null ? [] : [{ ...b, isEmriId: x.adim.id }]; }),
    hareketler: tekil(satirlar.map((x) => stokNo(HAREKET, x))), teslimler: tekil(satirlar.map((x) => stokNo(TESLIM, x))), kartIdleri: [...sayimKartlari.values()],
    devirler: { birakmalar: tekil(satirlar.map((x) => kayitNo(BIRAKMA, x.id))), olaylar: tekil(satirlar.map((x) => kayitNo(DEVIR, x.id))) },
  });
  return satirlar.map((x) => {
    const h = stokNo(HAREKET, x), t = stokNo(TESLIM, x), s = kayitNo(SAYIM, x.id), b = baslatma(x);
    const kart = h !== null ? no.hareket.get(h) : t !== null ? no.teslim.get(t) : b !== null ? no.baslatma.get(b.id)
      : s === null ? no.devir.get(x.id) : no.kart.get(sayimKartlari.get(s) ?? 0);
    return kart === undefined ? x : { ...x, kart };
  });
}

async function adimYerleriniDoldur(db: Db, satirlar: UretimAkisiSatiri[]): Promise<UretimAkisiSatiri[]> {
  const adimIdleri = tekil(satirlar.map((x) => (x.asama === 'uretim' ? x.adim?.id ?? null : null)));
  if (adimIdleri.length === 0) return satirlar;
  const ozetler = await isEmriOzetleri(db, adimIdleri);
  const adimlar = [...ozetler.values()].map((a) => ({ isEmriId: a.id, uretimEmriId: a.uretimEmriId, istasyonId: a.istasyonId }));
  const yerler = await adimYerOzetleri(db, adimlar);
  const saglamlar = await adimSaglamlari(db, adimIdleri);
  const rotalar = await adimRotaYerleri(db, adimlar);
  const istasyonlar = await istasyonAdlari(db, tekil([...yerler.values()].map((y) => y.neredenIstek?.kaynakIstasyonId ?? null)));
  return satirlar.map((x) => {
    const y = x.asama === 'uretim' && x.adim !== null ? yerler.get(x.adim.id) : undefined;
    if (x.adim === null || y === undefined) return x;
    const istek = y.neredenIstek === null ? null
      : { id: y.neredenIstek.id, durum: y.neredenIstek.durum, kaynakIstasyon: adli(istasyonlar, y.neredenIstek.kaynakIstasyonId, 'İstasyon') };
    const r = rotalar.get(x.adim.id);
    return adimYerleri(x, { ...y, neredenIstek: istek }, saglamlar.get(x.adim.id) ?? null,
      { girisKonumId: r?.girisKonumId ?? null, nereyeKonumId: r?.nereyeKonumId ?? null, rotaIciHedefler: r?.rotaIciHedefler ?? [] });
  });
}

// 4248 G5 STK-UA1/STK-UA2: hücreye basınca açılan yer listesi. Nereden: girdinin bulunduğu yerler (rota yeri adımın giriş yeri, yoksa
// öncülün yeri); Nereye: rota hedefi önde (adımın çıkış yeri, sonraki adımın girişi ya da istasyonu, fason firması), sonra öteki yerler.
export async function uretimAkisiYerleri(db: Db, sorgu: UretimAkisiYerleriSorgusu): Promise<UretimAkisiYerleriCevabi> {
  const adim = await isEmriOzeti(db, sorgu.isEmriId);
  if (adim === null) throw bulunamadi('Adım bulunamadı.');
  const a = { isEmriId: adim.id, uretimEmriId: adim.uretimEmriId, istasyonId: adim.istasyonId };
  const istasyonKonumId = adim.istasyonId === null ? null : await istasyonKonumuOku(db, adim.istasyonId);
  const rota = (await adimRotaYerleri(db, [a])).get(adim.id);
  if (sorgu.yon === 'nereden') {
    const girdi = await adimGirdisi(db, a);
    if (girdi === null) return { yerler: [], onay: null };
    return {
      yerler: (await adimNeredenYerleri(db, a, girdi)).map((y) => {
        const { islem: _islem, ...yer } = konumYeri(y.konum)!;
        return { ...yer, rota: rota?.girisKonumId != null && y.konum.id === rota.girisKonumId, serbest: y.serbest, pasif: y.pasif };
      }),
      onay: { malzemeId: girdi.malzemeId, statuId: girdi.statuId, istasyonId: adim.istasyonId, kaynakKonumId: null, serbest: null, fasonIsEmriId: null },
    };
  }
  const fason = rota?.sonrakiFasonIsEmriId != null ? await fasonYeri(db, rota.sonrakiFasonIsEmriId) : [];
  // 4338: rota içi hedefler Nereye ve (çıkış yeri seçilmemişse) sonraki adımın girişi; Nereye istasyonun kendisiyse listede yoktur.
  const rotaIci = rota?.rotaIciHedefler ?? [];
  const hedefler = await akisHedefKonumlari(db);
  // Rota yeri (raf gözü, depo zemini) teslim hedefleri listesinde olmayabilir: ayrıca okunur.
  const eksik = rotaIci.filter((id) => id !== istasyonKonumId && !hedefler.some((k) => k.id === id));
  const ek = eksik.length === 0 ? [] : await akisKonumlariOku(db, eksik);
  const ic = [...hedefler, ...ek].filter((k) => k.id !== istasyonKonumId).map((k) => {
    const { islem: _islem, ...yer } = konumYeri(k)!;
    return { ...yer, rota: rotaIci.includes(k.id), serbest: null, pasif: null };
  });
  const parca = await akisGonderilecek(db, a, istasyonKonumId);
  return {
    yerler: [...fason, ...ic.filter((y) => y.rota), ...ic.filter((y) => !y.rota)],
    onay: parca === null ? null : { ...parca, istasyonId: adim.istasyonId, fasonIsEmriId: rota?.sonrakiFasonIsEmriId ?? null },
  };
}
async function fasonYeri(db: Db, isEmriId: number): Promise<UretimAkisiYerleriCevabi['yerler']> {
  const kaynak = (await isEmriOzeti(db, isEmriId))?.kaynak ?? null;
  const firmaId = kaynak?.tur === 'fason' ? kaynak.id : null;
  const ad = firmaId === null ? null : (await firmaAdlari(db, [firmaId])).get(firmaId) ?? null;
  return [{
    tur: 'fason', ad: ad ?? 'Fason firması', konumId: null, istasyonId: null, firmaId, rota: true, serbest: null,
    pasif: firmaId === null ? 'Fason firması seçilmedi' : null,
  }];
}
