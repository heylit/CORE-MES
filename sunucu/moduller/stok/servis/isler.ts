import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { IkinciMenuSayaclari } from '#paylasilan/sayfa-tanimi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { IS_TURLERI, malzemeIstekleriSorgusu, toplamalarSorgusu, type AcikSiparisSatiri, type FasonIsi, type IslerCevabi, type IsSatiri, type IsTuru } from '#paylasilan/sozlesme/stok.ts';
import {
  birakilaniYaz, IS_KAYNAK_TURLERI, YERI_BILINMIYOR, defterIsi, emirsizDonusIsi, kapaliEksiIsi, ozetteKalanEksiler, fasonaIsi, fasondanDonecekIsi, fasonSatirlariniBirlestir, siparisiGorunenAlimsiz, fasonSevkIsi, type IsGelisIzi, isKaynagiOkunurMu, isleriBirlestir, istekDepoIsiMi, istekIsi, panoIsleri, rafaSatirlariniSadelestir, sayimDustu, sayimFarkiIsi, sayimIsi, sevkIsi, siparisIsi,
  teslimIsi, toplamaIsi, urunSevkiIsi, type IsKaynagi,
} from '../kurallar.ts';
import { donmemisParcaHali, emirMalzemeleri, emirNolari, emirlerinProjeleri, fasonParcaHalleri } from '../../uretim-emirleri/disari.ts';
import { malzemeAdlari, malzemeOzellikleri, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { projeKodAdlari } from '../../projeler/disari.ts';
import { alimdanKalan, FASONDA_KAYITLI_GONDERIM, gonderimleKapsanan, urunSevkBekleyenleri } from '../../sevkiyat/disari.ts';
import { kabulSiparisBaglari } from '../sorgular.ts';
import { acikSiparisSatirlari, siparisSatiriProjeleri } from './giris.ts';
import { sevkiyatinDepoSatirlari } from './dis-akis.ts';
import { emirsizDonusSatirlari } from './emirsiz-fason.ts';
import { fasonGidisleri } from './fason-gidis.ts';
import { fazlaIsleri } from './fazla.ts';
import { sayimFarklari } from './hareket.ts';
import { type AdetKaynagi, isAdetleri } from './is-adetleri.ts';
import { gelisleriOku } from './is-gelisi.ts';
import { kapaliIslerinEksileri } from './kapali-eksi.ts';
import { isKutusu, sayimBekleyenler } from './pano.ts';
import { parcaIsleri } from './parca-hazirla.ts';
import { bekleyenBirakmalar } from './fason-devri.ts';
import { fasonaGidecekYerleri, urunYerMetinleri, yazilmisGidisYerleri } from './parca-yeri.ts';
import { rafaIsleri } from './rafa.ts';
import { defterFarklari } from './refakat.ts';
import { malzemeIstekleriListesi, yoldakiTeslimIsleri } from './teslim.ts';
import { toplamaListesi } from './toplama.ts';

// Kaynak listeden bir sayfada okunan en çok satır; çip sayısı bu kadarı aşarsa kaynağın kendi toplamına dayanmaz, sayılan kadardır.
const OKUMA_SINIRI = 200;
// 4615: satırın projesini bulduran bağ (proje, emir ya da mal kabul satırı); istemciye gitmez, `isler` projeyi yazıp siler.
// 4638: emir ve adımın OP'si de buradan; fason eşleşmesi (iş emri, gidiş mi) satırlar birleşince silinir.
// 4643, 4690: malzemeId satırın kodunu, kalitesini ve ölçüsünü malzeme kartından bulmak içindir, istemciye gitmez.
interface ProjeKaynagi { projeId?: number | null; emirId?: number | null; kabulSatirId?: number | null; opNo?: number | null; malzemeId?: number | null; parcaMiktari?: bigint; siparisSatirlari?: readonly number[] }
type KaynakIsi = IsSatiri & ProjeKaynagi & AdetKaynagi;
// sinirAsildi: kaynakta okunabilenden çok iş varsa çağrılır; ekran eksiği söyler. yalnizSayi: menü sayacı satırı sayar, içini okumaz.
type Okuyucu = (db: Db, k: Kullanici, sinirAsildi?: () => void, yalnizSayi?: boolean) => Promise<KaynakIsi[]>;
const adGelisi = (ad: string | null): IsGelisIzi[] => [{ tur: 'ad', ad }];
// Rafa ve parça satırının anahtarı bakiyenin kimliğini taşır (`rafa:<bakiye>`, `parca:<bakiye>:<emir>`).
const bakiyeGelisi = (s: IsSatiri): IsGelisIzi[] => [{ tur: 'bakiye', id: Number(s.anahtar.split(':')[1]) }];
// 5695: gidecek adedin hepsi gönderilemiyorsa (hatalı, kararını bekleyen, dalı eksik) pencerenin yazabileceği.
const enCok = (s: IsSatiri, hazir: number | undefined): Pick<IsSatiri, 'enCokGonderilir'> => (hazir === undefined || s.miktar === null || hazir >= Number(s.miktar) ? {} : { enCokGonderilir: hazir });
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
    emirId: a.uretimEmriId ?? null, isEmriId: a.isEmriId ?? null, malzemeId: a.uygulananMalzeme?.no ?? a.malzemeId, gelis: [{ tur: 'siparis', id: a.id }], donusSatiri: a.fasonIsi != null,
    islenen: a.uygulananMalzeme ? [a.uygulananMalzeme.kod, a.uygulananMalzeme.ad].filter(Boolean).join(' · ') : null,
  })),
  sevk: async (db) => {
    const satirlar = await sevkiyatinDepoSatirlari(db);
    const fasonGidisi = (d: (typeof satirlar)[number]): boolean => d.is === 'cikis' && d.kaynak === 'fason';
    const adimlar = new Map(satirlar.some(fasonGidisi) ? (await fasonGidisleri(db)).map((g) => [g.isEmriId, g] as const) : []);
    // 4746: depocu çıkacak parçanın durduğu yeri görür; emirsiz çıkışta yer çıkışta seçilir.
    const fasonYeri = await fasonaGidecekYerleri(db, satirlar.flatMap((d) => (fasonGidisi(d) && d.adetSabit !== true && d.uretimEmriId !== null && d.isEmriId !== null ? [{ uretimEmriId: d.uretimEmriId, isEmriId: d.isEmriId, gidecek: adimlar.get(d.isEmriId)?.gidecek ?? Number(d.adet ?? 0) }] : [])));
    const gidisYeri = await yazilmisGidisYerleri(db, satirlar.filter((d) => d.adetSabit === true).map((d) => d.kalemId));
    const urunCikisi = (d: (typeof satirlar)[number]): boolean => d.is === 'cikis' && d.kaynak === 'urun';
    const urunYeri = await urunYerMetinleri(db, satirlar.filter(urunCikisi).map((d) => ({ uretimEmriId: d.uretimEmriId, malzemeNo: d.malzemeId })));
    return satirlar.map((d) => {
      const g = fasonGidisi(d) && d.isEmriId !== null ? adimlar.get(d.isEmriId) : undefined;
      const fason = fasonGidisi(d) && d.adetSabit !== true && d.isEmriId !== null ? fasonYeri.get(d.isEmriId) : undefined;
      const yer = fason ?? (urunCikisi(d) && d.uretimEmriId !== null ? urunYeri.get(d.uretimEmriId) : undefined);
      const s = sevkIsi(d, d.emirsizGidis !== undefined ? d.emirsizGidis.konumKod ?? undefined : d.adetSabit === true ? gidisYeri.get(d.kalemId) : yer?.metin, yer?.kararBekleyen, fason?.alanDisinda);
      return { ...(g === undefined ? s : fasonSevkIsi(s, g)), emirId: d.uretimEmriId, opNo: d.opNo, malzemeId: d.malzemeId, isEmriId: d.isEmriId, fasonGidisi: fasonGidisi(d), ...enCok(s, fason?.hazir), donusSatiri: d.is === 'kabul' && d.isEmriId !== null, ...(urunCikisi(d) ? { urunSevki: { firmaId: d.firmaId } } : {}), siparisSatirlari: d.siparisSatirIdleri ?? [], gelis: [{ tur: 'sevk', id: d.kalemId }] };
    });
  },
  // 4731: üretim emri olmayan gönderimin dönüşü.
  'emirsiz-donus': async (db) => (await emirsizDonusSatirlari(db)).map((d) => ({ ...emirsizDonusIsi(d), malzemeId: d.malzemeNo, gelis: [{ tur: 'sevk', id: d.kalemId }] })),
  // 4746: biten ürün, bırakılana kadar; bırakılmışı sevk satırıdır (5416).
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
      }, yer.get(u.uretimEmriId)?.metin ?? YERI_BILINMIYOR, yer.get(u.uretimEmriId)?.kararBekleyen),
      emirId: u.uretimEmriId, malzemeId: u.malzemeNo, urunSevki: { firmaId: u.firmaId }, gelis: [{ tur: 'emir', id: u.uretimEmriId }],
    }));
  },
  // 4699: önceki adım ürettikçe fasona gidecek parça; bırakılınca ve depoya düşünce yerini sevk satırına bırakır.
  fasona: async (db) => {
    const l = await fasonGidisleri(db);
    const yer = await fasonaGidecekYerleri(db, l.filter((g) => g.gidecek > 0 && g.asama !== null && g.asama !== 'depoda'));
    return l.flatMap((g) => {
      const s = fasonaIsi(g, yer.get(g.isEmriId)?.metin ?? null, yer.get(g.isEmriId)?.alanDisinda, yer.get(g.isEmriId)?.kararBekleyen);
      const bag = { emirId: g.uretimEmriId, opNo: g.opNo, malzemeId: g.malzemeNo };
      const d = fasondanDonecekIsi(g);
      return [...(s === null ? [] : [{ ...s, ...bag, ...enCok(s, yer.get(g.isEmriId)?.hazir), gelis: [{ tur: 'fasona' as const, id: g.isEmriId, emirId: g.uretimEmriId }] }]),
        ...(d === null ? [] : [{ ...d, ...bag, gelis: [{ tur: 'fasonda' as const, id: g.isEmriId }] }])];
    });
  },
  // 4746: depoda sıradaki istasyon adımını bekleyen parça (fasondan dönen dahil).
  parca: async (db) => (await parcaIsleri(db)).map((s) => ({ ...s, gelis: bakiyeGelisi(s) })),
  rafa: async (db, _k, sinirAsildi) => (await rafaIsleri(db, sinirAsildi)).map((s) => ({ ...s, gelis: bakiyeGelisi(s) })),
  istek: async (db, k, sinirAsildi) => {
    const l: KaynakIsi[] = [];
    for (const durum of ['acik', 'stok_yok'] as const) {
      const c = await malzemeIstekleriListesi(db, k, malzemeIstekleriSorgusu.parse({ durum, sayfaBoyu: OKUMA_SINIRI }));
      if ((c.toplam ?? 0) > c.satirlar.length) sinirAsildi?.();
      l.push(...c.satirlar.filter(istekDepoIsiMi).map((i) => ({ ...istekIsi(i), emirId: i.uretimEmriId, malzemeId: i.malzemeId, gelis: adGelisi(i.kisiAd ?? i.istasyonAd) })));
    }
    return l;
  },
  toplama: async (db, k, sinirAsildi) => {
    const c = await toplamaListesi(db, k, toplamalarSorgusu.parse({ durum: 'topluyor', sayfaBoyu: OKUMA_SINIRI }));
    if ((c.toplam ?? 0) > c.satirlar.length) sinirAsildi?.();
    return c.satirlar.map((t) => ({ ...toplamaIsi(t), gelis: adGelisi(t.kisiAd) }));
  },
  // Gelenler yalnız yoldaki teslimdir (sorgu durum = 'yolda'); alınan teslim kaynakta düşer. 4656: kişinin kendi gönderdiği de.
  teslim: async (db, k, sinirAsildi) => {
    const l = await yoldakiTeslimIsleri(db, k, OKUMA_SINIRI + 1);
    if (l.length > OKUMA_SINIRI) sinirAsildi?.();
    return l.slice(0, OKUMA_SINIRI).map((t) => ({ ...teslimIsi(t), emirId: t.uretimEmriId, malzemeId: t.malzemeId, gelis: adGelisi(t.gonderenAd) }));
  },
  sayim: async (db, _k, sinirAsildi) => {
    const { gun, gozler } = await sayimBekleyenler(db, OKUMA_SINIRI + 1);
    if (gun === null) return [];
    if (gozler.length > OKUMA_SINIRI) sinirAsildi?.();
    return gozler.slice(0, OKUMA_SINIRI).map((g) => ({ ...sayimIsi(g, gun), zaman: sayimDustu(g.sonSayim, gun) }));
  },
  'sayim-farki': async (db) => (await sayimFarklari(db)).farklar.filter((f) => f.durum === 'bekliyor').map((f) => ({ ...sayimFarkiIsi(f), malzemeId: f.malzemeId, gelis: adGelisi(f.sayanAd) })),
  defter: async (db) => { const d = await defterFarklari(db, false); return d.karsilastirma === null ? [] : d.farklar.map((f) => defterIsi(f, d.karsilastirma!.zaman)); },
  // 5812: kapanmış işin eksisi kendi satırıyla; işi açıklamayan eksiler özet satırındadır. Özet, sınır aşılınca da düşmesin diye bir satır ayrılır.
  'kapali-eksi': async (db, _k, sinirAsildi, yalnizSayi) => {
    const c = await kapaliIslerinEksileri(db, { sinir: OKUMA_SINIRI - 1, yollu: yalnizSayi !== true });
    if (c.toplam > c.eksiler.length) sinirAsildi?.();
    return [...c.eksiler.map((e) => ({ ...kapaliEksiIsi(e), emirId: e.uretimEmriId, malzemeId: e.malzemeId, gelis: [{ tur: 'emir' as const, id: e.uretimEmriId }] })),
      ...panoIsleri({ eksiBakiye: ozetteKalanEksiler(c.satirlar, c.aciklanan), kritik: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0 })];
  },
  pano: async (db, k) => panoIsleri({ ...await isKutusu(db, k.islemler, k.id), eksiBakiye: 0 }),
  fazla: (db) => fazlaIsleri(db),
};

