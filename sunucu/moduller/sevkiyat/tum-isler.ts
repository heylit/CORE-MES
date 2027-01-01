// Tüm işler (960): kalem yalnız serbest bırakılır; sevkiyat "Sevk et" ya da "Al" ile tetikler; depo son çıkışı ya da kabulü yapar.
// Kalem sevkiyat_bekleyen satırıdır; aday, başka modülde duran ve henüz kalemi olmayan şeydir (yalnız okunur).
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { KontrolDoldurma } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { FazlaSevkOnayi, SerbestBirakGovdesi, Tasima, TumIsAsamasi, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeAdlari, malzemeOzetleri } from '../malzemeler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { alimSatirKalanlari, siparisSatirlari } from '../satin-alma/disari.ts';
import { sevkEdilecekKalemler, siparisSatiriOzetleri, takvimSatirininKalemi } from '../siparisler/disari.ts';
import type { SevkEdilecekKalem } from '../siparisler/disari.ts';
import { adimliEmirListesi, donenParcaHali, donmemisParcaHali, emirDurumlari, emirMalzemeleri, emirNolari, fasondaAdet, fasonGonderimleri, fasonHareketleriGetir, fasonIsEmirleri, fasonOzeti, fasonParcaHalleri, uretimEmriOzeti, ustKayitPartileri, iadeYerineKalemleri, iadeYerineUretimleri } from '../uretim-emirleri/disari.ts';
import type { FasonGonderimi, FasonIsEmri } from '../uretim-emirleri/disari.ts';
import {
  adayListede, alimKabulleri, alimSatirlari, depoGeriAlIhlali, depoIhlali, deposuzMu, emirIlerlemesi, fasonAdayiHazir, kabulluAsama, kabulTamamMi, kabulGeriAlimi, KALEM_SAHIBI, kalemsizKabuller, serbestBirakmaIhlali, tasimaIhlali,
  kalanSevk, sevkKalanlari, urunKalemiFarki, teslimDepoIhlali, tetikGeriAlIhlali, tetikIhlali, tumIsAsamasi, alimKabulEngeli, type AlimKabulSatiri, type AlimKalemi, type KalemsizKabul, type SevkKalani,
} from './kurallar.ts';
import { fazlaSevkDenetle, kalemlerinSatisSatirlari } from './fazla-sevk.ts';
import { gonderimleKapsanan, gonderimleKapsananAlimlar } from './emirsiz-fason.ts';
import { alimdanKalan, emirsizDonusMu, emirsizFasonMu, FASONDA_KAYITLI_GONDERIM } from './kurallar.ts';
import { ANA_KALEMI_ACIK, CIKAN_ADET_GEREKLI, FASON_GIDISI_ACIK, gidisYeri, UST_KAYIT_KALEMI, UST_KAYIT_PARTISIZ, ustKayitBirakildi } from './kurallar.ts';
import { aracBeklemesi, depodanGonderilebilir, KALEM_ISI_DEGISTI, KALEM_ISI_IPTAL, type GonderimKalemi } from './kurallar.ts';
import { istenAyir, planiylaKilitle } from './is-ayirma.ts';
import { kontrolKalemCikisi, kontrolKalemGeriAlindi } from './kontrol-listesi.ts';
import * as sorgu from './sorgular.ts';
import { satisFazlalari } from './fazla.ts';
import { urunKalemiSiparisleri } from './urun-musterisi.ts';
import type { KalemSatiri, SerbestYazisi } from './sorgular.ts';

const varolan = <T>(x: readonly (T | null)[]): T[] => x.filter((y): y is T => y !== null);
const gun = (z: string | null): string | null => (z === null ? null : z.slice(0, 10));

// Kalemin çıkabilirliği: ürün emri bitince (adet dolar), fason gidişi adımın sırası gelip gidecek parça varken (Üretim akışından
// yazılmış gidişin hareketi zaten vardır), dönüş gidişi depodan çıkınca. Alım, elle gidiş ve sipariş kalemi hep hazırdır (stok depo
// çıkışında görülür).
// 4699: hareketi yazılmamış fason gidişinde gidecek, o an gönderilebilir adettir: kalem açıldığında yazılan adet önceki adım ürettikçe eskir.
export interface Hazirlik { hazir: boolean; gidisCikti: boolean | null; gidecek: number | null }
export async function hazirliklar(db: Db, kalemler: readonly KalemSatiri[], fason?: Map<number, FasonGonderimi>): Promise<Map<number, Hazirlik>> {
  const gidisler = new Map((await sorgu.kalemlerGetir(db, varolan(kalemler.map((k) => k.gidisBekleyenId)))).map((g) => [g.id, g]));
  const gonderim = fason ?? await fasonGonderimiOku(db, kalemler.filter((k) => k.kaynak === 'fason' && k.fasonHareketId === null && k.isEmriId !== null).map((k) => k.isEmriId!));
  const sonuc = new Map<number, Hazirlik>();
  for (const k of kalemler) {
    const gidis = k.gidisBekleyenId === null ? null : gidisler.get(k.gidisBekleyenId) ?? null;
    const gidisCikti = k.gidisBekleyenId === null ? null : gidis?.depoZamani != null;
    let hazir = true;
    let gidecek: number | null = null;
    if (k.kaynak === 'urun') hazir = k.adet !== null;
    else if (k.kaynak === 'fason' && k.fasonHareketId === null) {
      const g = k.isEmriId === null ? undefined : gonderim.get(k.isEmriId);
      hazir = g !== undefined && fasonAdayiHazir(g);
      if (g !== undefined && hazir) gidecek = g.gonderilebilir - g.gonderilen;
    } else if (gidisCikti !== null) hazir = gidisCikti;
    sonuc.set(k.id, { hazir, gidisCikti, gidecek });
  }
  return sonuc;
}
const kalemAdedi = (k: Pick<KalemSatiri, 'adet'>, h: Pick<Hazirlik, 'gidecek'>): string | null =>
  h.gidecek === null || (k.adet !== null && Number(k.adet) === h.gidecek) ? k.adet : String(h.gidecek);
async function fasonGonderimiOku(db: Db, isEmriIdleri: readonly number[], hepsi?: readonly FasonIsEmri[]): Promise<Map<number, FasonGonderimi>> {
  if (isEmriIdleri.length === 0) return new Map();
  const istenen = new Set(isEmriIdleri);
  const isler = (hepsi ?? await fasonIsEmirleri(db)).filter((x) => istenen.has(x.isEmriId));
  return fasonGonderimleri(db, isler.map((x) => ({ isEmriId: x.isEmriId, uretimEmriId: x.uretimEmriId, adet: x.adet })));
}

export const asamaOf = (k: KalemSatiri, h: Hazirlik): TumIsAsamasi => tumIsAsamasi({
  hazir: h.hazir, serbest: k.serbestZamani !== null, erken: k.erkenZamani !== null, tasima: k.tasima,
  // Tetiksiz eski yolda iş teslimi kalemi bitirir; tetiklenen işte yalnız depo bitirir. Emirsiz fason dönüşünü her zaman depo bitirir:
  // tamamlanan iş parçayı stoğa almaz, satır depoda kabul bekler.
  depoTamam: k.depoZamani !== null || (k.isDurumu === 'tamamlandi' && k.isTetiklendi === null && !emirsizDonusMu(k)),
  is: k.isId === null || k.isDurumu === null ? null : { durum: k.isDurumu, tetiklendi: k.isTetiklendi !== null || (k.isDurumu === 'tamamlandi' && emirsizDonusMu(k)) },
});

export const gonderimKalemi = (k: KalemSatiri, asama: TumIsAsamasi): GonderimKalemi => ({
  yon: k.yon, asama, elle: k.kaynak === 'elle' && !emirsizFasonMu(k), hareketli: k.kaynak === 'fason' && k.fasonHareketId !== null, cikisGeriAlindi: k.cikisGeriAlindi,
});

// 4767, 4769: kalemi seçilmeden kabul edilmiş fason dönüşleri ve alımlar. Yalnız listeler okur; kabul komutu dönüşü kalemden önce yazar, orada kalemin kendi kaydı geçer.
type GelenKalem = AlimKalemi & Pick<KalemSatiri, 'kaynak' | 'isEmriId' | 'depoZamani'>;
const alimKabulleriOku = async (db: Db, kalemler: readonly AlimKalemi[]): Promise<Map<number, KalemsizKabul>> =>
  alimKabulleri(kalemler, await alimSatirKalanlari(db, varolan(kalemler.map((k) => k.talepId))));
export async function gelenKabulleri(db: Db, kalemler: readonly GelenKalem[]): Promise<Map<number, KalemsizKabul>> {
  const acik = kalemler.filter((k) => k.depoZamani === null && (k.kaynak === 'fason-donus' || k.kaynak === 'alim'));
  const alimlar = await alimKabulleriOku(db, acik.filter((k) => k.kaynak === 'alim' && k.isEmriId === null));
  const isEmriIdleri = [...new Set(varolan(acik.map((k) => k.isEmriId)))];
  if (isEmriIdleri.length === 0) return alimlar;
  // Adımın durumuna bakılmaz: tamamlanan adımın alım kalemi açık kalır, kabulü sayılmasa yeniden beklenirdi.
  const hareketler = await fasonHareketleriGetir(db, isEmriIdleri);
  const isler = new Map(isEmriIdleri.map((id) => {
    const { gonderilen, donenSaglam: donen, donenHurda: hurda } = fasonOzeti(hareketler.filter((h) => h.isEmriId === id));
    return [id, { fasonda: fasondaAdet({ gonderilen, donen, hurda }, 0), donen: donen + hurda }] as const;
  }));
  return new Map([...alimlar, ...kalemsizKabuller(await sorgu.fasonDonusKalemleri(db, isEmriIdleri), isler)]);
}
const kabulluKalem = (k: KalemSatiri, h: Hazirlik, kabuller: ReadonlyMap<number, KalemsizKabul>): { asama: TumIsAsamasi; kabulAdet: string | null } => {
  const kabul = kabuller.get(k.id);
  return { asama: kabulluAsama(asamaOf(k, h), k.isId !== null, kabul?.tamam ?? false), kabulAdet: kabul?.kabulAdet ?? k.kabulAdet };
};

