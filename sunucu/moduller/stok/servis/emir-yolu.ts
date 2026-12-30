import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { EmirYoluSatiri, IsSatiri, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { emirTedarikDurumlari } from '../../satin-alma/disari.ts';
import { fasonGidisDurumlari, emirlerinSevkDurumu, emirlerinSevkleri, sevkiTamamlanmamisUrunEmirleri } from '../../sevkiyat/disari.ts';
import { siparisSatiriOzetleri } from '../../siparisler/disari.ts';
import { acikEmirKimlikleri, emirlerinMalzemeIhtiyaci, emirYoluEmirleri, fasonGonderimleri, type EmirYoluEmri } from '../../uretim-emirleri/disari.ts';
import { bindenMetin, emirIsi, emirSevkDurumu, emirYoluAdimDurumu, emirYoluAsamasi, fasonAdimMetni, fasonSatirlariniBirlestir, isEylemleriniSuz, isKaynagiOkunurMu, konumlariTopla } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { fasonAdimSiparisleri } from './fason-gidis.ts';
import { type AdetliSatir, isAdetleri } from './is-adetleri.ts';
import { ilkAdimlar, type IlkAdim } from './emir-isleri.ts';
import { IS_OKUYUCULARI } from './isler.ts';
import { emirAdetYerleri } from './parca-yeri.ts';
import { lotSonAdimlari } from './uretim-lotu.ts';

type Okunamayan = UretimEmriIsleriCevabi['okunamayanlar'][number];
type Konum = { yer: string; adet: number };

// 4655: Stok Merkezi > Üretim emri işleri. Satır açık emirdir (üst kayıt değil, kolları kendi satırı) ya da ürünü sevkiyatta
// tamamlanmamış biten emir; altında iptal olmayan adımları.
// Emir ve adım okuması zorunludur, düşerse uç düşer. Malzeme, konum, sipariş (firma) ve sevk kaynakları ayrı okunur: biri düşerse
// "okunamadı" listesine girer, sütunu boş gelir, sıfır uydurulmaz. Okuma işleminde ara nokta açılamaz (kayitNoktasi okumada yasak):
// zorunlu okumalar önce, isteğe bağlılar sonra koşar; veritabanı hatası işlemi iptal ederse sonraki kaynaklar da okunamadı diye gelir.
// Cevapta fiyat ve tutar yoktur (sipariş satırının yalnız firması okunur). emirId verilirse yalnız o emrin satırı (yoksa boş).
export async function uretimEmriIsleri(db: Db, k: Kullanici, gunluk?: Gunluk, tedarikOku: typeof emirTedarikDurumlari = emirTedarikDurumlari, okuyucular: Pick<typeof IS_OKUYUCULARI, DepoKaynagi> = IS_OKUYUCULARI, emirId?: number): Promise<UretimEmriIsleriCevabi> {
  const okunamayanlar: Okunamayan[] = [];
  const oku = async <T>(tur: Okunamayan, is: () => Promise<T>, bos: T): Promise<T> => {
    try { return await is(); } catch (hata) {
      gunluk?.uyar(`üretim emri işleri: ${tur} okunamadı`, hata);
      if (!okunamayanlar.includes(tur)) okunamayanlar.push(tur);
      return bos;
    }
  };
  const kimlikler = await acikEmirKimlikleri(db, emirId);
  // Biten emir ürünü sevkiyatta tamamlanana kadar satırda kalır (açıklardan sonra); iptal emir gelmez.
  const sevkBekleyen = (await oku('sevk', () => sevkiTamamlanmamisUrunEmirleri(db), [])).filter((id) => emirId === undefined || id === emirId);
  const sira = new Map([...kimlikler.map((e) => e.id), ...sevkBekleyen].map((id, i) => [id, i] as const));
  const emirler = (await emirYoluEmirleri(db, [...sira.keys()])).filter((e) => e.durum !== 'iptal').sort((a, b) => sira.get(a.id)! - sira.get(b.id)!);
  const adimlar = emirler.flatMap((e) => e.adimlar.map((a) => ({ e, a })));
  const istasyonlar = await istasyonAdlari(db, adimlar.flatMap(({ a }) => (a.istasyonId === null ? [] : [a.istasyonId])));
  const fasonFirmalari = await firmaAdlari(db, adimlar.flatMap(({ a }) => (a.fasonFirmaId === null ? [] : [a.fasonFirmaId])));
  const gonderimler = await fasonGonderimleri(db, adimlar.filter(({ a }) => a.fason && a.durum !== 'tamam').map(({ e, a }) => ({ isEmriId: a.isEmriId, uretimEmriId: e.id, adet: e.adet })));
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, emirler.map((e) => e.id));
  const malzemeAdi = await malzemeOzetleri(db, [...new Set([...ihtiyaclar.values()].flatMap((l) => (l ?? []).map((m) => m.malzemeNo)))]);

  // Satın alma okunamazsa malzeme aşaması yine gelir, yalnız sipariş bilgisi düşer (4638 D4 ile aynı).
  const tedarik: typeof emirTedarikDurumlari = (d, u, i) => oku('siparis', () => tedarikOku(d, u, i), []);
  const ilkler = await oku('malzeme', async () => new Map((await ilkAdimlar(db, kimlikler.filter((k) => emirler.some((e) => e.id === k.id)), tedarik)).map((x) => [x.girdi.emirId, x])), new Map<number, IlkAdim>());
  const konumlar = await oku('konum', () => adetKonumlari(db, emirler), new Map<number, { op: Map<number, Konum[]>; emir: Konum[] }>());
  const firmalar = await oku('siparis', () => siparisFirmalari(db, emirler), new Map<number, string>());
  const fasonAdimlari = adimlar.filter(({ a }) => a.fason).map(({ a }) => a.isEmriId);
  const fasonSiparisleri = await oku('siparis', () => fasonAdimSiparisleri(db, fasonAdimlari), null);
  const fasonGidisi = new Map((fasonAdimlari.length === 0 ? [] : await oku('sevk', () => fasonGidisDurumlari(db), [])).map((d) => [d.isEmriId, d]));
  const sevkDurumu = await oku('sevk', () => emirlerinSevkDurumu(db, emirler.map((e) => e.id)), null);
  const sevkler = sevkDurumu === null ? null : await oku('sevk', () => emirlerinSevkleri(db, emirler.map((e) => e.id)), null);
  const depo = await emreBagliIsler(db, k, okuyucular, (t) => { if (!okunamayanlar.includes(t)) okunamayanlar.push(t); }, gunluk);

  return {
    okunamayanlar,
    satirlar: emirler.map((e): EmirYoluSatiri => {
      const ilk = ilkler.get(e.id);
      const malzeme = ilk === undefined ? null : malzemeOzeti(ilk, k.islemler);
      const operasyonlar = e.adimlar.map((a) => {
        const g = gonderimler.get(a.isEmriId);
        const d = emirYoluAdimDurumu({ ...a, gidecek: g !== undefined && g.siradaki && g.gonderilebilir > g.gonderilen });
        const ihtiyac = (ihtiyaclar.get(e.id) ?? []).find((m) => m.opNo === a.opNo);
        const kart = ihtiyac === undefined ? undefined : malzemeAdi.get(ihtiyac.malzemeNo);
        return {
          isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, fason: a.fason,
          yer: a.fason ? (a.fasonFirmaId === null ? null : fasonFirmalari.get(a.fasonFirmaId) ?? null) : a.istasyonId === null ? null : istasyonlar.get(a.istasyonId) ?? null,
          durum: d.durum, ton: d.ton, durumMetni: a.fason ? fasonAdimMetni(d.durum, fasonGidisi.get(a.isEmriId)) : d.durum,
          siparisler: !a.fason || fasonSiparisleri === null ? null : fasonSiparisleri.get(a.isEmriId) ?? [],
          // Fasonun sayacı yoktur: dönen sağlam ve hurda gönderim olduysa yazılır.
          hazir: a.fason ? (a.gonderilen > 0 ? a.donenSaglam : null) : a.saglam,
          hurda: a.fason ? (a.gonderilen > 0 ? a.donenHurda : null) : a.hurda,
          konumlar: konumlar.get(e.id)?.op.get(a.opNo) ?? [],
          malzeme: kart === undefined ? null : kart.ad ?? kart.kod,
          isler: depo.filter((x) => x.isEmriId === a.isEmriId).map((x) => isSatiri(x, e)),
        };
      });
      const sevk = sevkDurumu === null ? null : emirSevkDurumu(sevkDurumu.get(e.id));
      const urunSevkleri = depo.filter((x) => x.emirId === e.id && x.isEmriId == null && x.tur === 'sevk');
      const sonSevk = sevkler?.get(e.id)?.at(-1);
      const son = operasyonlar.at(-1);
      return {
        emirId: e.id, emirNo: e.emirNo, urun: e.parcaAd || null,
        firma: firmalar.get(e.id) ?? sonSevk?.firmaAdi ?? null,
        adet: e.adet, uretilen: son?.hazir ?? null,
        asama: emirYoluAsamasi({ malzeme, adimlar: operasyonlar, sevk, sevkIsi: urunSevkleri.length > 0 }),
        siradaki: malzeme?.eylem ?? null,
        konumlar: konumlar.get(e.id)?.emir ?? [],
        malzeme: malzeme === null ? null : { ...malzeme.ozet },
        sevk: sevk === null ? null : {
          ...sevk, tarih: sonSevk?.tarih ?? null, adet: sonSevk?.adet == null ? null : Math.round(Number(sonSevk.adet)), nokta: sonSevk?.noktaAdi ?? null,
        },
        operasyonlar,
        isler: urunSevkleri.map((x) => isSatiri(x, e)),
      };
    }),
  };
}

