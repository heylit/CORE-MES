import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, onayGerekli, UygulamaHatasi, yetkiYok } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import {
  AZ_ONCE_DAKIKA, COZUNURLUKLER, DOSYA_UZANTILARI, EN_COK_ADET, SABLON_TURU_ADLARI, YAZICI_DILLERI, YAZICI_DILI_ADLARI, type AzOnceAyrintisi, type BasCevabi, type BasGovdesi, type Basilmayan, type BasilmayanAyrintisi, type BaskilarCevabi, type AtlaCevabi, type AtlaGovdesi, type CikmadiCevabi, type CikmadiGovdesi, type BekleyenlerCevabi, type CiktiCevabi, type EtiketlerCevabi, type CiktiSecenekleri, type DogrudanBaski, type IndirCevabi, type YazdirCevabi, type YazdirGovdesi,
  type KayitCiktiCevabi, type KayitSecimi, type KayitTuru, type RaflarCevabi,
  type OnizlemeOgesi, type OzelOlcu, type OzelOlcuBilgisi, type Sablon, type SablonListesiOgesi, type SablonlarCevabi, type Yazici, type YaziciAcGovdesi, type YaziciGuncelleGovdesi, type YazicilarCevabi,
} from '#paylasilan/sozlesme/etiket-merkezi.ts';
import type { HataliEtiketHali } from '#paylasilan/sozlesme/stok.ts';
import type { HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { KOD_ONEKI, okunurKod } from '#paylasilan/kod-sozlugu.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { defterIzleri } from '../denetim/disari.ts';
import { izleriEkle, kisiAdlari } from '../kisiler/disari.ts';
import { bolumAdlari, gozler, raflar } from '../atolye/disari.ts';
import { malzemeOzellikleri, malzemeOzetleri } from '../malzemeler/disari.ts';
import { siparisSatirlari } from '../satin-alma/disari.ts';
import { istasyonAdlari } from '../istasyonlar/disari.ts';
import { acilisEtiketleri, emirLotAkisinda, etiketKaliteDegisimleri, etiketMalKabulleri, etiketRefakatVerilisleri, etiketteMusteriMali, reddiBozulanKayitlar, etiketTeslimleri, etiketUretimEtiketleri, teslimEtiketleri, uretimEtiketleri, istasyonKonumlari, konumAdlari, lotEtiketleri, hataliParcaLotuMu, malzemeKartiEngelleri, malzemeKartiHalleri, malzemeKartlari, uretimLotlarininEtiketleri, malzemeEtiketleri, refakatPartisi, sevkKalemlerininLotlari, type MalzemeEtiketi, type MalzemeKartiHali } from '../stok/disari.ts';
import { koliKalemleri } from '../sevkiyat/disari.ts';
import { emirlerinParcaRevizyonlari, emirNolari, hataliKaydi, hataliKayitlari, refakatKarti } from '../uretim-emirleri/disari.ts';
import { yaziciAgiOku } from './ag.ts';
import { tcpGonder, type Gonderici } from './gonderici.ts';
import {
  BEKLEYEN_GUN, basilmamaIletisi, basimIzi, basimSayilirMi, cikmadiIsaretlenebilir, darAtlamaEngeli, darBasmaEngeli, darCikmadiEngeli, defterKayitTuru, defterTuru, kodHazirla, baskiEngeli, enKucukOlcu, okunurluk, olcekle, bekleyenBaslangici, bekleyenSirasi, dogrudanBaskiDurumu, hataliBekleyenleri, hataliEtiketHalleri, basimGunu, kaliteBekleyenleri, malKabulBekleyenleri, refakatBekleyenleri, hataliParcaDegerleri, kaliteDurumDegerleri, koliHatasi, kopyaDegerleri, olculuAd, olcusuDegisirMi, sevkKoliDegerleri, indirmeEngeli, istasyonDegerleri, kayitUyumHatasi, konumDegerleri, lotDegerleri, malzemeDegerleri, malzemeEtiketiDegerleri, acilisSatiriDegerleri, rafDegerleri, refakatPartisiDegerleri, sablonHatalari, teslimBekleyenleri, teslimDegerleri, uretimEtiketiBekleyenleri, uretimEtiketiDegerleri, toplamEtiketHatasi, yaziciAdresHatasi, yerlesim, type AlanDegerleri, type MalzemeEtiketiGirdisi, malzemeKartiBekleyenleri, malzemeKartiKagidi, malzemeKartiDegerleri, sonra,
} from './kurallar.ts';
import { gkkOzetleri } from './gkk-ozeti.ts';
import { hataliKunyeleri, koliKunyeleri, malzemeKunyeleri, refakatKunyeleri, uretimKunyeleri, type RefakatEtiketiSatiri, type UretimEtiketiSatiri } from './kunye.ts';
import { adliKunye, rafKunyesi } from './kunye-kurallar.ts';
import { ORTAK_CIZIMLER } from './tablo-cizimleri.ts';
import { ALANLAR, HAZIR_SABLONLAR, ORNEK_DEGERLER } from './sablonlar.ts';
import {
  atlamaEkle, azOnceBasilanlar, basimZamanlari, baskiEkle, dusumBaskisiOku, dusumEkle, varsayilanSablonEkle, varsayilanSablonlariOku, etiketTurleriOku, sablonOlculeriOku, sablonOlcusuEkle, sonAtlamalar, sonBaskilar, sonBasimlar, yaziciEkle, yaziciGuncelle, yaziciOku, yaziciVarMi, yaziciYazanlari, yazicilariOku, type YaziciYazimi,
} from './sorgular.ts';
import { KOMUT_URETICILERI, pplbDenemesi, zplDenemesi } from './yazici-dili.ts';

const okur = (k: Kullanici): boolean => islemVarMi(k, 'etiket-merkezi.oku');
function darBasmaDenetle(k: Kullanici, kayitTuru: KayitTuru | null): void {
  const engel = darBasmaEngeli(okur(k), kayitTuru);
  if (engel !== null) throw yetkiYok(engel);
}

// 3306 a: en son ölçü satırı etkindir; boş ölçülü satır tasarım ölçüsüne dönüştür ama değişikliği (kim, ne zaman) yine gösterir.
async function etkinOlculer(db: Db, anahtar?: string): Promise<Map<string, { olcu: OzelOlcu | null; kisiId: number; zaman: string }>> {
  const satirlar = await sablonOlculeriOku(db, anahtar);
  return new Map(satirlar.map((x) => [x.sablonAnahtar, {
    olcu: x.genislik === null || x.yukseklik === null ? null : { genislik: x.genislik, yukseklik: x.yukseklik }, kisiId: x.kisiId, zaman: x.zaman,
  }]));
}

// Basarken ölçü verilmemişse şablonun varsayılanı kullanılır; yoksa tasarım ölçüsü (olcekliSablon null döner).
async function etkinSecenek<T extends { olcu?: OzelOlcu }>(db: Db, sablon: Sablon, secenek: T): Promise<T> {
  if (secenek.olcu !== undefined || !olcusuDegisirMi(sablon.tur)) return secenek;
  const olcu = (await etkinOlculer(db, sablon.anahtar)).get(sablon.anahtar)?.olcu ?? null;
  return olcu === null || !olcuSigar(sablon, olcu) ? secenek : { ...secenek, olcu };
}

// Kayıtlı ölçü eski çizim için verilmiş olabilir: yeni çizim o ölçüde okunmuyorsa basım durmaz, tasarım ölçüsüyle sürer ve listede yazar.
function olcuSigar(sablon: Sablon, olcu: OzelOlcu): boolean {
  try { olcuyuDenetle(sablon, olcu); return true; } catch (h) { if (h instanceof UygulamaHatasi) return false; throw h; }
}
function olcuyuDenetle(sablon: Sablon, olcu: OzelOlcu): void {
  const olcekli = olcekliSablon(sablon, olcu);
  const degerler = ORNEK_DEGERLER[sablon.tur];
  if (olcekli !== null) ozelOlcuBilgisiUret(sablon, olcekli, [yerlesim(olcekli.sablon, degerler, false, sablon)], degerler);
}

async function sablonListesi(db: Db, anahtar?: string): Promise<SablonListesiOgesi[]> {
  const olculer = await etkinOlculer(db, anahtar);
  const adlar = await kisiAdlari(db, [...olculer.values()].map((o) => o.kisiId));
  const varsayilanlar = await varsayilanSablonlariOku(db);
  return HAZIR_SABLONLAR.filter((s) => anahtar === undefined || s.anahtar === anahtar).map((s) => {
    const kayit = olculer.get(s.anahtar);
    const tasarim = { genislik: s.genislik, yukseklik: s.yukseklik };
    const sigmayan = kayit?.olcu && !olcuSigar(s, kayit.olcu) ? kayit.olcu : null;
    const etkin = sigmayan === null ? kayit?.olcu ?? tasarim : tasarim;
    return {
      ...s, ...etkin, ad: etkin === tasarim ? s.ad : olculuAd(s.ad, tasarim, etkin), tasarim,
      ...(sigmayan === null ? {} : { okunmayanOlcu: sigmayan }),
      yerlesim: s.yerlesim ?? 'serit', taban: s.taban ?? s.anahtar, varsayilan: etkinVarsayilan(s.taban ?? s.anahtar, varsayilanlar) === s.anahtar,
      degisiklik: kayit ? { kisi: adlar.get(kayit.kisiId) ?? null, zaman: kayit.zaman } : null,
    };
  });
}

// Tür ve boyun (taban) varsayılanı: kayıtlı anahtar hâlâ o tabanın yerleşimiyse o, yoksa şeridin kendisi.
function etkinVarsayilan(taban: string, kayitlar: ReadonlyMap<string, string>): string {
  const kayitli = kayitlar.get(taban);
  if (kayitli !== undefined && HAZIR_SABLONLAR.some((s) => s.anahtar === kayitli && (s.taban ?? s.anahtar) === taban)) return kayitli;
  return taban;
}

// 3544: Etiket Merkezi > Şablonlar > Varsayılan yap. Yazıcı denemesinin yerleşimi yoktur. Sablon yazma işlemi (sablon-yaz) gerekir.
export async function varsayilanYap(db: Db, kullanici: Kullanici, anahtar: string): Promise<SablonListesiOgesi> {
  const sablon = sablonBul(anahtar);
  if (sablon.tur === 'deneme') throw dogrulama('Yazıcı denemesinin varsayılan yerleşimi olmaz.');
  await varsayilanSablonEkle(db, sablon.taban ?? sablon.anahtar, anahtar, kullanici.id);
  const [oge] = await sablonListesi(db, anahtar);
  if (!oge) throw new Error('Şablon okunamadı.');
  return oge;
}

export const sablonlar = async (db: Db): Promise<SablonlarCevabi> => ({
  sablonlar: await sablonListesi(db),
  alanlar: ALANLAR,
  secenekler: {
    diller: YAZICI_DILLERI.map((deger) => ({ deger, ad: YAZICI_DILI_ADLARI[deger] })),
    cozunurlukler: [...COZUNURLUKLER],
    enCokAdet: EN_COK_ADET,
    turAdlari: SABLON_TURU_ADLARI,
  },
});

// 3306 a: varsayılan ölçü bütün cihazlar içindir; okunmayacak ölçü örnek değerle denetlenir ve kaydedilmez (sessiz dönüş yok).
// Tasarım ölçüsüne eşit ölçü "tasarıma dön" satırı olarak yazılır.
export async function sablonOlcusuYaz(db: Db, kullanici: Kullanici, anahtar: string, olcu: OzelOlcu | null): Promise<SablonListesiOgesi> {
  const sablon = sablonBul(anahtar);
  if (!olcusuDegisirMi(sablon.tur)) throw dogrulama('Yazıcı denemesinin ölçüsü değişmez.');
  const yeni = olcu === null || (olcu.genislik === sablon.genislik && olcu.yukseklik === sablon.yukseklik) ? null : olcu;
  if (yeni !== null) olcuyuDenetle(sablon, yeni);
  await sablonOlcusuEkle(db, anahtar, yeni, kullanici.id);
  const [oge] = await sablonListesi(db, anahtar);
  if (!oge) throw new Error('Şablon ölçüsü okunamadı.');
  return oge;
}

function sablonBul(anahtar: string): Sablon {
  const sablon = HAZIR_SABLONLAR.find((s) => s.anahtar === anahtar);
  if (!sablon) throw bulunamadi('Şablon bulunamadı.');
  const hatalar = sablonHatalari(sablon);
  if (hatalar.length > 0) throw dogrulama(hatalar.join(' '));
  return sablon;
}

// EM-37: özel ölçü verilmişse tasarım orantılı ölçeklenir; şablonun kendi ölçüsü verilirse olduğu gibi kalır.
function olcekliSablon(tasarim: Sablon, olcu: OzelOlcu | undefined): { sablon: Sablon; olcek: number } | null {
  if (olcu === undefined || (olcu.genislik === tasarim.genislik && olcu.yukseklik === tasarim.yukseklik)) return null;
  const sonuc = olcekle(tasarim, olcu);
  const hatalar = sablonHatalari(sonuc.sablon);
  if (hatalar.length > 0) throw dogrulama(hatalar.join(' '));
  return sonuc;
}

// EM-38: okunmayacak ölçüde hiçbir etiket üretilmez (önizleme, komut, baskı); her etiketin kendi QR'ı denetlenir.
function ozelOlcuBilgisiUret(tasarim: Sablon, olcekli: { sablon: Sablon; olcek: number }, yerlesimler: readonly OnizlemeOgesi[][], ilkDegerler: AlanDegerleri): OzelOlcuBilgisi {
  const enKucuk = enKucukOlcu(tasarim, yerlesim(tasarim, ilkDegerler, false));
  const uyarilar = new Set<string>();
  for (const ogeler of yerlesimler) {
    const o = okunurluk(olcekli.sablon, ogeler, enKucuk);
    if (o.engel !== null) throw dogrulama(o.engel, 'en');
    o.uyarilar.forEach((u) => uyarilar.add(u));
  }
  return { tasarim: { genislik: tasarim.genislik, yukseklik: tasarim.yukseklik }, olcek: Math.round(olcekli.olcek * 1000) / 1000, uyarilar: [...uyarilar], enKucuk };
}

// Her değer kümesi için bir etiket; komutlar art arda gider, önizleme ilk etikettir.
function cikti(tasarim: Sablon, degerlerListesi: readonly AlanDegerleri[], secenek: CiktiSecenekleri): CiktiCevabi {
  const uret = KOMUT_URETICILERI[secenek.dil];
  const olcekli = olcekliSablon(tasarim, secenek.olcu);
  const sablon = olcekli?.sablon ?? tasarim;
  const yerlesimler = degerlerListesi.map((d) => yerlesim(sablon, d, secenek.sade, tasarim));
  const ozelOlcu = olcekli === null ? null : ozelOlcuBilgisiUret(tasarim, olcekli, yerlesimler, degerlerListesi[0] ?? {});
  const komut = yerlesimler
    .map((ogeler) => uret({ genislik: sablon.genislik, yukseklik: sablon.yukseklik, ogeler, dpi: secenek.dpi, adet: secenek.adet }))
    .join('');
  const olcuEki = olcekli === null ? '' : `-${String(sablon.genislik)}x${String(sablon.yukseklik)}`;
  return {
    sablon: { anahtar: sablon.anahtar, ad: sablon.ad, genislik: sablon.genislik, yukseklik: sablon.yukseklik },
    dil: secenek.dil, dpi: secenek.dpi, adet: secenek.adet,
    dosyaAdi: `${sablon.anahtar}${olcuEki}-${secenek.dpi}.${DOSYA_UZANTILARI[secenek.dil]}`,
    komut, onizleme: yerlesimler[0] ?? [], ozelOlcu,
    kodEksik: degerlerListesi[0] === undefined ? null : kodHazirla(tasarim.tur, tasarim, degerlerListesi[0])['kodEksik'] ?? null,
  };
}

// Örnek değerli çıktı yazıcı ve şablon denemesi içindir; gerçek kayıt `kayitCiktisi` ile basılır.
export async function ornekCikti(db: Db, anahtar: string, istenen: CiktiSecenekleri): Promise<CiktiCevabi> {
  const sablon = sablonBul(anahtar);
  const secenek = await etkinSecenek(db, sablon, istenen);
  const degerler = sablon.tur === 'deneme'
    ? { ...ORNEK_DEGERLER.deneme, yazici: `${YAZICI_DILI_ADLARI[secenek.dil]} · ${secenek.dpi} dpi${secenek.sade ? ' · sade' : ''}` }
    : ORNEK_DEGERLER[sablon.tur];
  const c = cikti(sablon, [degerler], secenek);
  if (sablon.tur !== 'deneme') return c;
  // 3074 a: deneme ek etiketleri (kod sayfası, harf adımı, ters yazı); önizleme ana deneme etiketidir.
  const ek = (secenek.dil === 'pplb' ? pplbDenemesi : zplDenemesi)({ genislik: c.sablon.genislik, yukseklik: c.sablon.yukseklik, dpi: secenek.dpi });
  return { ...c, komut: c.komut + ek };
}

// Mal kabul seçiminde `id` basılan lotun parti kimliğidir; deftere de o yazılır.
// esik: kaydın etiketini değiştiren son olay (hatalı parçada karar); basım sayısı oradan başlar. iptal: kayıt okunur (geçmişte numarası
// yazar) ama etiketi basılmaz.
type KayitDegeri = { id: number; baslik: string; degerler: AlanDegerleri; esik?: string | null; iptal?: boolean };

// Kayıt değerleri sahibi modülün disari.ts'inden okunur; istenen sırada döner, hiç etiket vermeyen kimlik `eksikler`e düşer.
async function kayitDegerleri(db: Db, k: KayitSecimi, anahtar: string, okuyan: Kullanici | null): Promise<{ bulunan: KayitDegeri[]; eksikler: number[] }> {
  const bulunanlar = new Map([...await kaynaktanOku(db, k, anahtar, okuyan)].map(([id, d]) => [id, d.filter((x) => x.iptal !== true)]));
  const basimlar = basimSayilirMi(k.tur) ? await basimZamanlari(db, defterTuru(k.tur), [...bulunanlar.keys()]) : new Map<number, string[]>();
  const basim = new Date();
  const bulunan = k.idler.flatMap((id) => bulunanlar.get(id) ?? []).map((d) => {
    const iz = basimIzi(k.tur, basimlar.get(d.id) ?? [], d.esik ?? null, basim);
    return { ...d, degerler: { ...d.degerler, basimIzi: iz, basimYazi: iz ?? basimGunu(basim) } };
  });
  return { bulunan, eksikler: k.idler.filter((id) => (bulunanlar.get(id) ?? []).length === 0) };
}

// Üretim malzemesinin etiketi: ortak künyeli çizimde iş, proje, ham madde lotu ve GKK'sı eklenir.
async function uretimKayitlari(db: Db, anahtar: string, okuyan: Kullanici | null, satirlar: readonly (KayitDegeri & Pick<UretimEtiketiSatiri, 'parca' | 'son'>)[]): Promise<Map<number, KayitDegeri[]>> {
  const kunyeler = ORTAK_CIZIMLER.has(anahtar) ? await uretimKunyeleri(db, okuyan, satirlar) : [];
  return tekli(new Map(satirlar.map(({ parca: _parca, son: _son, ...d }, i) => [d.id, { ...d, degerler: { ...d.degerler, ...kunyeler[i] } }])));
}
const adiyla = (d: AlanDegerleri): AlanDegerleri => ({ ...d, ...adliKunye(d) });
const tekli = (m: Map<number, KayitDegeri>): Map<number, KayitDegeri[]> => new Map([...m].map(([id, d]) => [id, [d]]));

// okuyan: müşterinin malında müşterinin adı yalnız onu görebilene yazılır.
async function kaynaktanOku(db: Db, k: KayitSecimi, anahtar: string, okuyan: Kullanici | null = null): Promise<Map<number, KayitDegeri[]>> {
  const kunyeli = ORTAK_CIZIMLER.has(anahtar);
  if (k.tur === 'konum') {
    const kodlar = await konumAdlari(db, k.idler);
    return tekli(new Map([...kodlar].map(([id, kod]) => [id, { id, baslik: kod, degerler: konumDegerleri(kod, new Date()) }])));
  }
  if (k.tur === 'raf') return tekli(await rafKayitlari(db, k.idler));
  if (k.tur === 'istasyon') {
    // Konumu açılmamış istasyonun teslim kodu yoktur; boş QR basılmaz, eksik sayılır.
    const konumlar = await istasyonKonumlari(db, k.idler);
    const adlar = await istasyonAdlari(db, [...konumlar.keys()]);
    return tekli(new Map([...konumlar].map(([id, { kod }]) => [id, { id, baslik: kod, degerler: adiyla(istasyonDegerleri(kod, adlar.get(id) ?? null, new Date())) }])));
  }
  if (k.tur === 'kalite-durum') {
    // Kimlik bakiye satırıdır; boş, lotsuz ya da olmayan satır eksik sayılır. Deftere de bakiye satırı yazılır.
    // 3124 a: değerler malzeme etiketinin alanlarını da taşır; eski kalite şablonu kendi alanlarını basar.
    const satirlar = await malzemeEtiketiDegerleriOku(db, await malzemeEtiketleri(db, { bakiyeIdler: k.idler }), okuyan, kunyeli);
    return tekli(new Map(satirlar.flatMap(({ e, degerler }) => (e.bakiyeId === null || e.konumKod === null || e.miktar === null || e.kaliteDurumu === null ? [] : [[e.bakiyeId, {
      id: e.bakiyeId, baslik: `${e.lotNo} ${e.konumKod}`,
      degerler: { ...kaliteDurumDegerleri({ ...e, konumKod: e.konumKod, miktar: e.miktar, kaliteDurumu: e.kaliteDurumu }, new Date()), ...degerler },
    }] as const]))));
  }
  if (k.tur === 'sevk-koli') {
    // Kalem başına koli sayısı kadar etiket (n/N); deftere kalem bir kez yazılır. Emir no, parça, revizyon ve lot sahiplerinden okunur.
    // Revizyon emre sabitlenendir (müşteriye giden uygunluk belgesiyle aynı); seçilmemişse kartın bugünkü çizimi basılmaz.
    const kalemler = await koliKalemleri(db, k.idler);
    const malzemeler = await malzemeOzetleri(db, [...new Set(kalemler.flatMap((x) => (x.malzemeNo === null ? [] : [x.malzemeNo])))]);
    const emirIdler = [...new Set(kalemler.flatMap((x) => (x.uretimEmriId === null ? [] : [x.uretimEmriId])))];
    const emirAdlari = await emirNolari(db, emirIdler);
    const revizyonlar = await emirlerinParcaRevizyonlari(db, emirIdler);
    const lotlar = await sevkKalemlerininLotlari(db, kalemler.flatMap((x) => (x.kaynak === 'urun' && x.uretimEmriId !== null ? [{ ...x, uretimEmriId: x.uretimEmriId }] : [])));
    const toplam = k.koli?.sayi ?? 1;
    const satirlar = kalemler.flatMap((x) => {
      const emirNo = x.uretimEmriId === null ? null : emirAdlari.get(x.uretimEmriId) ?? null;
      const kayit = { ...x, revizyon: x.uretimEmriId === null ? null : revizyonlar.get(x.uretimEmriId)?.kod ?? null, lotlar: lotlar.get(x.kalemId) ?? [] };
      const m = x.malzemeNo === null ? null : malzemeler.get(x.malzemeNo) ?? null;
      const baslik = [x.firmaAdi, emirNo ?? x.belgeNo].filter(Boolean).join(' ') || `Kalem ${x.kalemId}`;
      return Array.from({ length: toplam }, (_, i) => ({
        ...x, id: x.kalemId, baslik, degerler: sevkKoliDegerleri(kayit, emirNo, m, i + 1, toplam, k.koli?.ici ?? null, new Date()),
      }));
    });
    const kunyeler = kunyeli ? await koliKunyeleri(db, okuyan, satirlar) : [];
    const kolileri = new Map<number, KayitDegeri[]>(kalemler.map((x) => [x.kalemId, []]));
    satirlar.forEach(({ id, baslik, degerler }, i) => kolileri.get(id)!.push({ id, baslik, degerler: { ...degerler, ...kunyeler[i] } }));
    return kolileri;
  }
  if (k.tur === 'teslim') {
    // 4404: olmayan ve (4871) iptal edilen teslim basılmaz (eksik); deftere teslimin kimliği yazılır, başlık teslim no.
    const basim = new Date();
    return uretimKayitlari(db, anahtar, okuyan, (await teslimEtiketleri(db, k.idler)).map((t) => ({
      id: t.id, baslik: t.no, iptal: t.durum === 'iptal', degerler: teslimDegerleri(t, basim), parca: t, son: { ad: 'TESLİM NO', deger: t.no },
    })));
  }
  if (k.tur === 'malzeme-karti') {
    // 4706: numarasız, iptal ve başka lota birleşmiş kart basılmaz (eksik). Deftere lotun kart kimliği yazılır, başlık lot no.
    const basim = new Date();
    return uretimKayitlari(db, anahtar, okuyan, (await malzemeKartlari(db, k.idler)).map((m) => ({
      id: m.id, baslik: m.no, degerler: malzemeKartiDegerleri(m, basim), parca: m, son: { ad: 'KART KODU', deger: okunurKod(`${KOD_ONEKI['refakat-partisi']}:${m.id}`) },
    })));
  }
  if (k.tur === 'uretim-etiketi') {
    // 4570: değerler yalnız stoktaki etiket kaydından; olmayan kimlik basılmaz (eksik). Deftere etiketin kimliği yazılır, başlık etiket no.
    const basim = new Date();
    return uretimKayitlari(db, anahtar, okuyan, (await uretimEtiketleri(db, k.idler)).map((t) => ({
      id: t.id, baslik: t.no, degerler: uretimEtiketiDegerleri(t, basim), parca: t, son: { ad: 'ETİKET NO', deger: t.no },
    })));
  }
  if (k.tur === 'acilis-satiri') {
    // 4596: iptal ve lotsuz satır basılmaz (eksik). Deftere satırın kimliği yazılır, başlık lot no ve palet.
    const basim = new Date();
    const satirlar = (await acilisEtiketleri(db, k.idler)).map((e) => {
      const girdi = { ...e, giris: e.zaman, girisMiktar: e.miktar };
      return { id: e.id, baslik: `${e.lotNo} P${e.paletNo}`, degerler: acilisSatiriDegerleri(girdi, basim), partiId: null, statuId: null, siparisSatirId: null, e: { ...girdi, ...SAYIMDAN_GELEN } };
    });
    const kunyeler = kunyeli ? await malzemeKunyeleri(db, okuyan, satirlar, basim) : [];
    return tekli(new Map(satirlar.map(({ id, baslik, degerler }, i) => [id, { id, baslik, degerler: { ...degerler, ...kunyeler[i] } }])));
  }
  if (k.tur === 'malzeme') {
    const ozetler = await malzemeOzetleri(db, k.idler);
    return tekli(new Map([...ozetler].map(([id, o]) => [id, { id, baslik: o.kod, degerler: adiyla(malzemeDegerleri(o, new Date())) }])));
  }
  // Lot, mal kabul ve refakat kartı tek kayıt okur; sorgular sırayla gider (aynı istemciye eşzamanlı sorgu verilmez).
  const sonuc = new Map<number, KayitDegeri[]>();
  if (k.tur === 'refakat-partisi') {
    // İptal kart, olmayan kart ve (5346) hatalı parçanın lotu basılmaz (eksik); kartın emri iptalse emrin kuralı (409) bütün baskıyı durdurur. Deftere emrin
    // refakat kartı yazılır (3598): `id` partinin kimliği (basım partiye yazılır), başlık partinin etiketi (emir no-P sıra).
    const basim = new Date();
    const satirlar: (RefakatEtiketiSatiri & { id: number })[] = [];
    for (const id of new Set(k.idler)) {
      const r = await refakatPartisi(db, id);
      if (r === null || r.durum === 'iptal' || hataliParcaLotuMu(r.uretimLot?.no ?? null)) continue;
      const kart = await refakatKarti(db, r.uretimEmriId).catch((h: unknown) => { if (h instanceof UygulamaHatasi && h.kod === 'BULUNAMADI') return null; throw h; });
      if (kart) satirlar.push({ id, r, kart, degerler: refakatPartisiDegerleri(kart, r, r, basim) });
    }
    const kunyeler = kunyeli ? await refakatKunyeleri(db, okuyan, satirlar) : [];
    return tekli(new Map(satirlar.map(({ id, r, degerler }, i) => [id, { id, baslik: r.uretimLot?.no ?? r.etiket, degerler: { ...degerler, ...kunyeler[i] } }])));
  }
  if (k.tur === 'hatali-parca') {
    // Başlık parçanın emri ve işlemidir; deftere hatalı kaydın kimliği yazılır.
    const satirlar: { h: HataliKaydiOzeti; degerler: AlanDegerleri }[] = [];
    for (const id of new Set(k.idler)) {
      const h = await hataliKaydi(db, id);
      if (h) satirlar.push({ h, degerler: hataliParcaDegerleri(h, new Date(), await emirLotAkisinda(db, h.uretimEmri.id)) });
    }
    const kunyeler = kunyeli ? await hataliKunyeleri(db, okuyan, satirlar) : [];
    return tekli(new Map(satirlar.map(({ h, degerler }, i) => [h.id, {
      id: h.id, baslik: `${h.uretimEmri.emirNo} OP ${h.isEmri.opNo}`, degerler: { ...degerler, ...kunyeler[i] }, esik: h.kararZamani,
    }])));
  }
  // 3124 a: malzeme etiketi lotun her dolu bakiye satırı için ayrı basılır (durum bakiyenindir); eski lot şablonu lot başına bir etikettir.
  // Deftere iki şablonda da lot yazılır.
  const secim = (id: number) => (k.tur === 'mal-kabul' ? { malKabulId: id } : { partiId: id });
  if (MALZEME_ETIKETI_ANAHTARLARI.has(anahtar)) {
    const satirlar: (MalzemeEtiketi & { secilen: number })[] = [];
    for (const id of new Set(k.idler)) { sonuc.set(id, []); satirlar.push(...(await malzemeEtiketleri(db, secim(id))).map((e) => ({ ...e, secilen: id }))); }
    for (const { e, degerler } of await malzemeEtiketiDegerleriOku(db, satirlar, okuyan, kunyeli)) {
      sonuc.get(e.secilen)!.push({ id: e.partiId, baslik: e.konumKod === null ? e.lotNo : `${e.lotNo} ${e.konumKod}`, degerler });
    }
    return sonuc;
  }
  for (const id of k.idler) {
    const lotlar = await lotEtiketleri(db, secim(id));
    const mallar = await etiketteMusteriMali(db, okuyan, lotlar);
    sonuc.set(id, lotlar.map((e) => ({ id: e.partiId, baslik: e.lotNo, degerler: lotDegerleri({ ...e, musteriMali: mallar.get(e.partiId) ?? null }, new Date()) })));
  }
  return sonuc;
}

// Açılış sayımının paleti mal kabulden geçmemiştir.
const SAYIMDAN_GELEN = { kaliteDurumu: null, malKabulSatirId: null, tedarikci: null, gkkyeGirdi: null, gkk: null } as const;
// 4602: 100x100 kare aynı ortak malzeme etiketidir (varsayılan); bakiye başına basılır.
const MALZEME_ETIKETI_ANAHTARLARI: ReadonlySet<string> = new Set(['malzeme-etiketi-100x50', 'malzeme-etiketi-100x100']);
// 3124 a: malzeme etiketinin değerleri sahiplerinden okunur: stok (lot, bakiye, mal kabul ve GKK'ya girişi), malzemeler (kart özellikleri),
// Kalite Merkezi (GKK özeti) ve satın alma (yalnız tedarikçi adı ve sipariş no; fiyat okunmaz). Sorgular sırayla gider.
async function malzemeEtiketiDegerleriOku<T extends MalzemeEtiketi>(db: Db, satirlar: readonly T[], okuyan: Kullanici | null, kunyeli: boolean): Promise<{ e: T; degerler: AlanDegerleri }[]> {
  if (satirlar.length === 0) return [];
  const kartlar = [...new Set(satirlar.map((e) => e.malzemeId))];
  const ozellikler = await malzemeOzellikleri(db, kartlar);
  const girisler = await gkkOzetleri(db, [...new Set(satirlar.flatMap((e) => (e.malKabulSatirId === null ? [] : [e.malKabulSatirId])))]);
  const siparisIdleri = [...new Set(satirlar.flatMap((e) => (e.siparisSatirId === null ? [] : [e.siparisSatirId])))];
  const siparisler = new Map((await siparisSatirlari(db, siparisIdleri)).map((r) => [r.id, r]));
  const mallar = await etiketteMusteriMali(db, okuyan, satirlar);
  const basim = new Date();
  const okunan = satirlar.map((e) => {
    const siparis = e.siparisSatirId === null ? undefined : siparisler.get(e.siparisSatirId);
    const girdi: MalzemeEtiketiGirdisi = {
      ...e, musteriMali: mallar.get(e.partiId) ?? null, ozellik: ozellikler.get(e.malzemeId) ?? null,
      gkk: e.malKabulSatirId === null ? null : girisler.get(e.malKabulSatirId) ?? null, tedarikci: siparis?.tedarikciAdi ?? null, siparisNo: siparis?.siparisNo ?? null,
    };
    return { e: girdi, ham: e, partiId: e.partiId, statuId: e.statuId, siparisSatirId: e.siparisSatirId, degerler: malzemeEtiketiDegerleri(girdi, basim) };
  });
  const kunyeler = kunyeli ? await malzemeKunyeleri(db, okuyan, okunan, basim) : [];
  return okunan.map(({ ham, degerler }, i) => ({ e: ham, degerler: { ...degerler, ...kunyeler[i] } }));
}

// Raf Fabrika Haritası'ndan okunur; bölüm kodu ve bölme/kat sayısı rafın gözlerinden çıkar (gözü olmayan rafta boş kalır).
// Pasif raf sahada yoktur: seçilmez, etiketi basılmaz (eksik sayılır).
async function kullanimdakiRaflar(db: Db, istenen: ReadonlySet<number> | null) {
  const secili = (await raflar(db)).filter((r) => r.aktif && (istenen === null || istenen.has(r.id)));
  const ids = new Set(secili.map((r) => r.id));
  const olcu = new Map<number, { salonKodu: string; bolme: number; kat: number }>();
  for (const g of secili.length === 0 ? [] : await gozler(db)) {
    if (!ids.has(g.rafId)) continue;
    const o = olcu.get(g.rafId) ?? { salonKodu: g.salonKodu, bolme: 0, kat: 0 };
    olcu.set(g.rafId, { salonKodu: o.salonKodu, bolme: Math.max(o.bolme, g.bolme), kat: Math.max(o.kat, g.kat) });
  }
  const depolar = secili.length === 0 ? new Map<number, string>() : await bolumAdlari(db);
  return secili.map((r) => ({ ...r, olcu: olcu.get(r.id) ?? null, depo: depolar.get(r.salonId) ?? null }));
}

export async function rafSecenekleri(db: Db): Promise<RaflarCevabi> {
  const liste = await kullanimdakiRaflar(db, null);
  return { raflar: liste.map((r) => ({ id: r.id, kod: r.kod, ad: r.ad, salonKodu: r.olcu?.salonKodu ?? null })).sort((a, b) => a.kod.localeCompare(b.kod, 'tr')) };
}

async function rafKayitlari(db: Db, idler: readonly number[]): Promise<Map<number, KayitDegeri>> {
  const secili = await kullanimdakiRaflar(db, new Set(idler));
  return new Map(secili.map((r) => {
    const o = r.olcu;
    const degerler = rafDegerleri({ kod: r.kod, ad: r.ad, depo: r.depo, salonKodu: o?.salonKodu ?? null, bolmeSayisi: o?.bolme ?? 0, katSayisi: o?.kat ?? 0 }, new Date());
    return [r.id, { id: r.id, baslik: r.kod, degerler: { ...degerler, ...rafKunyesi(degerler) } }];
  }));
}

export async function kayitCiktisi(db: Db, anahtar: string, k: KayitSecimi, istenen: CiktiSecenekleri, okuyan: Kullanici | null = null): Promise<KayitCiktiCevabi> {
  const sablon = sablonBul(anahtar);
  const secenek = await etkinSecenek(db, sablon, istenen);
  const uyum = kayitUyumHatasi(sablon.tur, k.tur);
  if (uyum !== null) throw dogrulama(uyum);
  const koli = koliHatasi(k.tur, k.koli);
  if (koli !== null) throw dogrulama(koli);
  const toplam = toplamEtiketHatasi(k.idler.length * (k.koli?.sayi ?? 1), secenek.adet);
  if (toplam !== null) throw dogrulama(toplam, 'adet');
  const { bulunan, eksikler } = await kayitDegerleri(db, k, anahtar, okuyan);
  if (bulunan.length === 0) throw await hicbiriBasilmaz(db, k.tur, eksikler);
  // Mal kabul birden çok lot, sevk kolisi koli sayısı kadar etiket verir; sınır basılacak etiket sayısıyla yeniden denetlenir.
  const basilacak = toplamEtiketHatasi(bulunan.length, secenek.adet);
  if (basilacak !== null) throw dogrulama(basilacak, 'adet');
  // Refakat kartında her kopya ayrı değer kümesiyle (Kopya n/N) ve tek adetle üretilir; öteki türlerde adeti yazıcı çoğaltır.
  const kopyali = k.tur === 'refakat-partisi';
  const degerler = kopyali ? kopyaDegerleri(bulunan.map((b) => b.degerler), secenek.adet) : bulunan.map((b) => b.degerler);
  return {
    ...cikti(sablon, degerler, kopyali ? { ...secenek, adet: 1 } : secenek),
    adet: secenek.adet,
    kayitlar: bulunan.map(({ id, baslik }) => ({ id, baslik })),
    eksikler,
  };
}

// Açılışta geçersiz ya da kurum dışı aralık sunucuyu durdurur; çalışırken her istek değişkeni yeniden okur.
yaziciAgiOku(process.env);
const araliklar = () => yaziciAgiOku(process.env);

const YAZICI_YOK = 'Yazıcı bulunamadı.';
const AD_KISITI = { etiket_merkezi_yazici_ad_tekil: { ileti: 'Bu adla bir yazıcı var.', alan: 'ad' } };

async function dogrudanBaski(db: Db): Promise<DogrudanBaski> {
  return dogrudanBaskiDurumu(await sistemAyariOku(db, 'etiket-merkezi.dogrudan-baski'), araliklar());
}

// Düzenleyen yazıcının kendi satırındadır, açan değişiklik defterinde; deftere bağlanmadan önce düzenlenmiş yazıcıda açan bilinmez.
async function izliYazicilar(db: Db): Promise<Yazici[]> {
  const liste = await yazicilariOku(db);
  const yazanlar = new Map((await yaziciYazanlari(db)).map((y) => [y.id, y]));
  const defter = await defterIzleri(db, 'etiket_merkezi_yazici', liste.map((y) => ({ id: y.id })));
  return izleriEkle(db, liste, liste.map((y, i) => {
    const yazan = yazanlar.get(y.id);
    const { kisiId = null, zaman = null } = yazan ?? {};
    return y.surum === 1
      ? { id: y.id, acanId: kisiId, acilis: zaman, duzenleyenId: null, duzenleme: null }
      : { id: y.id, acanId: defter[i]!.acanId, acilis: defter[i]!.acilis, duzenleyenId: kisiId, duzenleme: zaman };
  }));
}

export async function yazicilar(db: Db): Promise<YazicilarCevabi> {
  return { yazicilar: await izliYazicilar(db), dogrudanBaski: await dogrudanBaski(db), usbBaski: await sistemAyariOku(db, 'etiket-merkezi.usb-baski') };
}

function yaziciYazimi(g: YaziciAcGovdesi): YaziciYazimi {
  const adres = g.baglanti === 'ag' ? (g.adres ?? '') : g.adres;
  const hata = yaziciAdresHatasi(g.baglanti, adres === '' ? null : adres, araliklar());
  if (hata !== null) throw dogrulama(hata, 'adres');
  return { ad: g.ad, dil: g.dil, dpi: g.dpi, baglanti: g.baglanti, adres: g.baglanti === 'ag' ? adres : null, sade: g.sade };
}

export async function yaziciAc(db: Db, kullanici: Kullanici, g: YaziciAcGovdesi): Promise<Yazici> {
  const y = await kisitKorumali(AD_KISITI, () => yaziciEkle(db, yaziciYazimi(g), kullanici.id));
  if (!y) throw new Error('Yazıcı yazılamadı.');
  return y;
}

export function yaziciDuzenle(db: Db, kullanici: Kullanici, id: number, g: YaziciGuncelleGovdesi): Promise<Yazici> {
  return kisitKorumali(AD_KISITI, () => surumluGuncelle({
    guncelle: () => yaziciGuncelle(db, id, { ...yaziciYazimi(g), aktif: g.aktif, surum: g.surum }, kullanici.id),
    varMi: () => yaziciVarMi(db, id),
    bulunamadiIletisi: YAZICI_YOK,
  }));
}

// 4871: aynı kaydı aynı anda iki kişi basarsa ikinci, birincinin yazıcı cevabını bekler ve onu defterde görür. Kimlikler sırayla
// kilitlenir ki çakışan iki toplu basım birbirini kilitlemesin.
async function basimKilidi(db: Db, tur: string, idler: readonly number[]): Promise<void> {
  for (const id of [...new Set(idler)].sort((a, b) => a - b)) await islemKilidiAl(db, `etiket-basim:${tur}`, id);
}
async function basimaBasla(db: Db, kullanici: Kullanici, kayit: KayitSecimi | undefined): Promise<void> {
  darBasmaDenetle(kullanici, kayit?.tur ?? null);
  // Mal kabul seçiminde kilit belgenindir (kimlik belge no'dur); lotları okunduktan sonra ayrıca kilitlenir (azOnceDenetle).
  if (kayit) await basimKilidi(db, kayit.tur === 'mal-kabul' ? kayit.tur : defterTuru(kayit.tur), kayit.idler);
}
// Kaydın etiketini değiştiren son olay (hatalı parçada karar, kalite durumunda durum değişimi); az önceki basımdan eskisi gerekmez.
async function degisimAnlari(db: Db, tur: string, idler: readonly number[]): Promise<ReadonlyMap<number, string | null>> {
  if (tur === 'hatali-parca') return new Map([...await kaynaktanOku(db, { tur, idler: [...idler] }, '')].map(([id, d]) => [id, d[0]?.esik ?? null]));
  if (tur === 'kalite-durum') return new Map((await etiketKaliteDegisimleri(db, new Date(Date.now() - (AZ_ONCE_DAKIKA + 1) * 60_000).toISOString())).map((d) => [d.bakiyeId, d.degisim]));
  return new Map();
}
// Soran istekte az önce basılmış kayıt varsa hiçbiri basılmaz; kişi "yine de bas" ya da "bunları atla" der.
async function azOnceDenetle(db: Db, g: Pick<BasGovdesi, 'kayit' | 'azOnceSor'>, kayit: { tur: string; idler: number[] } | null, basliklar: readonly { id: number; baslik: string }[]): Promise<void> {
  if (kayit === null) return;
  if (g.kayit?.tur === 'mal-kabul') await basimKilidi(db, kayit.tur, kayit.idler);
  if (g.azOnceSor !== true) return;
  let basilan = await azOnceBasilanlar(db, kayit.tur, kayit.idler, AZ_ONCE_DAKIKA);
  if (basilan.length > 0) {
    // Değişiklikten önceki basım başka etikettir: sorulup atlanırsa parçada eski karar kalır.
    const degisim = await degisimAnlari(db, kayit.tur, basilan.map((b) => b.id));
    basilan = basilan.filter((b) => { const an = degisim.get(b.id) ?? null; return an === null || Date.parse(b.zaman) >= Date.parse(an); });
  }
  if (basilan.length === 0) return;
  const kisiler = await kisiAdlari(db, [...new Set(basilan.map((b) => b.kisiId))]);
  const adlar = new Map(basliklar.map((b) => [b.id, b.baslik]));
  const azOnce = basilan.map((b) => ({ id: b.id, baslik: adlar.get(b.id) ?? String(b.id), zaman: b.zaman, kisi: kisiler.get(b.kisiId) ?? null, yazici: b.yazici }));
  throw onayGerekli(`${azOnce.length === 1 ? `${azOnce[0]!.baslik} etiketi` : `${String(azOnce.length)} etiket`} son ${String(AZ_ONCE_DAKIKA)} dakikada basıldı. Yine de basılsın mı?`, { azOnce } satisfies AzOnceAyrintisi);
}
// Seçilip basılmayan kayıt sessizce düşmez: numarası ve nedeni cevapta döner.
async function basilmayanlar(db: Db, tur: KayitTuru | undefined, eksikler: readonly number[]): Promise<Basilmayan[]> {
  if (eksikler.length === 0) return [];
  const bilinen: ReadonlyMap<number, { no: string; neden: string; hataliKaydiId?: number | null }> = tur === 'malzeme-karti' || tur === 'refakat-partisi' ? await malzemeKartiEngelleri(db, eksikler)
    : tur === 'teslim' ? new Map((await teslimEtiketleri(db, eksikler)).map((t) => [t.id, { no: t.no, neden: 'iptal edildi' }]))
    : new Map();
  return eksikler.map((id) => {
    const b = bilinen.get(id);
    return { id, baslik: b?.no ?? null, neden: b?.neden ?? 'bulunamadı', ...(b?.hataliKaydiId == null ? {} : { hataliKaydiId: b.hataliKaydiId }) };
  });
}

// 5346: seçilen lot kartlarının hiçbiri basılamıyorsa neden yazılır: hatalı parçanın lotunda operatör basacağı doğru etiketi okur.
async function hicbiriBasilmaz(db: Db, tur: KayitTuru, eksikler: readonly number[]): Promise<UygulamaHatasi> {
  const nedenli = tur !== 'malzeme-karti' && tur !== 'refakat-partisi' ? [] : (await basilmayanlar(db, tur, eksikler)).filter((b) => b.baslik !== null);
  if (nedenli.length === 0) return bulunamadi('Seçilen kayıtlar bulunamadı.');
  const ayrinti: BasilmayanAyrintisi = { basilmayanlar: nedenli };
  return new UygulamaHatasi('BULUNAMADI', basilmamaIletisi(nedenli), { ayrinti });
}

// Gönderim sonucu her durumda deftere yazılır; ulaşılamayan yazıcı hata değil "hata" sonuçlu kayıttır (ileti adres taşımaz).
export async function bas(db: Db, kullanici: Kullanici, anahtar: string, g: BasGovdesi, gonder: Gonderici = tcpGonder): Promise<BasCevabi> {
  await basimaBasla(db, kullanici, g.kayit);
  const yazici = await yaziciOku(db, g.yaziciId);
  if (!yazici) throw bulunamadi(YAZICI_YOK);
  const sablon = sablonBul(anahtar);
  const ag = araliklar();
  const engel = baskiEngeli(yazici, dogrudanBaskiDurumu(await sistemAyariOku(db, 'etiket-merkezi.dogrudan-baski'), ag), ag, sablon.tur, g.kayit?.tur ?? null);
  if (engel !== null) throw dogrulama(engel);
  const hazir = await baskiCiktisi(db, anahtar, yazici, g, kullanici);
  const kayit = basilanKayitlar(g, hazir);
  await azOnceDenetle(db, g, kayit, hazir.kayitlar ?? []);
  let hata: string | null = null;
  try {
    await gonder(yazici.adres ?? '', hazir.komut);
  } catch {
    hata = 'Yazıcıya ulaşılamadı (kapalı, ağda değil ya da 9100 kapısı kapalı).';
  }
  const baskiId = await baskiEkle(db, {
    yaziciId: yazici.id, sablonAnahtar: anahtar, adet: g.adet, kisiId: kullanici.id, sonuc: hata === null ? 'gonderildi' : 'hata', hata, kayit,
  });
  return { baskiId, sonuc: hata === null ? 'gonderildi' : 'hata', ileti: hata, etiketSayisi: (hazir.kayitlar?.length ?? 1) * g.adet, basilmayanlar: await basilmayanlar(db, g.kayit?.tur, hazir.eksikler ?? []) };
}

// İndirilen dosyanın yazıcıya gönderildiği bilinmez; defter kimin hangi etiketi indirdiğini tutar.
export async function indir(db: Db, kullanici: Kullanici, anahtar: string, g: BasGovdesi): Promise<IndirCevabi> {
  await basimaBasla(db, kullanici, g.kayit);
  const yazici = await yaziciOku(db, g.yaziciId);
  if (!yazici) throw bulunamadi(YAZICI_YOK);
  const sablon = sablonBul(anahtar);
  const engel = indirmeEngeli(yazici, sablon.tur, g.kayit?.tur ?? null);
  if (engel !== null) throw dogrulama(engel);
  const hazir = await baskiCiktisi(db, anahtar, yazici, g, kullanici);
  const kayit = basilanKayitlar(g, hazir);
  await azOnceDenetle(db, g, kayit, hazir.kayitlar ?? []);
  const baskiId = await baskiEkle(db, {
    yaziciId: yazici.id, sablonAnahtar: anahtar, adet: g.adet, kisiId: kullanici.id, sonuc: 'indirildi', hata: null, kayit,
  });
  return { baskiId, dosyaAdi: hazir.dosyaAdi, komut: hazir.komut, etiketSayisi: (hazir.kayitlar?.length ?? 1) * g.adet, basilmayanlar: await basilmayanlar(db, g.kayit?.tur, hazir.eksikler ?? []) };
}

// Kart 2904: tarayıcıdan vektörel yazdırma. Sunucu yazıcıya bağlanmaz; her etiketin yerleşimini (önizlemeyle aynı öğeler) verir, istemci
// gerçek mm ölçüsünde sayfa olarak basar. Kurallar indirmeyle aynıdır (EM-11, EM-12); tarayıcı Türkçe harfi bastığından sadeleştirilmez.
// Yazdırmanın yapıldığı bilinmez; defter kimin hangi etiketi yazdırmaya açtığını tutar.
export async function yazdir(db: Db, kullanici: Kullanici, anahtar: string, istenen: YazdirGovdesi): Promise<YazdirCevabi> {
  await basimaBasla(db, kullanici, istenen.kayit);
  const sablon = sablonBul(anahtar);
  const g = await etkinSecenek(db, sablon, istenen);
  const uyum = kayitUyumHatasi(sablon.tur, g.kayit?.tur ?? null);
  if (uyum !== null) throw dogrulama(uyum);
  let degerler: AlanDegerleri[];
  let kayitlar: KayitCiktiCevabi['kayitlar'] | null = null;
  let eksikler: number[] = [];
  if (g.kayit) {
    const koli = koliHatasi(g.kayit.tur, g.kayit.koli);
    if (koli !== null) throw dogrulama(koli);
    const toplam = toplamEtiketHatasi(g.kayit.idler.length * (g.kayit.koli?.sayi ?? 1), g.adet);
    if (toplam !== null) throw dogrulama(toplam, 'adet');
    const okunan = await kayitDegerleri(db, g.kayit, anahtar, kullanici);
    if (okunan.bulunan.length === 0) throw await hicbiriBasilmaz(db, g.kayit.tur, okunan.eksikler);
    const basilacak = toplamEtiketHatasi(okunan.bulunan.length, g.adet);
    if (basilacak !== null) throw dogrulama(basilacak, 'adet');
    degerler = g.kayit.tur === 'refakat-partisi' ? kopyaDegerleri(okunan.bulunan.map((b) => b.degerler), g.adet) : okunan.bulunan.map((b) => b.degerler);
    kayitlar = okunan.bulunan.map(({ id, baslik }) => ({ id, baslik }));
    eksikler = okunan.eksikler;
  } else {
    degerler = [sablon.tur === 'deneme' ? { ...ORNEK_DEGERLER.deneme, yazici: 'Tarayıcıdan vektörel' } : ORNEK_DEGERLER[sablon.tur]];
  }
  // Okunurluk deftere yazmadan önce denetlenir: okunmayacak ölçüde yazdırma penceresi açılmaz.
  const olcekli = olcekliSablon(sablon, g.olcu);
  const basilan = olcekli?.sablon ?? sablon;
  const sayfalar = degerler.map((d) => yerlesim(basilan, d, false, sablon));
  if (olcekli !== null) ozelOlcuBilgisiUret(sablon, olcekli, sayfalar, degerler[0] ?? {});
  const kayit = basilanKayitlar(g, { kayitlar });
  await azOnceDenetle(db, istenen, kayit, kayitlar ?? []);
  const baskiId = await baskiEkle(db, {
    yaziciId: null, sablonAnahtar: anahtar, adet: g.adet, kisiId: kullanici.id, sonuc: 'yazdirildi', hata: null, kayit,
  });
  return {
    baskiId,
    sablon: { anahtar: basilan.anahtar, ad: basilan.ad, genislik: basilan.genislik, yukseklik: basilan.yukseklik },
    // Refakat kartının kopyaları ayrı sayfadır (Kopya n/N); sayfa başına adet 1 olur.
    adet: g.kayit?.tur === 'refakat-partisi' ? 1 : g.adet,
    sayfalar,
    kayitlar,
    eksikler,
    basilmayanlar: await basilmayanlar(db, g.kayit?.tur, eksikler),
  };
}

// Yazıcı kendi dili, çözünürlüğü ve harf ayarıyla basar.
function baskiCiktisi(db: Db, anahtar: string, yazici: Yazici, g: BasGovdesi, okuyan: Kullanici): Promise<CiktiCevabi & { kayitlar: KayitCiktiCevabi['kayitlar'] | null; eksikler?: number[] }> {
  const secenek = { dil: yazici.dil, dpi: yazici.dpi === 300 ? 300 : 203, adet: g.adet, sade: yazici.sade, ...(g.olcu ? { olcu: g.olcu } : {}) } as const;
  return g.kayit ? kayitCiktisi(db, anahtar, g.kayit, secenek, okuyan) : ornekCikti(db, anahtar, secenek).then((c) => ({ ...c, kayitlar: null }));
}

// Defterde yalnız gerçekten komuta giren (bulunan) kayıtlar yer alır; koliler gibi bir kaydın birden çok etiketi tek satırdır.
function basilanKayitlar(g: Pick<BasGovdesi, 'kayit'>, hazir: { kayitlar: KayitCiktiCevabi['kayitlar'] | null }): { tur: string; idler: number[] } | null {
  return g.kayit && hazir.kayitlar ? { tur: defterTuru(g.kayit.tur), idler: [...new Set(hazir.kayitlar.map((k) => k.id))] } : null;
}

// 4603: tabloda baskının ilk KAYIT_BASLIGI_SAYISI kaydının numarası görünür (kalanı "+n"). Numaralar tür başına tek okumayla, sahibi
// modülün disari.ts'inden gelir; okunamayan tür başlıksız kalır (tablo "n kayıt" yazar), geçmiş listesi düşmez.
const KAYIT_BASLIGI_SAYISI = 3;
async function kayitBasliklari(db: Db, baskilar: readonly { kayitTuru: KayitTuru | null; kayitIdler: readonly number[] }[]): Promise<Map<string, string>> {
  const turler = new Map<KayitTuru, Set<number>>();
  for (const b of baskilar) {
    if (b.kayitTuru === null) continue;
    const k = turler.get(b.kayitTuru) ?? new Set<number>();
    for (const id of b.kayitIdler.slice(0, KAYIT_BASLIGI_SAYISI)) k.add(id);
    turler.set(b.kayitTuru, k);
  }
  const sonuc = new Map<string, string>();
  for (const [tur, idler] of turler) {
    try {
      const okunan = await kaynaktanOku(db, { tur, idler: [...idler] }, '');
      for (const [id, d] of okunan) if (d[0]) sonuc.set(`${tur}:${String(id)}`, d[0].baslik);
    } catch {
      // Kaynağı okunamayan tür numarasız kalır.
    }
  }
  return sonuc;
}

export async function baskilar(db: Db, simdi: Date = new Date()): Promise<BaskilarCevabi> {
  const satirlar = await sonBaskilar(db, 100, bekleyenBaslangici(simdi));
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((s) => s.kisiId))]);
  const liste = satirlar.map(({ kisiId, kayitTuru, pencerede, ...s }) => ({
    ...s, kisi: adlar.get(kisiId) ?? null, kayitTuru: defterKayitTuru(kayitTuru), isaretlenebilir: cikmadiIsaretlenebilir({ ...s, pencerede }),
  }));
  const basliklar = await kayitBasliklari(db, liste);
  return {
    baskilar: liste.map((b) => {
      const t = b.kayitTuru;
      if (t === null) return b;
      const k = b.kayitIdler.slice(0, KAYIT_BASLIGI_SAYISI).flatMap((id) => basliklar.get(`${t}:${String(id)}`) ?? []);
      return k.length === 0 ? b : { ...b, kayitBasliklari: k };
    }),
  };
}