export const bosSatir = (s: Pick<TumIsSatiri, 'anahtar' | 'kaynak' | 'yon' | 'asama'> & Partial<TumIsSatiri>): TumIsSatiri => ({
  kalemId: null, hazirTarihi: null, istenenTarih: null, uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, adim: null, ilerleme: null,
  siparisNo: null, malzemeNo: null, malzemeAd: null, adet: null, birim: null, firmaId: null, firmaAd: null, noktaId: null, tasima: null, elleTuru: null,
  aciklama: null, is: null, depo: null, erken: null, sonYazan: null, bagliAnahtar: null, ...s,
});

// Satırların adları tek turda okunur; olmayan kimlik boş kalır.
async function adlandir(db: Db, satirlar: TumIsSatiri[]): Promise<TumIsSatiri[]> {
  const firmaIdleri = varolan(satirlar.map((x) => x.firmaId));
  const firmalar = await firmaAdlari(db, firmaIdleri);
  const noktalar = await sorgu.firmaNoktalari(db, firmaIdleri);
  const malzemeler = await malzemeAdlari(db, varolan(satirlar.filter((x) => x.malzemeAd === null).map((x) => x.malzemeNo)));
  const emirler = await emirNolari(db, varolan(satirlar.filter((x) => x.emirNo === null).map((x) => x.uretimEmriId)));
  const kartlar = await malzemeOzetleri(db, varolan(satirlar.map((x) => x.malzemeNo)));
  const haller = await fasonParcaHalleri(db, varolan(satirlar.map((x) => x.isEmriId)));
  const hali = (x: TumIsSatiri) => {
    const h = x.isEmriId === null ? undefined : haller.get(x.isEmriId);
    return h === undefined ? {} : { parcaHali: x.yon === 'gelis' && x.asama === 'tamamlandi' ? donenParcaHali(h) : donmemisParcaHali(h) };
  };
  return satirlar.map((x) => ({
    ...x, ...hali(x), firmaAd: x.firmaAd ?? (x.firmaId === null ? null : firmalar.get(x.firmaId) ?? null), noktaId: x.noktaId ?? (x.firmaId === null ? null : noktalar.get(x.firmaId) ?? null),
    malzemeAd: x.malzemeAd ?? (x.malzemeNo === null ? null : malzemeler.get(x.malzemeNo) ?? null),
    birim: x.malzemeNo === null ? null : kartlar.get(x.malzemeNo)?.birim ?? null,
    emirNo: x.emirNo ?? (x.uretimEmriId === null ? null : emirler.get(x.uretimEmriId) ?? null),
  }));
}

// 4389: dağıtım durumu. Üst kaydın adedi boş kalemi dolmaz; üst kaydında kalem kalmış (taşınamadı ya da dağıtımdan önce çıktı) partinin
// ürünü aynı parçayı ikinci kez taşıyabilir. İkisi de satırda ve serbest bırakmada uyarıdır, kayıt durmaz.
interface DagitimDurumu { ustKayit: ReadonlySet<number>; anaKalemiAcik: ReadonlySet<number> }
async function dagitimDurumu(db: Db, emirIdleri: readonly number[]): Promise<DagitimDurumu> {
  const idler = [...new Set(emirIdleri)];
  if (idler.length === 0) return { ustKayit: new Set(), anaKalemiAcik: new Set() };
  const ustKayit = new Set((await ustKayitPartileri(db, idler)).keys());
  const anaOf = new Map([...(await emirMalzemeleri(db, idler))].flatMap(([id, e]) => (e.ustEmirId === null ? [] : [[id, e.ustEmirId] as const])));
  const anaUstKayit = await ustKayitPartileri(db, [...anaOf.values()]);
  const kalemliAna = await sorgu.urunKalemliEmirler(db, [...anaUstKayit.keys()]);
  return { ustKayit, anaKalemiAcik: new Set([...anaOf].filter(([, ana]) => kalemliAna.has(ana)).map(([id]) => id)) };
}
const dagitimUyarisi = (k: Pick<KalemSatiri, 'kaynak' | 'uretimEmriId' | 'adet' | 'depoZamani'>, d: DagitimDurumu): string | null => {
  if (k.kaynak !== 'urun' || k.uretimEmriId === null) return null;
  if (d.ustKayit.has(k.uretimEmriId)) return k.adet === null ? UST_KAYIT_KALEMI : null;
  return d.anaKalemiAcik.has(k.uretimEmriId) && k.depoZamani === null ? ANA_KALEMI_ACIK : null;
};

// Kalemin satırı; fason adımının numarası ve adı açık fason listesinden.
export async function kalemSatirlari(db: Db, kalemler: readonly KalemSatiri[], fasonlar?: readonly FasonIsEmri[]): Promise<TumIsSatiri[]> {
  if (kalemler.length === 0) return [];
  const hazir = await hazirliklar(db, kalemler);
  const donus = new Map((await sorgu.donusleri(db, kalemler.map((k) => k.id))).map((d) => [d.gidisId, d.id]));
  const fasonIsler = fasonlar ?? (kalemler.some((k) => k.isEmriId !== null) ? await fasonIsEmirleri(db) : []);
  const adimlar = new Map(fasonIsler.map((f) => [f.isEmriId, f]));
  const kabuller = await gelenKabulleri(db, kalemler);
  const fazlaOnaylari = await sorgu.kalemlerinFazlaOnaylari(db, kalemler.map((k) => k.id));
  const kisiIdleri = [...kalemler.flatMap((k) => [k.sonYazanKisiId, k.erkenKisiId, k.depoKisiId, k.cikisSoforKisiId]), ...fazlaOnaylari.map((o) => o.kisiId)];
  const kisiler = await kisiAdlari(db, varolan(kisiIdleri));
  const ad = (id: number | null) => (id === null ? null : kisiler.get(id) ?? null);
  const satislar = await siparisSatiriOzetleri(db, varolan(kalemler.map((k) => k.satisSiparisSatiriId)));
  const urunSiparisi = await urunKalemiSiparisleri(db, kalemler);
  const satisSatiri = (k: KalemSatiri): number | null => (k.kaynak === 'urun' && k.uretimEmriId !== null ? urunSiparisi.get(k.uretimEmriId)?.satirId ?? null : k.satisSiparisSatiriId);
  const fazlalar = await satisFazlalari(db, varolan(kalemler.map(satisSatiri)));
  const dagitim = await dagitimDurumu(db, varolan(kalemler.filter((k) => k.kaynak === 'urun').map((k) => k.uretimEmriId)));
  const araclar = kalemler.some((k) => k.cikisAracId !== null) ? new Map((await sorgu.araclariGetir(db)).map((a) => [a.id, a.ad])) : new Map<number, string>();
  // Planında kalan yükün şoförü plana sonradan seçildiyse okunan odur.
  const soforlu = kalemler.filter((k) => k.cikisSoforKisiId !== null);
  const planSoforlu = new Set((await sorgu.islerinAyrintilari(db, varolan(soforlu.map((k) => k.isId)))).filter((a) => a.soforKisiId !== null).map((a) => a.id));
  const kendiSoforu = new Set(soforlu.filter((k) => k.isId === null || !planSoforlu.has(k.isId)).map((k) => k.id));
  const cakisan = await sorgu.cikisSoforuCakismalari(db, [...kendiSoforu]);
  const satirlar = kalemler.map((k): TumIsSatiri => {
    const h = hazir.get(k.id)!;
    const { asama, kabulAdet } = kabulluKalem(k, h, kabuller);
    const adim = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    const siparis = k.kaynak === 'urun' && k.uretimEmriId !== null ? urunSiparisi.get(k.uretimEmriId) : undefined;
    const bagli = k.gidisBekleyenId ?? donus.get(k.id) ?? null;
    const onaylar = fazlaOnaylari.filter((o) => o.bekleyenId === k.id).map((o) => ({ fazla: o.fazla, siparisAdedi: o.siparisAdedi, kisiAd: ad(o.kisiId), zaman: o.zaman, aciklama: o.aciklama }));
    const satirId = satisSatiri(k);
    // Yalnız fazlaya sayılan kalemde: sevke alınmamış kalemin rozeti yapılmamış bir hatayı söylerdi.
    const fazla = satirId === null ? undefined : fazlalar.get(satirId);
    const sayilir = fazla?.sayilan.some((x) => x.id === k.id) === true;
    return bosSatir({
      anahtar: `kalem:${String(k.id)}`, kalemId: k.id, kaynak: k.kaynak, yon: k.yon, asama,
      istenenTarih: k.istenenTarih, uretimEmriId: k.uretimEmriId, isEmriId: k.isEmriId, opNo: adim?.opNo ?? null, adim: adim?.adim ?? null,
      ilerleme: h.gidisCikti === false ? 'Gidiş henüz depodan çıkmadı' : dagitimUyarisi(k, dagitim) ?? (k.kaynak === 'urun' && k.adet === null ? 'Emir bitince düşer' : null),
      malzemeNo: k.malzemeNo, adet: kalemAdedi(k, h), firmaId: k.firmaId ?? k.isNoktaFirmaId ?? siparis?.firmaId ?? null, firmaAd: k.yerMetni, noktaId: k.noktaId, tasima: k.tasima, elleTuru: k.elleTuru, aciklama: k.aciklama,
      siparisNo: k.satisSiparisSatiriId === null ? siparis?.siparisNo ?? null : satislar.get(k.satisSiparisSatiriId)?.siparisNo ?? null,
      is: k.isId === null || k.isDurumu === null || k.isTarih === null ? null : { id: k.isId, tarih: k.isTarih, durum: k.isDurumu, tetiklendi: k.isTetiklendi },
      depo: k.depoZamani === null && kabulAdet === null ? null : { zaman: k.depoZamani, kisiAd: ad(k.depoKisiId), kabulAdet, ...(k.cikisAracId === null ? {} : { arac: araclar.get(k.cikisAracId) ?? null }),
        ...(!kendiSoforu.has(k.id) ? {} : { sofor: ad(k.cikisSoforKisiId) }), ...(cakisan.has(k.id) ? { soforCakismasi: cakisan.get(k.id)! } : {}) },
      erken: k.erkenZamani === null || k.erkenGerekce === null ? null : { zaman: k.erkenZamani, kisiAd: ad(k.erkenKisiId), gerekce: k.erkenGerekce },
      sonYazan: k.sonYazanYer === null || k.sonYazanZamani === null ? null : { zaman: k.sonYazanZamani, kisiAd: ad(k.sonYazanKisiId), yer: k.sonYazanYer },
      bagliAnahtar: bagli === null ? null : `kalem:${String(bagli)}`, ...(onaylar.length > 0 ? { fazlaOnaylari: onaylar } : {}),
      ...(sayilir ? { fazla: fazla!.ozet, satisSatirId: satirId } : {}),
    });
  });
  return adlandir(db, satirlar);
}