// Okunamayan kaynak bütün ucu düşürmez: türü "okunamadı" listesine girer, öteki kaynakların satırları gelir; sıfır uydurulmaz.
// Okuma transaction'ında ara nokta yoktur: veritabanı hatası transaction'ı iptal eder, sonraki kaynaklar da okunamadı diye gelir.
// 4615: satırların projesi tek seferde: mal kabul satırı sipariş satırına, sipariş satırı emrine ya da talebine, emir projesine çıkar.
// Proje okunamazsa satır projesiz gelir (iş listesi düşmez); proje uydurulmaz.
async function projeleriYaz(db: Db, l: readonly KaynakIsi[], gunluk?: Gunluk): Promise<IsSatiri[]> {
  const sade = l.map((x): IsSatiri => {
    const s = { ...x }; delete s.projeId; delete s.emirId; delete s.kabulSatirId; delete s.opNo; delete s.isEmriId; delete s.fasonGidisi; delete s.fasonda; delete s.fasonBekliyor; delete s.fasonDonecek; delete s.malzemeId; delete s.parcaMiktari; delete s.gelis; delete s.siparisSatirlari; delete s.firmasiz; delete s.kabul; delete s.donusSatiri; delete s.urunSevki; return s;
  });
  const emirler = await emirBaglari(db, l, gunluk);
  const ozellikler = await malzemeOzellikleriOku(db, l, gunluk);
  const haller = await parcaHalleriOku(db, l, gunluk);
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
      return { ...s, proje: p === undefined || id === null ? null : { id, ...p }, emir: emirler[i] ?? null, ...ozellikler[i]!, ...haller[i]! };
    });
  } catch (hata) {
    gunluk?.uyar('stok işleri: projeler okunamadı', hata);
    return sade.map((s, i) => ({ ...s, proje: null, emir: emirler[i] ?? null, ...ozellikler[i]!, ...haller[i]! }));
  }
}
// 5455: fason satırındaki parçanın hangi operasyondan çıktığı; okunamazsa satır onsuz gelir (iş listesi düşmez).
async function parcaHalleriOku(db: Db, l: readonly KaynakIsi[], gunluk?: Gunluk): Promise<Pick<IsSatiri, 'parcaHali'>[]> {
  try {
    const haller = await fasonParcaHalleri(db, l.flatMap((s) => (s.isEmriId == null ? [] : [s.isEmriId])));
    return l.map((s) => { const h = s.isEmriId == null ? undefined : haller.get(s.isEmriId); return h === undefined ? {} : { parcaHali: donmemisParcaHali(h) }; });
  } catch (hata) {
    gunluk?.uyar('stok işleri: fason parçasının hâli okunamadı', hata);
    return l.map(() => ({}));
  }
}
// 4643, 4690: satırın malzeme kodu, kalitesi ve ölçüsü tek seferde. Okunamazsa boş gelir (iş listesi düşmez); kartta yazmayan değer uydurulmaz.
// İstek, teslim ve sayım farkının miktarı kartın stok birimindedir ama kaydında birim yoktur: birim karttan okunur.
const birimiKarttan = (s: KaynakIsi): boolean => s.tur === 'istek' || s.tur === 'teslim' || s.tur === 'sayim';
async function malzemeOzellikleriOku(db: Db, l: readonly KaynakIsi[], gunluk?: Gunluk): Promise<{ malzemeKod: string | null; kalite: string | null; olcu: string | null; birim: string | null }[]> {
  const idler = [...new Set(l.flatMap((s) => (s.malzemeId == null ? [] : [s.malzemeId])))];
  const bos = l.map((s) => ({ malzemeKod: null, kalite: null, olcu: null, birim: s.birim }));
  if (idler.length === 0) return bos;
  try {
    const o = await malzemeOzellikleri(db, idler);
    const ozet = await malzemeOzetleri(db, idler);
    return l.map((s) => {
      const x = s.malzemeId == null ? undefined : o.get(s.malzemeId);
      const kart = s.malzemeId == null ? undefined : ozet.get(s.malzemeId);
      return { malzemeKod: kart?.kod ?? null, kalite: x?.kalite ?? null, olcu: x?.olcu ?? null, birim: s.birim ?? (birimiKarttan(s) ? kart?.birim ?? null : null) };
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

// 5415: bırakılan parça adımın gidiş satırına yazılır; adet ve düğme aynı işin iki satırı olmaz. Gidişi yazılmış (adedi sabit) kalem ayrı iştir.
async function birakilanlariYaz(db: Db, k: Kullanici, duz: readonly KaynakIsi[], satirlar: IsSatiri[], gunluk?: Gunluk): Promise<boolean> {
  if (!duz.some((s) => s.fasonGidisi === true)) return true;
  try {
    for (const [isEmriId, b] of await bekleyenBirakmalar(db, k)) {
      const n = duz.findIndex((s) => s.fasonGidisi === true && s.isEmriId === isEmriId && s.adetSabit !== true);
      if (n >= 0) satirlar[n] = birakilaniYaz(satirlar[n]!, b, isEmriId);
    }
    return true;
  } catch (hata) {
    gunluk?.uyar('stok işleri: bırakılan parçalar okunamadı', hata);
    return false;
  }
}

// gelisli: sayaç yalnız satır sayar, kimden ve ne zaman okunmaz (menü bu yolu sık yoklar).
export async function isler(db: Db, k: Kullanici, okuyucular: Partial<Record<IsKaynagi, Okuyucu>> = IS_OKUYUCULARI, gunluk?: Gunluk, gelisli = true): Promise<IslerCevabi> {
  const parcalar: { satirlar: IsSatiri[] }[] = [];
  const kaynaklar: KaynakIsi[][] = [];
  const okunamayanlar: IsTuru[] = [];
  const sinirAsan: IsTuru[] = [];
  const okunanlar = new Set<IsKaynagi>();
  for (const kaynak of Object.keys(okuyucular) as IsKaynagi[]) {
    if (!isKaynagiOkunurMu(kaynak, k.islemler)) continue;
    try {
      kaynaklar.push(await okuyucular[kaynak]!(db, k, () => { sinirAsan.push(...IS_KAYNAK_TURLERI[kaynak]); }, !gelisli));
      okunanlar.add(kaynak);
    } catch (hata) {
      gunluk?.uyar(`stok işleri: ${kaynak} okunamadı`, hata);
      okunamayanlar.push(...IS_KAYNAK_TURLERI[kaynak]);
    }
  }
  const gidislerOkundu = okunanlar.has('sevk') && okunanlar.has('fasona');
  // 4638: fason gidiş ve dönüşü kaynaklar arası birleşir; birleşen satır gidişin kaynağında kalır, dönüş kendi kaynağından düşer.
  const kaynagi = new Map(kaynaklar.flatMap((l, i) => l.flatMap((s) => [[s.anahtar, i] as const, ...(s.fasonGidisi === true && s.isEmriId != null ? [[`fason:${String(s.isEmriId)}`, i] as const] : [])])));
  const parcali = kaynaklar.map((): KaynakIsi[] => []);
  for (const s of fasonSatirlariniBirlestir(rafaSatirlariniSadelestir(siparisiGorunenAlimsiz(kaynaklar.flat())))) parcali[kaynagi.get(s.anahtar)!]!.push(s);
  // 4655 D5: emir satırı Depo işlerinde yoktur (Üretim emri işleri sayfasında); emre bağlı işler kendi satırında, düz listede.
  const duz = parcali.flat();
  const sade = await projeleriYaz(db, duz, gunluk);
  // En son okunur: veritabanı hatası işlemi iptal eder, projeler ve emirler boş kalmasın.
  const gelisler = gelisli ? await gelisleriOku(db, duz, gunluk) : null;
  const adetler = gelisli ? await isAdetleri(db, duz, gidislerOkundu, gunluk) : null;
  const projeli = gelisler === null || adetler === null ? sade : sade.map((s, n) => ({ ...s, ...gelisler[n]!, ...adetler[n]! }));
  if (gelisli && !await birakilanlariYaz(db, k, duz, projeli, gunluk)) okunamayanlar.push('fason');
  let i = 0;
  for (const l of parcali) { parcalar.push({ satirlar: projeli.slice(i, i + l.length) }); i += l.length; }
  return { ...isleriBirlestir(parcalar, okunamayanlar, k.islemler), sinirAsan: IS_TURLERI.filter((t) => sinirAsan.includes(t)) };
}
// 5415 D10: okutulan parçanın fason adımları için Depo işlerinin gidiş satırları (yeri, adedi, firması, neyi beklediği ve düğmeleri). Okutma ile
// Depo işleri aynı okumadandır, biri ötekinden ayrı söz söylemez. Okunamazsa null: "bekleyen yok" denmez.
export async function fasonGidisSatirlari(db: Db, k: Kullanici, isEmirleri: readonly number[], gunluk?: Gunluk): Promise<FasonIsi[] | null> {
  if (isEmirleri.length === 0) return [];
  const istenen = new Set(isEmirleri);
  const adimi = new Map<string, number>();
  const suz = (oku: Okuyucu): Okuyucu => async (...g) => (await oku(...g)).filter((s) => {
    if (s.fasonGidisi !== true || s.isEmriId == null || !istenen.has(s.isEmriId)) return false;
    adimi.set(s.anahtar, s.isEmriId);
    return true;
  });
  const c = await isler(db, k, { sevk: suz(IS_OKUYUCULARI.sevk), fasona: suz(IS_OKUYUCULARI.fasona) }, gunluk);
  return c.okunamayanlar.length > 0 ? null : c.satirlar.map((s) => ({ ...s, isEmriId: adimi.get(s.anahtar)! }));
}

// Sayaç ucu: madde anahtarı -> sayı. Yetkisi olmayan maddenin sayısı null (kabuk göstermez); sayılamayan madde null.
// 4670: İşler rozeti Bekleyen işler sekmesiyle aynı sayıdır: aynı liste ve aynı yetki süzgeci. Bir kaynak okunamazsa sayı uydurulmaz (null).
// Malzemeler, Depo ve konumlar, Üretim lotları ve Üretim emri işleri sayaç taşımaz.
export async function menuSayaclari(db: Db, k: Kullanici, gunluk?: Gunluk, okuyucular: Record<IsKaynagi, Okuyucu> = IS_OKUYUCULARI): Promise<IkinciMenuSayaclari> {
  const c = k.islemler.includes('sayfa.stok') ? await isler(db, k, okuyucular, gunluk, false) : null;
  const sayi = c === null || c.okunamayanlar.length > 0 ? null : c.satirlar.length;
  return { 'is-kutusu': sayi, 'uretim-emri-isleri': null, malzemeler: null, depo: null, 'uretim-lotlari': null };
}