// 3598: basılmış sayılan baskı çıkmadıysa işaretlenir; kayıt Basılacaklar'a döner (baskı satırı değişmez). Basma kararı basanındır:
// yeni işlem açılmadı (2223-4 a). Aynı baskıya yineleme ilk işareti korur ve aynı cevabı döner.
export async function cikmadi(db: Db, kullanici: Kullanici, baskiId: number, g: CikmadiGovdesi, simdi: Date = new Date()): Promise<CikmadiCevabi> {
  const b = await dusumBaskisiOku(db, baskiId, bekleyenBaslangici(simdi));
  if (!b) throw bulunamadi('Baskı bulunamadı.');
  const kendi = darCikmadiEngeli(okur(kullanici), b.kisiId, kullanici.id);
  if (kendi !== null) throw yetkiYok(kendi);
  if (b.dusum !== null) return { baskiId, dusum: b.dusum, kayitSayisi: b.kayitSayisi };
  if (b.kayitSayisi === 0) throw dogrulama('Deneme baskısı basılacaklar listesinde değildir; çıkmadı diye işaretlenmez.');
  if (b.sonuc === 'hata') throw dogrulama('Hatalı baskı zaten basılmış sayılmaz.');
  if (!b.pencerede) throw dogrulama(`${String(BEKLEYEN_GUN)} günden eski baskı Basılacaklar listesine dönmez.`);
  await dusumEkle(db, baskiId, g.neden, kullanici.id);
  return { baskiId, dusum: g.neden, kayitSayisi: b.kayitSayisi };
}