// Adaylar: kalemi olmayan bitmemiş emir, açık fason adımı, açık satın alma sipariş satırı. Tarihsiz ve günü aralık sonundan önce olan listede.
async function adaylar(db: Db, bitis: string, fasonlar: readonly FasonIsEmri[]): Promise<TumIsSatiri[]> {
  const kalemli = await sorgu.kalemliKaynaklar(db);
  const sonuc: TumIsSatiri[] = [];

  const { emirler } = await adimliEmirListesi(db, false);
  const acikEmirler = emirler.filter((e) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum) && !kalemli.urun.has(e.id) && adayListede(e.teslim, bitis)
    // Üstüne katılacak kol ayrı sevk edilmez.
    && !(e.parti?.ustEmirId != null && e.parti.birlesmeOpNo != null));
  // 4389: üst kayıt üretmez; ürünü partileriyle gider, partileri aday kalır.
  const ustKayitlar = await ustKayitPartileri(db, acikEmirler.map((e) => e.id));
  const acik = acikEmirler.filter((e) => !ustKayitlar.has(e.id));
  const dagitim = await dagitimDurumu(db, acik.map((e) => e.id));
  const siparisler = await siparisSatiriOzetleri(db, varolan(acik.map((e) => e.siparisSatiriId ?? null)));
  // 5818: müşteriden dönenin yerine açılan emrin ürünü siparişin satırından gider.
  const yerine = await iadeYerineKalemleri(db, acik.map((e) => e.id));
  for (const e of acik) {
    if (yerine.has(e.id)) continue;
    const sip = e.siparisSatiriId == null ? undefined : siparisler.get(e.siparisSatiriId);
    sonuc.push(bosSatir({
      anahtar: `urun:${String(e.id)}`, kaynak: 'urun', yon: 'gidis', asama: 'hazir-degil', hazirTarihi: e.teslim, istenenTarih: e.teslim,
      uretimEmriId: e.id, emirNo: e.emirNo, malzemeNo: e.urun.id, malzemeAd: e.urun.ad, adet: String(e.adet),
      ilerleme: dagitim.anaKalemiAcik.has(e.id) ? ANA_KALEMI_ACIK : emirIlerlemesi(e.tamamAdim, e.adimSayisi, e.siradaki?.opNo ?? null), siparisNo: sip?.siparisNo ?? null, firmaId: sip?.firmaId ?? null,
    }));
  }

  const adayFason = fasonlar.filter((f) => f.firmaId !== null && !kalemli.fason.has(f.isEmriId));
  const gonderim = await fasonGonderimiOku(db, adayFason.map((f) => f.isEmriId), fasonlar);
  for (const f of adayFason) {
    const g = gonderim.get(f.isEmriId);
    if (g === undefined || g.gonderilen >= g.gonderilebilir && g.siradaki) continue;
    const hazir = fasonAdayiHazir(g);
    sonuc.push(bosSatir({
      anahtar: `fason:${String(f.isEmriId)}`, kaynak: 'fason', yon: 'gidis', asama: hazir ? 'hazir' : 'hazir-degil', istenenTarih: f.termin ?? null,
      uretimEmriId: f.uretimEmriId, emirNo: f.emirNo, isEmriId: f.isEmriId, opNo: f.opNo, adim: f.adim, malzemeNo: f.malzemeNo,
      adet: String(hazir ? g.gonderilebilir - g.gonderilen : f.adet - g.gonderilen), firmaId: f.firmaId,
      ilerleme: hazir ? `OP ${String(f.opNo)} gönderilebilir` : `OP ${String(f.opNo)} sırası gelmedi`,
    }));
  }

  const talepAlimi = await sorgu.talepAlimlari(db);
  const kapsanan = await gonderimleKapsanan(db);
  for (const s of await siparisSatirlari(db)) {
    if (kalemli.alim.has(s.id) || (s.firmaId !== null && talepAlimi.has(`${s.talepId}:${String(s.firmaId)}`)) || !adayListede(gun(s.beklenenTeslim), bitis)) continue;
    const kalan = alimdanKalan(s.kalanMiktar, kapsanan.get(s.id));
    if (kalan === null) continue;
    sonuc.push(bosSatir({
      anahtar: `alim:${String(s.id)}`, kaynak: 'alim', yon: 'gelis', asama: 'hazir', hazirTarihi: gun(s.beklenenTeslim), istenenTarih: gun(s.beklenenTeslim),
      siparisNo: s.siparisNo, malzemeNo: s.malzemeNo, malzemeAd: s.kalemAdi, adet: kalan.adet, firmaId: s.firmaId,
      ilerleme: kalan.uyari ? FASONDA_KAYITLI_GONDERIM : null,
    }));
  }

  const kalanlar = await siparisKalanlari(db, await sevkEdilecekKalemler(db));
  const uretilen = new Map<number, string[]>();
  for (const u of await iadeYerineUretimleri(db, kalanlar.flatMap(({ k }) => (k.karsilama === 'uret' ? [k.siparisSatiriId] : [])))) if (u.acikIsler.length > 0) uretilen.set(u.satirId, [...(uretilen.get(u.satirId) ?? []), u.emirNo]);
  for (const { k, a } of kalanlar) {
    if (!adayListede(a.termin, bitis)) continue;
    const yol = { stok: 'Stoktan karşılanır', 'satin-al': 'Satın alınır', uret: ['İadenin yerine', ...(uretilen.get(k.siparisSatiriId) ?? []).map((no) => `${no} üretiliyor`)].join(' · ') }[k.karsilama];
    sonuc.push(bosSatir({
      anahtar: a.takvimId === null ? `siparis:${String(k.siparisSatiriId)}` : `takvim:${String(a.takvimId)}`, kaynak: 'siparis', yon: 'gidis', asama: 'hazir',
      hazirTarihi: a.termin, istenenTarih: a.termin, siparisNo: k.siparisNo, malzemeNo: k.malzemeNo, adet: String(a.kalan), firmaId: k.firmaId,
      ilerleme: a.sira === null ? yol : `${yol} · teslim ${String(a.sira)}/${String(k.takvim.length)}`,
    }));
  }
  return adlandir(db, sonuc);
}

// 3429-3 F4, 4323 D4a: emirsiz satış kaleminin sevke kalanları (takvimli kalemde satır başına; kural sevkKalanlari). Kalan yoksa aday değildir.
async function siparisKalanlari(db: Db, kalemler: readonly SevkEdilecekKalem[]): Promise<{ k: SevkEdilecekKalem; a: SevkKalani }[]> {
  const acilan = new Map<number, { takvimId: number | null; adet: number }[]>();
  for (const x of await sorgu.siparisTakvimAdetleri(db, kalemler.map((k) => k.siparisSatiriId))) {
    acilan.set(x.satirId, [...(acilan.get(x.satirId) ?? []), { takvimId: x.takvimId, adet: Number(x.adet) }]);
  }
  return kalemler.flatMap((k) => sevkKalanlari(k, acilan.get(k.siparisSatiriId) ?? []).map((a) => ({ k, a })));
}

export async function tumIsler(db: Db, aralik: { baslangic: string; bitis: string }, teslimsiz = false): Promise<TumIsSatiri[]> {
  if (aralik.bitis < aralik.baslangic) throw dogrulama('Bitiş başlangıçtan önce olamaz.', 'bitis');
  const fasonlar = await fasonIsEmirleri(db);
  const kalemler = await sorgu.tumIsKalemleri(db, aralik, teslimsiz);
  const kapsanan = await gonderimleKapsananAlimlar(db, kalemler);
  return [...await kalemSatirlari(db, kalemler.filter((k) => !kapsanan.has(k.id)), fasonlar), ...await adaylar(db, aralik.bitis, fasonlar)];
}

