import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { OndalikMetin } from '#paylasilan/ondalik.ts';
import { KATALOG_TURLERI } from '#paylasilan/sozlesme/malzemeler.ts';
import type { KatalogTuru } from '#paylasilan/sozlesme/malzemeler.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { DonusKontrolu, FasonKontrol, FasonTuru } from '#paylasilan/fason-kontrol.ts';
import type { MuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import type { AgacCevabi, Bagimlilik, IlkParcaSecimi, KullanimCevabi, MakineKullanimi, RevizyonDurumu, UrunOzeti } from '#paylasilan/sozlesme/rota.ts';
import { malzemeAra as kartAra } from '../../malzemeler/disari.ts';
import { aletTurleri } from '../../kalibrasyon/disari.ts';
import { adimliEmirAyrintisi, isEmirleriniYenile, uretimEmriAc, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import {
  altEmirAdedi, ayriEmirDogrula, besledigiDugum, cokKatmanaCevir, dugumDalAdi, emreKopyalanabilirMi, girdiEksigi, kesilenDugumler, oncullerCikar, operasyonKodlari,
} from '../kurallar.ts';
import type { Oncul, OperasyonKodu, PatlamisSatir } from '../kurallar.ts';
import * as s from '../sorgular.ts';
import type { AdimKaynagi, Icerik, Kaynak, RevizyonSatiri } from '../sorgular.ts';
import { ARAMA_SAYFA_BOYU, icerikYazimlari, isEmirlerineSabitle, isEmriGirdileri, operasyonTipleri, patlat, revizyonuAl, urunOzetiAl, urunOzetine } from './ortak.ts';
import { agac } from './agac.ts';

/* ---------------- başka modüllere ---------------- */

export interface RotaAdimi {
  // 3250 b: operasyonun gizli kimliği; ürün düzeyi veri (talimat, süre) buna bağlıdır, OP numarasına değil.
  operasyonId: s.OperasyonKimligi;
  opNo: number;
  sira: number;
  operasyonTipiId: number;
  ad: string;
  // Operasyonu yapan makine ya da kişi; null: henüz atanmadı ya da adım fason.
  kaynak: Kaynak | null;
  // Fason adım: işi yapan finans firması ve takvim günü termini. Plan fason adımı henüz yerleştirmez (F10).
  // fason doluysa adım fasondadır; firmaId null: firma seçilmedi (2681). Fason olup olmadığı yalnız bu alandan okunur (Mimar K2).
  // 4360: tur boş = dış üretim.
  fason: { firmaId: number | null; terminGun: number | null; tur: FasonTuru | null; donusKontrolu: DonusKontrolu | null; kontrolBeklemeGun: number | null } | null;
  // 4298: fason sonrası kontrol dış adımı (kaynaksız, takvim günlü); fason değildir. null: değil.
  kontrolDisi: { terminGun: number | null } | null;
  // 5526: kaynağında muayene tanımı.
  muayene: MuayeneTanimi | null;
  ayarSuresiDk: OndalikMetin | null;
  birimSureDk: OndalikMetin | null;
  bagimlilik: Bagimlilik;
  devirAdedi: number | null;
  firePayiYuzde: OndalikMetin;
  makineKullanimi: MakineKullanimi;
  enKucukParca: number | null;
  // Tezgâhın bir çevrimde işlediği parça (3814 a); birim süre parça başıdır.
  cevrimdeParca: number;
  yenidenAyar: boolean;
  ilkParca: IlkParcaSecimi;
  kontrolTuru: FasonKontrol;
  muayeneSuresiSaat: OndalikMetin | null;
  // 4366: adım sonrası bekleme (dk); emre kopyalanır, plan ardılı bu kadar erteler.
  beklemeDk: OndalikMetin | null;
  adaylar: { kaynak: Kaynak; ayarSuresiDk: OndalikMetin | null; birimSureDk: OndalikMetin | null }[];
  bilesenler: { malzemeId: number; miktar: OndalikMetin; fireYuzde: OndalikMetin }[];
  yanUrunler: { malzemeId: number; miktar: OndalikMetin }[];
  // Emre kopyalanırken sabitlenecek geçerli talimat sürümü; talimat yoksa null.
  talimatSurumu: number | null;
  // Çok dallı rota (1248 a): öncüller kurallar.ts oncullerCikar'dan; null tek hatlı rotadır (bugünkü bağımlılık kuralı), boş dizi hiçbir adımı beklemez.
  dal: string | null;
  onculler: Oncul[] | null;
  // Dal çarpanı (1257 a); boş 1.
  adetCarpani: number | null;
}

export interface RotaRevizyonu {
  id: number;
  malzemeId: number;
  harf: string;
  durum: RevizyonDurumu;
  // Taslak ön rotadan açıldıysa (3958-6 b) kaynak ön rota ve sürümü.
  kaynakOnRota: { id: number; surum: number } | null;
  adimlar: RotaAdimi[];
}

// Kural gelmeden onaylanmış revizyonda da girensiz adım olabilir (#1372): plan ve Arkon bu revizyondan açılan emri yerleştirmez, nedenini gösterir.
export async function girdisiEksikRevizyonlar(db: Db, revizyonIdleri: readonly number[]): Promise<Map<number, string>> {
  const adimlar = await s.adimGirenSayilari(db, [...new Set(revizyonIdleri)]);
  const sonuc = new Map<number, string>();
  for (const id of new Set(adimlar.map((a) => a.revizyonId))) {
    const eksik = girdiEksigi(adimlar.filter((a) => a.revizyonId === id));
    if (eksik) sonuc.set(id, `Rotada girdi eksik (${eksik.replace(/\.$/, '')})`);
  }
  return sonuc;
}

export async function revizyonGetir(db: Db, id: number): Promise<RotaRevizyonu | null> {
  const r = await s.revizyonOku(db, id);
  if (!r) return null;
  const icerik = await s.icerikOku(db, id);
  const talimatlar = new Map((await s.gecerliTalimatlar(db, r.malzemeId)).map((t) => [t.operasyonId, t.surum]));
  return revizyonKur(r, icerik, talimatlar);
}

// /plan gibi çok revizyon okuyan çağıranlar için: revizyon sayısından bağımsız sabit sayıda sorgu. Bulunmayan kimlik haritada yer almaz.
export async function revizyonlar(db: Db, idler: readonly number[]): Promise<Map<number, RotaRevizyonu>> {
  const sonuc = new Map<number, RotaRevizyonu>();
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return sonuc;
  const satirlar = await s.revizyonlariOku(db, tekil);
  if (satirlar.length === 0) return sonuc;
  const icerikler = await s.iceriklerOku(db, satirlar.map((r) => r.id));
  const talimatlar = new Map<number, Map<s.OperasyonKimligi, number>>();
  for (const t of await s.urunlerinGecerliTalimatlari(db, [...new Set(satirlar.map((r) => r.malzemeId))])) {
    let urun = talimatlar.get(t.malzemeId);
    if (!urun) talimatlar.set(t.malzemeId, urun = new Map());
    urun.set(t.operasyonId, t.surum);
  }
  for (const r of satirlar) {
    sonuc.set(r.id, revizyonKur(r, icerikler.get(r.id) ?? { adimlar: [], adaylar: [], bilesenler: [], yanUrunler: [] }, talimatlar.get(r.malzemeId) ?? new Map()));
  }
  return sonuc;
}

// Talimat ürün düzeyindedir: adıma operasyon kimliğiyle bağlanır, revizyondaki OP numarası değişse de aynı talimat gelir (3250 b).
function revizyonKur(r: RevizyonSatiri, icerik: Icerik, talimatlar: ReadonlyMap<s.OperasyonKimligi, number>): RotaRevizyonu {
  const yazim = icerikYazimlari(icerik);
  const onculler = oncullerCikar(icerik.adimlar);
  return {
    id: r.id, malzemeId: r.malzemeId, harf: r.harf, durum: r.durum,
    kaynakOnRota: r.kaynakOnRotaId === null || r.kaynakOnRotaSurumu === null ? null : { id: r.kaynakOnRotaId, surum: r.kaynakOnRotaSurumu },
    adimlar: icerik.adimlar.map((a, i) => ({
      opNo: a.opNo, operasyonId: a.operasyonId, sira: a.sira, operasyonTipiId: a.operasyonTipiId, ad: a.ad,
      kaynak: a.kaynak === null || a.kaynak.tur === 'fason' ? null : (a.kaynak as Kaynak),
      fason: a.kaynak?.tur === 'fason' ? { firmaId: a.kaynak.id, terminGun: a.terminGun, tur: a.fasonTuru, donusKontrolu: a.donusKontrolu, kontrolBeklemeGun: a.kontrolBeklemeGun } : null,
      kontrolDisi: a.kontrolDisi ? { terminGun: a.terminGun } : null, muayene: a.muayene,
      ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk, bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, firePayiYuzde: a.firePayiYuzde,
      makineKullanimi: a.makineKullanimi, enKucukParca: a.enKucukParca, cevrimdeParca: a.cevrimdeParca, yenidenAyar: a.yenidenAyar, ilkParca: a.ilkParca, kontrolTuru: a.kontrolTuru, muayeneSuresiSaat: a.muayeneSuresiSaat, beklemeDk: a.beklemeDk,
      adaylar: (yazim[i]?.adaylar ?? []).map(({ kaynak, ayarSuresiDk, birimSureDk }) => ({ kaynak, ayarSuresiDk, birimSureDk })) as RotaAdimi['adaylar'],
      bilesenler: (yazim[i]?.bilesenler ?? []) as RotaAdimi['bilesenler'],
      yanUrunler: (yazim[i]?.yanUrunler ?? []) as RotaAdimi['yanUrunler'],
      talimatSurumu: talimatlar.get(a.operasyonId) ?? null,
      dal: a.dal, onculler: onculler[i] ?? null, adetCarpani: a.adetCarpani,
    })),
  };
}

// Reçete ve Rota'nın bağlı durumu (kart #1184): ekranın düzenlediği alanlar. Adımın kaynağı ham haliyle verilir (istasyon, makine, kişi, fason);
// ekranın karşılığı olmayan kişi, fason ve makine adayları yorumsuz taşınır ki kaydet onları silmesin.
export interface DurumRotaAdimi {
  opNo: number;
  // Adımın değişmeyen kimliği: OP numarası revizyonda sıradan yeniden dizilir, iki revizyonun adımı bununla eşlenir.
  operasyonId?: number;
  operasyonTipiId: number;
  ad: string;
  kaynak: AdimKaynagi | null;
  terminGun: number | null;
  ayarSuresiDk: OndalikMetin | null;
  birimSureDk: OndalikMetin | null;
  islemSuresiDk: OndalikMetin | null;
  degisimSuresiDk: OndalikMetin | null;
  bagimlilik: Bagimlilik;
  devirAdedi: number | null;
  firePayiYuzde: OndalikMetin;
  makineKullanimi: MakineKullanimi;
  enKucukParca: number | null;
  // Tezgâhın bir çevrimde işlediği parça (3814 a); birim süre parça başıdır.
  cevrimdeParca: number;
  yenidenAyar: boolean;
  // Ayar işaretli adımda plan ayarcı arar; ayarSuresiDk hazırlık ile ayarın toplamıdır (1310 a).
  hazirlikDk: OndalikMetin | null;
  ayar: boolean;
  ayarDk: OndalikMetin | null;
  ilkParca: IlkParcaSecimi;
  kontrolTuru: FasonKontrol;
  muayeneSuresiSaat: OndalikMetin | null;
  kontrolDisi: boolean;
  // 4360: fason türü; boş = dış üretim.
  fasonTuru: FasonTuru | null;
  // 4477: fasonda dönüşte kontrol (boş = GKK) ve kontrol beklemesi (gün).
  donusKontrolu: DonusKontrolu | null;
  kontrolBeklemeGun: number | null;
  // 5526: kaynağında muayene tanımı; yoksa alan boştur.
  muayene?: MuayeneTanimi | null;
  // 4366 a: adımdan sonraki, adetten bağımsız bekleme (dk); boş = yok.
  beklemeDk: OndalikMetin | null;
  adaylar: { kaynak: Kaynak; ayarSuresiDk: OndalikMetin | null; birimSureDk: OndalikMetin | null; islemSuresiDk: OndalikMetin | null; degisimSuresiDk: OndalikMetin | null }[];
  bilesenler: { malzemeId: number; miktar: OndalikMetin; fireYuzde: OndalikMetin }[];
  yanUrunler: { malzemeId: number; miktar: OndalikMetin }[];
  dal: string | null;
  adetCarpani: number | null;
  birlesen: string[];
  onculler: Oncul[] | null;
  // Ara adımın çıktı kartı (3320 a); null statülü ara hâl. ciktiYazili false ise revizyon bu bilgi saklanmadan önce yazılmıştır.
  ciktiMalzemeId: number | null;
  ciktiYazili: boolean;
  // 4248 R: varsayılan giriş ve çıkış yeri (stok konumu); boş = istasyonun yeri.
  girisKonumId: number | null;
  cikisKonumId: number | null;
}

export interface DurumRotaRevizyonu {
  id: number;
  malzemeId: number;
  harf: string;
  durum: RevizyonDurumu;
  surum: number;
  aciklama: string | null;
  acilma: string;
  onaylama: string | null;
  yururlugeAlma: string | null;
  geriGondermeNedeni: string | null;
  rotaId: number;
  rotaStandart: boolean;
  adimlar: DurumRotaAdimi[];
}

// malzemeId verilince yalnız o ürünün revizyonları (sayımda tek rotanın statüsü çözülür). Varsayılan yalnız Standart rotadır (plan ve sayım
// ürün başına tek rota bilir); Reçete ve Rota çalışma alanı rota sekmeleri için bütün rotaları ister (3247 a).
export async function durumRevizyonlari(db: Db, malzemeId: number | readonly number[] | null = null, tumRotalar = false): Promise<DurumRotaRevizyonu[]> {
  const sonuc: DurumRotaRevizyonu[] = [];
  const revizyonlar = await s.iptalsizRevizyonlar(db, typeof malzemeId === 'number' ? [malzemeId] : malzemeId, tumRotalar);
  // Planlama çalışması her açılışta bütün revizyonları okur: içerik revizyon başına değil, toplu okunur.
  const icerikler = revizyonlar.length === 0 ? new Map<number, Icerik>() : await s.iceriklerOku(db, revizyonlar.map((r) => r.id));
  for (const r of revizyonlar) {
    const icerik = icerikler.get(r.id) ?? { adimlar: [], adaylar: [], bilesenler: [], yanUrunler: [] };
    const onculler = oncullerCikar(icerik.adimlar);
    sonuc.push({
      id: r.id, malzemeId: r.malzemeId, harf: r.harf, durum: r.durum, surum: r.surum, aciklama: r.aciklama, acilma: r.acilma, onaylama: r.onaylama,
      yururlugeAlma: r.yururlugeAlma, geriGondermeNedeni: r.geriGondermeNedeni, rotaId: r.rotaId, rotaStandart: r.rotaStandart,
      adimlar: icerik.adimlar.map((a, i) => ({
        opNo: a.opNo, operasyonId: a.operasyonId, operasyonTipiId: a.operasyonTipiId, ad: a.ad, kaynak: a.kaynak, terminGun: a.terminGun, ayarSuresiDk: a.ayarSuresiDk,
        birimSureDk: a.birimSureDk, islemSuresiDk: a.islemSuresiDk, degisimSuresiDk: a.degisimSuresiDk, bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi,
        firePayiYuzde: a.firePayiYuzde, makineKullanimi: a.makineKullanimi, enKucukParca: a.enKucukParca, cevrimdeParca: a.cevrimdeParca, yenidenAyar: a.yenidenAyar, ilkParca: a.ilkParca, kontrolTuru: a.kontrolTuru, muayeneSuresiSaat: a.muayeneSuresiSaat,
        kontrolDisi: a.kontrolDisi, fasonTuru: a.fasonTuru, donusKontrolu: a.donusKontrolu, kontrolBeklemeGun: a.kontrolBeklemeGun, muayene: a.muayene, beklemeDk: a.beklemeDk,
        adaylar: icerik.adaylar.filter((x) => x.adimId === a.id)
          .map(({ kaynak, ayarSuresiDk, birimSureDk, islemSuresiDk, degisimSuresiDk }) => ({ kaynak, ayarSuresiDk, birimSureDk, islemSuresiDk, degisimSuresiDk })),
        bilesenler: icerik.bilesenler.filter((x) => x.adimId === a.id).map(({ malzemeId, miktar, fireYuzde }) => ({ malzemeId, miktar, fireYuzde })),
        yanUrunler: icerik.yanUrunler.filter((x) => x.adimId === a.id).map(({ malzemeId, miktar }) => ({ malzemeId, miktar })),
        hazirlikDk: a.hazirlikDk, ayar: a.ayar, ayarDk: a.ayarDk, dal: a.dal, birlesen: a.birlesen, adetCarpani: a.adetCarpani, onculler: onculler[i] ?? null,
        ciktiMalzemeId: a.ciktiMalzemeId, ciktiYazili: a.ciktiYazili, girisKonumId: a.girisKonumId, cikisKonumId: a.cikisKonumId,
      })),
    });
  }
  return sonuc;
}

// Adımın ilk parça seçimi (744 a), anahtar `revizyonId:opNo`. Emrin revizyonu yayındadır ve değişmez; rotada olmayan adımı çağıran
// varsayılanla ("her kurulumda") okur.
export async function adimIlkParcaSecimleri(db: Db, revizyonIdleri: readonly number[]): Promise<Map<string, IlkParcaSecimi>> {
  if (revizyonIdleri.length === 0) return new Map();
  return new Map((await s.adimIlkParcaSecimleri(db, [...new Set(revizyonIdleri)])).map((x) => [`${x.revizyonId}:${x.opNo}`, x.ilkParca]));
}

export async function yururluktekiRevizyon(db: Db, malzemeId: number): Promise<RotaRevizyonu | null> {
  const id = await s.yururluktekiRevizyonId(db, malzemeId);
  return id === null ? null : revizyonGetir(db, id);
}

export async function adimBilesenleri(db: Db, revizyonId: number, opNo: number): Promise<RotaAdimi['bilesenler']> {
  const r = await revizyonGetir(db, revizyonId);
  return r?.adimlar.find((a) => a.opNo === opNo)?.bilesenler ?? [];
}

export async function gecerliTalimat(db: Db, malzemeId: number, opNo: number): Promise<{ surum: number; metin: string } | null> {
  const op = await s.operasyonBul(db, malzemeId, opNo);
  const t = op === null ? undefined : (await s.talimatlar(db, op))[0];
  return t ? { surum: t.surum, metin: t.metin } : null;
}

// Yürürlükteki rotayla ağaç; rotası yoksa null.
export async function urunAgaci(db: Db, malzemeId: number, miktar: number): Promise<AgacCevabi | null> {
  const id = await s.yururluktekiRevizyonId(db, malzemeId);
  return id === null ? null : agac(db, id, miktar);
}

// Malzemeler bölümü: kartın hangi rotalarda kullanıldığı.
export async function malzemeKullanimi(db: Db, malzemeIdleri: readonly number[]): Promise<KullanimCevabi> {
  const satirlar = await s.malzemeKullanimi(db, malzemeIdleri);
  const urunler = new Map<number, UrunOzeti>();
  for (const x of satirlar) if (!urunler.has(x.urunId)) urunler.set(x.urunId, await urunOzetiAl(db, x.urunId));
  return {
    kullanimlar: satirlar.map((x) => ({
      malzemeId: x.malzemeId, urun: urunler.get(x.urunId)!, revizyon: { id: x.revizyonId, harf: x.harf, durum: x.durum as RevizyonDurumu },
      opNo: x.opNo, adimAdi: x.adimAdi, rol: x.rol,
    })),
  };
}

/* ---------------- emre kopya (K1) ---------------- */

// Rota (üst) üretim emirlerinin (alt) komutunu kendi transaction'ında çağırır (ADR 0006): üretim emri açılır, her rota adımı bir
// iş emri olur; talimatın emir açıldığı andaki sürümü sabitlenir ve metni iş emrinin kontrol listesi olur.
export async function emreKopyala(db: Db, kullanici: Kullanici, id: number, g: {
  adet: number; teslim: string | null; oncelik?: number | undefined; baslangic?: string | null | undefined; aciklama?: string | null | undefined; taslak?: boolean | undefined; projeId?: number | null | undefined; siparisSatiriId?: number | null | undefined; siparisPartiId?: number | null | undefined;
  stoktanRezerve?: boolean | undefined; emirTuru?: EmirTuru | undefined; cokKatmanli?: boolean | undefined; stoktanDugumler?: readonly string[] | undefined;
  eskiRevizyonGerekcesi?: string | null | undefined; parcaCizimRevizyonId?: number | null | undefined; telafiKaynakEmirId?: number | null | undefined; bolunenTuru?: boolean | undefined;
  iadeSiparisSatiriId?: number | null | undefined; seviye?: number | undefined; ayriEmirDugumleri?: readonly string[] | undefined;
}) {
  const r = revizyonuAl(await s.revizyonOku(db, id));
  const urun = await urunOzetiAl(db, r.malzemeId);
  if (urun.onayDurumu !== 'aktif') throw gecersiz('Kart kullanımda değil; emir açılamaz.');
  const rota = await revizyonGetir(db, id);
  const ret = emreKopyalanabilirMi({ durum: r.durum, adimSayisi: rota?.adimlar.length ?? 0 });
  if (ret || !rota) throw gecersiz(ret ?? 'Rota bulunamadı.');
  const baslik = {
    malzemeNo: r.malzemeId, adet: g.adet, teslim: g.teslim, oncelik: g.oncelik, baslangic: g.baslangic ?? null, aciklama: g.aciklama ?? null,
    ...(g.taslak ? { taslak: true } : {}), ...(g.stoktanRezerve ? { stoktanRezerve: true } : {}), ...(g.emirTuru ? { emirTuru: g.emirTuru } : {}), projeId: g.projeId ?? null, siparisSatiriId: g.siparisSatiriId ?? null, siparisPartiId: g.siparisPartiId ?? null, kaynakRotaRevizyonId: r.id,
    eskiRevizyonGerekcesi: g.eskiRevizyonGerekcesi ?? null, parcaCizimRevizyonId: g.parcaCizimRevizyonId ?? null,
    ...(g.telafiKaynakEmirId == null ? {} : { telafiKaynakEmirId: g.telafiKaynakEmirId }), ...(g.bolunenTuru === true ? { bolunenTuru: true } : {}),
    ...(g.iadeSiparisSatiriId == null ? {} : { iadeSiparisSatiriId: g.iadeSiparisSatiriId }),
  };
  const seviye = g.seviye ?? null;
  const ayri = g.ayriEmirDugumleri ?? [];
  if (g.cokKatmanli === true) return cokKatmanliAc(db, kullanici, r.id, r.malzemeId, rota, baslik, g.stoktanDugumler ?? [], g.emirTuru ?? null, seviye, ayri);
  if ((g.stoktanDugumler ?? []).length > 0) throw gecersiz('Stoktan karşılanan düğüm yalnız çok katmanlı emirde seçilir.');
  const ihlal = ayriEmirDogrula({ cokKatmanli: false, seviye, ayriEmirDugumleri: ayri, stoktan: [], satirlar: null });
  if (ihlal !== null) throw gecersiz(ihlal.ileti);
  const acilan = await uretimEmriAc(db, kullanici, { ...baslik, isEmirleri: await isEmriGirdileri(db, r.malzemeId, rota) });
  // Üretim emirleri iş emirlerini adım sırasıyla açar ve kimlikleri o sırayla döner.
  const sirali = [...rota.adimlar].sort((a, b) => a.sira - b.sira);
  await isEmirlerineSabitle(db, kullanici.id, r.id, acilan.isEmriIdleri.flatMap((ieId, i) => {
    const a = sirali[i];
    return a ? [{ id: ieId, opNo: a.opNo }] : [];
  }));
  return acilan;
}

// 1476: tek emir patlamış rotanın bütün düğümlerini taşır. Her düğümün adımları kendi revizyonundan (talimat, şartname) kurulur,
// sonra tek emrin numara, dal ve öncül düzenine çevrilir (cokKatmanaCevir); şartnameler düğümün revizyonu ve rotadaki numarayla sabitlenir.
// 4309 D2: seviye seçiliyse seviyenin altındaki parçalar emre girmez, tüketen adımda bileşen kalır; ayriEmirDugumleri'ndeki her kesilen
// parçaya aynı işlemde kendi revizyonundan tek katmanlı emir açılır ve zincir kuralıyla beslediği emre bağlanır. Biri açılamazsa hiçbiri açılmaz.
async function cokKatmanliAc(
  db: Db, kullanici: Kullanici, revizyonId: number, malzemeId: number, kokRota: RotaRevizyonu,
  baslik: Omit<Parameters<typeof uretimEmriAc>[2], 'isEmirleri'>, stoktan: readonly string[], emirTuru: EmirTuru | null,
  seviye: number | null = null, ayri: readonly string[] = [],
) {
  const { patlatmaId, girdiler, kesilenler, sabitle } = await cokKatmanliGirdiler(db, kullanici, revizyonId, malzemeId, kokRota, stoktan, emirTuru, seviye, ayri);
  const acilan = await uretimEmriAc(db, kullanici, { ...baslik, patlatmaId, isEmirleri: girdiler });
  await sabitle(acilan.isEmriIdleri);
  if (seviye === null) return acilan;
  const altEmirler = await altEmirleriAc(db, kullanici, acilan.uretimEmriId, baslik, kesilenler.filter((x) => ayri.includes(x.dugum)), ayri);
  return { ...acilan, uyarilar: [...acilan.uyarilar, ...altEmirler.flatMap((x) => x.uyarilar)], altEmirler: altEmirler.map(({ uyarilar: _, ...x }) => x) };
}

// Patlatmayı yazar ve emrin iş emri girdilerini kurar.
export async function cokKatmanliGirdiler(
  db: Db, kullanici: Kullanici, revizyonId: number, malzemeId: number, kokRota: RotaRevizyonu, stoktan: readonly string[], emirTuru: EmirTuru | null,
  seviye: number | null = null, ayri: readonly string[] = [],
) {
  const p = await patlat(db, kullanici.id, revizyonId, malzemeId, emirTuru);
  const ihlal = ayriEmirDogrula({ cokKatmanli: true, seviye, ayriEmirDugumleri: ayri, stoktan, satirlar: p.satirlar });
  if (ihlal !== null) throw gecersiz(ihlal.ileti);
  const kesilenler = seviye === null ? [] : kesilenDugumler(p.satirlar, seviye);
  const { girdiler, sabitle } = await katmanliGirdiler(db, kullanici.id, p.satirlar.filter((x) => seviye === null || x.katman <= seviye), p.satirlar, kokRota, stoktan, kesilenler.filter((x) => x.enUst).map((x) => x.dugum));
  return { patlatmaId: p.id, girdiler, kesilenler, sabitle };
}

// Patlamış satırlardan emrin iş emri girdileri; kayıt yazmaz. sabitle, girdilerle aynı sıradaki iş emirlerine düğümün şartname ve talimatını bağlar.
export async function katmanliGirdiler(
  db: Db, kisiId: number, girecek: readonly PatlamisSatir[], satirlar: readonly PatlamisSatir[], kokRota: RotaRevizyonu, stoktan: readonly string[], kesilen: readonly string[],
) {
  const dugumler = [...new Map(girecek.map((x) => [x.dugum, x])).values()];
  const girdiler = new Map<string, Awaited<ReturnType<typeof isEmriGirdileri>>>();
  for (const d of dugumler) {
    const rota = d.dugum === '0' ? kokRota : await revizyonGetir(db, d.revizyonId);
    if (rota === null) throw gecersiz('Alt parçanın rotası bulunamadı.');
    girdiler.set(d.dugum, await isEmriGirdileri(db, d.malzemeId, rota));
  }
  const c = cokKatmanaCevir(satirlar, girdiler, stoktan, kesilen);
  if ('ileti' in c) throw gecersiz(c.ileti);
  const revizyonu = new Map(dugumler.map((d) => [d.dugum, d.revizyonId]));
  const sabitle = async (isEmriIdleri: readonly (number | undefined)[]): Promise<void> => {
    for (const d of new Set(c.girdiler.map((x) => x.dugum.ad))) {
      await isEmirlerineSabitle(db, kisiId, revizyonu.get(d)!, c.girdiler.flatMap((x, i) => {
        const id = isEmriIdleri[i];
        return x.dugum.ad === d && id !== undefined ? [{ id, opNo: x.dugum.kaynakOpNo }] : [];
      }));
    }
  };
  return { girdiler: c.girdiler, sabitle };
}

// Alt emir alanları (T2): proje, öncelik, taslak, tür ve rezerve ana emirle aynı; teslim ana emrin başlangıcı (yoksa teslimi); siparişe
// bağlanmaz. Seçilenler ağaç sırasıyla açılır: beslenen ata emri her zaman önce açılmış olur.
async function altEmirleriAc(
  db: Db, kullanici: Kullanici, anaEmirId: number, baslik: Omit<Parameters<typeof uretimEmriAc>[2], 'isEmirleri'>,
  secilen: readonly ReturnType<typeof kesilenDugumler>[number][], ayri: readonly string[],
) {
  const ana = await uretimEmriOzeti(db, anaEmirId);
  if (ana === null) throw gecersiz('Ana emir okunamadı.');
  const emri = new Map<string, number>();
  const sonuc: { uretimEmriId: number; emirNo: string; malzemeNo: number; dugum: string; adet: number; uyarilar: string[] }[] = [];
  for (const k of secilen) {
    const adet = altEmirAdedi(k.birimCarpani, baslik.adet);
    if (adet === null) throw gecersiz(`${k.dugum} parçasının adedi (${k.birimCarpani} x ${baslik.adet}) tam sayı değil; ayrı emir açılmaz.`);
    const rota = await revizyonGetir(db, k.revizyonId);
    if (rota === null || rota.adimlar.length === 0) throw gecersiz(`${k.dugum} parçasının rotası okunamadı; ayrı emir açılmaz.`);
    const ata = besledigiDugum(k.dugum, ayri);
    const acilan = await uretimEmriAc(db, kullanici, {
      malzemeNo: k.malzemeId, adet, teslim: ana.baslangic ?? ana.teslim, oncelik: ana.oncelik, baslangic: null,
      aciklama: `${ana.emirNo} ${dugumDalAdi(k.dugum) ?? ''} için`, ...(baslik.taslak ? { taslak: true } : {}), ...(baslik.stoktanRezerve ? { stoktanRezerve: true } : {}),
      ...(baslik.emirTuru ? { emirTuru: baslik.emirTuru } : {}), projeId: baslik.projeId ?? null, siparisSatiriId: null, siparisPartiId: null,
      kaynakRotaRevizyonId: k.revizyonId, besledigiEmirId: ata === null ? anaEmirId : emri.get(ata)!, besledigiDugum: k.dugum,
      isEmirleri: await isEmriGirdileri(db, k.malzemeId, rota),
    });
    const sirali = [...rota.adimlar].sort((a, b) => a.sira - b.sira);
    await isEmirlerineSabitle(db, kullanici.id, k.revizyonId, acilan.isEmriIdleri.flatMap((ieId, i) => {
      const a = sirali[i];
      return a ? [{ id: ieId, opNo: a.opNo }] : [];
    }));
    emri.set(k.dugum, acilan.uretimEmriId);
    const ozet = await uretimEmriOzeti(db, acilan.uretimEmriId);
    sonuc.push({ uretimEmriId: acilan.uretimEmriId, emirNo: ozet?.emirNo ?? '', malzemeNo: k.malzemeId, dugum: k.dugum, adet, uyarilar: acilan.uyarilar });
  }
  return sonuc;
}

// Teslimdeki "Emirlere uygula (yürürlükteki rota)": iş emirleri emrin açıldığı rotanın yürürlükteki revizyonundan yenilenir
// (FAI rotasından açılan emir FAI rotasında kalır, 3247 a). Güvenli kip
// üretim emirlerindedir (başlamış ya da bitmiş iş emri korunur); rota yalnız yürürlükteki adımları verir (ADR 0006).
export async function tekKatmanliEmreUygula(db: Db, kullanici: Kullanici, emirId: number) {
  const e = await adimliEmirAyrintisi(db, emirId);
  if (e.urun.id === null || e.kaynakRotaRevizyonId === null) throw gecersiz('Rotadan açılmamış emre rota uygulanmaz.');
  const kaynak = revizyonuAl(await s.revizyonOku(db, e.kaynakRotaRevizyonId));
  const yid = await s.rotadaYururluktekiRevizyonId(db, kaynak.rotaId);
  if (yid === null) throw gecersiz('Emrin rotasının yürürlükte revizyonu yok.');
  if (yid === e.kaynakRotaRevizyonId) throw cakisma('Emir zaten yürürlükteki rotayla açılmış.');
  const r = revizyonuAl(await s.revizyonOku(db, yid));
  const rota = await revizyonGetir(db, yid);
  const ret = emreKopyalanabilirMi({ durum: r.durum, adimSayisi: rota?.adimlar.length ?? 0 });
  if (ret || !rota) throw gecersiz(ret ?? 'Rota bulunamadı.');
  const eskiRota = async (revizyonId: number) => {
    const eski = await revizyonGetir(db, revizyonId);
    return eski === null ? [] : isEmriGirdileri(db, r.malzemeId, eski);
  };
  const { degisenler } = await isEmirleriniYenile(db, kullanici, emirId, { kaynakRotaRevizyonId: yid, isEmirleri: await isEmriGirdileri(db, r.malzemeId, rota), eskiRota });
  // Yenilenen (başlamamış) iş emirleri yeni revizyonun şartnamelerini alır; değiştirilmeyen parti (kaynak revizyonu eski kalır) dokunulmaz.
  const sonra = await adimliEmirAyrintisi(db, emirId);
  if (sonra.kaynakRotaRevizyonId === yid) {
    const bekleyen = sonra.isEmirleri.filter((i) => i.tur === 'rota' && i.durum === 'bekliyor');
    await s.isEmriSabitleriniSil(db, bekleyen.map((i) => i.id));
    await s.isEmriEkipmaniniSil(db, bekleyen.map((i) => i.id));
    await s.isEmriYeriniSil(db, bekleyen.map((i) => i.id));
    await isEmirlerineSabitle(db, kullanici.id, yid, bekleyen);
  }
  return { degisenler, kaynakRevizyon: { id: r.id, harf: r.harf } };
}

export async function revizyonKunyeleri(db: Db, idler: readonly number[]) {
  return { revizyonlar: await s.revizyonKunyeleri(db, idler) };
}

// 3755: emrin parça revizyonu uyarısı için revizyonun harfi ve yürürlüğe alındığı an (alınmadıysa null); yetki denetlemez.
export async function revizyonYururlukleri(db: Db, idler: readonly number[]): Promise<Map<number, { harf: string; yururlugeAlma: string | null }>> {
  if (idler.length === 0) return new Map();
  return new Map((await s.revizyonlariOku(db, idler)).map((r) => [r.id, { harf: r.harf, yururlugeAlma: r.yururlugeAlma }]));
}

// 4484: Üretim Emirleri'nin "Rota" bilgisi (liste sütunu ve Emir bilgileri); anahtar emrin kaynak revizyonu. Yetki denetlemez.
export async function emirRotaKunyeleri(db: Db, idler: readonly number[]): Promise<Map<number, Omit<s.EmirRotaKunyesi, 'id'>>> {
  if (idler.length === 0) return new Map();
  return new Map((await s.emirRotaKunyeleri(db, idler)).map(({ id, ...k }) => [id, k]));
}

// Malzeme seçici ve Malzemeler bölümü: arama malzemeler modülündedir; rota yalnız ürün özetine çevirir.
// Bilinmeyen tür süzgeçten düşer; istenen türlerin hiçbiri bilinmiyorsa sonuç boştur (süzgeçsiz arama yapılmaz).
export async function malzemeAra(db: Db, g: { metin: string | null; tur: string[]; hepsi: boolean; sayfa: number }) {
  const turler = g.tur.filter((t): t is KatalogTuru => (KATALOG_TURLERI as readonly string[]).includes(t));
  if (g.tur.length > 0 && turler.length === 0) return { satirlar: [], toplam: 0, sayfaBoyu: ARAMA_SAYFA_BOYU };
  const r = await kartAra(db, { metin: g.metin, turler, yalnizAktif: !g.hepsi, sayfa: g.sayfa, sayfaBoyu: ARAMA_SAYFA_BOYU });
  // Malzemelerin araması sayımı hep verir; vermezse ekran en az görünen satır sayısını gösterir.
  return { satirlar: r.satirlar.map(urunOzetine), toplam: r.toplam ?? r.satirlar.length, sayfaBoyu: r.sayfaBoyu };
}

// gecerliTalimat'ın toplu hâli: anahtar `${malzemeId}:${opNo}`; talimatı olmayan anahtar haritada yoktur. Paket listesi adım başına
// ayrı sorgu atmasın diye. Operasyon kimliği verilen anahtar kimlikle okunur (OP numarası rotada yeniden dizilse de doğru operasyon,
// 3250-2); verilmeyen (eski, kimliği eşleşmemiş emir) numara defterinden çözülür.
export async function gecerliTalimatlarToplu(
  db: Db, anahtarlar: readonly { malzemeId: number; opNo: number; operasyonId?: number | null }[],
): Promise<Map<string, { surum: number; metin: string }>> {
  if (anahtarlar.length === 0) return new Map();
  const kimlikli = anahtarlar.flatMap((a) => (a.operasyonId == null ? [] : [{ malzemeId: a.malzemeId, opNo: a.opNo, operasyonId: s.operasyonKimligi(a.operasyonId) }]));
  const defterden = await s.operasyonlariBul(db, anahtarlar.filter((a) => a.operasyonId == null));
  const oplar = [...kimlikli, ...defterden];
  const talimat = new Map((await s.gecerliTalimatlarToplu(db, oplar.map((o) => o.operasyonId))).map((t) => [t.operasyonId, t]));
  return new Map(oplar.flatMap((o) => {
    const t = talimat.get(o.operasyonId);
    return t ? [[`${String(o.malzemeId)}:${String(o.opNo)}`, { surum: t.surum, metin: t.metin }] as const] : [];
  }));
}

// Revizyondaki her adımın operasyon kimliği (OP numarası -> kimlik). Başka modül yürürlükteki rotayı gösterirken ürün düzeyi veriyi
// (talimat) bu kimlikle ister; numara yeniden dizilince ürünün numara defteri başka operasyonu gösterebilir (3250-2).
export async function revizyonOperasyonKimlikleri(db: Db, revizyonId: number): Promise<Map<number, number>> {
  return (await revizyonlarinOperasyonKimlikleri(db, [revizyonId])).get(revizyonId)!;
}
// Toplu biçimi: verilen her revizyon haritada vardır, adımı yoksa boş haritayla.
export async function revizyonlarinOperasyonKimlikleri(db: Db, revizyonIdleri: readonly number[]): Promise<Map<number, Map<number, number>>> {
  const sonuc = new Map(revizyonIdleri.map((id) => [id, new Map<number, number>()]));
  if (sonuc.size === 0) return sonuc;
  for (const a of await s.revizyonOperasyonlari(db, [...sonuc.keys()])) sonuc.get(a.revizyonId)!.set(a.opNo, a.operasyonId);
  return sonuc;
}

// Adım ekipmanında seçilebilen ölçü aleti türleri (2893-4 a).
// 3199: kartı isteyen adım sayısı (Kaynaklar > İkincil kaynaklar); yürürlükteki ve açık (taslak, onay bekleyen) revizyonlar sayılır.
export function aparatKullanimi(db: Db): Promise<{ malzemeId: number; adim: number }[]> {
  return s.aparatKullanimi(db);
}

export async function olcuAletiTurleri(db: Db): Promise<{ turler: { id: number; ad: string }[] }> {
  return { turler: (await aletTurleri(db)).map((t) => ({ id: t.id, ad: t.ad })) };
}

// 3385: iş emrinin türetilmiş operasyon kodu ve adı (3381), emrin rota revizyonundaki adımından: adım operasyon kimliğiyle, kimliği olmayan
// eski iş emrinde numarayla bulunur. Revizyonu ya da adımı bulunmayan, tipi bilinmeyen satır null'dur. Sonuç girdiyle hizalıdır.
export async function isEmriOperasyonKodlari(
  db: Db, adimlar: readonly { revizyonId: number; operasyonId: number | null; opNo: number }[],
): Promise<(OperasyonKodu | null)[]> {
  const idler = [...new Set(adimlar.map((a) => a.revizyonId))];
  if (idler.length === 0) return [];
  const satirlar = await s.revizyonlarinAdimTipleri(db, idler);
  const tipler = new Map((await operasyonTipleri(db)).map((t) => [t.id, { kisaltma: t.kisaltma, ad: t.ad }]));
  const kodlar = new Map<number, { opNo: number; operasyonId: number; kod: OperasyonKodu | null }[]>();
  for (const id of idler) {
    const r = satirlar.filter((x) => x.revizyonId === id);
    const k = operasyonKodlari(r, tipler);
    kodlar.set(id, r.map((x, i) => ({ opNo: x.opNo, operasyonId: x.operasyonId, kod: k[i] ?? null })));
  }
  return adimlar.map((a) => {
    const r = kodlar.get(a.revizyonId) ?? [];
    return (a.operasyonId === null ? r.find((x) => x.opNo === a.opNo) : r.find((x) => x.operasyonId === a.operasyonId))?.kod ?? null;
  });
}