// Tür adları tablodan metin gelir; uç cevabı şemayla denetler, koddaki listelerle eşleşmeyi modül testi bekler.
export async function etiketler(db: Db): Promise<EtiketlerCevabi> {
  const satirlar = await etiketTurleriOku(db);
  const liste = await sablonListesi(db);
  return {
    etiketler: satirlar.map((s) => ({
      ...s,
      sablonlar: liste.filter((h) => s.sablonTuru !== null && h.tur === s.sablonTuru).map((h) => ({ anahtar: h.anahtar, ad: h.ad })),
    })) as EtiketlerCevabi['etiketler'],
  };
}

// 5678: reddi sonradan bozulan hatalı kaydın etiketi eski kararı ve eski adedi yazar; istenmez.
async function reddiDuranlar<T extends Pick<HataliKaydiOzeti, 'id' | 'karar'>>(db: Db, kayitlar: readonly T[]): Promise<T[]> {
  const bozulan = await reddiBozulanKayitlar(db, kayitlar.filter((k) => k.karar === 'red').map((k) => k.id));
  return kayitlar.filter((k) => !bozulan.has(k.id));
}

// 2223-1 a: görevden doğan etiketler kaynak kayıtlardan türetilir. Mal kabulün lotları lot olarak, kalite durumu bakiye satırı
// olarak deftere yazılır (basilanKayitlar); bekleyen, o kayıt açıldıktan ya da durumu değiştikten sonra basılmamış olandır.
// Kaynaklar sırayla okunur (aynı istemciye eşzamanlı sorgu verilmez). Hatalı parça Üretim Emirleri'nin son kayıt listesinden
// (en yeni HATALI_LISTE_SINIRI kayıt) süzülür; aralıktan eski kaydın yeni kararı o listede olduğu sürece görünür.
export async function bekleyenler(db: Db, simdi: Date = new Date()): Promise<BekleyenlerCevabi> {
  const baslangic = bekleyenBaslangici(simdi);
  const kabuller = await etiketMalKabulleri(db, baslangic);
  const lotBasimlari = await sonBasimlar(db, 'lot', [...new Set(kabuller.flatMap((k) => k.partiIdler))]);
  const degisimler = await etiketKaliteDegisimleri(db, baslangic);
  const kaliteBasimlari = await sonBasimlar(db, 'kalite-durum', degisimler.map((d) => d.bakiyeId));
  const verilisler = await etiketRefakatVerilisleri(db, baslangic);
  const emirIdler = [...new Set(verilisler.map((v) => v.uretimEmriId))];
  const refakatBasimlari = await sonBasimlar(db, 'refakat', emirIdler);
  // 4595 a: refakat kartı kâğıdı isteğe bağlıdır; ayar kapalıyken açılan kart Basılacaklar'a düşmez.
  const refakatKagidi = await sistemAyariOku(db, 'etiket-merkezi.ilk-teslimde-refakat-karti');
  const refakatPartiBasimlari = await sonBasimlar(db, 'refakat-partisi', verilisler.map((v) => v.refakatPartisiId));
  const nolar = await emirNolari(db, emirIdler);
  const adlar = await malzemeOzetleri(db, [...new Set([...degisimler.map((d) => d.malzemeId), ...verilisler.map((v) => v.malzemeId)])]);
  const hatalilar = await reddiDuranlar(db, await hataliKayitlari(db, { acik: false, emirId: null }));
  const hataliBasimlari = await sonBasimlar(db, 'hatali-parca', hatalilar.map((h) => h.id));
  const kabulAtlamalari = await sonAtlamalar(db, 'mal-kabul', kabuller.map((k) => k.malKabulId));
  const kaliteAtlamalari = await sonAtlamalar(db, 'kalite-durum', degisimler.map((d) => d.bakiyeId));
  const refakatAtlamalari = await sonAtlamalar(db, 'refakat-partisi', verilisler.map((v) => v.refakatPartisiId));
  const hataliAtlamalari = await sonAtlamalar(db, 'hatali-parca', hatalilar.map((h) => h.id));
  const teslimler = await etiketTeslimleri(db, baslangic);
  const teslimBasimlari = await sonBasimlar(db, 'teslim', teslimler.map((t) => t.id));
  const teslimAtlamalari = await sonAtlamalar(db, 'teslim', teslimler.map((t) => t.id));
  const teslimAdlari = await malzemeOzetleri(db, [...new Set(teslimler.map((t) => t.malzemeId))]);
  const teslimEmirNolari = await emirNolari(db, [...new Set(teslimler.flatMap((t) => (t.uretimEmriId === null ? [] : [t.uretimEmriId])))]);
  const kartIdler = verilisler.flatMap((v) => (v.uretimLotNo === null ? [] : [v.refakatPartisiId]));
  const kartBasimlari = await sonBasimlar(db, 'malzeme-karti', kartIdler);
  const kartAtlamalari = await sonAtlamalar(db, 'malzeme-karti', kartIdler);
  const kartTeslimBasimlari = await sonBasimlar(db, 'teslim', [...new Set(verilisler.flatMap((v) => v.sonrakiTeslimler))]);
  const uretimler = await etiketUretimEtiketleri(db, baslangic);
  const uretimBasimlari = await sonBasimlar(db, 'uretim-etiketi', uretimler.map((e) => e.id));
  const uretimAtlamalari = await sonAtlamalar(db, 'uretim-etiketi', uretimler.map((e) => e.id));
  const uretimAdlari = await malzemeOzetleri(db, [...new Set(uretimler.map((e) => e.malzemeId))]);
  const uretimEmirNolari = await emirNolari(db, [...new Set(uretimler.map((e) => e.uretimEmriId))]);
  const verilisSatirlari = verilisler.map((v) => ({ ...v, malzemeAd: adlar.get(v.malzemeId)?.ad ?? null, emirNo: nolar.get(v.uretimEmriId) ?? null }));
  const teslimBekleyen = teslimBekleyenleri(teslimler.map((t) => ({
    ...t, malzemeAd: teslimAdlari.get(t.malzemeId)?.ad ?? null, emirNo: t.uretimEmriId === null ? null : teslimEmirNolari.get(t.uretimEmriId) ?? null,
  })), teslimBasimlari, teslimAtlamalari);
  const kartBekleyen = malzemeKartiBekleyenleri(
    verilisSatirlari, { kart: kartBasimlari, refakat: refakatPartiBasimlari, teslim: kartTeslimBasimlari }, [kartAtlamalari, refakatAtlamalari],
    new Set(teslimBekleyen.map((t) => t.id)),
  );
  const kartHalleri = await bekleyenKartHalleri(db, kartBekleyen.map((b) => ({ id: b.id, verilis: b.zaman })));
  return {
    gun: BEKLEYEN_GUN,
    bekleyenler: [
      ...malKabulBekleyenleri(kabuller, lotBasimlari, kabulAtlamalari),
      ...kaliteBekleyenleri(degisimler.map((d) => ({ ...d, malzemeAd: adlar.get(d.malzemeId)?.ad ?? null })), kaliteBasimlari, kaliteAtlamalari, new Set(hatalilar.map((h) => h.id))),
      ...refakatBekleyenleri(verilisSatirlari.filter((v) => refakatKagidi && v.uretimLotNo === null), refakatBasimlari, refakatAtlamalari, refakatPartiBasimlari),
      // 4706: üretim lotunun kâğıdı malzeme kartıdır; refakat kartı ayarından bağımsız bekler.
      ...kartBekleyen.filter((b) => kartHalleri.get(b.id) === 'basilir'),
      ...hataliBekleyenleri(hatalilar, baslangic, hataliBasimlari, hataliAtlamalari),
      ...teslimBekleyen,
      ...uretimEtiketiBekleyenleri(uretimler.map((e) => ({
        ...e, malzemeAd: uretimAdlari.get(e.malzemeId)?.ad ?? null, emirNo: uretimEmirNolari.get(e.uretimEmriId) ?? null,
      })), uretimBasimlari, uretimAtlamalari),
    ].sort(bekleyenSirasi),
  };
}