// 4746: biten ürünün henüz bırakılmamış, hazır sevk kalemleri, serbest bırakma anahtarıyla ("kalem:<id>"); Depo işleri ve Üretim emri işleri
// aynı okumadan yazar. Bitmemiş emrin ürünü (erken çıkış sevkiyat.onayla'dır), iptal emir ve bırakılmış kalem (depoBekleyenleri) burada yoktur.
export interface UrunSevkBekleyeni {
  kalemId: number; uretimEmriId: number; malzemeNo: number | null; adet: string | null; firmaId: number | null; siparisNo: string | null;
  birak: string; bekliyor: string | null;
}
export async function urunSevkBekleyenleri(db: Db): Promise<UrunSevkBekleyeni[]> {
  const kalemler = await sorgu.acikUrunKalemleri(db);
  const emirIdleri = varolan(kalemler.map((k) => k.uretimEmriId));
  const h = await hazirliklar(db, kalemler);
  const durumlar = await emirDurumlari(db, emirIdleri);
  const siparisler = await urunKalemiSiparisleri(db, kalemler);
  const urunler = await emirMalzemeleri(db, emirIdleri);
  return kalemler.flatMap((k): UrunSevkBekleyeni[] => {
    if (k.uretimEmriId === null || durumlar.get(k.uretimEmriId) === 'iptal' || asamaOf(k, h.get(k.id)!) !== 'hazir') return [];
    const siparis = siparisler.get(k.uretimEmriId);
    return [{
      kalemId: k.id, uretimEmriId: k.uretimEmriId, malzemeNo: k.malzemeNo ?? urunler.get(k.uretimEmriId)?.malzemeNo ?? null, adet: k.adet,
      firmaId: k.firmaId ?? k.isNoktaFirmaId ?? siparis?.firmaId ?? null, siparisNo: siparis?.siparisNo ?? null,
      birak: `kalem:${String(k.id)}`, bekliyor: k.hazirZamani,
    }];
  });
}

// 4699: açık her fason adımının gidişi; Depo işleri ve Üretim emri işleri aynı okumadan yazar. gidecek: önceki adımın sağlamından henüz
// gönderilmeyen (fasonGonderimleri); cikacak: gidişi yazılmış, depodan çıkmamış; fasonda: firmadaki parça. asama gidecek adedin yeridir
// (gidecek yoksa null): 'birakilir' bırakma anahtarıyla, 'depoda' depodan gönderilir, 'sevkiyatta' depodan gönderilemez.
export interface FasonGidisDurumu {
  uretimEmriId: number; emirNo: string; emirAdedi: number; isEmriId: number; opNo: number; malzemeNo: number | null; firmaId: number | null;
  gonderilen: number; gidecek: number; cikacak: number; cikacakKalemleri: number[]; fasonda: number;
  asama: 'birakilir' | 'depoda' | 'sevkiyatta' | 'firma-yok' | null; birak: string | null;
}
// 5416: çıkışı geri alınan parça, taşıması sonradan değişse de depodadır; işi elle tamamlanınca stok firmaya geçer. Üretim akışından yazılan gidişin
// parçası depoya düşene kadar firmada sayılır.
const gidisiDepoda = (k: KalemSatiri, h: Hazirlik): boolean => {
  if (k.fasonHareketId === null || k.depoZamani !== null) return false;
  const asama = asamaOf(k, h);
  return asama === 'depoda' || (k.cikisGeriAlindi && asama !== 'tamamlandi');
};
// Çıkışı geri alınıp yeniden gönderilmemiş adet: parça depodadır, firmadan dönmüş gibi kabul edilmez.
export async function geriAlinanGidisAdedi(db: Db, emirId: number, isEmriId: number): Promise<number> {
  const kalemler = (await sorgu.emirlerinKalemleri(db, [emirId], 10000)).filter((k) => k.kaynak === 'fason' && k.isEmriId === isEmriId && k.cikisGeriAlindi);
  const h = await hazirliklar(db, kalemler);
  return kalemler.reduce((t, k) => t + (gidisiDepoda(k, h.get(k.id)!) ? Number(k.adet ?? 0) : 0), 0);
}
// 4708: emirlerin yazılmış fason gidişleri: depodan henüz çıkmayan adet (fasonGidisDurumlari'nın cikacak'ı) ve sevk işinin belge numarası.
export interface FasonGidisCikisi { hareketId: number; isEmriId: number; depoda: number; belgeNo: string | null }
export async function fasonGidisCikislari(db: Db, emirIdleri: readonly number[]): Promise<FasonGidisCikisi[]> {
  if (emirIdleri.length === 0) return [];
  const kalemler = (await sorgu.emirlerinKalemleri(db, emirIdleri, 10000)).filter((k) => k.kaynak === 'fason' && k.fasonHareketId !== null && k.isEmriId !== null);
  const h = await hazirliklar(db, kalemler);
  const belgeler = new Map((await sorgu.islerinBelgeNolari(db, varolan(kalemler.map((k) => k.isId)))).map((x) => [x.id, x.belgeNo]));
  return kalemler.map((k) => ({
    hareketId: k.fasonHareketId!, isEmriId: k.isEmriId!, depoda: gidisiDepoda(k, h.get(k.id)!) ? Number(k.adet ?? 0) : 0,
    belgeNo: k.isId === null ? null : belgeler.get(k.isId) ?? null,
  }));
}
export async function fasonGidisDurumlari(db: Db): Promise<FasonGidisDurumu[]> {
  const fasonlar = await fasonIsEmirleri(db);
  if (fasonlar.length === 0) return [];
  const gonderim = await fasonGonderimleri(db, fasonlar.map((f) => ({ isEmriId: f.isEmriId, uretimEmriId: f.uretimEmriId, adet: f.adet })));
  const kalemler = (await sorgu.emirlerinKalemleri(db, fasonlar.map((f) => f.uretimEmriId), 10000)).filter((k) => k.kaynak === 'fason' && k.depoZamani === null);
  const h = await hazirliklar(db, kalemler, gonderim);
  return fasonlar.flatMap((f): FasonGidisDurumu[] => {
    const g = gonderim.get(f.isEmriId);
    if (g === undefined) return [];
    const kendi = kalemler.filter((k) => k.isEmriId === f.isEmriId);
    const acik = kendi.find((k) => k.fasonHareketId === null);
    const cikacaklar = kendi.filter((k) => gidisiDepoda(k, h.get(k.id)!));
    const cikacak = cikacaklar.reduce((t, k) => t + Number(k.adet ?? 0), 0);
    const gidecek = fasonAdayiHazir(g) ? g.gonderilebilir - g.gonderilen : 0;
    const acikAsama = acik === undefined ? null : asamaOf(acik, h.get(acik.id)!);
    const y = gidecek === 0 ? { asama: null, birak: null }
      : gidisYeri(f, acik === undefined || acikAsama === null ? null : { id: acik.id, asama: acikAsama, gonderilebilir: depodanGonderilebilir(gonderimKalemi(acik, acikAsama)) });
    return [{
      uretimEmriId: f.uretimEmriId, emirNo: f.emirNo, emirAdedi: f.adet, isEmriId: f.isEmriId, opNo: f.opNo, malzemeNo: f.malzemeNo, firmaId: f.firmaId,
      gonderilen: g.gonderilen, gidecek, cikacak, cikacakKalemleri: cikacaklar.map((k) => k.id),
      fasonda: fasondaAdet(g, cikacak), ...y,
    }];
  });
}

// Üst çubuktaki genel aramanın sevkiyat kaynağı (932 a): emir numarası yazınca o emrin sevk kalemleri çıkar.
export async function emirSevkAramasi(db: Db, q: string, sinir: number): Promise<TumIsSatiri[]> {
  const aranan = q.trim().toLocaleLowerCase('tr-TR');
  if (aranan === '') return [];
  const emirIdleri = await sorgu.kalemliEmirler(db);
  const nolar = await emirNolari(db, emirIdleri);
  const bulunan = emirIdleri.filter((id) => nolar.get(id)?.toLocaleLowerCase('tr-TR').includes(aranan) ?? false);
  if (bulunan.length === 0) return [];
  return kalemSatirlari(db, await sorgu.emirlerinKalemleri(db, bulunan, sinir));
}

// Komutun yetki bağlamı: kişi ve işlemi var mı (uç kullanıcıdan kurar).
export interface Yazan { kisiId: number; yetkili: (islem: Islem) => boolean }

function ihlaliAt(ihlal: ReturnType<typeof serbestBirakmaIhlali>): void {
  if (ihlal === null) return;
  throw ihlal.tur === 'yetki' ? yetkiYok(ihlal.ileti) : cakisma(ihlal.ileti);
}

