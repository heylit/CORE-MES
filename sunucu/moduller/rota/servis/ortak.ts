import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { fasonTuruVarsayilani } from '#paylasilan/fason-kontrol.ts';
import { muayeneTanimiTam } from '#paylasilan/kaynakta-muayene.ts';
import type { KatalogMalzemeOzeti } from '#paylasilan/sozlesme/malzemeler.ts';
import type { AdimKaynagiCevabi, AdimKaynakOzeti, Bagimlilik, GerceklesenTuru, KomutCevabi, MakineKullanimi, RevizyonAyrintisi, RevizyonDurumu, KaynakOzeti, RevizyonKomutu, SablonAdimDegeri, UrunOzeti, ParametreDegerleri, SartnameKopyasi, SartnameSurumu, TalimatAdimi } from '#paylasilan/sozlesme/rota.ts';
import { AZAMI_REVIZYON_NOTU } from '#paylasilan/sozlesme/rota.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { firmaOzetleri } from '../../musteri-tedarikci/disari.ts';
import { aktifIstasyonlar, istasyonKisiAtamalari, istasyonlar as istasyonListesi, istasyondakiMakineler, makineGetir, operasyonTipleri as katalogTipleri } from '../../istasyonlar/disari.ts';
import { kisiAdlari, kisileriListele } from '../../kisiler/disari.ts';
import { aletTurleri } from '../../kalibrasyon/disari.ts';
import { malzemeOperasyonlari, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { PATLATMA_AZAMI_KATMAN, gelmeyenSartnameNotu, sartnameTasimaEngeli, patlatmaOzeti, rotaPatlat, isEmriKaynagi, karttanAdimlar, kisiIstasyonlari, adimMiktarlari, kontrolListesi, akisiCikar, donguBul, komutDenetle, ondalikMetin, isEmriBagimliligi, oncullerCikar, OP_ARALIGI, revizyonHarfi, sayiyaCevir, teorikSure, bekleyenOlcum, degisenTurler, degisimOrani, teorikAyrim, cozulmusDegerler, eksikZorunlular, kapsamUyarMi, sartnameOnayEngeli, adimliKontrolListesi, cevrimSuresi, ilkAdimiDuzenle, kaynakAnahtari, kontrolKur, sablonDegeriBosMu } from '../kurallar.ts';
import type { AdimSureleri, GerceklesenSatiri, KesilenParca, PatlamisSatir, PatlatmaRotasi } from '../kurallar.ts';
import * as s from '../sorgular.ts';
import type { AdimKaynagi, Icerik, Kaynak, RevizyonSatiri } from '../sorgular.ts';
import { ROTALI_TURLER } from './liste.ts';
import type { revizyonGetir } from './okuma.ts';

/* ---------------- yardımcılar ---------------- */

export const ARAMA_SAYFA_BOYU = 50;
export const urunOzetine = (o: KatalogMalzemeOzeti): UrunOzeti => ({
  id: o.id, stokKodu: o.kod, ad: o.ad ?? o.kod, tur: o.tur, stokBirimi: o.birim, onayDurumu: o.onayDurumu,
});

export async function urunOzetleri(db: Db, idler: readonly number[]): Promise<Map<number, UrunOzeti>> {
  // Kart malzemeler modülünün verisidir; tablo okunmaz, dışa açtığı toplu özet alınır.
  const ozetler = await malzemeOzetleri(db, [...idler]);
  return new Map([...ozetler].map(([id, o]) => [id, urunOzetine(o)]));
}

export async function urunOzetiAl(db: Db, id: number): Promise<UrunOzeti> {
  const o = (await urunOzetleri(db, [id])).get(id);
  if (!o) throw bulunamadi('Malzeme kartı bulunamadı.');
  return o;
}
export const rotaliTurMu = (tur: string): tur is (typeof ROTALI_TURLER)[number] => (ROTALI_TURLER as readonly string[]).includes(tur);
export const turu = (u: UrunOzeti): (typeof ROTALI_TURLER)[number] => (u.tur === 'yarimamul' ? 'yarimamul' : 'mamul');

export async function rotaKurulabilirUrun(db: Db, id: number): Promise<UrunOzeti> {
  const urun = await urunOzetiAl(db, id);
  if (!rotaliTurMu(urun.tur)) throw gecersiz('Rota yalnız mamul ya da yarımamul kartına kurulur.');
  if (urun.onayDurumu !== 'aktif') throw gecersiz('Kart kullanımda değil; önce kart onaylanmalı.');
  return urun;
}

export function revizyonuAl(r: RevizyonSatiri | null): RevizyonSatiri {
  if (!r) throw bulunamadi('Rota revizyonu bulunamadı.');
  return r;
}

export const dortGozAcikMi = (db: Db): Promise<boolean> => sistemAyariOku(db, 'rota.dort-goz');

// Operasyon tipleri istasyonlar kataloğundandır (RT2 a); pasifler eski adımın tipini göstermek için dahil.
// Kısaltması boş tipte kod gösterilir.
export const operasyonTipleri = async (db: Db) =>
  (await katalogTipleri(db, { pasiflerDahil: true })).map((t) => ({ ...t, kisaltma: t.kisaltma ?? t.kod }));

// Komut revizyonu kilitleyerek alır; izin, durum ve sürüm burada denetlenir.
export async function komutIcinAl(db: Db, kullanici: Kullanici, id: number, komut: RevizyonKomutu, surum: number | null) {
  const r = revizyonuAl(await s.revizyonKilitle(db, id));
  const dortGozAcik = await dortGozAcikMi(db);
  const red = komutDenetle(komut, {
    durum: r.durum, islemler: kullanici.islemler, kisiId: kullanici.id, gonderenKisiId: r.gonderenKisiId,
    duzenleyenKisiIdleri: r.duzenleyenKisiIdleri, dortGozAcik,
  });
  if (red) throw red.tur === 'yetki' ? yetkiYok(red.ileti) : cakisma(red.ileti);
  if (surum !== null && surum !== r.surum) {
    throw eskiSurum();
  }
  return { r, dortGozAcik };
}

export const cevap = (id: number, durum: RevizyonDurumu, surum: number): KomutCevabi => ({ id, durum, surum });

export const sayi = (m: string): number => Number(m);

/* ---------------- kaynak (makine ya da kişi) ---------------- */

// Kaynaklar istasyonlar ve kişiler modüllerinin verisidir; dışa açtıkları fonksiyonlarla okunur. Pasif istasyondaki makine pasif sayılır.
interface KaynakBaglami { makine: Map<number, KaynakOzeti>; kisi: Map<number, KaynakOzeti>; istasyonlar: { id: number; kod: string; ad: string; aktif: boolean }[] }

export async function kaynakBaglami(db: Db): Promise<KaynakBaglami> {
  // Aktif istasyon: kendisi de iş merkezi de aktif (istasyonlar modülünün tanımı).
  const aktif = new Set((await aktifIstasyonlar(db)).map((i) => i.id));
  const istasyonlar = (await istasyonListesi(db, { pasiflerDahil: true })).map((i) => ({ id: i.id, kod: i.kod, ad: i.ad, aktif: aktif.has(i.id) }));
  const ist = new Map(istasyonlar.map((i) => [i.id, i]));
  const makine = new Map<number, KaynakOzeti>();
  for (const i of istasyonlar) {
    for (const m of await istasyondakiMakineler(db, i.id, { pasiflerDahil: true })) {
      makine.set(m.id, { tur: 'makine', id: m.id, kod: m.kod, ad: m.ad, aktif: m.aktif && i.aktif, istasyon: i });
    }
  }
  const kisininIstasyonu = kisiIstasyonlari(await istasyonKisiAtamalari(db));
  const kisi = new Map<number, KaynakOzeti>();
  for (const k of await kisileriListele(db)) {
    const i = kisininIstasyonu.get(k.id);
    kisi.set(k.id, { tur: 'kisi', id: k.id, kod: null, ad: k.ad, aktif: k.aktif, istasyon: i === undefined ? null : ist.get(i) ?? null });
  }
  return { makine, kisi, istasyonlar };
}

// Fason firma finansın kartıdır: kullanımda sayılması için aktif ve fason işaretli olmalıdır (F2).
// Firmasız fason (id null) özeti yoktur; çağıran onu ayrı ele alır (Mimar K1: ad uydurulmaz).
export type SecilmisKaynak = Extract<AdimKaynagi, { id: number }>;
export const secilmisMi = (k: AdimKaynagi): k is SecilmisKaynak => k.id !== null;
export async function kaynakOzetiAl(db: Db, b: KaynakBaglami, k: SecilmisKaynak): Promise<AdimKaynakOzeti> {
  if (k.tur === 'fason') {
    const f = (await firmaOzetleri(db, [k.id])).get(k.id);
    return f
      ? { tur: 'fason', id: f.id, kod: f.kod, ad: f.ad, aktif: f.aktif && f.fason, istasyon: null }
      : { tur: 'fason', id: k.id, kod: null, ad: 'Bilinmeyen firma', aktif: false, istasyon: null };
  }
  if (k.tur === 'istasyon') {
    const i = b.istasyonlar.find((x) => x.id === k.id);
    return i
      ? { tur: 'istasyon', id: i.id, kod: i.kod, ad: i.ad, aktif: i.aktif, istasyon: i }
      : { tur: 'istasyon', id: k.id, kod: null, ad: 'Bilinmeyen istasyon', aktif: false, istasyon: null };
  }
  const bilinen = (k.tur === 'makine' ? b.makine : b.kisi).get(k.id);
  if (bilinen) return bilinen;
  if (k.tur === 'makine') {
    // İstasyonsuz makine: istasyon listesinde görünmez, kendisi okunur.
    const m = await makineGetir(db, k.id);
    if (m) return { tur: 'makine', id: m.id, kod: m.kod, ad: m.ad, aktif: m.aktif, istasyon: null };
  }
  return { tur: k.tur, id: k.id, kod: null, ad: k.tur === 'makine' ? 'Bilinmeyen makine' : 'Bilinmeyen kişi', aktif: false, istasyon: null };
}

// Kartın operasyonları taslağa çevrilir (#688); eşleşmeyen satırın tipi düzenleyicinin varsayılanıdır (önce "uretim", yoksa ilk aktif).
export async function kartAdimlari(db: Db, urunId: number) {
  const ops = await malzemeOperasyonlari(db, urunId);
  if (!ops || ops.length === 0) return null;
  const tipler = await operasyonTipleri(db);
  const varsayilan = tipler.find((t) => t.aktif && t.kod === 'uretim') ?? tipler.find((t) => t.aktif);
  if (!varsayilan) throw gecersiz('Aktif operasyon tipi yok; önce istasyonlar kataloğunda tip tanımlanmalı.');
  return karttanAdimlar(ops, tipler, varsayilan.id);
}

interface AdimGorunumuBaglami {
  icerik: Icerik;
  tipler: Map<number, { id: number; kod: string; ad: string; kisaltma: string; aktif: boolean }>;
  kaynaklar: Map<string, AdimKaynakOzeti>;
  urunler: Map<number, UrunOzeti>;
  talimatlar: Map<s.OperasyonKimligi, { surum: number; metin: string }>;
  aletTurleri: Map<number, string>;
}

export function adimlariKur(b: AdimGorunumuBaglami, urunMiktari = 1): RevizyonAyrintisi['adimlar'] {
  const { icerik } = b;
  const akis = akisiCikar(icerik.adimlar);
  const onculler = oncullerCikar(icerik.adimlar);
  const miktarlar = adimMiktarlari(icerik.adimlar.map((a) => ({ opNo: a.opNo, firePayiYuzde: sayi(a.firePayiYuzde), bagimlilik: a.bagimlilik, dal: a.dal, birlesen: a.birlesen })), urunMiktari);
  const secilmis = (k: SecilmisKaynak): AdimKaynakOzeti => b.kaynaklar.get(`${k.tur}:${k.id}`) ?? { tur: k.tur, id: k.id, kod: null, ad: 'Bilinmeyen kaynak', aktif: false, istasyon: null };
  const kaynak = (k: AdimKaynagi): AdimKaynagiCevabi => (secilmisMi(k) ? secilmis(k) : { tur: 'fason', id: null });
  const adayKaynagi = (k: Kaynak): KaynakOzeti => ({ ...secilmis(k), tur: k.tur });
  const urun = (id: number): UrunOzeti => b.urunler.get(id) ?? { id, stokKodu: null, ad: 'Bilinmeyen kart', tur: '?', stokBirimi: null, onayDurumu: '?' };
  return icerik.adimlar.map((a, i) => {
    // Dal adımı bir mamul için çarpan kadar parça işler (1257 a); bileşen miktarı ise mamul başınadır, çarpanla büyümez (1333 a).
    const mamulMiktari = miktarlar.get(a.opNo) ?? urunMiktari;
    const miktar = mamulMiktari * (a.adetCarpani ?? 1);
    const sure = teorikSure(sayiyaCevir(a.ayarSuresiDk), sayiyaCevir(a.birimSureDk), miktar);
    const tip = b.tipler.get(a.operasyonTipiId) ?? { id: a.operasyonTipiId, kod: '?', ad: 'Bilinmeyen tip', kisaltma: '?', aktif: false };
    const akisi = akis[i] ?? { tuketir: [], cikti: { tur: 'urun' as const } };
    const ayrim = teorikAyrim(a.birimSureDk, a.islemSuresiDk, a.degisimSuresiDk);
    const oran = degisimOrani(sayiyaCevir(ayrim.islem), sayiyaCevir(ayrim.degisim));
    return {
      id: a.id, opNo: a.opNo, sira: a.sira, operasyonTipi: tip, ad: a.ad,
      kaynak: a.kaynak === null ? null : kaynak(a.kaynak),
      ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk, islemSuresiDk: ayrim.islem, degisimSuresiDk: ayrim.degisim,
      degisimOraniYuzde: oran === null ? null : ondalikMetin(oran, 2), terminGun: a.terminGun, bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi,
      firePayiYuzde: a.firePayiYuzde, makineKullanimi: a.makineKullanimi, enKucukParca: a.enKucukParca, cevrimdeParca: a.cevrimdeParca, yenidenAyar: a.yenidenAyar, ilkParca: a.ilkParca,
      girisKonumId: a.girisKonumId, cikisKonumId: a.cikisKonumId,
      kontrolTuru: a.kontrolTuru, muayeneSuresiSaat: a.muayeneSuresiSaat === null ? null : ondalikMetin(Number(a.muayeneSuresiSaat), 2), kontrolDisi: a.kontrolDisi, fasonTuru: a.fasonTuru,
      donusKontrolu: a.donusKontrolu, kontrolBeklemeGun: a.kontrolBeklemeGun, muayene: a.muayene,
      beklemeDk: a.beklemeDk === null ? null : ondalikMetin(Number(a.beklemeDk), 4),
      hazirlikDk: a.hazirlikDk, ayar: a.ayar, ayarDk: a.ayarDk, dal: a.dal, birlesen: a.birlesen, adetCarpani: a.adetCarpani, onculler: onculler[i] ?? null,
      adaylar: icerik.adaylar.filter((x) => x.adimId === a.id)
        .map((x) => {
          const ayrim = teorikAyrim(x.birimSureDk, x.islemSuresiDk, x.degisimSuresiDk);
          return { kaynak: adayKaynagi(x.kaynak), ayarSuresiDk: x.ayarSuresiDk, birimSureDk: x.birimSureDk, islemSuresiDk: ayrim.islem, degisimSuresiDk: ayrim.degisim };
        }),
      bilesenler: icerik.bilesenler.filter((x) => x.adimId === a.id)
        .map((x) => ({
          malzeme: urun(x.malzemeId), miktar: x.miktar, fireYuzde: x.fireYuzde,
          toplamMiktar: ondalikMetin(mamulMiktari * sayi(x.miktar) * (1 + sayi(x.fireYuzde) / 100)),
        })),
      yanUrunler: icerik.yanUrunler.filter((x) => x.adimId === a.id).map((x) => ({ malzeme: urun(x.malzemeId), miktar: x.miktar })),
      ekipman: (icerik.ekipman ?? []).filter((x) => x.adimId === a.id).map((x) => ({
        tur: x.tur, malzeme: x.malzemeId === null ? null : urun(x.malzemeId), aciklama: x.aciklama, adet: x.adet, asama: x.asama,
        aletTuru: x.aletTuruId === null ? null : { id: x.aletTuruId, ad: b.aletTurleri.get(x.aletTuruId) ?? 'Kullanım dışı alet türü' },
      })),
      akis: { tuketir: akisi.tuketir, cikti: akisi.cikti },
      ciktiMalzeme: akisi.cikti.tur === 'kart' ? urun(akisi.cikti.malzemeId) : null,
      adimMiktari: ondalikMetin(miktar),
      teorikSureDk: sure === null ? null : ondalikMetin(sure),
      talimat: b.talimatlar.get(a.operasyonId) ?? null,
    };
  });
}

export async function gorunumBaglami(db: Db, malzemeId: number, icerik: Icerik): Promise<AdimGorunumuBaglami> {
  const kb = await kaynakBaglami(db);
  const kaynaklar = new Map<string, AdimKaynakOzeti>();
  for (const k of [...icerik.adimlar.flatMap((a) => (a.kaynak && secilmisMi(a.kaynak) ? [a.kaynak] : [])), ...icerik.adaylar.map((x) => x.kaynak)]) {
    kaynaklar.set(`${k.tur}:${k.id}`, await kaynakOzetiAl(db, kb, k));
  }
  return {
    icerik,
    tipler: new Map((await operasyonTipleri(db)).map((t) => [t.id, { id: t.id, kod: t.kod, ad: t.ad, kisaltma: t.kisaltma, aktif: t.aktif }])),
    kaynaklar,
    urunler: await urunOzetleri(db, [
      ...icerik.bilesenler.map((x) => x.malzemeId), ...icerik.yanUrunler.map((x) => x.malzemeId), ...(icerik.ekipman ?? []).flatMap((x) => (x.malzemeId === null ? [] : [x.malzemeId])),
      ...icerik.adimlar.flatMap((a) => (a.ciktiMalzemeId === null ? [] : [a.ciktiMalzemeId])),
    ]),
    talimatlar: new Map((await s.gecerliTalimatlar(db, malzemeId)).map((t) => [t.operasyonId, { surum: t.surum, metin: t.metin }])),
    aletTurleri: (icerik.ekipman ?? []).some((x) => x.aletTuruId !== null) ? new Map((await aletTurleri(db)).map((t) => [t.id, t.ad])) : new Map(),
  };
}

// Adımlar ve medyaları sahip kimliğine (talimat sürümü ya da şablon) göre birleşir.
export function talimatAdimlariKur(adimlar: readonly s.TalimatAdimiSatiri[], medyalar: readonly s.MedyaSatiri[]): Map<number, TalimatAdimi[]> {
  const medya = new Map<string, TalimatAdimi['medya']>();
  for (const m of medyalar) {
    const k = `${m.sahipId}:${m.adimSira}`;
    medya.set(k, [...(medya.get(k) ?? []), { ozet: m.ozet, ad: m.ad, tur: m.tur, boyut: m.boyut }]);
  }
  const harita = new Map<number, TalimatAdimi[]>();
  for (const x of adimlar) {
    const adim: TalimatAdimi = {
      sira: x.sira, baslik: x.baslik, metin: x.metin, kontrol: kontrolKur(x.kontrolTuru, x.kontrolAyari), zorunlu: x.zorunlu,
      medya: medya.get(`${x.sahipId}:${x.sira}`) ?? [], asama: x.asama, hedefSureDk: x.hedefSureDk,
    };
    harita.set(x.sahipId, [...(harita.get(x.sahipId) ?? []), adim]);
  }
  return harita;
}

// Talimat sürümü kimliğine göre adımlar; adımı olmayan (düz metin) sürüm haritada yoktur.
export async function surumAdimlari(db: Db, talimatIdleri: readonly number[]): Promise<Map<number, TalimatAdimi[]>> {
  return talimatAdimlariKur(await s.talimatAdimlari(db, talimatIdleri), await s.talimatMedyalari(db, talimatIdleri));
}

export async function donguDenetle(db: Db, kok: number, kokBilesenleri: readonly number[]): Promise<void> {
  const cocuklar = new Map<number, number[]>([[kok, [...new Set(kokBilesenleri)]]]);
  let sinir = [...new Set(kokBilesenleri)].filter((x) => x !== kok);
  while (sinir.length > 0) {
    const satirlar = await s.yururluktekiBilesenler(db, sinir);
    const sonraki: number[] = [];
    for (const urun of sinir) {
      if (cocuklar.has(urun)) continue;
      const bilesenler = satirlar.filter((x) => x.urunId === urun && x.bilesenId !== null).map((x) => x.bilesenId as number);
      cocuklar.set(urun, bilesenler);
      sonraki.push(...bilesenler.filter((b) => !cocuklar.has(b)));
    }
    sinir = [...new Set(sonraki)];
  }
  const dongu = donguBul(kok, cocuklar);
  if (dongu) {
    const adlar = await urunOzetleri(db, dongu);
    throw gecersiz(`Reçete döngüsü var: ${dongu.map((d) => adlar.get(d)?.stokKodu ?? adlar.get(d)?.ad ?? String(d)).join(' > ')}`);
  }
}

/* ---------------- patlamış rota (1476, 1481 a) ---------------- */

function patlatmaRotasi(revizyonId: number, icerik: Icerik): PatlatmaRotasi {
  return {
    revizyonId,
    adimlar: icerik.adimlar.map((a) => ({
      id: a.id, opNo: a.opNo, sira: a.sira,
      bilesenler: icerik.bilesenler.filter((b) => b.adimId === a.id).map((b) => ({ malzemeId: b.malzemeId, miktar: sayi(b.miktar) })),
    })),
  };
}

// Kökün rotası verilen revizyondur; alt ürünler emir türünün rotasının yürürlükteki revizyonuyla açılır (türe bağlı rota yoksa
// Standart, 3247 a). Türe bağlı rotası yürürlükte olmayan alt ürün Seri (Standart) rotasıyla açılır (3411 a).
// Döngüde zaten okunmuş ürün yeniden okunmaz, döngüyü kural (rotaPatlat) yol üzerinden bulur.
// rotalari (5693): malzeme -> rota; açık emirdeki parça, emrin türü ya da türün rotası sonradan değişse de açıldığı rotada kalır.
async function patlatmaRotalari(db: Db, kok: number, kokRevizyon: number, emirTuru: EmirTuru | null, rotalari: ReadonlyMap<number, number>): Promise<Map<number, PatlatmaRotasi>> {
  const kokIcerik = await s.icerikOku(db, kokRevizyon);
  const rotalar = new Map<number, PatlatmaRotasi>([[kok, patlatmaRotasi(kokRevizyon, kokIcerik)]]);
  let sinir = [...new Set(kokIcerik.bilesenler.map((b) => b.malzemeId))];
  for (let derinlik = 0; sinir.length > 0 && derinlik <= PATLATMA_AZAMI_KATMAN; derinlik += 1) {
    const yeni = sinir.filter((m) => !rotalar.has(m));
    const idler = await alturunRevizyonlari(db, yeni.filter((m) => !rotalari.has(m)), emirTuru);
    for (const m of yeni) {
      const rotaId = rotalari.get(m), yururluk = rotaId === undefined ? null : await s.rotaninYururlugu(db, rotaId);
      if (yururluk !== null) idler.set(m, yururluk.id);
    }
    const icerikler = await s.iceriklerOku(db, [...idler.values()]);
    const sonraki: number[] = [];
    for (const [urun, rid] of idler) {
      const icerik = icerikler.get(rid) ?? { adimlar: [], adaylar: [], bilesenler: [], yanUrunler: [] };
      rotalar.set(urun, patlatmaRotasi(rid, icerik));
      sonraki.push(...icerik.bilesenler.map((b) => b.malzemeId));
    }
    sinir = [...new Set(sonraki)];
  }
  return rotalar;
}

async function alturunRevizyonlari(db: Db, urunler: readonly number[], emirTuru: EmirTuru | null): Promise<Map<number, number>> {
  if (emirTuru === null) return s.yururluktekiRevizyonIdleri(db, urunler);
  const rotalar = await s.turlerinRotalari(db, urunler, emirTuru);
  return new Map([...rotalar].flatMap(([m, r]) => (r.revizyonId === null ? [] : [[m, r.revizyonId] as const])));
}

// Patlatma kurulamazsa ileti ürün kodlarıyla yolu gösterir (döngü ya da katman sınırı).
// Sınır yalnız önizlemededir (4309 D1); emir açılışı (patlat) sınırsız çağırır.
export async function patlatmaKur(
  db: Db, revizyonId: number, kokMalzemeId: number, emirTuru: EmirTuru | null = null, sinir?: number, rotalari: ReadonlyMap<number, number> = new Map(),
): Promise<{ satirlar: PatlamisSatir[]; derinlik: number; kesilenler: KesilenParca[] } | { ileti: string }> {
  const p = rotaPatlat(kokMalzemeId, await patlatmaRotalari(db, kokMalzemeId, revizyonId, emirTuru, rotalari), sinir);
  if (!('ileti' in p)) return p;
  if (p.yol === undefined) return { ileti: p.ileti };
  const adlar = await urunOzetleri(db, p.yol);
  return { ileti: `${p.ileti} ${p.yol.map((d) => adlar.get(d)?.stokKodu ?? adlar.get(d)?.ad ?? String(d)).join(' > ')}` };
}

// Patlatma kaydı emir açılışının parçasıdır (rota.emre-kopyala); ayrı yazma ucu yoktur. Aynı revizyon kümesi var olan kaydı döndürür.
export async function patlat(db: Db, kisiId: number, revizyonId: number, kokMalzemeId: number, emirTuru: EmirTuru | null = null): Promise<{ id: number; satirlar: PatlamisSatir[] }> {
  const p = await patlatmaKur(db, revizyonId, kokMalzemeId, emirTuru);
  if ('ileti' in p) throw gecersiz(p.ileti);
  const id = await s.patlatmaYaz(db, { kokMalzemeId, kokRevizyonId: revizyonId, ozet: patlatmaOzeti(p.satirlar), kisiId }, p.satirlar);
  return { id, satirlar: p.satirlar };
}

/* ---------------- komutlar ---------------- */

export type YeniAdim = Omit<s.AdimYazimi, 'opNo' | 'sira' | 'operasyonId'> & { opNo: number | null };

export function icerikYazimlari(icerik: Icerik): (YeniAdim & { opNo: number })[] {
  return icerik.adimlar.map((a) => ({
    opNo: a.opNo, operasyonTipiId: a.operasyonTipiId, ad: a.ad, kaynak: a.kaynak, ayarSuresiDk: a.ayarSuresiDk,
    birimSureDk: a.birimSureDk, islemSuresiDk: a.islemSuresiDk, degisimSuresiDk: a.degisimSuresiDk, terminGun: a.terminGun,
    bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, firePayiYuzde: a.firePayiYuzde,
    makineKullanimi: a.makineKullanimi, enKucukParca: a.enKucukParca, cevrimdeParca: a.cevrimdeParca, yenidenAyar: a.yenidenAyar, ilkParca: a.ilkParca, kontrolTuru: a.kontrolTuru, muayeneSuresiSaat: a.muayeneSuresiSaat,
    kontrolDisi: a.kontrolDisi, fasonTuru: a.fasonTuru, donusKontrolu: a.donusKontrolu, kontrolBeklemeGun: a.kontrolBeklemeGun, muayene: a.muayene, beklemeDk: a.beklemeDk, girisKonumId: a.girisKonumId, cikisKonumId: a.cikisKonumId,
    adaylar: icerik.adaylar.filter((x) => x.adimId === a.id)
      .map(({ kaynak, ayarSuresiDk, birimSureDk, islemSuresiDk, degisimSuresiDk }) => ({ kaynak, ayarSuresiDk, birimSureDk, islemSuresiDk, degisimSuresiDk })),
    bilesenler: icerik.bilesenler.filter((x) => x.adimId === a.id).map(({ malzemeId, miktar, fireYuzde }) => ({ malzemeId, miktar, fireYuzde })),
    yanUrunler: icerik.yanUrunler.filter((x) => x.adimId === a.id).map(({ malzemeId, miktar }) => ({ malzemeId, miktar })),
    ekipman: (icerik.ekipman ?? []).filter((x) => x.adimId === a.id).map(({ tur, malzemeId, aletTuruId, aciklama, adet, asama }) => ({ tur, malzemeId, aletTuruId, aciklama, adet, asama })),
    hazirlikDk: a.hazirlikDk, ayar: a.ayar, ayarDk: a.ayarDk, dal: a.dal, birlesen: a.birlesen, adetCarpani: a.adetCarpani,
    ciktiMalzemeId: a.ciktiMalzemeId,
  }));
}

// OP numarası adımın sırasından verilir: 10, 20, 30 (3252 b). Gelen adımın numarası yalnız hangi operasyon olduğunu söyler: `kimlikler`
// (numara -> operasyon) aynı revizyonun kayıttan önceki ya da aynı ürünün kaynak revizyonunun adımlarıdır. Eşleşmeyen ve numarasız adım
// yeni operasyondur. Aynı revizyonda numarası değişen adımın şartname bağı yeni numaraya taşınır.
export async function adimlariYaz(
  db: Db, revizyonId: number, malzemeId: number, adimlar: readonly YeniAdim[], kimlikler: ReadonlyMap<number, s.OperasyonKimligi> = new Map(),
): Promise<Map<number, number>> {
  // Çevrim işlem ve değişimin toplamıdır: katalogdan ya da ön rotadan yalnız işlem süresiyle gelen adım da onaya hazır olur.
  const birim = (a: YeniAdim): YeniAdim['birimSureDk'] => a.birimSureDk ?? (a.islemSuresiDk === null ? null : cevrimSuresi(Number(a.islemSuresiDk), a.degisimSuresiDk === null ? null : Number(a.degisimSuresiDk)));
  const numarali = adimlar.map((a, i) => ({ ...a, birimSureDk: birim(a), eskiNo: a.opNo, opNo: (i + 1) * OP_ARALIGI, operasyonId: a.opNo === null ? undefined : kimlikler.get(a.opNo) }));
  const yeniler = numarali.filter((a) => a.operasyonId === undefined);
  const verilen = await s.operasyonlarEkle(db, malzemeId, yeniler.length, revizyonId);
  const kimligi = new Map(yeniler.map((a, i) => [a.opNo, verilen[i] as s.OperasyonKimligi]));
  for (const [i, a] of numarali.entries()) {
    const { eskiNo: _eski, ...yazim } = a;
    await s.adimYaz(db, revizyonId, malzemeId, { ...yazim, operasyonId: a.operasyonId ?? (kimligi.get(a.opNo) as s.OperasyonKimligi), sira: i + 1 });
  }
  const esle = new Map(numarali.flatMap((a) => (a.eskiNo === null || a.operasyonId === undefined ? [] : [[a.eskiNo, a.opNo] as const])));
  await s.adimSartnameleriniTasi(db, revizyonId, esle);
  await s.sahipsizAdimSartnameleriniSil(db, revizyonId);
  return esle;
}

// Revizyonun OP numaraları yeniden dizildi (3252 b): revizyona (revizyon, OP) ile bağlı başka modül verisi (Reçete ve Rota adım bağı, giren
// statü) adımını izler. esle kalan adımların eski -> yeni numarasıdır; eslede olmayan eski numaranın adımı silinmiştir. Bağı kablolama.ts kurar.
export interface OpNumaralariDizildi { revizyonId: number; malzemeId: number; esle: ReadonlyMap<number, number>; silinen: readonly number[] }
type DizmeDinleyicisi = (db: Db, olay: OpNumaralariDizildi) => Promise<void>;
const dizmeDinleyicileri: DizmeDinleyicisi[] = [];
export function opNumaralariDizildiDinle(d: DizmeDinleyicisi): () => void {
  dizmeDinleyicileri.push(d);
  return () => { const i = dizmeDinleyicileri.indexOf(d); if (i >= 0) dizmeDinleyicileri.splice(i, 1); };
}

// Taslağın içeriği bütün olarak yeniden yazılır; adımlar operasyonlarını korur (numara -> kimlik silmeden önce okunur).
export async function icerigiYenile(db: Db, revizyonId: number, malzemeId: number, adimlar: readonly YeniAdim[]): Promise<void> {
  const kimlikler = await revizyonKimlikleri(db, revizyonId);
  await s.icerikSil(db, revizyonId);
  const esle = await adimlariYaz(db, revizyonId, malzemeId, adimlar, kimlikler);
  const silinen = [...kimlikler.keys()].filter((n) => !esle.has(n));
  if (silinen.length === 0 && [...esle].every(([eski, yeni]) => eski === yeni)) return;
  for (const d of dizmeDinleyicileri) await d(db, { revizyonId, malzemeId, esle, silinen });
}

export async function revizyonKimlikleri(db: Db, revizyonId: number): Promise<Map<number, s.OperasyonKimligi>> {
  return new Map((await s.revizyonOperasyonlari(db, [revizyonId])).map((a) => [a.opNo, a.operasyonId]));
}

export const TASLAK_ACIK = 'Bu rotanın açık bir revizyonu var; önce onu bitirin ya da iptal edin.';
export const ROTA_VAR = 'Bu ürünün rotası var; başka üründen kopya yalnız ilk rota için istenir.';

export type TaslakKaynagi =
  | { tur: 'revizyon'; revizyonId: number } | { tur: 'standart' } | { tur: 'bos' } | { tur: 'kart' } | { tur: 'sablon'; sablonId: number }
  | { tur: 'urun'; urunId: number }
  // Ön rotadan (3958-6 b): adımlar Proses'in girdisinden kurallar.ts onRotaAdimlariniKur ile kurulmuştur; rota kaynağı yazar.
  | { tur: 'on-rota'; onRotaId: number; onRotaSurumu: number; adimlar: readonly YeniAdim[] };

// Başka ürünün revizyonu hedefe taşınırken hedefte kullanılmış numara boşaltılır (yeni numara alır); hedef kendi reçetesinde bileşen olamaz.
// Ara adım çıktısı (3320 a) kaynak ürünün akışına aittir, taşınmaz: adımlar statülü başlar.
export async function baskaUruneAdimlar(db: Db, kaynakRevizyonId: number, hedefUrunId: number): Promise<YeniAdim[]> {
  const kullanilmis = new Set(await s.kullanilmisOpNolari(db, hedefUrunId));
  const adimlar = icerikYazimlari(await s.icerikOku(db, kaynakRevizyonId))
    .map((a) => ({ ...a, ciktiMalzemeId: null, ...(a.opNo !== null && kullanilmis.has(a.opNo) ? { opNo: null } : {}) }));
  if (adimlar.some((a) => a.bilesenler.some((b) => b.malzemeId === hedefUrunId))) {
    throw gecersiz('Hedef ürün bu reçetede bileşen; kendisini bileşen olarak alamaz.');
  }
  return adimlar;
}

// Başka ürünün adımı yeni operasyon olur; şartnamesi operasyonla değil, hangi adımdan alındığıyla (tasimalar) gelir. Rota ile aynı işlemde
// yazılır: adımı gelip şartnamesi gelmeyen kopya kalmaz.
export interface SartnameTasima { revizyonId: number; opNo: number; operasyonId?: number | undefined; hedefOpNo: number }
export async function sartnameleriAktar(db: Db, hedefRevizyonId: number, tasimalar: readonly SartnameTasima[]): Promise<SartnameKopyasi | null> {
  if (tasimalar.length === 0) return null;
  const kaynaklar = [...new Set(tasimalar.map((x) => x.revizyonId))];
  const baglar = await s.adimSartnameleri(db, kaynaklar);
  const kaynakAdimlari = await s.revizyonOperasyonlari(db, kaynaklar);
  const hedefAdimlari = new Map((await s.icerikOku(db, hedefRevizyonId)).adimlar.map((a) => [a.opNo, a]));
  const b = await sartnameBaglami(db, baglar.map((x) => x.sartnameId));
  // Rota ekranı adımı operasyonunun adıyla gösterir; adımın kendi adı ondan ayrı olabilir.
  const operasyonAdi = new Map((await operasyonTipleri(db)).map((x) => [x.id, x.ad]));
  const sonuc: SartnameKopyasi = { gelen: 0, gelmeyen: [] };
  for (const t of tasimalar) {
    const hedef = hedefAdimlari.get(t.hedefOpNo);
    if (hedef === undefined) continue;
    const gelmedi = (sartname: string | null, neden: string): void => { sonuc.gelmeyen.push({ opNo: hedef.opNo, adim: operasyonAdi.get(hedef.operasyonTipiId) ?? hedef.ad, sartname, neden }); };
    // Kaynak rota kopyadan sonra değişmiş olabilir: adım kimliğiyle, kimliği bilinmiyorsa numarasıyla bulunur. Bulunamayanın şartnamesi var mıydı bilinmez.
    const kaynak = kaynakAdimlari.find((a) => a.revizyonId === t.revizyonId && (t.operasyonId === undefined ? a.opNo === t.opNo : Number(a.operasyonId) === t.operasyonId));
    if (kaynak === undefined) { gelmedi(null, 'kaynak adım bulunamadı'); continue; }
    const gelenler = baglar.filter((x) => x.revizyonId === t.revizyonId && x.opNo === kaynak.opNo).filter((x) => {
      const ozet = b.ozet.get(x.sartnameId);
      if (ozet === undefined) return false;
      const engel = sartnameTasimaEngeli({
        aktif: ozet.aktif, alanlar: yururlukteSurum(b, x.sartnameId)?.parametreler ?? null, kapsam: ozet.kapsam, fason: fasonAdimMi(hedef), degerler: x.degerler,
      });
      if (engel !== null) gelmedi(ozet.ad, engel);
      return engel === null;
    });
    if (gelenler.length === 0) continue;
    await s.adimSartnameleriYaz(db, hedefRevizyonId, t.hedefOpNo, gelenler);
    sonuc.gelen += gelenler.length;
  }
  return sonuc;
}

// Kopyayla açılan taslak: bütün adımlar kaynağın sırasındadır, numaraları sıradan verilmiştir.
export async function kopyaSartnameleri(db: Db, kaynakRevizyonId: number, hedefRevizyonId: number): Promise<{ sartnameKopyasi?: SartnameKopyasi }> {
  const kaynak = (await s.icerikOku(db, kaynakRevizyonId)).adimlar;
  const kopya = await sartnameleriAktar(db, hedefRevizyonId, kaynak.map((a, i) => ({ revizyonId: kaynakRevizyonId, opNo: a.opNo, hedefOpNo: (i + 1) * OP_ARALIGI })));
  if (kopya === null) return {};
  const not = gelmeyenSartnameNotu(null, kopya.gelmeyen, AZAMI_REVIZYON_NOTU);
  if (not !== null) await s.acilisNotuYaz(db, hedefRevizyonId, not);
  return { sartnameKopyasi: kopya };
}

export const ROTA_BASKA_URUNUN = 'Rota bu ürünün değil.';

// Şablondan ya da karttan açılan adım istasyon ve süreyi operasyon tipinin katalog değerinden alır (3273 a; çalışma alanında paletten
// eklemeyle aynı kural; 4310 kart yolu). Katalogda değer yoksa alan boş kalır: sıfır uydurulmaz. Ayar süresi ayar bölümüne yazılır
// (toplamdanBolum ile aynı).
type KatalogTipi = Awaited<ReturnType<typeof operasyonTipleri>>[number];
function katalogdanAdim(t: KatalogTipi | undefined, a: { opNo: number | null; operasyonTipiId: number; ad: string }): YeniAdim {
  const ayar = sayiyaCevir(t?.varsayilanAyarDk ?? null);
  const birim = sayiyaCevir(t?.varsayilanBirimDk ?? null);
  const istasyon = t?.varsayilanIstasyonId ?? null;
  return {
    opNo: a.opNo, operasyonTipiId: a.operasyonTipiId, ad: a.ad, kaynak: istasyon === null ? null : { tur: 'istasyon', id: istasyon },
    ayarSuresiDk: ayar, birimSureDk: null, islemSuresiDk: birim !== null && birim > 0 ? birim : null, degisimSuresiDk: null, terminGun: null,
    bagimlilik: 'bekleyen' as Bagimlilik, devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek' as MakineKullanimi,
    enKucukParca: null, cevrimdeParca: 1, yenidenAyar: true, ilkParca: 'yok', kontrolTuru: 'gkk' as const, muayeneSuresiSaat: null,
    ...(ayar !== null && ayar > 0 ? { hazirlikDk: 0, ayar: true, ayarDk: ayar } : { hazirlikDk: ayar, ayar: false, ayarDk: null }),
    adaylar: [], bilesenler: [], yanUrunler: [], dal: null, birlesen: [], adetCarpani: null, ciktiMalzemeId: null,
  };
}

// Şablon satırının değerleri; adımın kendi değeri yoksa null.
export function sablonSatirDegeri(x: s.SablonAdimSatiri): SablonAdimDegeri | null {
  const d: SablonAdimDegeri = {
    istasyonId: x.istasyonId, makineId: x.makineId, fason: x.fason, fasonFirmaId: x.fasonFirmaId, terminGun: x.terminGun,
    hazirlikDk: sayiyaCevir(x.hazirlikDk), ayarDk: sayiyaCevir(x.ayarDk), islemSuresiDk: sayiyaCevir(x.islemSuresiDk), degisimSuresiDk: sayiyaCevir(x.degisimSuresiDk),
    beklemeDk: sayiyaCevir(x.beklemeDk), bagimlilik: x.bagimlilik, devirAdedi: x.devirAdedi, firePayiYuzde: sayiyaCevir(x.firePayiYuzde), cevrimdeParca: x.cevrimdeParca,
  };
  return sablonDegeriBosMu(d) ? null : d;
}

const sablonKaynagi = (d: SablonAdimDegeri): AdimKaynagi | null => (d.fason ? { tur: 'fason', id: d.fasonFirmaId }
  : d.makineId !== null ? { tur: 'makine', id: d.makineId } : d.istasyonId !== null ? { tur: 'istasyon', id: d.istasyonId } : null);

// Şablonda yazılı değer şablondan, boş olan katalogdan gelir. Kullanımdan kalkmış istasyon ya da makine boş gelir ve katalogdan dolmaz
// (şablonu yazan başka bir yer seçmişti); kullanımdan kalkmış firma firmasız fasondur. Fason adım katalogdan istasyon ve süre almaz.
function sablondanAdim(t: KatalogTipi | undefined, st: s.SablonAdimSatiri, d: SablonAdimDegeri, kapaliMi: (k: AdimKaynagi) => boolean): YeniAdim {
  const k = katalogdanAdim(t, { opNo: null, operasyonTipiId: st.operasyonTipiId, ad: st.ad });
  const kaynak = sablonKaynagi(d);
  const hazirlikVar = d.hazirlikDk !== null || d.ayarDk !== null;
  const ortak: YeniAdim = {
    ...k, bagimlilik: d.bagimlilik ?? 'bekleyen', devirAdedi: d.devirAdedi, firePayiYuzde: d.firePayiYuzde ?? 0, beklemeDk: d.beklemeDk, cevrimdeParca: d.cevrimdeParca ?? 1,
  };
  if (d.fason) {
    return {
      ...ortak, kaynak: kaynak === null || kapaliMi(kaynak) ? { tur: 'fason', id: null } : kaynak, terminGun: d.terminGun,
      ayarSuresiDk: null, hazirlikDk: null, ayar: false, ayarDk: null, islemSuresiDk: null, fasonTuru: fasonTuruVarsayilani(t),
    };
  }
  return {
    ...ortak, kaynak: kaynak === null ? k.kaynak : kapaliMi(kaynak) ? null : kaynak,
    ...(hazirlikVar ? { ayarSuresiDk: (d.hazirlikDk ?? 0) + (d.ayarDk ?? 0), hazirlikDk: d.hazirlikDk, ayar: d.ayarDk !== null, ayarDk: d.ayarDk } : {}),
    ...(d.islemSuresiDk !== null ? { islemSuresiDk: d.islemSuresiDk, degisimSuresiDk: d.degisimSuresiDk } : {}),
  };
}

export async function sablonAdimlariniKur(db: Db, sablonId: number): Promise<YeniAdim[]> {
  const tipler = new Map((await operasyonTipleri(db)).map((t) => [t.id, t]));
  const satirlar = (await s.sablonAdimlari(db, [sablonId])).map((st) => ({ st, d: sablonSatirDegeri(st) }));
  const kaynaklar = satirlar.flatMap(({ d }) => { const k = d === null ? null : sablonKaynagi(d); return k !== null && secilmisMi(k) ? [k] : []; });
  const kapali = new Set<string>();
  if (kaynaklar.length > 0) {
    const kb = await kaynakBaglami(db);
    for (const k of kaynaklar) if (!(await kaynakOzetiAl(db, kb, k)).aktif) kapali.add(kaynakAnahtari(k));
  }
  return ilkAdimiDuzenle(satirlar.map(({ st, d }) => (d === null ? katalogdanAdim(tipler.get(st.operasyonTipiId), { opNo: null, operasyonTipiId: st.operasyonTipiId, ad: st.ad })
    : sablondanAdim(tipler.get(st.operasyonTipiId), st, d, (k) => kapali.has(kaynakAnahtari(k))))));
}

// Kartın operasyonlarından ilk taslak: şablon adımıyla aynı katalog kuralı (4310: kartta istasyon yoktur, operasyon tipinin
// varsayılan istasyonu gelir).
async function karttanTaslakAdimlari(db: Db, kart: readonly { opNo: number | null; operasyonTipiId: number; ad: string }[]): Promise<YeniAdim[]> {
  const tipler = new Map((await operasyonTipleri(db)).map((t) => [t.id, t]));
  return kart.map((a) => katalogdanAdim(tipler.get(a.operasyonTipiId), a));
}

// Taslak verilen rotada açılır; rota verilmezse ürünün Standart rotasında (3247 a). Açık revizyon ve harf rota başınadır.
export async function taslagiAc(db: Db, acanKisiId: number, urunId: number, kaynak: TaslakKaynagi, rotaId: number | null = null): Promise<KomutCevabi> {
  const urun = await rotaKurulabilirUrun(db, urunId);
  if (rotaId !== null) {
    const rota = await s.rotaOku(db, rotaId);
    if (!rota || rota.malzemeId !== urunId) throw cakisma(ROTA_BASKA_URUNUN);
  }
  const hedefRota = rotaId ?? await s.standartRotaId(db, urunId);
  if (await s.rotadaAcikRevizyonVarMi(db, hedefRota)) throw cakisma(TASLAK_ACIK);
  const harf = revizyonHarfi(await s.rotaHarfleri(db, hedefRota));
  if (harf === null) throw gecersiz('Bu ürünün revizyon harfleri tükendi.');
  let adimlar: YeniAdim[] = [];
  let kaynakId: number | null = null;
  // Bağı yalnız şablondan açılan ilk revizyon taşır; istemciden alınmaz (Risk K3).
  let kaynakSablonId: number | null = null;
  if (kaynak.tur === 'revizyon') {
    const k = await s.revizyonOku(db, kaynak.revizyonId);
    if (!k || k.malzemeId !== urunId) throw dogrulama('Kaynak revizyon bu ürünün değil.', 'kaynak.revizyonId');
    kaynakId = k.id;
    adimlar = icerikYazimlari(await s.icerikOku(db, k.id));
  } else if (kaynak.tur === 'standart' || kaynak.tur === 'sablon') {
    // "Standart" varsayılan şablondur (#698). Şablon tipi kimlikle tutar: katalogda kod değişse de taslak açılır (#464).
    const sablonId = kaynak.tur === 'sablon' ? kaynak.sablonId : await s.varsayilanSablonId(db);
    if (sablonId === null) throw gecersiz('Varsayılan rota şablonu tanımlı değil.');
    // Kilit silme ve kullanımdan kaldırmayla yarışı sıraya koyar (Risk K1); kalkmış şablondan taslak açılmaz (K2).
    const sablon = await s.sablonKilitle(db, sablonId);
    if (!sablon) throw dogrulama('Şablon bulunamadı.', 'kaynak.sablonId');
    if (!sablon.aktif) throw gecersiz('Bu şablon kullanımdan kaldırılmış.');
    adimlar = await sablonAdimlariniKur(db, sablonId);
    if (adimlar.length === 0) throw gecersiz('Şablonda adım yok.');
    kaynakSablonId = sablonId;
  } else if (kaynak.tur === 'kart') {
    // Aktarım tek yönlüdür ve yalnız ilk rotada: kart sonradan değişse de var olan rota değişmez, kartta kopya kalır (#688).
    if ((await s.harfler(db, urunId)).length > 0) throw cakisma('Bu ürünün rotası var; karttan yalnız ilk rota açılır.');
    const kart = await kartAdimlari(db, urunId);
    if (!kart) throw gecersiz('Kartta operasyon yok.');
    adimlar = await karttanTaslakAdimlari(db, kart);
  } else if (kaynak.tur === 'urun') {
    if ((await s.harfler(db, urunId)).length > 0) throw cakisma(ROTA_VAR);
    kaynakId = await s.yururluktekiRevizyonId(db, kaynak.urunId);
    if (kaynakId === null) throw gecersiz('Kaynak ürünün yürürlükte rotası yok.');
    adimlar = await baskaUruneAdimlar(db, kaynakId, urunId);
  } else if (kaynak.tur === 'on-rota') {
    adimlar = [...kaynak.adimlar];
  }
  const kaynakOnRota = kaynak.tur === 'on-rota' ? { id: kaynak.onRotaId, surum: kaynak.onRotaSurumu } : null;
  const id = await s.revizyonEkle(db, { malzemeId: urunId, malzemeTuru: turu(urun), harf, acanKisiId, kaynakRevizyonId: kaynakId, rotaId: hedefRota, kaynakSablonId, kaynakOnRota });
  await adimlariYaz(db, id, urunId, adimlar, kaynak.tur === 'revizyon' && kaynakId !== null ? await revizyonKimlikleri(db, kaynakId) : new Map());
  // Aynı ürünün revizyonunda şartname bağı operasyonla eşlenir; başka üründen gelen adımda kopyaSartnameleri taşır.
  if (kaynak.tur === 'revizyon' && kaynakId !== null) await s.adimSartnameleriniKopyala(db, kaynakId, id);
  if (kaynak.tur === 'urun' && kaynakId !== null) return { ...cevap(id, 'taslak', 1), ...await kopyaSartnameleri(db, kaynakId, id) };
  return cevap(id, 'taslak', 1);
}

/* ---------------- süreler (teorik ve gerçekleşen) ---------------- */

export const sayiMi = (m: string | null): number | null => sayiyaCevir(m);

export const gerceklesenSatirlari = (kayitlar: readonly s.GerceklesenKaydi[], operasyonId: s.OperasyonKimligi): GerceklesenSatiri[] =>
  kayitlar.filter((k) => k.operasyonId === operasyonId).map((k) => ({ id: k.id, tur: k.tur, makineId: k.makineId, sureDk: sayiMi(k.sureDk), kaynak: k.kaynak }));

// RT-79 (171 a): yürürlüğe giren revizyonda teorik süresi öncekinden farklı türlerin bekleyen ölçümü boş elle satırıyla boşaltılır. Adımın
// kendi süresi makinesiz görünümü ve adımın makinesinin ölçümünü, aday süresi o makinenin ölçümünü kapatır. Bekleyen ölçümü olmayan yere satır yazılmaz.
export async function olcumleriBosalt(db: Db, kisiId: number, malzemeId: number, eskiId: number | null, yeniId: number): Promise<void> {
  const yeni = await s.icerikOku(db, yeniId);
  const eski = eskiId === null ? null : await s.icerikOku(db, eskiId);
  const kayitlar = await s.gerceklesenSureler(db, yeni.adimlar.map((a) => a.operasyonId));
  const sureleri = (x: { ayarSuresiDk: string | null; birimSureDk: string | null; islemSuresiDk: string | null; degisimSuresiDk: string | null }): AdimSureleri => ({
    ayarSuresiDk: sayiMi(x.ayarSuresiDk), birimSureDk: sayiMi(x.birimSureDk), islemSuresiDk: sayiMi(x.islemSuresiDk), degisimSuresiDk: sayiMi(x.degisimSuresiDk),
  });
  for (const a of yeni.adimlar) {
    // Revizyonlar arasında adım operasyon kimliğiyle eşlenir: OP numarası revizyonda yeniden dizilebilir (3250 b).
    const o = eski?.adimlar.find((x) => x.operasyonId === a.operasyonId);
    const yerler: { makineId: number | null; turler: GerceklesenTuru[] }[] = [];
    const kendi = degisenTurler(o ? sureleri(o) : null, sureleri(a));
    yerler.push({ makineId: null, turler: kendi });
    if (a.kaynak?.tur === 'makine') yerler.push({ makineId: a.kaynak.id, turler: kendi });
    for (const x of yeni.adaylar.filter((y) => y.adimId === a.id && y.kaynak.tur === 'makine')) {
      const ox = o === undefined ? undefined : eski?.adaylar.find((y) => y.adimId === o.id && y.kaynak.tur === 'makine' && y.kaynak.id === x.kaynak.id);
      yerler.push({ makineId: x.kaynak.id, turler: degisenTurler(ox ? sureleri(ox) : null, sureleri(x)) });
    }
    const satirlar = gerceklesenSatirlari(kayitlar, a.operasyonId);
    for (const { makineId, turler } of yerler) {
      const bekleyen = bekleyenOlcum(makineId === null ? satirlar : satirlar.filter((x) => x.makineId === makineId), makineId);
      for (const tur of turler) {
        if (bekleyen[tur] === null) continue;
        await s.gerceklesenEkle(db, { operasyonId: a.operasyonId, tur, makineId, sureDk: null, kisiId });
      }
    }
  }
}


// Emre kopya ve emirlere uygula aynı girdiyi kurar: her rota adımı bir iş emri, talimatın o anki metni kontrol listesi.
export async function isEmriGirdileri(db: Db, malzemeId: number, rota: NonNullable<Awaited<ReturnType<typeof revizyonGetir>>>) {
  const gecerli = await s.gecerliTalimatlar(db, malzemeId);
  const adimlar = await surumAdimlari(db, gecerli.map((t) => t.id));
  // Adımlı sürümde madde adımın başlığı, açıklaması adımın metnidir; düz metin sürüm satır satır bölünür.
  const listeler = new Map(gecerli.map((t) => {
    const a = adimlar.get(t.id);
    return [t.operasyonId, a ? adimliKontrolListesi(a) : kontrolListesi(t.metin)];
  }));
  // 3249 b: kendi talimatı olmayan adıma, operasyon tipinin emre gelen şablonu kopyalanır (bağ kurulmaz; şablon sonra değişirse emir değişmez).
  const sablonlar = new Map<number, ReturnType<typeof adimliKontrolListesi>>();
  const tipler = [...new Set(rota.adimlar.filter((a) => !listeler.has(a.operasyonId) && a.operasyonTipiId !== null).map((a) => a.operasyonTipiId as number))];
  for (const x of tipler.length === 0 ? [] : await s.emreGelenSablonlar(db, tipler)) {
    const a = talimatAdimlariKur(await s.talimatSablonAdimlari(db, x.id), []).get(x.id) ?? [];
    if (a.length > 0) sablonlar.set(x.operasyonTipiId, adimliKontrolListesi(a));
  }
  return rota.adimlar.map((a) => ({
    sira: a.sira, opNo: a.opNo, operasyonId: a.operasyonId as number, ad: a.ad, operasyonTipiId: a.operasyonTipiId,
    ...isEmriKaynagi(a), ayarSuresiDk: a.ayarSuresiDk,
    birimSureDk: a.birimSureDk, terminGun: a.fason?.terminGun ?? a.kontrolDisi?.terminGun ?? null, talimatSurumu: a.talimatSurumu,
    // 4298: kontrol dış adımı emre bayrağıyla gelir (emirde de kaynaksız ve günlüdür; bayraksız gelse günlü adım emir kısıtını kırardı).
    kontrolDisi: a.kontrolDisi !== null,
    fasonTuru: a.fason?.tur ?? null,
    donusKontrolu: a.fason?.donusKontrolu ?? null, kontrolBeklemeGun: a.fason?.kontrolBeklemeGun ?? null,
    // 5526: yarım tanım emre gitmez; o adım emirde eski düzende yürür.
    muayene: muayeneTanimiTam(a.muayene) ? a.muayene : null,
    ...isEmriBagimliligi(a),
    adetCarpani: a.adetCarpani,
    kontrolListesi: listeler.get(a.operasyonId) ?? (a.operasyonTipiId === null ? undefined : sablonlar.get(a.operasyonTipiId)) ?? [],
    // Emir adedi istenen sağlam çıktıdır (250 a): ihtiyacı adımın fire payı büyütür; adım ayarları planın girdisidir, varsayılana düşmez.
    firePayiYuzde: a.firePayiYuzde, makineKullanimi: a.makineKullanimi, enKucukParca: a.enKucukParca, cevrimdeParca: a.cevrimdeParca, yenidenAyar: a.yenidenAyar, kontrolTuru: a.kontrolTuru, muayeneSuresiSaat: a.muayeneSuresiSaat === null ? null : Number(a.muayeneSuresiSaat),
    beklemeDk: a.beklemeDk === null ? null : Number(a.beklemeDk),
    // İş emrinin adayı makine ya da kişidir; istasyon adayı emirde karşılıksızdır, adımın istasyonu zaten başlıktır.
    adaylar: a.adaylar.flatMap((x) => (x.kaynak.tur === 'istasyon' ? [] : [{ kaynak: { tur: x.kaynak.tur, id: x.kaynak.id }, ayarSuresiDk: x.ayarSuresiDk, birimSureDk: x.birimSureDk }])),
    // Adımın girenleri emre kopyalanır: stok üretim sayımında adımın girdisini bunlardan sarf eder; yoksa sayım yalnız ürün girişi olur.
    bilesenler: a.bilesenler.map((b) => ({ malzemeNo: b.malzemeId, miktar: String(b.miktar), fireYuzde: String(b.fireYuzde) })),
  }));
}

/* ---------------- işlem şartnamesi (971 a) ---------------- */

export const SARTNAME_YOK = 'İşlem şartnamesi bulunamadı.';

export async function surumAyrintilari(db: Db, surumIdleri: readonly number[]): Promise<Map<number, SartnameSurumu>> {
  const tekil = [...new Set(surumIdleri)];
  if (tekil.length === 0) return new Map();
  const surumler = await s.surumleriOku(db, tekil);
  const parametreler = await s.surumParametreleri(db, tekil);
  const atiflar = await s.surumAtiflari(db, tekil);
  const ad = await kisiAdlari(db, surumler.flatMap((v) => [v.acanKisiId, v.yayinlayanKisiId].filter((k): k is number => k !== null)));
  const kisi = (id: number | null) => (id === null ? null : { id, ad: ad.get(id) ?? null });
  return new Map(surumler.map((v) => [v.id, {
    id: v.id, surumNo: v.surumNo, durum: v.durum, istenenBelgeler: v.istenenBelgeler, terminalNotu: v.terminalNotu, degisiklikNotu: v.degisiklikNotu,
    acan: kisi(v.acanKisiId), acilma: v.acilma, yayinlayan: kisi(v.yayinlayanKisiId), yayin: v.yayin,
    parametreler: parametreler.filter((p) => p.surumId === v.id).map(({ surumId: _, ...p }) => p),
    atiflar: atiflar.filter((a) => a.surumId === v.id).map((a) => ({
      sira: a.sira, standart: { id: a.standartId, numara: a.numara, kisaAciklama: a.kisaAciklama }, rol: a.rol as SartnameSurumu['atiflar'][number]['rol'], not: a.not,
    })),
  }]));
}

/* ---- adım şartnameleri ---- */

export const fasonAdimMi = (a: { kaynak: AdimKaynagi | null }): boolean => a.kaynak?.tur === 'fason';

interface SartnameBaglami { ozet: Map<number, s.SartnameSatiri>; surum: Map<number, SartnameSurumu> }

export async function sartnameBaglami(db: Db, sartnameIdleri: readonly number[]): Promise<SartnameBaglami> {
  const tekil = [...new Set(sartnameIdleri)];
  const satirlar = tekil.length === 0 ? [] : await s.sartnameleriOku(db, tekil);
  const surum = await surumAyrintilari(db, satirlar.flatMap((x) => (x.yururlukteSurumId === null ? [] : [x.yururlukteSurumId])));
  return { ozet: new Map(satirlar.map((x) => [x.id, x])), surum };
}

export const yururlukteSurum = (b: SartnameBaglami, sartnameId: number): SartnameSurumu | null => {
  const id = b.ozet.get(sartnameId)?.yururlukteSurumId;
  return id === null || id === undefined ? null : b.surum.get(id) ?? null;
};

export async function sartnameOnayDenetimi(db: Db, revizyonId: number, icerik: Icerik): Promise<void> {
  const baglar = await s.adimSartnameleri(db, [revizyonId]);
  if (baglar.length === 0) return;
  const b = await sartnameBaglami(db, baglar.map((x) => x.sartnameId));
  const adimlar = new Map(icerik.adimlar.map((a) => [a.opNo, a]));
  const hata = sartnameOnayEngeli(baglar.flatMap((x) => {
    const ozet = b.ozet.get(x.sartnameId);
    const adim = adimlar.get(x.opNo);
    if (!ozet || !adim) return [];
    const yururlukte = yururlukteSurum(b, x.sartnameId);
    return [{
      opNo: x.opNo, kod: ozet.kod, aktif: ozet.aktif, yururlukteVar: yururlukte !== null, kapsamUyar: kapsamUyarMi(ozet.kapsam, fasonAdimMi(adim)),
      eksikler: yururlukte ? eksikZorunlular(yururlukte.parametreler, cozulmusDegerler(yururlukte.parametreler, x.degerler)) : [],
    }];
  }));
  if (hata) throw gecersiz(hata);
}

// Emir açılırken (ya da başlamamış iş emri yenilenirken) adımın şartnameleri o an yürürlükteki sürümle ve çözülmüş değerlerle
// iş emrine sabitlenir. Sonradan yayınlanan sürüm sabitlenmiş iş emrini değiştirmez.
// Adımın bağları yürürlükteki sürümle çözülür; yayınlanmış sürümü olmayan ya da zorunlusu boş kalan bağ sabitlenemez.
type AdimSabiti = { sabitler: { surumId: number; degerler: ParametreDegerleri }[] } | { hata: string };
export function adimSabitleri(b: Awaited<ReturnType<typeof sartnameBaglami>>, baglar: readonly s.AdimSartnameSatiri[], opNo: number): AdimSabiti {
  const sabitler: { surumId: number; degerler: ParametreDegerleri }[] = [];
  for (const x of baglar.filter((y) => y.opNo === opNo)) {
    const kod = b.ozet.get(x.sartnameId)?.kod ?? String(x.sartnameId);
    const yururlukte = yururlukteSurum(b, x.sartnameId);
    if (!yururlukte) return { hata: `OP ${opNo}: ${kod} şartnamesinin yayınlanmış sürümü yok; emir açılamaz.` };
    const degerler = cozulmusDegerler(yururlukte.parametreler, x.degerler);
    const eksik = eksikZorunlular(yururlukte.parametreler, degerler);
    if (eksik.length > 0) return { hata: `OP ${opNo}: ${kod} şartnamesinde zorunlu alan boş (${eksik.join(', ')}); emir açılamaz.` };
    sabitler.push({ surumId: yururlukte.id, degerler });
  }
  return { sabitler };
}

export async function isEmirlerineSabitle(db: Db, kisiId: number, revizyonId: number, isEmirleri: readonly { id: number; opNo: number }[]): Promise<void> {
  await isEmirlerineEkipmanYaz(db, revizyonId, isEmirleri);
  await isEmirlerineYerYaz(db, revizyonId, isEmirleri);
  const baglar = await s.adimSartnameleri(db, [revizyonId]);
  if (baglar.length === 0) return;
  const b = await sartnameBaglami(db, baglar.map((x) => x.sartnameId));
  for (const ie of isEmirleri) {
    const r = adimSabitleri(b, baglar, ie.opNo);
    if ('hata' in r) throw gecersiz(r.hata);
    if (r.sabitler.length > 0) await s.isEmriSabitle(db, ie.id, r.sabitler, kisiId);
  }
}

// 4248 R (Risk f, k, m): adımın giriş ve çıkış yeri emir açılırken iş emrine kopyalanır (bütün açma yolları buradan geçer); iki yer de boşsa
// satır yok, iş emri bugünkü kuralda (istasyonun yeri) kalır.
async function isEmirlerineYerYaz(db: Db, revizyonId: number, isEmirleri: readonly { id: number; opNo: number }[]): Promise<void> {
  const adimi = new Map((await s.icerikOku(db, revizyonId)).adimlar.map((a) => [a.opNo, a]));
  for (const ie of isEmirleri) {
    const a = adimi.get(ie.opNo);
    if (a !== undefined) await s.isEmriYeriYaz(db, ie.id, { girisKonumId: a.girisKonumId, cikisKonumId: a.cikisKonumId });
  }
}
// Adım ekipmanı (2893-4 a) emir açılırken rota adımından iş emrine kopyalanır; revizyon sonradan değişse de iş emrinin listesi kalır.
async function isEmirlerineEkipmanYaz(db: Db, revizyonId: number, isEmirleri: readonly { id: number; opNo: number }[]): Promise<void> {
  const icerik = await s.icerikOku(db, revizyonId);
  const ekipman = icerik.ekipman ?? [];
  if (ekipman.length === 0) return;
  const adimi = new Map(icerik.adimlar.map((a) => [a.opNo, a.id]));
  for (const ie of isEmirleri) {
    const adimId = adimi.get(ie.opNo);
    if (adimId === undefined) continue;
    await s.isEmriEkipmaniYaz(db, ie.id, ekipman.filter((x) => x.adimId === adimId).map(({ tur, malzemeId, aletTuruId, aciklama, adet, asama }) => ({ tur, malzemeId, aletTuruId, aciklama, adet, asama })));
  }
}