// 5346: kâğıdı bekleyen lotların kartı basılabiliyor mu, yoksa lotun verilişinden sonra basılmış üretim etiketleri mi yerini tutuyor.
async function bekleyenKartHalleri(db: Db, kartlar: readonly { id: number; verilis: string }[]): Promise<Map<number, MalzemeKartiHali>> {
  const etiketler = await uretimLotlarininEtiketleri(db, kartlar.map((k) => k.id));
  const basimlar = await sonBasimlar(db, 'uretim-etiketi', etiketler.map((e) => e.id));
  return malzemeKartiHalleri(db, kartlar.map((k) => ({ id: k.id, etiketIdler: etiketler.filter((e) => e.lotId === k.id && sonra(basimlar.get(e.id), k.verilis)).map((e) => e.id) })));
}

// 2223-4 a: işaret yalnız eklenir, kim ve ne zaman tutulur. Olmayan kimlik zarar vermez (listede olmayan kayıt düşmez); yinelenen bir kez.
export async function atla(db: Db, kullanici: Kullanici, g: AtlaGovdesi): Promise<AtlaCevabi> {
  const engel = darAtlamaEngeli(okur(kullanici), g.tur);
  if (engel !== null) throw yetkiYok(engel);
  return { atlanan: await atlamaEkle(db, g.tur, [...new Set(g.idler)], kullanici.id) };
}