// Serbest bırakma (941 c, 945 a): kalem varsa işaretlenir, aday kalem olarak açılır. Fason gidişi dönüşüyle açılır (dönüş, gidiş depodan
// çıkınca alınır). Hepsi ya da hiçbiri: bir kalemin reddi komutu geri alır.
// 4389: üst kaydın ürünü (eski liste, Plana al) reddedilmez, kalemsiz açık partileri bırakılır; cevap uyarıyı taşır (Uyarıyla geç).
export async function serbestBirak(
  db: Db, yazan: Yazan, govde: SerbestBirakGovdesi, yer: SerbestYazisi['yer'] = 'tum-isler',
): Promise<{ kalemIdleri: number[]; uyarilar: string[] }> {
  const gerekce = govde.erkenGerekce ?? null;
  const yazi = (hazir: boolean): SerbestYazisi => ({ tasima: govde.tasima, yer, kisiId: yazan.kisiId, erken: !hazir && gerekce !== null ? { kisiId: yazan.kisiId, gerekce } : null });
  const idler: number[] = [];
  const uyarilar: string[] = [];
  for (const anahtar of await ustKayitlariAc(db, govde.anahtarlar, uyarilar)) {
    const [tur, no] = anahtar.split(':') as ['kalem' | 'urun' | 'fason' | 'alim' | 'siparis' | 'takvim', string];
    const id = Number(no);
    const kok = tur === 'urun' ? await sorgu.urunKokKalemi(db, id) : null;
    if (tur === 'kalem' || kok !== null) {
      const [k] = await sorgu.kalemleriKilitle(db, [kok?.id ?? id]);
      if (k === undefined || k.kaldirildi !== null) throw bulunamadi('Kalem bulunamadı.');
      const h = (await hazirliklar(db, [k])).get(k.id)!;
      ihlaliAt(serbestBirakmaIhlali({ kaynak: k.kaynak, asama: asamaOf(k, h) }, gerekce, yazan.yetkili));
      await sorgu.serbestYaz(db, k.id, yazi(h.hazir));
      idler.push(k.id);
    } else if (tur === 'urun') idler.push(await urunAdayiniAc(db, id, gerekce, yazan, yazi(false)));
    else if (tur === 'fason') idler.push(await fasonAdayiniAc(db, id, gerekce, yazan, yazi));
    else if (tur === 'siparis') idler.push(await siparisAdayiniAc(db, id, null, yazan, yazi(true)));
    else if (tur === 'takvim') {
      const satirId = await takvimSatirininKalemi(db, id);
      if (satirId === null) throw cakisma('Bu teslim satırı artık yok; listeyi yenileyin.');
      idler.push(await siparisAdayiniAc(db, satirId, id, yazan, yazi(true)));
    }
    else idler.push(await alimAdayiniAc(db, id, yazan, yazi(true)));
  }
  const kalemler = await sorgu.kalemlerGetir(db, idler);
  const dagitim = await dagitimDurumu(db, varolan(kalemler.filter((k) => k.kaynak === 'urun').map((k) => k.uretimEmriId)));
  for (const k of kalemler) {
    const u = dagitimUyarisi(k, dagitim);
    if (u !== null) uyarilar.push(u);
  }
  return { kalemIdleri: idler, uyarilar: [...new Set(uyarilar)] };
}

// 4389: üst kaydın ürün anahtarı kalemsiz açık partilerine açılır (parti de üst kayıtsa onunkilere); bırakılacak parti yoksa çakışma.
async function ustKayitlariAc(db: Db, anahtarlar: readonly string[], uyarilar: string[]): Promise<string[]> {
  const sonuc: string[] = [];
  for (const anahtar of anahtarlar) {
    const [tur, no] = anahtar.split(':');
    const partiler = tur === 'urun' ? (await ustKayitPartileri(db, [Number(no)])).get(Number(no)) : undefined;
    if (partiler === undefined) { sonuc.push(anahtar); continue; }
    const kalemsiz: string[] = [];
    for (const p of partiler) if ((await sorgu.urunKokKalemi(db, p)) === null) kalemsiz.push(`urun:${String(p)}`);
    const acilan = await ustKayitlariAc(db, kalemsiz, uyarilar);
    if (acilan.length === 0) throw cakisma(UST_KAYIT_PARTISIZ);
    uyarilar.push(ustKayitBirakildi((await emirNolari(db, [Number(no)])).get(Number(no)) ?? null));
    sonuc.push(...acilan);
  }
  return [...new Set(sonuc)];
}

const YERINE_EMRI_AYRI_GITMEZ = 'Bu emir müşteriden dönenin yerine açılmış; ürünü siparişin satırından gönderilir.';
async function urunAdayiniAc(db: Db, emirId: number, gerekce: string | null, yazan: Yazan, yazi: SerbestYazisi): Promise<number> {
  const e = await uretimEmriOzeti(db, emirId);
  if (e === null || e.arsiv || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum)) throw bulunamadi('Açık üretim emri bulunamadı.');
  if ((await iadeYerineKalemleri(db, [e.id])).size > 0) throw cakisma(YERINE_EMRI_AYRI_GITMEZ);
  ihlaliAt(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'hazir-degil' }, gerekce, yazan.yetkili));
  const k = await sorgu.bekleyenEkle(db, {
    kaynak: 'urun', yon: 'gidis', uretimEmriId: e.id, fasonHareketId: null, talepId: null, firmaId: null, malzemeNo: e.malzemeNo,
    adet: null, istenenTarih: gun(e.teslim), isId: null, serbest: yazi,
  });
  if (k === null) throw cakisma('Bu emrin kalemi bu arada açıldı; listeyi yenileyin.');
  return k.id;
}

// 4315: fason hizmet siparişinin alımı (dönüş) açılırken adımın gidişi de kalem olur, hazırlığı adımın sırasından. Siparişteki
// teslim yöntemi yalnız dönüşündür: gidişin taşıması boştur, gönderirken seçilir (5416). Açık gidiş varsa yenisi açılmaz; bağ yalnız gidişin dönüşü yoksa kurulur (sevkiyat_bekleyen_donus_tek). Adımın bir
// kısmı daha önce gönderildiyse kalan için gidiş açılır ama alım bağlanmaz: gönderilmiş parçanın dönüşü yeni gidişi beklemez. Adım
// bulunamazsa ya da gidecek parça kalmadıysa gidiş yoktur, alım bugünkü gibi bağsız açılır.
export async function fasonAlimininGidisi(db: Db, a: { isEmriId: number; firmaId: number }): Promise<number | null> {
  await sorgu.fasonAdimiKilidi(db, a.isEmriId);
  const acik = await sorgu.acikFasonGidisi(db, a.isEmriId);
  if (acik !== null) return acik.donusVar ? null : acik.id;
  const fasonlar = await fasonIsEmirleri(db);
  const f = fasonlar.find((x) => x.isEmriId === a.isEmriId);
  if (f === undefined) return null;
  const g = (await fasonGonderimiOku(db, [a.isEmriId], fasonlar)).get(a.isEmriId);
  // Adaylarla aynı ölçü: sırası gelmiş adımın gönderilebilir parçası bittiyse gidiş yok.
  if (g === undefined || g.gonderilen >= g.gonderilebilir && g.siradaki) return null;
  const adet = fasonAdayiHazir(g) ? g.gonderilebilir - g.gonderilen : f.adet - g.gonderilen;
  if (adet <= 0) return null;
  const gidis = await sorgu.bekleyenEkle(db, {
    kaynak: 'fason', yon: 'gidis', uretimEmriId: f.uretimEmriId, fasonHareketId: null, talepId: null, firmaId: a.firmaId, malzemeNo: f.malzemeNo,
    adet: String(adet), istenenTarih: null, isId: null, isEmriId: a.isEmriId, serbest: null,
  });
  return g.gonderilen > 0 ? null : gidis?.id ?? null;
}

async function fasonAdayiniAc(db: Db, isEmriId: number, gerekce: string | null, yazan: Yazan, yazi: (hazir: boolean) => SerbestYazisi): Promise<number> {
  const fasonlar = await fasonIsEmirleri(db);
  const f = fasonlar.find((x) => x.isEmriId === isEmriId);
  if (f === undefined || f.firmaId === null) throw bulunamadi('Açık fason adımı bulunamadı.');
  // 4699: iki listeden aynı anda bırakma ikinci gidiş açmaz; gönderilmiş gidiş sonraki üretilenin gidişini engellemez.
  await sorgu.fasonAdimiKilidi(db, isEmriId);
  if ((await sorgu.acikFasonGidisi(db, isEmriId)) !== null) throw cakisma(FASON_GIDISI_ACIK);
  const g = (await fasonGonderimiOku(db, [isEmriId], fasonlar)).get(isEmriId);
  if (g === undefined) throw bulunamadi('Açık fason adımı bulunamadı.');
  const hazir = fasonAdayiHazir(g);
  ihlaliAt(serbestBirakmaIhlali({ kaynak: 'fason', asama: hazir ? 'hazir' : 'hazir-degil' }, gerekce, yazan.yetkili));
  const adet = String(hazir ? g.gonderilebilir - g.gonderilen : f.adet - g.gonderilen);
  if (Number(adet) <= 0) throw cakisma('Bu fason adımına gidecek parça kalmadı.');
  const ortak = { uretimEmriId: f.uretimEmriId, fasonHareketId: null, talepId: null, firmaId: f.firmaId, malzemeNo: f.malzemeNo, adet, isId: null, isEmriId };
  const gidis = (await sorgu.bekleyenEkle(db, { ...ortak, kaynak: 'fason', yon: 'gidis', istenenTarih: null, serbest: yazi(hazir) }))!;
  // Siparişin alımı (ya da önceki dönüş kalemi) giden toplamı zaten bekliyorsa ikinci dönüş açılmaz: aynı parça iki kez beklenmez.
  const eksik = g.gonderilen + Number(adet) - await sorgu.fasonDonusBeklenen(db, isEmriId);
  if (eksik <= 0) return gidis.id;
  await sorgu.bekleyenEkle(db, { ...ortak, adet: String(Math.min(Number(adet), eksik)), kaynak: 'fason-donus', yon: 'gelis', istenenTarih: f.termin, gidisBekleyenId: gidis.id, serbest: yazi(true) });
  return gidis.id;
}

async function alimAdayiniAc(db: Db, satirId: number, yazan: Yazan, yazi: SerbestYazisi): Promise<number> {
  const [s] = await siparisSatirlari(db, [satirId]);
  if (s === undefined || s.firmaId === null) throw bulunamadi('Açık satın alma sipariş satırı bulunamadı.');
  ihlaliAt(serbestBirakmaIhlali({ kaynak: 'alim', asama: 'hazir' }, null, yazan.yetkili));
  const kalan = alimdanKalan(s.kalanMiktar, (await gonderimleKapsanan(db, [s.id])).get(s.id));
  if (kalan === null && Number(s.kalanMiktar) > 0) throw cakisma('Bu siparişin beklenen teslimi fasonda kayıtlı gönderimle dönecek; dönüşünü o satırdan alın.');
  return (await sorgu.bekleyenEkle(db, {
    kaynak: 'alim', yon: 'gelis', uretimEmriId: null, fasonHareketId: null, talepId: s.talepId, firmaId: s.firmaId, malzemeNo: s.malzemeNo,
    adet: kalan !== null && Number(kalan.adet) > 0 ? kalan.adet : null, istenenTarih: gun(s.beklenenTeslim), isId: null, siparisSatiriId: s.id, serbest: yazi,
  }))!.id;
}