// D2: emre bağlı depo işleri Depo işlerinin kendi okuyucularından (fason dönüşü sipariş, gidiş ve ürün sevki depo sevk listesi); fason
// gidişi ile dönüşü orada olduğu gibi birleşir, eylemler aynı yetki süzgecinden geçer. Okuma yetkisi olmayan kaynak okunmaz (satır yok);
// okunamayan kaynak "depo" olarak bildirilir.
type DepoKaynagi = 'siparis' | 'sevk' | 'urun-sevki' | 'fasona' | 'parca';
type DepoIsi = AdetliSatir & { opNo?: number | null };
async function emreBagliIsler(db: Db, k: Kullanici, okuyucular: Pick<typeof IS_OKUYUCULARI, DepoKaynagi>, okunamadi: (t: Okunamayan) => void, gunluk?: Gunluk): Promise<DepoIsi[]> {
  const l: DepoIsi[] = [];
  const okunanlar = new Set<DepoKaynagi>();
  for (const kaynak of ['siparis', 'sevk', 'urun-sevki', 'fasona', 'parca'] as const) {
    if (!isKaynagiOkunurMu(kaynak, k.islemler)) continue;
    try { l.push(...(await okuyucular[kaynak](db, k)) as DepoIsi[]); okunanlar.add(kaynak); } catch (hata) {
      gunluk?.uyar(`üretim emri işleri: depo ${kaynak} okunamadı`, hata);
      okunamadi('depo');
    }
  }
  const satirlar = fasonSatirlariniBirlestir(l.filter((x) => x.emirId != null));
  const adetler = await isAdetleri(db, satirlar, okunanlar.has('sevk') && okunanlar.has('fasona'), gunluk);
  return satirlar.map((x, i) => ({ ...isEylemleriniSuz({ ...x, ...adetler[i]! }, k.islemler), emirId: x.emirId ?? null, isEmriId: x.isEmriId ?? null }));
}
// Satır istemciye Depo işlerindeki biçimiyle gider; okuyucunun iç alanları (eşleşme ve proje bağları) silinir.
function isSatiri(x: DepoIsi, e: EmirYoluEmri): IsSatiri {
  const s: DepoIsi & { projeId?: unknown; kabulSatirId?: unknown; malzemeId?: unknown; parcaMiktari?: unknown } = { ...x };
  delete s.emirId; delete s.opNo; delete s.isEmriId; delete s.fasonGidisi; delete s.fasonda; delete s.fasonBekliyor; delete s.fasonDonecek; delete s.projeId; delete s.kabulSatirId; delete s.malzemeId; delete s.parcaMiktari; delete s.gelis; delete s.firmasiz; delete s.kabul; delete s.donusSatiri; delete s.urunSevki;
  return { ...s, emir: { id: e.id, no: e.emirNo, urun: e.parcaAd || null, opNo: x.opNo ?? null }, ust: null };
}

