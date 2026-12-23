import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { IkinciMenuSayaclari } from '#paylasilan/sayfa-tanimi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { malzemeIstekleriSorgusu, toplamalarSorgusu, type AcikSiparisSatiri, type IslerCevabi, type IsSatiri, type IsTuru } from '#paylasilan/sozlesme/stok.ts';
import {
  IS_KAYNAK_TURLERI, YERI_BILINMIYOR, defterIsi, emirsizDonusIsi, fasonaIsi, fasondanDonecekIsi, fasonSatirlariniBirlestir, fasonSevkIsi, type FasonEsi, isKaynagiOkunurMu, isleriBirlestir, istekDepoIsiMi, istekIsi, panoIsleri, rafaSatirlariniSadelestir, sayimFarkiIsi, sayimIsi, sevkIsi, siparisIsi,
  teslimIsi, toplamaIsi, urunSevkiIsi, type IsKaynagi,
} from '../kurallar.ts';
import { emirMalzemeleri, emirNolari, emirlerinProjeleri } from '../../uretim-emirleri/disari.ts';
import { malzemeAdlari, malzemeOzellikleri, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { projeKodAdlari } from '../../projeler/disari.ts';
import { alimdanKalan, FASONDA_KAYITLI_GONDERIM, gonderimleKapsanan, urunSevkBekleyenleri } from '../../sevkiyat/disari.ts';
import { kabulSiparisBaglari } from '../sorgular.ts';
import { acikSiparisSatirlari, siparisSatiriProjeleri } from './giris.ts';
import { sevkiyatinDepoSatirlari } from './dis-akis.ts';
import { emirsizDonusSatirlari } from './emirsiz-fason.ts';
import { fasonGidisleri } from './fason-gidis.ts';
import { sayimFarklari } from './hareket.ts';
import { isKutusu, sayimBekleyenler } from './pano.ts';
import { parcaIsleri } from './parca-hazirla.ts';
import { fasonaGidecekYerMetinleri, urunYerMetinleri, yazilmisGidisYerleri } from './parca-yeri.ts';
import { rafaIsleri } from './rafa.ts';
import { defterFarklari } from './refakat.ts';
import { malzemeIstekleriListesi, yoldakiTeslimIsleri } from './teslim.ts';
import { toplamaListesi } from './toplama.ts';

// Kaynak listeden bir sayfada okunan en çok satır; çip sayısı bu kadarı aşarsa kaynağın kendi toplamına dayanmaz, sayılan kadardır.
const OKUMA_SINIRI = 200;
// 4615: satırın projesini bulduran bağ (proje, emir ya da mal kabul satırı); istemciye gitmez, `isler` projeyi yazıp siler.
// 4638: emir ve adımın OP'si de buradan; fason eşleşmesi (iş emri, gidiş mi) satırlar birleşince silinir.
// 4643, 4690: malzemeId satırın kodunu, kalitesini ve ölçüsünü malzeme kartından bulmak içindir, istemciye gitmez.
interface ProjeKaynagi { projeId?: number | null; emirId?: number | null; kabulSatirId?: number | null; opNo?: number | null; malzemeId?: number | null; parcaMiktari?: bigint }
type KaynakIsi = IsSatiri & ProjeKaynagi & FasonEsi;
type Okuyucu = (db: Db, k: Kullanici) => Promise<KaynakIsi[]>;
async function fasondaBeklenmeyenler(db: Db, l: readonly AcikSiparisSatiri[]): Promise<{ a: AcikSiparisSatiri; uyari: string | null }[]> {
  const kapsanan = await gonderimleKapsanan(db);
  return l.flatMap((a) => {
    const kalan = alimdanKalan(a.kalanMiktar, kapsanan.get(a.id));
    return kalan === null ? [] : [{ a: { ...a, kalanMiktar: kalan.adet }, uyari: kalan.uyari ? FASONDA_KAYITLI_GONDERIM : null }];
  });
}
// Kaynak sırası tablonun okuma sırasıdır; her kaynak var olan servisin okumasıdır (yetki ve kapsam süzgeci onun içinde).
export const IS_OKUYUCULARI: Record<IsKaynagi, Okuyucu> = {
  // 4731: fasonda kayıtlı gönderimin beklediği miktar siparişin satırında ikinci kez beklenmez; birimi çevrilemeyen satır uyarıyla kalır.
  siparis: async (db) => (await fasondaBeklenmeyenler(db, (await acikSiparisSatirlari(db)).satirlar)).map(({ a, uyari }) => ({
    ...siparisIsi({ ...a, isEmriId: a.isEmriId ?? null, emirNo: a.emirNo ?? null, uretimEmriId: a.uretimEmriId ?? null }, tesisGunu(Date.now()), uyari), projeId: a.projeId ?? null,
    // 4661 D3: hizmet satırında işlenen malzeme yazılır; kalite ve ölçü de onun kartından (hizmet kartının kalitesi yoktur).
    emirId: a.uretimEmriId ?? null, isEmriId: a.isEmriId ?? null, malzemeId: a.uygulananMalzeme?.no ?? a.malzemeId,
    islenen: a.uygulananMalzeme ? [a.uygulananMalzeme.kod, a.uygulananMalzeme.ad].filter(Boolean).join(' · ') : null,
  })),
  sevk: async (db) => {
    const satirlar = await sevkiyatinDepoSatirlari(db);
    const fasonGidisi = (d: (typeof satirlar)[number]): boolean => d.is === 'cikis' && d.kaynak === 'fason';
    const adimlar = new Map(satirlar.some(fasonGidisi) ? (await fasonGidisleri(db)).map((g) => [g.isEmriId, g] as const) : []);
    // 4746: depocu çıkacak parçanın durduğu yeri görür; emirsiz çıkışta yer çıkışta seçilir.
    const fasonYeri = await fasonaGidecekYerMetinleri(db, satirlar.flatMap((d) => (fasonGidisi(d) && d.adetSabit !== true && d.uretimEmriId !== null && d.isEmriId !== null ? [{ uretimEmriId: d.uretimEmriId, isEmriId: d.isEmriId, gidecek: adimlar.get(d.isEmriId)?.gidecek ?? Number(d.adet ?? 0) }] : [])));
    const gidisYeri = await yazilmisGidisYerleri(db, satirlar.filter((d) => d.adetSabit === true).map((d) => d.kalemId));
    const urunCikisi = (d: (typeof satirlar)[number]): boolean => d.is === 'cikis' && d.kaynak === 'urun';
    const urunYeri = await urunYerMetinleri(db, satirlar.filter(urunCikisi).map((d) => ({ uretimEmriId: d.uretimEmriId, malzemeNo: d.malzemeId })));
    return satirlar.map((d) => {
      const g = fasonGidisi(d) && d.isEmriId !== null ? adimlar.get(d.isEmriId) : undefined;
      const s = sevkIsi(d, d.emirsizGidis !== undefined ? d.emirsizGidis.konumKod ?? undefined : d.adetSabit === true ? gidisYeri.get(d.kalemId) : fasonGidisi(d) && d.isEmriId !== null ? fasonYeri.get(d.isEmriId) : urunCikisi(d) && d.uretimEmriId !== null ? urunYeri.get(d.uretimEmriId) : undefined);
      return { ...(g === undefined ? s : fasonSevkIsi(s, g)), emirId: d.uretimEmriId, opNo: d.opNo, malzemeId: d.malzemeId, isEmriId: d.isEmriId, fasonGidisi: fasonGidisi(d) };
    });
  },
  // 4731: üretim emri olmayan gönderimin dönüşü. Gidişi çıkmamış olanın yapılacak işi yoktur; kaynak sınırında firmadakinin yerini almaz.
  'emirsiz-donus': async (db) => {
    const l = await emirsizDonusSatirlari(db);
    return [...l.filter((d) => d.gonderildi !== null), ...l.filter((d) => d.gonderildi === null)].map((d) => ({ ...emirsizDonusIsi(d), malzemeId: d.malzemeNo }));
  },
  // 4746: biten ürün, son çıkış listesine düşene kadar (bırakılacak, sonra sevkiyatı bekleyen).
  'urun-sevki': async (db) => {
    const l = await urunSevkBekleyenleri(db);
    if (l.length === 0) return [];
    const nolar = await emirNolari(db, l.map((u) => u.uretimEmriId));
    const adlar = await malzemeAdlari(db, [...new Set(l.flatMap((u) => (u.malzemeNo === null ? [] : [u.malzemeNo])))]);
    const firmalar = await firmaAdlari(db, l.flatMap((u) => (u.firmaId === null ? [] : [u.firmaId])));
    const yer = await urunYerMetinleri(db, l);
    return l.map((u) => ({
      ...urunSevkiIsi({
        ...u, emirNo: nolar.get(u.uretimEmriId) ?? `Kalem ${String(u.kalemId)}`, malzemeAd: u.malzemeNo === null ? null : adlar.get(u.malzemeNo) ?? null,
        firmaAd: u.firmaId === null ? null : firmalar.get(u.firmaId) ?? null,
      }, yer.get(u.uretimEmriId) ?? YERI_BILINMIYOR),
      emirId: u.uretimEmriId, malzemeId: u.malzemeNo,
    }));
  },
  // 4699: önceki adım ürettikçe fasona gidecek parça; bırakılınca ve depoya düşünce yerini sevk satırına bırakır.
  fasona: async (db) => {
    const l = await fasonGidisleri(db);
    const yer = await fasonaGidecekYerMetinleri(db, l.filter((g) => g.gidecek > 0 && g.asama !== null && g.asama !== 'depoda'));
    return l.flatMap((g) => {
      const s = fasonaIsi(g, yer.get(g.isEmriId) ?? null);
      return [s, fasondanDonecekIsi(g)].flatMap((x) => (x === null ? [] : [{ ...x, emirId: g.uretimEmriId, opNo: g.opNo, malzemeId: g.malzemeNo }]));
    });
  },
  // 4746: depoda sıradaki istasyon adımını bekleyen parça (fasondan dönen dahil).
  parca: (db) => parcaIsleri(db),
  rafa: (db) => rafaIsleri(db),
  istek: async (db, k) => {
    const l: KaynakIsi[] = [];
    for (const durum of ['acik', 'stok_yok'] as const) {
      const c = await malzemeIstekleriListesi(db, k, malzemeIstekleriSorgusu.parse({ durum, sayfaBoyu: OKUMA_SINIRI }));
      l.push(...c.satirlar.filter(istekDepoIsiMi).map((i) => ({ ...istekIsi(i), emirId: i.uretimEmriId, malzemeId: i.malzemeId })));
    }
    return l;
  },
  toplama: async (db, k) => (await toplamaListesi(db, k, toplamalarSorgusu.parse({ durum: 'topluyor', sayfaBoyu: OKUMA_SINIRI }))).satirlar.map(toplamaIsi),
  // Gelenler yalnız yoldaki teslimdir (sorgu durum = 'yolda'); alınan teslim kaynakta düşer. 4656: kişinin kendi gönderdiği de.
  teslim: async (db, k) => (await yoldakiTeslimIsleri(db, k)).map((t) => ({ ...teslimIsi(t), emirId: t.uretimEmriId, malzemeId: t.malzemeId })),
  sayim: async (db) => { const s = await sayimBekleyenler(db); return s.gozler.map((g) => sayimIsi(g, s.gun)); },
  'sayim-farki': async (db) => (await sayimFarklari(db)).farklar.filter((f) => f.durum === 'bekliyor').map(sayimFarkiIsi),
  defter: async (db) => { const d = await defterFarklari(db); return d.karsilastirma === null ? [] : d.farklar.map((f) => defterIsi(f, d.karsilastirma!.zaman)); },
  pano: async (db, k) => panoIsleri(await isKutusu(db, k.islemler, k.id)),
};

// Okunamayan kaynak bütün ucu düşürmez: türü "okunamadı" listesine girer, öteki kaynakların satırları gelir; sıfır uydurulmaz.
// Okuma transaction'ında ara nokta yoktur: veritabanı hatası transaction'ı iptal eder, sonraki kaynaklar da okunamadı diye gelir.
// 4615: satırların projesi tek seferde: mal kabul satırı sipariş satırına, sipariş satırı emrine ya da talebine, emir projesine çıkar.
// Proje okunamazsa satır projesiz gelir (iş listesi düşmez); proje uydurulmaz.
async function projeleriYaz(db: Db, l: readonly KaynakIsi[], gunluk?: Gunluk): Promise<IsSatiri[]> {
  const sade = l.map((x): IsSatiri => {
    const s = { ...x }; delete s.projeId; delete s.emirId; delete s.kabulSatirId; delete s.opNo; delete s.isEmriId; delete s.fasonGidisi; delete s.fasonda; delete s.fasonBekliyor; delete s.fasonDonecek; delete s.malzemeId; delete s.parcaMiktari; return s;
  });
  const emirler = await emirBaglari(db, l, gunluk);
  const ozellikler = await malzemeOzellikleriOku(db, l, gunluk);
  try {
    const baglar = await kabulSiparisBaglari(db, [], l.flatMap((s) => (s.kabulSatirId == null ? [] : [s.kabulSatirId])));
    const kabulSiparisi = new Map(baglar.map((b) => [b.kabulSatirId, b.siparisSatirId]));
    const siparisProjesi = await siparisSatiriProjeleri(db, [...kabulSiparisi.values()]);
    const emirProjesi = await emirlerinProjeleri(db, [...new Set(l.flatMap((s) => (s.emirId == null ? [] : [s.emirId])))]);
    const projeIdleri = l.map((s): number | null => {
      if (s.projeId != null) return s.projeId;
      if (s.emirId != null) return emirProjesi.get(s.emirId) ?? null;
      const siparisSatiri = s.kabulSatirId == null ? undefined : kabulSiparisi.get(s.kabulSatirId);
      return siparisSatiri === undefined ? null : siparisProjesi.get(siparisSatiri) ?? null;
    });
    const projeler = await projeKodAdlari(db, [...new Set(projeIdleri.flatMap((p) => (p === null ? [] : [p])))]);
    return sade.map((s, i) => {
      const id = projeIdleri[i] ?? null;
      const p = id === null ? undefined : projeler.get(id);
      return { ...s, proje: p === undefined || id === null ? null : { id, ...p }, emir: emirler[i] ?? null, ...ozellikler[i]! };
    });
  } catch (hata) {
    gunluk?.uyar('stok işleri: projeler okunamadı', hata);
    return sade.map((s, i) => ({ ...s, proje: null, emir: emirler[i] ?? null, ...ozellikler[i]! }));
  }
}
// 4643, 4690: satırın malzeme kodu, kalitesi ve ölçüsü tek seferde. Okunamazsa boş gelir (iş listesi düşmez); kartta yazmayan değer uydurulmaz.
async function malzemeOzellikleriOku(db: Db, l: readonly KaynakIsi[], gunluk?: Gunluk): Promise<{ malzemeKod: string | null; kalite: string | null; olcu: string | null }[]> {
  const idler = [...new Set(l.flatMap((s) => (s.malzemeId == null ? [] : [s.malzemeId])))];
  const bos = l.map(() => ({ malzemeKod: null, kalite: null, olcu: null }));
  if (idler.length === 0) return bos;
  try {
    const o = await malzemeOzellikleri(db, idler);
    const ozet = await malzemeOzetleri(db, idler);
    return l.map((s) => {
      const x = s.malzemeId == null ? undefined : o.get(s.malzemeId);
      return { malzemeKod: s.malzemeId == null ? null : ozet.get(s.malzemeId)?.kod ?? null, kalite: x?.kalite ?? null, olcu: x?.olcu ?? null };
    });
  } catch (hata) {
    gunluk?.uyar('stok işleri: malzeme bilgisi okunamadı', hata);
    return bos;
  }
}
// 4638: satırın üretim emri (no, ürün adı, adımın OP'si) tek seferde. Okunamazsa satırlar emirsiz gelir (iş listesi düşmez); numarası
// bulunmayan emir yazılmaz, uydurulmaz.
async function emirBaglari(db: Db, l: readonly KaynakIsi[], gunluk?: Gunluk): Promise<(NonNullable<IsSatiri['emir']> | null)[]> {
  const idler = [...new Set(l.flatMap((s) => (s.emirId == null ? [] : [s.emirId])))];
  if (idler.length === 0) return l.map(() => null);
  try {
    const nolar = await emirNolari(db, idler);
    const malzemeler = await emirMalzemeleri(db, idler);
    const adlar = await malzemeAdlari(db, [...new Set([...malzemeler.values()].flatMap((m) => (m.malzemeNo === null ? [] : [m.malzemeNo])))]);
    return l.map((s) => {
      const no = s.emirId == null ? undefined : nolar.get(s.emirId);
      if (s.emirId == null || no === undefined) return null;
      const m = malzemeler.get(s.emirId)?.malzemeNo ?? null;
      return { id: s.emirId, no, urun: m === null ? null : adlar.get(m) ?? null, opNo: s.opNo ?? null };
    });
  } catch (hata) {
    gunluk?.uyar('stok işleri: emirler okunamadı', hata);
    return l.map(() => null);
  }
}

export async function isler(db: Db, k: Kullanici, okuyucular: Record<IsKaynagi, Okuyucu> = IS_OKUYUCULARI, gunluk?: Gunluk): Promise<IslerCevabi> {
  const parcalar: { satirlar: IsSatiri[] }[] = [];
  const kaynaklar: KaynakIsi[][] = [];
  const okunamayanlar: IsTuru[] = [];
  for (const kaynak of Object.keys(okuyucular) as IsKaynagi[]) {
    if (!isKaynagiOkunurMu(kaynak, k.islemler)) continue;
    try {
      kaynaklar.push(await okuyucular[kaynak](db, k));
    } catch (hata) {
      gunluk?.uyar(`stok işleri: ${kaynak} okunamadı`, hata);
      okunamayanlar.push(...IS_KAYNAK_TURLERI[kaynak]);
    }
  }
  // 4638: fason gidiş ve dönüşü kaynaklar arası birleşir; birleşen satır gidişin kaynağında kalır, dönüş kendi kaynağından düşer.
  const kaynagi = new Map(kaynaklar.flatMap((l, i) => l.flatMap((s) => [[s.anahtar, i] as const, ...(s.fasonGidisi === true && s.isEmriId != null ? [[`fason:${String(s.isEmriId)}`, i] as const] : [])])));
  const parcali = kaynaklar.map((): KaynakIsi[] => []);
  for (const s of fasonSatirlariniBirlestir(rafaSatirlariniSadelestir(kaynaklar.flat()))) parcali[kaynagi.get(s.anahtar)!]!.push(s);
  // 4655 D5: emir satırı Depo işlerinde yoktur (Üretim emri işleri sayfasında); emre bağlı işler kendi satırında, düz listede.
  const projeli = await projeleriYaz(db, parcali.flat(), gunluk);
  let i = 0;
  for (const l of parcali) { parcalar.push({ satirlar: projeli.slice(i, i + l.length) }); i += l.length; }
  return isleriBirlestir(parcalar, okunamayanlar, k.islemler);
}

// Sayaç ucu: madde anahtarı -> sayı. Yetkisi olmayan maddenin sayısı null (kabuk göstermez); sayılamayan madde null.
// 4670: İşler rozeti Bekleyen işler sekmesiyle aynı sayıdır: aynı liste ve aynı yetki süzgeci. Bir kaynak okunamazsa sayı uydurulmaz (null).
// Malzemeler, Depo ve konumlar, Üretim lotları ve Üretim emri işleri sayaç taşımaz.
export async function menuSayaclari(db: Db, k: Kullanici, gunluk?: Gunluk, okuyucular: Record<IsKaynagi, Okuyucu> = IS_OKUYUCULARI): Promise<IkinciMenuSayaclari> {
  const c = k.islemler.includes('sayfa.stok') ? await isler(db, k, okuyucular, gunluk) : null;
  const sayi = c === null || c.okunamayanlar.length > 0 ? null : c.satirlar.length;
  return { 'is-kutusu': sayi, 'uretim-emri-isleri': null, malzemeler: null, depo: null, 'uretim-lotlari': null };
}