// 3429-3 F4: onaylı siparişin emirsiz kalemi kalan kadar kalem olur; müşteri siparişin firmasıdır. Satır kilidiyle iki bırakış aynı
// kalanı iki kez açmaz.
// 4323 D4a: takvimli kalemde aday "takvim:<satır>"dır; satırın kalanı kadar kalem açılır, günü satırın termini, kalem satırı tutar.
async function siparisAdayiniAc(db: Db, satirId: number, takvimId: number | null, yazan: Yazan, yazi: SerbestYazisi): Promise<number> {
  await sorgu.siparisKalemiKilidi(db, satirId);
  const aday = (await siparisKalanlari(db, await sevkEdilecekKalemler(db, [satirId]))).find((x) => x.a.takvimId === takvimId);
  if (aday === undefined) throw cakisma('Bu sipariş kaleminin sevk edilecek kalanı yok ya da sipariş onaylı değil; listeyi yenileyin.');
  ihlaliAt(serbestBirakmaIhlali({ kaynak: 'siparis', asama: 'hazir' }, null, yazan.yetkili));
  const { k, a } = aday;
  return (await sorgu.bekleyenEkle(db, {
    kaynak: 'siparis', yon: 'gidis', uretimEmriId: null, fasonHareketId: null, talepId: null, firmaId: k.firmaId, malzemeNo: k.malzemeNo,
    adet: String(a.kalan), istenenTarih: a.termin, isId: null, satisSiparisSatiriId: k.siparisSatiriId, satisTakvimId: a.takvimId, serbest: yazi,
  }))!.id;
}

export const kalemSatiri = async (db: Db, id: number): Promise<TumIsSatiri> => (await kalemSatirlari(db, await sorgu.kalemlerGetir(db, [id])))[0]!;

export async function kilitliKalem(db: Db, id: number): Promise<{ k: KalemSatiri; asama: TumIsAsamasi; h: Hazirlik }> {
  const [k] = await sorgu.kalemleriKilitle(db, [id]);
  if (k === undefined || k.kaldirildi !== null) throw bulunamadi('Kalem bulunamadı.');
  // 4720: iptal edilen işin yükü yeni kayda geçmiştir; eski kalemden çıkış aynı ürünü ikinci kez düşerdi.
  if (k.isId !== null && await sorgu.isIptalMi(db, k.isId)) throw cakisma(KALEM_ISI_IPTAL);
  const h = (await hazirliklar(db, [k])).get(k.id)!;
  return { k, asama: asamaOf(k, h), h };
}

// Sevkiyatçının taşıma değişimi; yazan ve yer izlenir (959 b). Satın almanın teslim yöntemi aynı kaydı `satin-alma` yeriyle yazar.
// Firma taşımasına geçen kalem işinden ayrılır; boş kalan iş plandan düşer ve iptal olur (5416). Onaylı araçtaki kalem ayrılmaz.
export async function tasimaDegistir(db: Db, kisiId: number | null, id: number, tasima: Tasima, yer: SerbestYazisi['yer'] = 'sevkiyat'): Promise<TumIsSatiri> {
  const [ilk] = tasima === 'firma' ? await sorgu.kalemlerGetir(db, [id]) : [];
  const kilit = ilk === undefined || ilk.isId === null || ilk.kaldirildi !== null ? null : await planiylaKilitle(db, ilk.isId);
  const { k, asama } = await kilitliKalem(db, id);
  if (tasima === 'firma' && k.isId !== (kilit?.is.id ?? null)) throw cakisma(KALEM_ISI_DEGISTI);
  const onayli = kilit !== null && kilit.is.durum === 'yolda' && k.depoZamani === null;
  const ihlal = onayli ? null : tasimaIhlali({ asama, tasima: k.tasima, depoBasladi: k.depoZamani !== null || k.kabulAdet !== null, deposuz: deposuzMu(k) }, tasima);
  if (ihlal) throw gecersiz(ihlal);
  if (kilit !== null) await istenAyir(db, id, kilit);
  if (k.tasima !== tasima) await sorgu.tasimaYaz(db, id, tasima, yer, kisiId);
  return kalemSatiri(db, id);
}

// Tetik (Sevk et / Al): işin kalemleri depoya düşer. Geri alma depo yapmadıysa olur.
export async function isTetikle(db: Db, kisiId: number, isId: number): Promise<TumIsSatiri[]> {
  const is = await sorgu.isTetigi(db, isId);
  if (is === null || is.iptal) throw bulunamadi('İş bulunamadı ya da iptal edilmiş.');
  const kalemler = await sorgu.isinKalemleri(db, isId);
  const h = await hazirliklar(db, kalemler);
  const ihlal = tetikIhlali({ durum: is.durum, tetiklendi: is.tetiklendi !== null },
    kalemler.map((k) => ({ deposuz: deposuzMu(k), hazir: h.get(k.id)!.hazir, erken: k.erkenZamani !== null, gidisCikti: h.get(k.id)!.gidisCikti })));
  if (ihlal) throw gecersiz(ihlal);
  await sorgu.tetikYaz(db, isId, kisiId);
  return kalemSatirlari(db, await sorgu.kalemlerGetir(db, kalemler.map((k) => k.id)));
}
export async function isTetiginiGeriAl(db: Db, isId: number): Promise<TumIsSatiri[]> {
  const is = await sorgu.isTetigi(db, isId);
  if (is === null || is.iptal) throw bulunamadi('İş bulunamadı ya da iptal edilmiş.');
  // Onaylı plandaki işin tetiği onayla kalkar; burada kalkarsa onay kaldırma hiç yazılmamış yola hareketini geri alırdı.
  if (is.durum === 'yolda') throw gecersiz('Onaylı plandaki işin tetiği plan onayıyla yönetilir; önce planın onayını kaldırın.');
  const kalemler = await sorgu.isinKalemleri(db, isId);
  const ihlal = tetikGeriAlIhlali({ tetiklendi: is.tetiklendi !== null }, kalemler.some((k) => k.depoZamani !== null || k.kabulAdet !== null));
  if (ihlal) throw gecersiz(ihlal);
  await sorgu.tetikYaz(db, isId, null);
  return kalemSatirlari(db, await sorgu.kalemlerGetir(db, kalemler.map((k) => k.id)));
}

// Tetiksiz teslimin stoğa yazmadığı kalem (3925): hareketi açılmamış fason gidişi (isinFasonHareketleri yalnız hareketi olanı bildirir),
// Tüm işler'den bırakılmış ürün (islerinUrunSatirlari yalnız kendiliğinden açılan eski ürün kalemini bildirir), emirsiz satış
// kalemi (stoktan yalnız depo çıkışı düşer; 3925 karar a) ve emirsiz fason gönderimi (4731).
const stogaYazmayanKalem = (k: KalemSatiri): boolean =>
  (k.kaynak === 'fason' && k.fasonHareketId === null) || (k.kaynak === 'urun' && k.sonYazanYer !== 'otomatik') || k.kaynak === 'siparis' || emirsizFasonMu(k);
// Teslim yazılmadan önce işin kalemleri (3925): kurallar.teslimDepoIhlali. Kaldırılmış kalem sayılmaz.
export async function teslimOncesiIhlal(db: Db, isId: number): Promise<string | null> {
  const kalemler = (await sorgu.isinKalemleri(db, isId)).filter((k) => k.kaldirildi === null);
  if (kalemler.length === 0) return null;
  const h = await hazirliklar(db, kalemler);
  return teslimDepoIhlali('tamamlandi', kalemler.some((k) => k.isTetiklendi !== null),
    kalemler.map((k) => ({
      yon: k.yon, depoYapildi: k.depoZamani !== null, hazir: h.get(k.id)!.hazir || k.erkenZamani !== null, stogaYazmaz: stogaYazmayanKalem(k),
    })));
}