// İlk hammadde adımının özeti: durum ve eylem tek kuraldan (emirIsi); hepsi verilince "Verildi".
function malzemeOzeti(ilk: IlkAdim, islemler: readonly string[]): { bekliyor: boolean; durum: string; ton: EmirYoluSatiri['asama']['ton']; eylem: EmirYoluSatiri['siradaki']; ozet: NonNullable<EmirYoluSatiri['malzeme']> } {
  const g = ilk.girdi;
  const ham = emirIsi(g);
  // Düğme yalnız yetkisi olana (Depo işlerindeki süzgeç): Malzeme hazırla stok.transfer ile stok.istek, teslim stok.transfer ister.
  const is = ham === null ? null : isEylemleriniSuz(ham, islemler);
  const durum = is === null ? 'Verildi' : is.durum;
  const ton = is === null ? 'tamam' : is.ton === 'uyari' ? 'uyari' : 'bilgi';
  const e = is?.eylemler.find((x) => x.anahtar === 'malzeme-hazirla' || x.anahtar === 'teslim-et');
  const t = g.tedarik?.[0];
  const istek = g.istek === null ? null : { id: g.istek.id, no: ilk.acikIstekler.find((i) => i.id === g.istek!.id)?.no ?? '', durum: is?.durum ?? durum };
  return {
    bekliyor: is !== null, durum, ton,
    eylem: e === undefined || e.kayitId === null ? null : { anahtar: e.anahtar as 'malzeme-hazirla' | 'teslim-et', kayitId: e.kayitId },
    ozet: {
      opNo: g.opNo, istasyon: g.istasyonAd, durum, ton,
      kalemler: g.malzemeler.map((m) => ({ ad: m.ad, birim: m.birim, ihtiyac: bindenMetin(m.ihtiyac), verilen: bindenMetin(m.verilen - (m.kapanan ?? 0n)), rezerve: bindenMetin(m.rezerve) })),
      rezerveFisNo: g.rezerveFisNo, istek,
      siparis: t === undefined ? null : { no: t.siparisNo ?? t.talepNo, durum: t.asama === 'siparis' ? 'Sipariş verildi' : 'Talep', termin: t.termin },
    },
  };
}