// 4596 M10: açılış sayımı paletlerinden etiketi en az bir kez basılmış olanlar (stok kablolamayla okur; "Çıkmadı" işaretli basım sayılmaz).
export async function acilisBasilmisSatirlar(db: Db, satirIdler: readonly number[]): Promise<ReadonlySet<number>> {
  return new Set((await sonBasimlar(db, 'acilis-satiri', satirIdler)).keys());
}

// 4711: emirlerin üretim lotlarının kâğıdı, Basılacaklar'la aynı süre ve kuralla: orada bekleyen kart burada da bekler. "Basılmayacak"
// işaretlenen ve süresi geçen kart sonuçta yoktur (basıldı denmez).
export interface EmirMalzemeKarti { uretimEmriId: number; lotNo: string; basilacak: { tur: 'malzeme-karti' | 'teslim'; id: number } | null }
export async function emirlerinMalzemeKartlari(db: Db, emirIdler: readonly number[], simdi: Date = new Date()): Promise<EmirMalzemeKarti[]> {
  const baslangic = bekleyenBaslangici(simdi), emirler = new Set(emirIdler);
  const lotlar = emirler.size === 0 ? [] : (await etiketRefakatVerilisleri(db, baslangic)).flatMap((v) => (v.uretimLotNo === null || !emirler.has(v.uretimEmriId) ? [] : [{ ...v, uretimLotNo: v.uretimLotNo }]));
  if (lotlar.length === 0) return [];
  const idler = lotlar.map((v) => v.refakatPartisiId), teslimIdler = new Set(lotlar.flatMap((v) => v.sonrakiTeslimler));
  const teslim = await sonBasimlar(db, 'teslim', [...teslimIdler]);
  const basimlar = { kart: await sonBasimlar(db, 'malzeme-karti', idler), refakat: await sonBasimlar(db, 'refakat-partisi', idler), teslim };
  const atlamalar = [await sonAtlamalar(db, 'malzeme-karti', idler), await sonAtlamalar(db, 'refakat-partisi', idler)];
  const teslimler = teslimIdler.size === 0 ? [] : (await etiketTeslimleri(db, baslangic)).filter((t) => teslimIdler.has(t.id));
  const bekleyen = new Set(teslimBekleyenleri(teslimler.map((t) => ({ ...t, malzemeAd: null, emirNo: null })), teslim, await sonAtlamalar(db, 'teslim', [...teslimIdler])).map((t) => t.id));
  const kagitlar = lotlar.map((v) => ({ v, k: malzemeKartiKagidi(v, basimlar, atlamalar, bekleyen) }));
  const haller = await bekleyenKartHalleri(db, kagitlar.flatMap(({ v, k }) => (k.hal === 'bekliyor' && k.tur === 'malzeme-karti' ? [{ id: k.id, verilis: v.verilis }] : [])));
  return kagitlar.flatMap(({ v, k }) => {
    if (k.hal === 'basilmayacak') return [];
    const kart = k.hal === 'bekliyor' && k.tur === 'malzeme-karti' ? haller.get(k.id) ?? 'basilmaz' : null;
    if (kart === 'basilmaz') return [];
    return [{ uretimEmriId: v.uretimEmriId, lotNo: v.uretimLotNo, basilacak: k.hal === 'bekliyor' && kart !== 'etiketli' ? { tur: k.tur, id: k.id } : null }];
  });
}

// 5346 D5: hatalı kayıtların etiket hali; kural ve gün sınırı Basılacaklar'ınkidir. Yetki denetlemez.
export async function hataliParcaEtiketHalleri(db: Db, kayitlar: readonly HataliKaydiOzeti[], simdi: Date = new Date()): Promise<Map<number, HataliEtiketHali>> {
  const duran = await reddiDuranlar(db, kayitlar);
  const idler = duran.map((k) => k.id);
  return hataliEtiketHalleri(duran, bekleyenBaslangici(simdi), await sonBasimlar(db, 'hatali-parca', idler), await sonAtlamalar(db, 'hatali-parca', idler));
}

// 4706: üretim lotlarından kâğıdı en az bir kez basılmış olanlar: malzeme kartı ya da isteyenin bastığı refakat kartı (stok kablolamayla okur).
export async function kartiBasilmisLotlar(db: Db, lotIdler: readonly number[]): Promise<ReadonlySet<number>> {
  const kart = await sonBasimlar(db, 'malzeme-karti', lotIdler);
  const refakat = await sonBasimlar(db, 'refakat-partisi', lotIdler);
  return new Set([...kart.keys(), ...refakat.keys()]);
}