// Plan onayı (3348 a): yola çıkan işlerin kalemleri ayrı "Sevk et" beklemeden depoya düşer. Kalemsiz (elle açılmış) iş, firma
// taşıması, zaten tetiklenmiş iş ve hazır olmayan kalemi olan iş atlanır; atlanan iş Yükle adımında nedeniyle görünür.
export async function onaydaTetikle(db: Db, kisiId: number, isIdleri: readonly number[]): Promise<number[]> {
  const tetiklenen: number[] = [];
  for (const isId of isIdleri) {
    const is = await sorgu.isTetigi(db, isId);
    if (is === null || is.iptal || is.tetiklendi !== null) continue;
    const kalemler = await sorgu.isinKalemleri(db, isId);
    if (kalemler.some((k) => (k.tasima ?? 'biz') !== 'biz')) continue;
    const h = await hazirliklar(db, kalemler);
    const ihlal = tetikIhlali({ durum: is.durum, tetiklendi: false },
      kalemler.map((k) => ({ deposuz: deposuzMu(k), hazir: h.get(k.id)!.hazir, erken: k.erkenZamani !== null, gidisCikti: h.get(k.id)!.gidisCikti })));
    if (ihlal !== null) continue;
    await sorgu.tetikYaz(db, isId, kisiId);
    tetiklenen.push(isId);
  }
  return tetiklenen;
}
// 5416: işlerin yükü, kilitsiz (araçla gönderim penceresi). onayiDurdurur: onayda depoya düşemeyecek, kimsenin bırakmadığı ürün (sorgular.islerinUrunSatirlari); servis.onayYaz onu onaylamaz.
export interface IsYuku { isId: number; ad: string | null; firmaAd: string | null; adet: string | null; birim: string | null; hazir: boolean; onayiDurdurur: boolean; cikti: boolean }
export async function islerinYukleri(db: Db, isIdleri: readonly number[]): Promise<Map<number, IsYuku>> {
  const kalemler = await sorgu.islerinKalemleri(db, isIdleri), h = await hazirliklar(db, kalemler), adlar = new Map((await kalemSatirlari(db, kalemler)).map((x) => [x.kalemId, x]));
  return new Map(kalemler.map((k) => {
    const x = adlar.get(k.id)!, hazir = h.get(k.id)!.hazir || k.erkenZamani !== null || k.depoZamani !== null;
    return [k.isId!, { isId: k.isId!, ad: x.malzemeAd ?? x.aciklama, firmaAd: x.firmaAd, adet: x.adet, birim: x.birim, hazir, onayiDurdurur: k.kaynak === 'urun' && k.sonYazanYer === 'otomatik' && k.isTetiklendi === null && !hazir, cikti: k.depoZamani !== null }];
  }));
}
// Onay kalkınca depo henüz çıkış ya da kabul yapmadıysa tetik de kalkar; depo yaptıysa kalem depoda kalır.
export async function onayKalkincaTetikGeriAl(db: Db, isIdleri: readonly number[]): Promise<void> {
  for (const isId of isIdleri) {
    const is = await sorgu.isTetigi(db, isId);
    if (is === null || is.tetiklendi === null) continue;
    const kalemler = await sorgu.isinKalemleri(db, isId);
    if (tetikGeriAlIhlali({ tetiklendi: true }, kalemler.some((k) => k.depoZamani !== null || k.kabulAdet !== null)) === null) await sorgu.tetikYaz(db, isId, null);
  }
}

// ---------- depo (stok çağırır) ----------
export async function sevkKalemiGonderenleri(db: Db, idler: readonly number[]): Promise<Map<number, number | null>> {
  return idler.length === 0 ? new Map() : new Map((await sorgu.kalemleriGonderenler(db, [...new Set(idler)])).map((x) => [x.id, x.kisiId]));
}
export interface DepoKalemi {
  kalemId: number; is: 'cikis' | 'kabul'; kaynak: KalemSatiri['kaynak']; uretimEmriId: number | null; isEmriId: number | null; malzemeNo: number | null;
  adet: string | null; kabulAdet: string | null; firmaId: number | null; tasima: Tasima; tetiklendi: string; erken: boolean; siparisSatiriId: number | null;
  fasonHareketId: number | null; satisSiparisSatiriId: number | null; isId: number | null; talepId: string | null;
  // 4731: emirsiz fason gönderiminin partisi ve çıkacağı konum; öteki kalemde false ve boş.
  emirsizFason: boolean; partiId: number | null; cikisKonumId: number | null;
  // Firması olmayan elle işin adresi.
  yerMetni: string | null;
}
const depoKalemi = (k: KalemSatiri, h: Pick<Hazirlik, 'gidecek'>): DepoKalemi => ({
  kalemId: k.id, is: k.yon === 'gidis' ? 'cikis' : 'kabul', kaynak: k.kaynak, uretimEmriId: k.uretimEmriId, isEmriId: k.isEmriId, malzemeNo: k.malzemeNo,
  adet: kalemAdedi(k, h), kabulAdet: k.kabulAdet, firmaId: k.firmaId ?? k.isNoktaFirmaId, tasima: k.tasima ?? 'biz', tetiklendi: k.isTetiklendi ?? k.serbestZamani!,
  erken: k.erkenZamani !== null, siparisSatiriId: k.siparisSatiriId, fasonHareketId: k.fasonHareketId,
  satisSiparisSatiriId: k.satisSiparisSatiriId, isId: k.isId, talepId: k.talepId, emirsizFason: emirsizFasonMu(k), partiId: k.partiId, cikisKonumId: k.cikisKonumId, yerMetni: k.yerMetni,
});
// neden: çıkmamış gidişin neyi beklediği; beklenen yoksa null.
// siparisSatirlari (5588): malzeme alımının mal bekleyen sipariş satırları; gönderimi kayıtlı olan (4731) kendi dönüş satırında beklenir.
export interface DepoBekleyeni extends DepoKalemi { neden: string | null; siparisSatirlari: number[] }
async function bekleyenAlimSatirlari(db: Db, kalemler: readonly KalemSatiri[]): Promise<Map<number, number[]>> {
  const alimlar = kalemler.filter((k) => k.kaynak === 'alim' && k.isEmriId === null && k.talepId !== null);
  if (alimlar.length === 0) return new Map();
  const satirlar = await alimSatirKalanlari(db, varolan(alimlar.map((k) => k.talepId)));
  const kapsanan = await gonderimleKapsanan(db);
  const bekler = new Set(satirlar.filter((s) => s.durum === 'bekler' && alimdanKalan(s.kalan, kapsanan.get(s.id)) !== null).map((s) => s.id));
  return new Map(alimlar.map((k) => [k.id, alimSatirlari(k, satirlar).map((s) => s.id).filter((id) => bekler.has(id))]));
}
// Gelişte kalem depoya düşünce kabul bekler; gidiş, çıkabilir olunca araç planını beklemeden listededir (5416, depodanGonderilebilir).
export async function depoBekleyenleri(db: Db): Promise<DepoBekleyeni[]> {
  const hepsi = await sorgu.depodakiKalemler(db);
  const kapsanan = await gonderimleKapsananAlimlar(db, hepsi);
  const kalemler = hepsi.filter((k) => !kapsanan.has(k.id));
  const h = await hazirliklar(db, kalemler);
  const kabuller = await gelenKabulleri(db, kalemler);
  const durumlar = await emirDurumlari(db, varolan(kalemler.filter((k) => k.kaynak === 'urun').map((k) => k.uretimEmriId)));
  // İptal emrin araç bekleyen ürünü depodan istenmez.
  const iptalde = (k: KalemSatiri, asama: TumIsAsamasi): boolean => k.kaynak === 'urun' && asama !== 'depoda' && durumlar.get(k.uretimEmriId!) === 'iptal';
  const depoda = kalemler.map((k) => ({ k, ...kabulluKalem(k, h.get(k.id)!, kabuller) }))
    .filter((x) => (x.k.yon === 'gidis' ? depodanGonderilebilir(gonderimKalemi(x.k, x.asama)) && !iptalde(x.k, x.asama) : x.asama === 'depoda')).map((x) => ({ ...x.k, kabulAdet: x.kabulAdet }));
  const siparisler = await urunKalemiSiparisleri(db, depoda);
  const satirlar = depoda.map((k) => {
    const d = depoKalemi(k, h.get(k.id)!);
    return { k, d: { ...d, firmaId: d.firmaId ?? (k.kaynak === 'urun' && k.uretimEmriId !== null ? siparisler.get(k.uretimEmriId)?.firmaId ?? null : null) } };
  });
  const noktalar = await sorgu.firmaNoktalari(db, varolan(satirlar.filter((x) => x.d.is === 'cikis' && x.d.isId === null && x.d.tasima === 'biz').map((x) => x.d.firmaId)));
  const planli = new Map((await sorgu.islerinAyrintilari(db, varolan(satirlar.filter((x) => x.k.isDurumu === 'planlandi').map((x) => x.k.isId)))).map((a) => [a.id, a]));
  const alimlar = await bekleyenAlimSatirlari(db, depoda);
  return satirlar.map(({ k, d }) => ({
    ...d, siparisSatirlari: alimlar.get(k.id) ?? [], neden: d.is === 'kabul' ? null : aracBeklemesi({
      tasima: d.tasima, is: k.isDurumu === null || k.isTarih === null ? null : { tarih: k.isTarih, durum: k.isDurumu, aracAd: planli.get(k.isId!)?.aracAd ?? null, soforVar: planli.get(k.isId!)?.soforKisiId != null }, haritada: k.noktaId !== null || (d.firmaId !== null && noktalar.has(d.firmaId)),
    }),
  }));
}
// Depo komutunun kalemi: kilitli, yönü ve aşaması denetlenmiş. beklemeden: gonderimiHazirla'nın uygun bulduğu gidiş araç planını beklemez (5416);
// fason gidişinin hareketi bu komutta yazılmış olabilir.
export async function depoKalemiAl(db: Db, id: number, is: 'cikis' | 'kabul', beklemeden = false): Promise<DepoKalemi> {
  const { k, asama, h } = await kilitliKalem(db, id);
  const ihlal = beklemeden && depodanGonderilebilir({ ...gonderimKalemi(k, asama), hareketli: false }) ? null : depoIhlali({ yon: k.yon, asama }, is);
  if (ihlal) throw cakisma(ihlal);
  return depoKalemi(k, h);
}
// 5588: alım kaleminin bu sipariş satırıyla (null: siparişsiz) kabulünü engelleyen neden ve kalemin mal bekleyen sipariş satırları. Çağıran
// kalemi kilitlemiş olmalıdır.
export async function alimKabulDenetimi(db: Db, id: number, siparisSatiriId: number | null): Promise<{ engel: string; siparisSatirlari: number[] } | null> {
  const [k] = await sorgu.kalemleriKilitle(db, [id]);
  if (k === undefined || k.kaynak !== 'alim' || k.isEmriId !== null || k.talepId === null) return null;
  const engel = alimKabulEngeli(k, await alimSatirKalanlari(db, [k.talepId]), siparisSatiriId);
  return engel === null ? null : { engel, siparisSatirlari: (await bekleyenAlimSatirlari(db, [k])).get(id) ?? [] };
}
// Mal kabul satırlarının duran kabulleri: kalem ve adet. Düzeltme, geri almadan önce okur.
export const satirlarinKabulleri = async (db: Db, malKabulSatiriIdler: readonly number[]): Promise<{ bekleyenId: number; adet: string }[]> =>
  (malKabulSatiriIdler.length === 0 ? [] : sorgu.acikKabulKayitlari(db, malKabulSatiriIdler));