// 4746: üretim lotlu emirde yer lotlardan, lotsuz emirde parçanın stoktaki yerinden okunur; bir emirde iki kaynak toplanmaz.
async function adetKonumlari(db: Db, emirler: readonly EmirYoluEmri[]): Promise<Map<number, { op: Map<number, Konum[]>; emir: Konum[] }>> {
  const lotlu = await lotKonumlari(db, emirler.map((e) => e.id));
  return new Map([...await emirAdetYerleri(db, emirler.filter((e) => !lotlu.has(e.id))), ...lotlu]);
}
// Adetlerin yeri üretim lotlarından (4620): lotun stoktaki konumu ve yoldaki teslimi, lotun son biten adımının altında. Son adımı
// olmayan ya da belirsiz lot yalnız emrin toplamında görünür. Lotsuz emir haritada yoktur.
async function lotKonumlari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, { op: Map<number, Konum[]>; emir: Konum[] }>> {
  const lotlar = await sorgular.emirlerinAcikLotlari(db, emirIdleri);
  const idler = lotlar.map((l) => l.id);
  const stok = await sorgular.uretimLotlariStogu(db, idler);
  const yoldaki = await sorgular.uretimLotlariYoldaki(db, idler);
  const sonAdimlar = await lotSonAdimlari(db, idler);
  const sonuc = new Map<number, { op: Map<number, Konum[]>; emir: Konum[] }>();
  for (const l of lotlar) {
    const yer: Konum[] = stok.filter((b) => b.lotId === l.id).map((b) => ({ yer: b.konumKod, adet: Math.round(Number(b.miktar)) }));
    const y = yoldaki.find((x) => x.lotId === l.id);
    // Yoldaki lotun adedi teslimde değil, gönderen yerdeki bakiyededir (yolda konumu); hedef ayrıca yazılır.
    const lotYeri = y === undefined ? yer : yer.map((k) => ({ ...k, yer: `${k.yer} › ${y.hedefKod ?? 'Yolda'}` }));
    const r = sonuc.get(l.uretimEmriId) ?? { op: new Map<number, Konum[]>(), emir: [] };
    r.emir.push(...lotYeri);
    const op = sonAdimlar.get(l.id)?.sonAdim?.opNo;
    if (op !== undefined) r.op.set(op, [...(r.op.get(op) ?? []), ...lotYeri]);
    sonuc.set(l.uretimEmriId, r);
  }
  for (const r of sonuc.values()) {
    r.emir = konumlariTopla(r.emir);
    for (const [op, l] of r.op) r.op.set(op, konumlariTopla(l));
  }
  return sonuc;
}

// Emrin firması satış sipariş kaleminin müşterisidir; kalemsiz emirde ürün sevkinin firmasına düşülür (çağıran yapar).
async function siparisFirmalari(db: Db, emirler: readonly EmirYoluEmri[]): Promise<Map<number, string>> {
  const satirlar = await siparisSatiriOzetleri(db, emirler.flatMap((e) => (e.siparisSatiriId === null ? [] : [e.siparisSatiriId])));
  const adlar = await firmaAdlari(db, [...satirlar.values()].map((s) => s.firmaId));
  const sonuc = new Map<number, string>();
  for (const e of emirler) {
    const s = e.siparisSatiriId === null ? undefined : satirlar.get(e.siparisSatiriId);
    const ad = s === undefined ? undefined : adlar.get(s.firmaId);
    if (ad !== undefined) sonuc.set(e.id, ad);
  }
  return sonuc;
}