// 5588 D2: alım kalemlerinin duran kabulleri, kalemin sipariş satırlarıyla. secim: çağıranın ilgilendiği mal kabul satırları.
export async function alimKabulleriniOku(db: Db, secim: (satirIdler: number[]) => Promise<ReadonlySet<number>>): Promise<{ satirId: number; siparisSatirlari: AlimKabulSatiri[] }[]> {
  const hepsi = await sorgu.alimKabulKayitlari(db);
  if (hepsi.length === 0) return [];
  const secili = await secim(hepsi.map((x) => x.satirId)), kayitlar = hepsi.filter((x) => secili.has(x.satirId));
  if (kayitlar.length === 0) return [];
  const satirlar = await alimSatirKalanlari(db, varolan(kayitlar.map((x) => x.talepId)));
  return kayitlar.map((x) => ({ satirId: x.satirId, siparisSatirlari: alimSatirlari(x, satirlar) as AlimKabulSatiri[] }));
}
export const urunKalemininEmri = (db: Db, id: number): Promise<number | null> => sorgu.urunKalemininEmri(db, id);
export const siparisKalemininMalzemesi = (db: Db, id: number): ReturnType<typeof sorgu.siparisKalemininMalzemesi> => sorgu.siparisKalemininMalzemesi(db, id);
export const hareketsizFasonAdimi = (db: Db, id: number): Promise<number | null> => sorgu.hareketsizFasonAdimi(db, id);
// cikan: ürün kaleminde stoktan düşen adet (4726). Erken çıkışta kalemin adedinden az olabilir ya da kalemin adedi yoktur; kalem çıkan
// adedi taşır, adedi bilinen kalemin kalanı yeni kalemde bekler. Verilmezse (stoğu izlenmeyen ürün) adet değişmez.
// 4935: sipariş kaleminde kalan için kayıt açılmaz, kalem küçülünce siparişin kalanı kendiliğinden yeniden aday olur.
// 4819: siparişten fazla sevk çıkan adetle denetlenir; araçla giden kalem de, çünkü erken bırakılanın adedi işe girdikten sonra belli olur.
// Adedi bilinmeden çıkan ürün emir bitince bütün sağlamı alır ve fazlası hiç sorulmazdı; siparişe bağlıysa adet istenir.
export async function depoCikisiYaz(db: Db, kisiId: number, id: number, cikan: string | null = null, fazlaOnayi?: FazlaSevkOnayi, kontrol?: KontrolDoldurma, gunluk?: Gunluk, beklemeden = false): Promise<void> {
  const k = await depoKalemiAl(db, id, 'cikis', beklemeden);
  if (k.kaynak === 'urun' && k.adet === null && cikan === null && (await kalemlerinSatisSatirlari(db, [id])).length > 0) throw dogrulama(CIKAN_ADET_GEREKLI, 'adet');
  if (k.kaynak === 'urun' && cikan !== null) {
    const kalan = k.adet === null ? null : kalanSevk(k.adet, [{ adet: cikan }]);
    await sorgu.kalemAdediYaz(db, id, cikan);
    if (kalan !== null) await sorgu.kalanKalemiAc(db, id, kalan);
  }
  if (k.kaynak === 'siparis' && cikan !== null) await sorgu.kalemAdediYaz(db, id, cikan);
  await sorgu.depoYaz(db, id, kisiId, null, true);
  await fazlaSevkDenetle(db, kisiId, [id], fazlaOnayi);
  await kontrolKalemCikisi(db, kisiId, id, kontrol, gunluk);
}
// 4726: çıkmış kalemin fazla yazılmış adedi stoktan çıkana iner; emrin yazılmamış kalan yükü sevke döner (4695 kuralı, urunKalemiFarki). Emri çağıran kilitler.
export const cikmisUrunKalemleri = (db: Db, emirIdleri: readonly number[] | null = null): Promise<sorgu.EmirUrunKalemi[]> => sorgu.cikmisUrunKalemleri(db, emirIdleri);
export const urunKalemleriniKilitle = async (db: Db, uretimEmriId: number): Promise<void> => { await sorgu.emrinUrunKalemleri(db, uretimEmriId); };
export async function cikmisKalemleriDuzelt(db: Db, uretimEmriId: number, saglam: string, cikan: ReadonlyMap<number, string>): Promise<void> {
  const kalemler = (await sorgu.emrinUrunKalemleri(db, uretimEmriId)).map((k) => ({ ...k, adet: cikan.get(k.id) ?? k.adet }));
  for (const [id, adet] of cikan) await sorgu.kalemAdediYaz(db, id, adet);
  if (kalanSevk(saglam, kalemler) === null) return;
  const f = urunKalemiFarki(kalemler, saglam);
  for (const k of f.adetler) await sorgu.kalemAdediYaz(db, k.id, k.adet);
  if (f.yeni !== null) await sorgu.kalanKalemiAc(db, kalemler[0]!.id, f.yeni);
}
// Çıkışın geri alınması: stok hareketini geri alan çağırır, kalem yeniden depoda bekler (tetik durur). Emri süren ürünün adedi yeniden
// bilinmez olur; emir bitince dolar.
export async function depoCikisiniGeriAl(db: Db, id: number): Promise<DepoKalemi> {
  const [k] = await sorgu.kalemleriKilitle(db, [id]);
  if (k === undefined || k.kaldirildi !== null) throw bulunamadi('Kalem bulunamadı.');
  // Dönüş de kilitlenir: aynı anda yazılan kabul ya önce biter ve burada görülür, ya da geri almayı bekler.
  const donus = (await sorgu.kalemleriKilitle(db, (await sorgu.donusleri(db, [id])).map((d) => d.id)))[0];
  const ihlal = depoGeriAlIhlali({ yon: k.yon, depoTamam: k.depoZamani !== null }, donus !== undefined && (donus.depoZamani !== null || donus.kabulAdet !== null));
  if (ihlal) throw cakisma(ihlal);
  if (await sorgu.kalemYoldaMi(db, id)) throw cakisma('Kalem yola çıkmış araçta; depo çıkışı geri alınamaz. Yanlış basıldıysa önce aracın yola çıkışı geri alınır.');
  await sorgu.depoGeriAl(db, id);
  await kontrolKalemGeriAlindi(db, id);
  if (k.kaynak === 'urun' && k.uretimEmriId !== null && (await uretimEmriOzeti(db, k.uretimEmriId))?.durum !== 'bitti') await sorgu.kalemAdediYaz(db, id, null);
  return depoKalemi(k, { gidecek: null });
}
// Kabul (mal kabul satırı): gelen adet eklenir; kalemin adedine ulaşınca kalem kapanır. Döner: kalem kapandı mı. Satır verilirse
// kabul kaydı yazılır (1405 a); düzeltme kabulü o kayıtla geri alır.
export async function depoKabuluYaz(db: Db, kisiId: number, id: number, gelen: string, malKabulSatiriId?: number, siparisSatiriId?: number): Promise<boolean> {
  const k = await depoKalemiAl(db, id, 'kabul');
  // 4769: adetsiz alım, teslimi az önce yazılan siparişinin kalanı bitince kapanır; kısmi teslim onu kapatmaz. Siparişinin satırı
  // okunamayan alımın kalanı bilinmez: hiç kapanmadan kalmasın diye ilk kabulde kapanır.
  const siparisli = k.kaynak === 'alim' && k.adet === null && siparisSatiriId !== undefined;
  const satirlar = siparisli ? alimSatirlari(k, await alimSatirKalanlari(db, varolan([k.talepId]))) : [];
  const tamam = satirlar.length > 0 ? alimKabulleri([{ ...k, id }], satirlar).get(id)?.tamam === true : kabulTamamMi(k.adet, k.kabulAdet, gelen);
  await sorgu.depoYaz(db, id, kisiId, gelen, tamam);
  if (malKabulSatiriId !== undefined) await sorgu.kabulKaydiYaz(db, id, malKabulSatiriId, gelen, kisiId);
  return tamam;
}
// Mal kabul düzeltmesi (B-4, 1405 a): satırların kabul ettiği adet kalemden düşer, kalem açılırsa depoda yeniden kabul bekler.
// Kaydı olmayan satır (göçten önceki kabul ya da kalemsiz satır) kalemi değiştirmez. Döner: kabulü geri alınan kalemler.
export async function depoKabulunuGeriAl(db: Db, kisiId: number, malKabulSatiriIdler: readonly number[]): Promise<number[]> {
  if (malKabulSatiriIdler.length === 0) return [];
  const kayitlar = await sorgu.acikKabulKayitlari(db, malKabulSatiriIdler);
  if (kayitlar.length === 0) return [];
  const kalemler = new Map((await sorgu.kalemleriKilitle(db, [...new Set(kayitlar.map((x) => x.bekleyenId))])).map((k) => [k.id, k]));
  for (const x of kayitlar) {
    const k = kalemler.get(x.bekleyenId)!;
    const g = kabulGeriAlimi(k.adet, k.kabulAdet, x.adet);
    await sorgu.depoKabulunuDus(db, k.id, g.kabulAdet, g.acik);
    await sorgu.kabulKaydiGeriAl(db, x.id, kisiId);
    kalemler.set(k.id, { ...k, kabulAdet: g.kabulAdet });
  }
  return [...kalemler.keys()];
}
export { KALEM_SAHIBI };
