import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import type { KapanisMaddeBilgisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  Arac, AracGovdesi, AramaCevabi, BelgeNolariGovdesi, DurakPaletiGovdesi, KonumOnerisiCevabi, NoktalarCevabi, Bekleyen, BekleyenBolCevabi, BekleyenBolGovdesi, FirmaSecenegi, DagitGovdesi, GunPlaniCevabi, Harita, IsDurumuGovdesi, IsGovdesi, Is, IsCevabi, KaydetGovdesi, Nokta, NoktaGovdesi,
  OzetCevabi, SoforKimligiDurumu, PlanRotasi, RotaHesabi, Tasima, TekRotaCevabi, TrafikCevabi, UrunSevki,
} from '#paylasilan/sozlesme/sevkiyat.ts';
import { durakPaletiGecerli } from '#paylasilan/sevk-yuku.ts';
import { duraklaraAyir, irsaliyeAnahtari, ortakOlmayanNumara } from '#paylasilan/sevk-duragi.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { aracAcikOlmali, bagDenetle, idariDurumlar, type IdariDurum } from './arac-bagi.ts';
import { kimlikCoz, kimlikGecerliMi, kimlikSifrele, KIMLIK_SAKLAMA_GUN } from './kimlik-sifre.ts';
import { defterIzleri } from '../denetim/disari.ts';
import { izinliKisiler } from '../ik/disari.ts';
import { izleriEkle, kisiAdlari, kisiSecenekleri } from '../kisiler/disari.ts';
import { malzemeAdlari, malzemeOzetleri } from '../malzemeler/disari.ts';
import { acikSevkFaturaNolari } from '../finans/disari.ts';
import { firmaAdlari, firmaAra, firmaKonumlari, firmaOzeti, firmaOzetleri, firmaVarMi, tumFirmalar } from '../musteri-tedarikci/disari.ts';
import type { FirmaDegistiOlayi, FirmaKonumu } from '../musteri-tedarikci/disari.ts';
import type { AyarDegistiOlayi } from '../ayarlar/disari.ts';
import { sevkEdilecekKalemler, siparisinSatirOzetleri, siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { donmusFasonGidisleri, emirNolari, fasonHareketiOzeti, siparisSatirlarininEmirleri, uretimEmriOzeti, uretimEmriOzetleri, iadeYerineKalemleri } from '../uretim-emirleri/disari.ts';
import type { EmirBittiOlayi, FasonHareketiOlayi, FasonTamamlandiOlayi } from '../uretim-emirleri/disari.ts';
import { talepNolari } from '../satin-alma/disari.ts';
import type { AlimOlayi } from '../satin-alma/disari.ts';
import { ara, ARAMA_SINIRI, aramaDiziniKur, konumCoz } from './arama.ts';
import type { AramaDizini, AramaSonucu, AramaVerisi } from './arama.ts';
import { YOL_BAGLANTISI_NEDENLERI } from './cozucu.ts';
import { ayriCoz } from './cozucu-isci.ts';
import type { CozucuAraci, CozucuIsi, CozucuNoktasi, CozumKipi, ElleYol, FiloPlani, FiloRotasi, Matris } from './cozucu.ts';
import {
  AKTIF_FABRIKA_KALDIRILAMAZ, ARAC_HIZ_KATSAYISI, FABRIKA_KONUMU_AYARDA, AMACLAR, bolmeIhlali, kapanisSevki, DUZENLENEMEZ_IS, durumGecisiIhlali, firmaBaglanabilir, ileriSonucIhlali, yoldaOlmayanSonucIhlali, isDuzenlenebilir, isIptalIhlali, kalanSevk, yeniIsDurumu, VARSAYILAN_MALIYET, fabrikaKaldirilir, elleYolIhlali, onayliPlanIletisi, aracIhlalleri, araDonusleriTemizle, cozucuOgeleri, fabrikayaCevrilemez, gunTipi, ikinciFabrikaMi, isIhlalleri,
  ADRES_FIRMADA_YOK, ADRES_FIRMASIZ, fasonDonmusUyarisi, NOKTA_FIRMASI_GEREKIR, FABRIKA_NOKTASI_ADI, OTOMATIK_DURAK_SURESI, adresAramaMetinleri, firmaNoktaTuru, otomatikKonumSec, otomatikNoktaAdi, isNoktasiIhlali, noktaFirmasizMi, noktaKonumuSec, onayEngelleri, soforEngelleri, plandanCikarilmali, surumGuncel,
  EMIRSIZ_DONUS_ISTE, EMIRSIZ_DONUS_KALKMAZ, emirsizDonusMu, emirsizFasonMu,
  planDegistirilebilir, planYapisiIhlalleri, rotalariTamamla, saattenDakika, tekRotaIhlalleri, yinelemeButcesi, korunanOranlar, COZUCU_SURE_SINIRI_MS, urunKalemiFarki,
} from './kurallar.ts';
import type { Amac, AracTuru, IsDurumu, IsTuru, KuralIhlali, PlanRotasiGirdisi } from './kurallar.ts';
import { gelmisAlmaIsleriniKapat } from './alma-isi.ts';
import { gonderimleKapsananAlimlar } from './emirsiz-fason.ts';
import { fasonSevkiBildir, urunSevkiBildir } from './sevk-olaylari.ts';
import { satisSatirlariniKilitle } from './fazla-sevk.ts';
import { kontrolIsTeslimi } from './kontrol-listesi.ts';
import * as sorgu from './sorgular.ts';
import { gelenKabulleri, fasonAlimininGidisi, onayKalkincaTetikGeriAl, onaydaTetikle, tasimaDegistir, teslimOncesiIhlal } from './tum-isler.ts';
import { urunKalemiSiparisleri } from './urun-musterisi.ts';
import type { AracSatiri, IsSatiri, NoktaSatiri, PlanSatiri } from './sorgular.ts';
import {
  ayakCizgisi, cikisTaramasi, yaklasikAyak, googleBaglantisi, saatMetni, tekRotaPlani, trafikSeviyeleri, yandexBaglantisi, yolAgiKur, yolOzeti,
} from './yol-agi.ts';
import type { YolAgi, YolVerisi } from './yol-agi.ts';
import { tarihMetni } from '#paylasilan/etiket-kodu.ts';

// ---------- dış veri paketi (harita, yol ağı, arama dizini) ----------

// Dış veri paketinin harita dosyası (OSM'den üretilir; alan adları dosya biçimidir).
export interface HaritaDosyasi {
  bbox: [number, number, number, number]; q: number;
  roads: Record<string, number[][]>;
  water: number[][][]; green: number[][][]; urban: number[][][]; industrial: number[][][]; airport: number[][][];
  places: [string, number, number, string, number][];
}
export interface HaritaPaketi { harita: HaritaDosyasi; yol: YolVerisi; ag: YolAgi; arama: AramaDizini | null }
// Paket yoksa ya da okunamazsa null: plan kaydedilir, saatler hesaplanmaz.
export type HaritaKaynagi = () => Promise<HaritaPaketi | null>;

export const HARITA_DOSYALARI = { harita: 'harita.json', yol: 'yol.json', arama: 'arama.json' } as const;

export function dosyadanHaritaKaynagi(dizin: string | undefined): HaritaKaynagi {
  let paket: Promise<HaritaPaketi | null> | null = null;
  const dosyaOku = async (ad: string) => JSON.parse(await readFile(join(dizin!, ad), 'utf8')) as unknown;
  return () => {
    if (!dizin) return Promise.resolve(null);
    paket ??= (async () => {
      try {
        const [harita, yol] = await Promise.all([dosyaOku(HARITA_DOSYALARI.harita), dosyaOku(HARITA_DOSYALARI.yol)]);
        const arama = await dosyaOku(HARITA_DOSYALARI.arama).catch(() => null);
        return { harita: harita as HaritaDosyasi, yol: yol as YolVerisi, ag: yolAgiKur(yol as YolVerisi), arama: arama ? aramaDiziniKur(arama as AramaVerisi) : null };
      } catch {
        paket = null; // bir sonraki istekte yeniden denenir
        return null;
      }
    })();
    return paket;
  };
}

// Süre matrisi aynı yol ağında, gün tipi ve nokta kümesi değişmedikçe yeniden kullanılır.
const MATRISLER = new WeakMap<HaritaPaketi, Map<string, Matris>>();
function matrisAl(paket: HaritaPaketi, gun: string): Matris | undefined { return MATRISLER.get(paket)?.get(gun); }
function matrisSakla(paket: HaritaPaketi, gun: string, m: Matris) {
  const gunler = MATRISLER.get(paket) ?? new Map<string, Matris>(); gunler.set(gun, m); MATRISLER.set(paket, gunler);
}

// ---------- dönüşümler ----------

// Ayrıntı, şema doğrulamasıyla aynı biçimde ({ alan, mesaj }) döner.
const ihlalHatasi = (ihlal: KuralIhlali[]) => dogrulama(ihlal[0]!.ileti, ihlal[0]!.alan, ihlal.map((x) => ({ alan: x.alan, mesaj: x.ileti })));

const elleYolOf = (n: NoktaSatiri) => ({ elleKilometre: n.elleKilometre === null ? null : Number(n.elleKilometre), elleDakika: n.elleDakika });
type KonumluNokta = NoktaSatiri & { konumlar?: FirmaKonumu[] };
function noktaCevabi(n: KonumluNokta): Nokta {
  return {
    id: n.id, ad: n.ad, tur: n.tur as Nokta['tur'], enlem: Number(n.enlem), boylam: Number(n.boylam), adres: n.adres, durakSuresiDakika: n.durakSuresiDakika,
    aktif: n.aktif, firmaId: n.firmaId, surum: n.surum, adresId: n.adresId, konumlar: n.konumlar ?? [], ...elleYolOf(n),
  };
}
function aracCevabi(a: AracSatiri): Arac {
  return { ...a, tur: a.tur as AracTuru, varsayilanMaliyet: VARSAYILAN_MALIYET[a.tur as AracTuru] };
}
function isCevabi(i: IsSatiri): Is {
  return {
    id: i.id, tarih: i.tarih, tur: i.tur as IsTuru, alisNoktasiId: i.alisNoktasiId, birakisNoktasiId: i.birakisNoktasiId,
    agirlikKilogram: i.agirlikKilogram, paletSayisi: i.paletSayisi, durakPaleti: i.durakPaleti, durakSuresiDakika: i.durakSuresiDakika,
    alisEnErken: i.alisEnErken, alisEnGec: i.alisEnGec, birakisEnErken: i.birakisEnErken, birakisEnGec: i.birakisEnGec,
    belgeNo: i.belgeNo, aciklama: i.aciklama, sabitAracId: i.sabitAracId,
    istenenTarih: i.istenenTarih, durum: i.durum as IsDurumu, yapilamadiSayisi: i.yapilamadiSayisi, sonNot: i.sonNot, sonYapilamadiTarihi: i.sonYapilamadiTarihi, surum: i.surum,
  };
}
const elleYol = (n: NoktaSatiri): ElleYol | null => (n.elleKilometre === null || n.elleDakika === null ? null : { kilometre: Number(n.elleKilometre), dakika: n.elleDakika });
const cozucuNoktasi = (n: NoktaSatiri): CozucuNoktasi => ({ anahtar: String(n.id), ad: n.ad, boylam: Number(n.boylam), enlem: Number(n.enlem), durakSuresiDakika: n.durakSuresiDakika, elleYol: elleYol(n) });
const pencere = (a: string | null, b: string | null): [number, number] | null => {
  const baslangic = saattenDakika(a), bitis = saattenDakika(b);
  return baslangic === null || bitis === null ? null : [baslangic, bitis];
};
function cozucuIsi(i: IsSatiri): CozucuIsi {
  return {
    anahtar: String(i.id), tur: i.tur as IsTuru,
    alisNoktasi: i.alisNoktasiId === null ? null : String(i.alisNoktasiId), birakisNoktasi: i.birakisNoktasiId === null ? null : String(i.birakisNoktasiId),
    kilogram: i.agirlikKilogram === null ? null : Number(i.agirlikKilogram), palet: i.paletSayisi, durakPaleti: i.durakPaleti, durakSuresiDakika: i.durakSuresiDakika,
    alisPenceresi: pencere(i.alisEnErken, i.alisEnGec), birakisPenceresi: pencere(i.birakisEnErken, i.birakisEnGec),
    sabitArac: i.sabitAracId === null ? null : String(i.sabitAracId),
  };
}
const sayiYaDaNull = (x: string | null) => (x === null ? undefined : Number(x));
// enErken: aracın önceki seferinden dönüşü (dakika); yeni sefer ondan önce başlamaz.
function cozucuAraci(a: AracSatiri, cikisSaati: string | null, enErken: number): CozucuAraci {
  return {
    anahtar: String(a.id), ad: a.ad, tur: a.tur as AracTuru, kapasiteKilogram: Number(a.kapasiteKilogram), kapasitePalet: a.kapasitePalet,
    musaitBaslangic: Math.max(saattenDakika(a.musaitBaslangic)!, enErken), musaitBitis: saattenDakika(a.musaitBitis)!, sabitCikis: saattenDakika(cikisSaati),
    oranlar: { kilometre: sayiYaDaNull(a.kilometreMaliyeti), saat: sayiYaDaNull(a.saatMaliyeti), gunluk: sayiYaDaNull(a.gunlukMaliyet) },
  };
}

// ---------- noktalar ----------

// Firmaya bağlı noktanın adı finanstaki güncel addır (kayıttaki ad son yazılan kopyadır; firma silinmez, bulunmazsa kopya kalır).
// Sistem Ayarları'ndaki fabrika konumu; enlem ve boylamın ikisi de doluysa geçerlidir.
// 2133-4 a: adres ayarı boşsa null; konum yoksa adres tek başına fabrika noktası açmaz.
async function fabrikaAyari(db: Db): Promise<{ enlem: number; boylam: number; adres: string | null } | null> {
  const enlem = await sistemAyariOku(db, 'sevkiyat.fabrika-enlem'), boylam = await sistemAyariOku(db, 'sevkiyat.fabrika-boylam');
  const adres = (await sistemAyariOku(db, 'sevkiyat.fabrika-adres')).trim();
  return enlem === null || boylam === null ? null : { enlem, boylam, adres: adres === '' ? null : adres };
}
// 4707: Türkiye haritasındaki "Fabrikamız" kutusu; Güzergâh'taki fabrika noktasıyla aynı yer (önce ayar, yoksa kayıtlı nokta).
export async function fabrikaKonumu(db: Db): Promise<{ enlem: number; boylam: number } | null> {
  const ayar = await fabrikaAyari(db);
  if (ayar !== null) return { enlem: ayar.enlem, boylam: ayar.boylam };
  const nokta = (await sorgu.noktalariGetir(db)).find((n) => n.tur === 'fabrika' && n.aktif);
  return nokta === undefined ? null : { enlem: Number(nokta.enlem), boylam: Number(nokta.boylam) };
}
// Bağlı noktanın adı Müşteriler ve Tedarikçiler modülündeki firmadan okunur; ayarda fabrika konumu varsa fabrika noktası oradan çıkar ve döner.
// 1289 a: bağlı noktanın adresi ve konumu firma kartındaki seçili adresten (yoksa merkezden) okunur; kayıttaki değerler son yazılan kopyadır.
export async function noktalariOku(db: Db): Promise<KonumluNokta[]> {
  const satirlar = await sorgu.noktalariGetir(db);
  const firmalar = satirlar.flatMap((n) => (n.firmaId === null ? [] : [n.firmaId]));
  const adlar = await firmaAdlari(db, firmalar);
  const konumlar = await firmaKonumlari(db, firmalar);
  const ayar = await fabrikaAyari(db);
  return satirlar.map((n) => {
    if (n.tur === 'fabrika' && ayar) return { ...n, enlem: String(ayar.enlem), boylam: String(ayar.boylam), adres: ayar.adres ?? n.adres };
    if (n.firmaId === null) return n;
    const firmaninKonumlari = konumlar.get(n.firmaId) ?? [];
    const konum = noktaKonumuSec(firmaninKonumlari, n.adresId);
    const bagli = { ...n, ad: adlar.get(n.firmaId) ?? n.ad, konumlar: firmaninKonumlari };
    return konum ? { ...bagli, enlem: String(konum.enlem), boylam: String(konum.boylam), adres: konum.adres } : bagli;
  });
}
// Açan da düzenleyen de değişiklik defterindendir; deftere bağlanmadan önce açılan kayıtta açan bilinmez.
async function izliListe<T extends { id: number }>(db: Db, tablo: 'sevkiyat_noktasi' | 'sevkiyat_araci', liste: readonly T[]) {
  const defter = await defterIzleri(db, tablo, liste.map((s) => ({ id: s.id })));
  return izleriEkle(db, liste, liste.map((s, i) => ({ ...defter[i]!, id: s.id })));
}
export async function noktalariListele(db: Db): Promise<NoktalarCevabi & { konumsuzFirmalar: FirmaSecenegi[] }> {
  const noktalar = await noktalariOku(db);
  return { noktalar: await izliListe(db, 'sevkiyat_noktasi', noktalar.map(noktaCevabi)), fabrikaAyardan: (await fabrikaAyari(db)) !== null, konumsuzFirmalar: await konumsuzFirmalar(db, noktalar) };
}
// 2133-2 a: aktif noktası olmayan ve kartında koordinatlı adresi bulunmayan aktif firmalar; nokta açılmaz, listede konum beklenir.
async function konumsuzFirmalar(db: Db, noktalar: readonly NoktaSatiri[]): Promise<FirmaSecenegi[]> {
  const noktali = new Set(noktalar.flatMap((n) => (n.aktif && n.firmaId !== null ? [n.firmaId] : [])));
  const adaylar = (await tumFirmalar(db)).filter((f) => f.aktif && !noktali.has(f.id)).map((f) => f.id);
  const konumlar = await firmaKonumlari(db, adaylar);
  const ozetler = await firmaOzetleri(db, adaylar.filter((id) => (konumlar.get(id) ?? []).length === 0));
  return [...ozetler.values()]
    .map((o) => ({ id: o.id, ad: o.ad, kod: o.kod, tur: o.tur, fason: o.fason, adres: o.adres, ilce: o.ilce, il: o.il, noktaId: null, konumlar: [] }))
    .sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
}

// ---------- kendiliğinden açılan noktalar (2133-1 b, 2133-4 a) ----------

// Firma ve fabrika eşitlemesi aynı kilidi alır: aynı anda gelen iki olay aynı noktayı iki kez açmaz.
const ESITLEME_KILIDI = 'sevkiyat-nokta-esitle';
type OtomatikKonum = { enlem: number; boylam: number; adres: string | null; adresId: number | null };
const temizAdres = (a: string | null): string | null => (a === null || a.trim() === '' ? null : a.trim());

// Firma kaydedilince (ya da adresi değişince) firmanın noktası: yoksa ve konumu varsa açılır; varsa konum kopyası firma kartına
// eşitlenir. Bağlı adres kalkıyorsa nokta başka adrese taşınır, yoksa bağ çözülür ve son konum kalır. Pasif firma için yeni nokta
// açılmaz, var olan nokta olduğu gibi kalır. Elle değiştirilen tür ve durak süresine dokunulmaz.
export async function firmaDegistiYansit(db: Db, olay: FirmaDegistiOlayi): Promise<void> {
  await islemKilidiAl(db, ESITLEME_KILIDI);
  const firma = await firmaOzeti(db, olay.firmaId);
  if (!firma) return;
  const konumlar = ((await firmaKonumlari(db, [firma.id])).get(firma.id) ?? [])
    .filter((k) => olay.kaldirilanAdresId === null || k.adresId !== olay.kaldirilanAdresId);
  const yedek = otomatikKonumSec(konumlar);
  const noktalar = await sorgu.firmaninButunNoktalari(db, firma.id);
  for (const n of noktalar) {
    const bagli = noktaKonumuSec(konumlar, n.adresId);
    const hedef = bagli ?? (n.aktif ? yedek : null);
    if (hedef) {
      await sorgu.noktaKonumunuYaz(db, n.id, { enlem: hedef.enlem, boylam: hedef.boylam, adres: temizAdres(hedef.adres), adresId: hedef.adresId });
    } else if (olay.kaldirilanAdresId !== null && n.adresId === olay.kaldirilanAdresId) {
      await sorgu.noktaAdresBaginiCoz(db, olay.kaldirilanAdresId);
    }
  }
  if (noktalar.some((n) => n.aktif) || !firma.aktif || !yedek) return;
  const ad = otomatikNoktaAdi(firma, await sorgu.aktifNoktaAdiVarMi(db, firma.ad.trim()));
  await sorgu.otomatikNoktaEkle(db, {
    ad, tur: firmaNoktaTuru(firma), enlem: yedek.enlem, boylam: yedek.boylam, adres: temizAdres(yedek.adres),
    durakSuresiDakika: OTOMATIK_DURAK_SURESI, firmaId: firma.id, adresId: yedek.adresId,
  });
}

// Fabrika ayarı değişince: konum doluysa ve aktif fabrika yoksa fabrika noktası açılır; varsa konum ve adres kopyası ayara eşitlenir.
// Konum boşaltılırsa fabrika noktası kalır (aktif fabrika kaldırılamaz, AKTIF_FABRIKA_KALDIRILAMAZ).
export async function ayarDegistiYansit(db: Db, olay: AyarDegistiOlayi): Promise<void> {
  if (!olay.anahtar.startsWith('sevkiyat.fabrika-')) return;
  await fabrikaNoktasiniEsitle(db);
}
export async function fabrikaNoktasiniEsitle(db: Db): Promise<void> {
  await islemKilidiAl(db, ESITLEME_KILIDI);
  const ayar = await fabrikaAyari(db);
  if (!ayar) return;
  const fabrika = await sorgu.aktifFabrikaGetir(db);
  const konum: OtomatikKonum = { enlem: ayar.enlem, boylam: ayar.boylam, adres: ayar.adres, adresId: null };
  if (fabrika) {
    await sorgu.noktaKonumunuYaz(db, fabrika.id, { ...konum, adres: ayar.adres ?? fabrika.adres });
    return;
  }
  const ad = (await sorgu.aktifNoktaAdiVarMi(db, FABRIKA_NOKTASI_ADI)) ? `${FABRIKA_NOKTASI_ADI} (rota çıkışı)` : FABRIKA_NOKTASI_ADI;
  await sorgu.otomatikNoktaEkle(db, {
    ad, tur: 'fabrika', enlem: konum.enlem, boylam: konum.boylam, adres: konum.adres, durakSuresiDakika: OTOMATIK_DURAK_SURESI, firmaId: null, adresId: null,
  });
}

// 2133-3 a: konumu olmayan firmanın adresinden çevrimdışı dizinde konum önerisi; ilk sonuç veren arama metni döner. Yazmaz:
// kullanıcı sonuçlardan birini seçip noktayı kendisi kaydeder.
export async function konumOnerisi(db: Db, firmaId: number, kaynak: HaritaKaynagi): Promise<KonumOnerisiCevabi> {
  const firma = await firmaOzeti(db, firmaId);
  if (!firma) throw bulunamadi('Firma bulunamadı.');
  const paket = await kaynak();
  const sinir = paket?.yol.bbox ?? null;
  const metinler = adresAramaMetinleri(firma.adres, firma.ilce, firma.il);
  for (const metin of metinler) {
    const sonuclar = ara(paket?.arama ?? null, [], metin, undefined, sinir);
    if (sonuclar.length > 0) return { aramaMetni: metin, sonuclar, dizinVar: Boolean(paket?.arama) };
  }
  return { aramaMetni: metinler[0] ?? null, sonuclar: [], dizinVar: Boolean(paket?.arama) };
}
// Bağlanacak firma: finansın aktif müşteri ve tedarikçileri; firmanın aktif noktası varsa kimliği döner.
export async function firmaSecenekleri(db: Db, metin: string): Promise<FirmaSecenegi[]> {
  const bulunan = await firmaAra(db, { metin, sinir: 20 });
  const ozetler = await firmaOzetleri(db, bulunan.map((f) => f.id));
  const konumlar = await firmaKonumlari(db, bulunan.map((f) => f.id));
  const noktasi = new Map((await sorgu.noktalariGetir(db)).flatMap((n) => (n.aktif && n.firmaId !== null ? [[n.firmaId, n.id] as const] : [])));
  return bulunan.flatMap((f) => {
    const o = ozetler.get(f.id);
    return o ? [{
      id: o.id, ad: o.ad, kod: o.kod, tur: o.tur, fason: o.fason, adres: o.adres, ilce: o.ilce, il: o.il, noktaId: noktasi.get(o.id) ?? null,
      konumlar: konumlar.get(o.id) ?? [],
    }] : [];
  });
}
async function firmaDenetle(db: Db, govde: NoktaGovdesi, kendiId: number | null) {
  const firmaId = govde.firmaId ?? null;
  if (noktaFirmasizMi(govde.tur, firmaId)) throw gecersiz(NOKTA_FIRMASI_GEREKIR);
  if (firmaId === null && (govde.adresId ?? null) !== null) throw gecersiz(ADRES_FIRMASIZ);
  if (firmaId === null) return;
  if (!firmaBaglanabilir(govde.tur)) throw gecersiz('Firmaya yalnız müşteri, tedarikçi ya da fason noktası bağlanır.');
  const f = await firmaVarMi(db, firmaId);
  if (!f.var) throw gecersiz('Firma bulunamadı.');
  const baska = (await sorgu.noktalariGetir(db)).find((n) => n.aktif && n.firmaId === firmaId && n.id !== kendiId);
  if (baska) throw cakisma(`Bu firmanın noktası zaten var: ${baska.ad}.`);
}
async function fabrikaCakismasi(db: Db, govde: NoktaGovdesi, kendiId: number | null) {
  if (govde.tur !== 'fabrika') return;
  const fabrika = await sorgu.aktifFabrikaGetir(db);
  if (ikinciFabrikaMi(govde.tur, fabrika?.id ?? null, kendiId)) throw cakisma('Aktif bir fabrika noktası zaten var; önce onu pasifleştirin.');
}
// 930 a: fabrikanın konumunun tek kaynağı Sistem Ayarları; fabrika noktasına elle konum yazılmaz. Kayıttaki konum ayarın son
// yazılan kopyasıdır: ayar boşken eski fabrika kaydı konumunu korur, yeni fabrika ayar girilmeden açılmaz.
async function fabrikaKonumuyla<T extends NoktaGovdesi>(db: Db, govde: T, onceki: NoktaSatiri | null): Promise<T> {
  if (govde.tur !== 'fabrika') return govde;
  const ayar = await fabrikaAyari(db);
  if (ayar) return { ...govde, enlem: ayar.enlem, boylam: ayar.boylam, ...(ayar.adres === null ? {} : { adres: ayar.adres }) };
  if (onceki?.tur === 'fabrika') return { ...govde, enlem: Number(onceki.enlem), boylam: Number(onceki.boylam) };
  throw gecersiz(FABRIKA_KONUMU_AYARDA);
}
// 1289 a: bağlı noktaya seçilen adresin (yoksa merkezin) adresi ve konumu yazılır; firmada koordinatlı adres yoksa gönderilen konum kalır.
async function firmaKonumuyla<T extends NoktaGovdesi>(db: Db, govde: T): Promise<T & { adresId: number | null }> {
  const firmaId = govde.firmaId ?? null, adresId = govde.adresId ?? null;
  if (firmaId === null) return { ...govde, adresId: null };
  const konum = noktaKonumuSec((await firmaKonumlari(db, [firmaId])).get(firmaId) ?? [], adresId);
  if (adresId !== null && konum === null) throw gecersiz(ADRES_FIRMADA_YOK);
  return konum ? { ...govde, adresId, enlem: konum.enlem, boylam: konum.boylam, adres: konum.adres } : { ...govde, adresId };
}
// Alan gönderilmezse kayıttaki kalır; yeri değişen ya da fabrikaya çevrilen noktada eski yerin yolu geçersizdir, düşer.
function elleYolla(govde: NoktaGovdesi, onceki: NoktaSatiri | null) {
  const ayniYer = onceki !== null && Number(onceki.enlem).toFixed(6) === govde.enlem.toFixed(6) && Number(onceki.boylam).toFixed(6) === govde.boylam.toFixed(6);
  const eski = !ayniYer ? { elleKilometre: null, elleDakika: null } : elleYolOf(onceki);
  const yol = { elleKilometre: govde.elleKilometre === undefined ? eski.elleKilometre : govde.elleKilometre, elleDakika: govde.elleDakika === undefined ? eski.elleDakika : govde.elleDakika };
  const yazilan = govde.tur === 'fabrika' && govde.elleKilometre == null && govde.elleDakika == null ? { elleKilometre: null, elleDakika: null } : yol;
  const ihlal = elleYolIhlali(govde.tur, yazilan);
  if (ihlal) throw ihlalHatasi([ihlal]);
  return yazilan;
}
export async function noktaEkle(db: Db, gelen: NoktaGovdesi & { adres: string | null }): Promise<Nokta> {
  const yol = elleYolla(gelen, null);
  await fabrikaCakismasi(db, gelen, null);
  await firmaDenetle(db, gelen, null);
  const govde = await firmaKonumuyla(db, await fabrikaKonumuyla(db, gelen, null));
  return noktaCevabi(await sorgu.noktaEkle(db, { ...govde, ...yol, firmaId: govde.firmaId ?? null }));
}
// Kart #1323: güncelleme formun açıldığı sürümle gelir; arada değişen kayıt üzerine yazılmaz. Koşullu yazma, denetimle
// yazma arasındaki yarışı da yakalar.
export const KAYIT_DEGISTI = 'Bu kaydı siz açtıktan sonra başkası değiştirdi; yenileyip yeniden girin.';
function surumDenetle(simdiki: number, beklenen: number): void {
  if (simdiki !== beklenen) throw cakisma(KAYIT_DEGISTI);
}
function surumluYazildi<T>(satir: T | null): T {
  if (satir === null) throw cakisma(KAYIT_DEGISTI);
  return satir;
}

export async function noktaGuncelle(db: Db, id: number, govde: NoktaGovdesi & { adres: string | null; surum: number }): Promise<Nokta> {
  const onceki = await sorgu.noktaGetir(db, id);
  if (!onceki || !onceki.aktif) throw bulunamadi('Nokta bulunamadı ya da pasif.');
  surumDenetle(onceki.surum, govde.surum);
  if (fabrikaKaldirilir(onceki, govde.tur)) throw gecersiz(AKTIF_FABRIKA_KALDIRILAMAZ);
  await onayliPlanDenetle(db, { noktaId: id });
  if (fabrikayaCevrilemez(onceki.tur, govde.tur, govde.tur === 'fabrika' && await sorgu.noktaIsteKullaniliyor(db, id))) {
    throw gecersiz('Bu nokta işlerde kullanılıyor; fabrika yapılamaz.');
  }
  await fabrikaCakismasi(db, govde, id);
  await firmaDenetle(db, govde, id);
  const yazilan = await firmaKonumuyla(db, await fabrikaKonumuyla(db, govde, onceki)), yol = elleYolla(yazilan, onceki);
  return noktaCevabi(surumluYazildi(await sorgu.noktaGuncelle(db, id, govde.surum, { ...yazilan, ...yol, firmaId: yazilan.firmaId ?? null })));
}
// Açık soru 12: onaylı plandaki araç ve nokta, onay kaldırılmadan değişmez.
async function onayliPlanDenetle(db: Db, hedef: { aracId: number } | { noktaId: number }): Promise<void> {
  const ileti = onayliPlanIletisi('aracId' in hedef ? 'Araç' : 'Nokta', await sorgu.onayliPlanTarihleri(db, hedef));
  if (ileti) throw gecersiz(ileti);
}

export async function noktaPasiflestir(db: Db, id: number): Promise<Nokta> {
  const onceki = await sorgu.noktaGetir(db, id);
  if (onceki && fabrikaKaldirilir(onceki, null)) throw gecersiz(AKTIF_FABRIKA_KALDIRILAMAZ);
  if (onceki?.aktif) await onayliPlanDenetle(db, { noktaId: id });
  const satir = await sorgu.noktaPasiflestir(db, id);
  if (!satir) throw bulunamadi('Nokta bulunamadı.');
  return noktaCevabi(satir);
}

// ---------- araçlar ----------

export const ORNEK_MALIYETLER = VARSAYILAN_MALIYET;

export async function araclariListele(db: Db): Promise<Arac[]> {
  return izliListe(db, 'sevkiyat_araci', (await sorgu.araclariGetir(db)).map(aracCevabi));
}
// Benzersiz dizin yalnız genel "aynı bilgiler" iletisini verir; kullanıcı hangi alanı değiştireceğini bilsin.
async function aracCakismasiDenetle(db: Db, govde: { ad: string; plaka: string | null }, kendiId: number | null): Promise<void> {
  const c = await sorgu.aracCakismasi(db, govde.ad, govde.plaka, kendiId);
  if (c.plaka) throw cakisma(`${govde.plaka} plakası başka bir aktif araçta kayıtlı.`);
  if (c.ad) throw cakisma(`“${govde.ad}” adında aktif bir araç zaten var.`);
}
export async function aracEkle(db: Db, govde: AracGovdesi & { plaka: string | null }): Promise<Arac> {
  const ihlal = aracIhlalleri(govde); if (ihlal.length) throw ihlalHatasi(ihlal);
  await aracCakismasiDenetle(db, govde, null);
  const idariAracId = govde.idariAracId ?? null;
  if (idariAracId !== null) await bagDenetle(db, idariAracId, null);
  return aracCevabi(await sorgu.aracEkle(db, { ...govde, idariAracId }));
}
export async function aracGuncelle(db: Db, id: number, gelen: AracGovdesi & { plaka: string | null; surum: number }, oranlariKoru = false): Promise<Arac> {
  const onceki = await sorgu.aracGetir(db, id);
  if (!onceki || !onceki.aktif) throw bulunamadi('Araç bulunamadı ya da pasif.');
  const govde = oranlariKoru ? korunanOranlar(gelen, onceki) : gelen;
  const ihlal = aracIhlalleri(govde); if (ihlal.length) throw ihlalHatasi(ihlal);
  surumDenetle(onceki.surum, govde.surum);
  await onayliPlanDenetle(db, { aracId: id });
  await aracCakismasiDenetle(db, govde, id);
  // Alanı tanımayan eski ekran bağı koparmasın: gönderilmeyen bağ olduğu gibi kalır.
  const idariAracId = govde.idariAracId === undefined ? onceki.idariAracId : govde.idariAracId;
  if (idariAracId !== null && idariAracId !== onceki.idariAracId) await bagDenetle(db, idariAracId, id);
  return aracCevabi(surumluYazildi(await sorgu.aracGuncelle(db, id, govde.surum, { ...govde, idariAracId })));
}
export async function aracPasiflestir(db: Db, id: number): Promise<Arac> {
  await onayliPlanDenetle(db, { aracId: id });
  const satir = await sorgu.aracPasiflestir(db, id);
  if (!satir) throw bulunamadi('Araç bulunamadı.');
  return aracCevabi(satir);
}

// ---------- işler ----------

type IsYazmaGirdisi = IsGovdesi & { belgeNo: string | null; aciklama: string | null };

async function isNoktalariniDenetle(db: Db, girdi: IsYazmaGirdisi) {
  for (const [alan, id] of [['alisNoktasiId', girdi.alisNoktasiId], ['birakisNoktasiId', girdi.birakisNoktasiId]] as const) {
    if (id === null) continue;
    const ihlal = isNoktasiIhlali(alan, await sorgu.noktaGetir(db, id));
    if (ihlal) throw dogrulama(ihlal.ileti, ihlal.alan);
  }
  if (girdi.sabitAracId !== null) {
    const a = await sorgu.aracGetir(db, girdi.sabitAracId);
    if (!a || !a.aktif) throw dogrulama('Sabitlenen araç bulunamadı ya da pasif.', 'sabitAracId');
  }
}

export async function isEkle(db: Db, girdi: IsYazmaGirdisi): Promise<Is> {
  const ihlal = isIhlalleri(girdi); if (ihlal.length) throw ihlalHatasi(ihlal);
  await isNoktalariniDenetle(db, girdi);
  return isCevabi(await sorgu.isEkle(db, { ...girdi, istenenTarih: girdi.tarih }));
}
// İş komutları o günün planını kilitler: onay ya da plan yazımı aynı anda koşamaz; plandaki iş değişince sürüm artar.
export async function isGuncelle(db: Db, id: number, girdi: IsYazmaGirdisi & { surum: number }): Promise<Is> {
  const ihlal = isIhlalleri(girdi); if (ihlal.length) throw ihlalHatasi(ihlal);
  const onceki = await sorgu.isGetir(db, id);
  if (!onceki || onceki.iptalEdildi) throw bulunamadi('İş bulunamadı ya da iptal edilmiş.');
  surumDenetle(onceki.surum, girdi.surum);
  if (!isDuzenlenebilir(onceki.durum as IsDurumu)) throw gecersiz(DUZENLENEMEZ_IS);
  // Yapılamayıp havuza dönen iş o günün onaylı aracında geçmiş olarak durur; düzenlemeyi yalnız taslak araç etkiler.
  const plan = await sorgu.planKilitle(db, onceki.tarih), planda = plan !== null && await sorgu.isTaslaktaMi(db, plan.id, id);
  // Durağın sayısı yalnız durağından değişir. Kalemlerinden biri ayrılmışsa o sayı artık bilinmiyordur; işin kendi sayısı yazılır ve durağın
  // girişinden çıkar. Al-bırak işi durağın sayısına hiç girmez.
  const girilen = onceki.durakPaleti, durakPaletiSil = girilen !== null && (girdi.tur === 'aktarma' || girdi.paletSayisi !== null);
  if (girilen && plan && durakPaletiSil && girdi.tur !== 'aktarma' && (await planDuraklari(db, onceki.tarih, plan)).some((d) => durakPaletiGecerli(d, girilen))) {
    throw gecersiz('Palet sayısı durağın tamamı için girilmiş; günün planında durağın Palet alanından değiştirin.');
  }
  await isNoktalariniDenetle(db, girdi);
  // Formdaki tarih istenen gündür. Planda kalan iş planın gününde kalır; planından çıkan iş istenen güne döner.
  const cikar = plan !== null && planda && plandanCikarilmali({ tarih: onceki.istenenTarih, tur: onceki.tur }, girdi);
  const tarih = plan && planda && !cikar ? onceki.tarih : girdi.tarih;
  const yeni = surumluYazildi(await sorgu.isGuncelle(db, id, girdi.surum, { ...girdi, tarih, istenenTarih: girdi.tarih }, durakPaletiSil));
  if (plan && planda) {
    if (cikar) await sorgu.isiPlandanCikar(db, id);
    await sorgu.planSurumunuArtir(db, plan.id, plan.amac);
  }
  return isCevabi(cikar ? (await sorgu.isGetir(db, id))! : yeni);
}
// İrsaliye no (3348 a): yükleme anında kesilir; yoldaki işe de yazılır, tamamlanmış işte değişmez.
export async function isBelgeNoYaz(db: Db, id: number, govde: { belgeNo: string | null; surum: number }): Promise<Is> {
  const onceki = await sorgu.isGetir(db, id);
  if (!onceki || onceki.iptalEdildi) throw bulunamadi('İş bulunamadı ya da iptal edilmiş.');
  surumDenetle(onceki.surum, govde.surum);
  if (onceki.durum === 'tamamlandi') throw gecersiz('Tamamlanmış işin irsaliye numarası değişmez; önce sonucu geri alın.');
  return isCevabi(surumluYazildi(await sorgu.isBelgeNoYaz(db, id, govde.surum, govde.belgeNo)));
}
// 4935: durağın işlerine tek istekte numara. Hepsi yazılır ya da hiçbiri; ret hangi iş olduğunu söyler. Numarası değişmeyen işin sürümü artmaz.
export async function belgeNolariYaz(db: Db, istek: BelgeNolariGovdesi['isler']): Promise<Is[]> {
  const idler = istek.map((x) => x.id).sort((a, b) => a - b);
  const isler = new Map((await sorgu.isleriKilitle(db, idler)).map((i) => [i.id, i]));
  const adi = (id: number): string => isler.get(id)?.aciklama?.slice(0, 80) ?? `${String(id)} numaralı iş`;
  for (const x of istek) {
    const i = isler.get(x.id);
    if (!i || i.iptalEdildi) throw bulunamadi(`${adi(x.id)} bulunamadı ya da iptal edilmiş; hiçbir numara yazılmadı. Sayfayı yenileyin.`);
    if (i.surum !== x.surum) throw cakisma(`${adi(x.id)} bu sırada değişti; hiçbir numara yazılmadı. Sayfayı yenileyip yeniden deneyin.`);
    if (i.durum === 'tamamlandi') throw gecersiz(`${adi(x.id)} tamamlanmış, irsaliye numarası değişmez; hiçbir numara yazılmadı. Önce sonucu geri alın.`);
  }
  const kaynaklar = await sorgu.islerinKalemKaynaklari(db, idler);
  const siparisler = await urunKalemiSiparisleri(db, kaynaklar);
  const anahtarlar = new Map(kaynaklar.map((k) => [k.isId, irsaliyeAnahtari({
    kaynak: k.kaynak, firmaId: k.firmaId ?? (k.kaynak === 'urun' && k.uretimEmriId !== null ? siparisler.get(k.uretimEmriId)?.firmaId ?? null : null),
  })]));
  const ortak = ortakOlmayanNumara(istek.map((x) => ({ belgeNo: x.belgeNo, anahtar: anahtarlar.get(x.id) ?? null })));
  if (ortak !== null) throw dogrulama(`${ortak} numarası bu işlerde ortak olamaz: tek irsaliyeye yalnız aynı firmanın aynı türdeki malı girer. Ayrı numara yazın.`, 'isler');
  const sonuc: Is[] = [];
  for (const x of istek) {
    const i = isler.get(x.id)!;
    sonuc.push(isCevabi(i.belgeNo === x.belgeNo ? i : surumluYazildi(await sorgu.isBelgeNoYaz(db, x.id, x.surum, x.belgeNo))));
  }
  return sonuc;
}
// Kayıtlı planın onaysız araçlarının durakları. Al-bırak işi iki durakta geçer; kendi sayısını taşır, durağın sayısına girmez.
async function planDuraklari(db: Db, tarih: string, plan: NonNullable<Awaited<ReturnType<typeof sorgu.planKilitle>>>): Promise<Is[][]> {
  const v = await gunVerisi(db, tarih, plan), gunIsleri = new Map(v.isler.map((i) => [i.id, isCevabi(i)]));
  return v.rotalar.filter((r) => !aracOnayli(v, r.aracId)).flatMap((r) => duraklaraAyir(r.ogeler, gunIsleri)).map((d) => d.isler.filter((i) => i.tur !== 'aktarma'));
}
// 4935: palet sayısı durağa bir kez girilir, işlerin hepsine ya da hiçbirine yazılır. Durak ekrandan değil kayıtlı plandan kurulur: eksik ya da
// başka duraktan iş gelirse sayı yanlış kalemlere yazılırdı. Kilit sırası onayla aynıdır: önce günün planı, sonra işler.
export async function durakPaletiYaz(db: Db, istek: DurakPaletiGovdesi): Promise<Is[]> {
  const idler = istek.isler.map((x) => x.id).sort((a, b) => a - b);
  const ilk = await sorgu.isGetir(db, idler[0]!);
  if (!ilk || ilk.iptalEdildi) throw bulunamadi('İş bulunamadı ya da iptal edilmiş.');
  const plan = await sorgu.planKilitle(db, ilk.tarih);
  const isler = new Map((await sorgu.isleriKilitle(db, idler)).map((i) => [i.id, i]));
  if (plan !== null && !planDegistirilebilir(plan.onaylandi)) throw gecersiz('Plan onaylı; palet sayısı değişmez. Önce onayı kaldırın.');
  for (const x of istek.isler) {
    const i = isler.get(x.id);
    if (!i || i.iptalEdildi) throw bulunamadi('Duraktaki bir iş bulunamadı ya da iptal edilmiş. Sayfayı yenileyin.');
    if (i.durum === 'yolda') throw gecersiz('Araç onaylı; palet sayısı değişmez. Önce aracın onayını kaldırın.');
    if (!isDuzenlenebilir(i.durum as IsDurumu)) throw gecersiz(DUZENLENEMEZ_IS);
    if (i.surum !== x.surum || i.tarih !== ilk.tarih) throw cakisma(ARADA_DEGISTI);
  }
  const durak = plan === null ? undefined : (await planDuraklari(db, ilk.tarih, plan)).map((d) => d.map((i) => i.id)).find((d) => d.includes(idler[0]!));
  if (plan === null || durak === undefined || durak.length !== idler.length || !durak.every((id) => isler.has(id))) {
    throw dogrulama('Palet sayısı kayıtlı plandaki tek durağın bütün işlerine yazılır. Planı kaydedip sayfayı yenileyin.', 'isler');
  }
  const tek = idler.length === 1;
  const yazilan = await sorgu.durakPaletiYaz(db, idler, tek ? istek.palet : null,
    tek || istek.palet === null ? null : { grup: randomUUID(), toplam: istek.palet, kalem: idler.length });
  await sorgu.planSurumunuArtir(db, plan.id, plan.amac);
  return yazilan.sort((a, b) => a.id - b.id).map(isCevabi);
}
// 4935: ortak irsaliyenin öteki işi faturalıysa bu işin çıkışını geri almak ya da iptali durmaz, fatura elle düzeltilsin diye söylenir.
export async function ortakIrsaliyeUyarisi(db: Db, isId: number | null): Promise<string[]> {
  if (isId === null) return [];
  const sonuc = new Set<string>();
  for (const o of await sorgu.ayniIrsaliyeninIsleri(db, isId)) {
    for (const no of await acikSevkFaturaNolari(db, { isId: o.id, kalemId: null })) sonuc.add(`Aynı irsaliye (${o.belgeNo}) ${no} numarayla faturalandı; faturayı Finans'ta kontrol edin.`);
  }
  return [...sonuc];
}
export async function isIptalEt(db: Db, id: number): Promise<Is> {
  const ilk = await sorgu.isGetir(db, id);
  if (!ilk || ilk.iptalEdildi) throw bulunamadi('İş bulunamadı ya da zaten iptal edilmiş.');
  const plan = await sorgu.planKilitle(db, ilk.tarih);
  // Plan kilidinden sonra iş kilitlenip yeniden okunur (kilit sırası öteki komutlarla aynı: önce plan); arada tamamlanan iş iptal edilmez.
  const onceki = await sorgu.isKilitle(db, id);
  if (!onceki || onceki.iptalEdildi) throw bulunamadi('İş bulunamadı ya da zaten iptal edilmiş.');
  if (onceki.tarih !== ilk.tarih) throw cakisma(ARADA_DEGISTI);
  if (!isDuzenlenebilir(onceki.durum as IsDurumu)) throw gecersiz(DUZENLENEMEZ_IS);
  // Kalemler kilitli okunur: aynı anda yapılan depo çıkışı ya da iptalden önce biter ve burada görülür, ya da iptali bekler.
  const kalemler = await sorgu.isinKalemleri(db, id);
  const ihlal = isIptalIhlali(kalemler, await acikSevkFaturaNolari(db, { isId: id, kalemId: null }));
  if (ihlal) throw cakisma(ihlal);
  const planda = plan !== null && await sorgu.isTaslaktaMi(db, plan.id, id);
  if (plan && planda) { await sorgu.isiPlandanCikar(db, id); await sorgu.planSurumunuArtir(db, plan.id, plan.amac); }
  // 3429-3 F4 (Risk D1): sipariş kaleminin yükü yalnız satır hâlâ emirsiz ve sipariş onaylıysa açık kayda döner.
  const satisSatirlari = [...new Set(kalemler.flatMap((k) => (k.kaynak === 'siparis' && k.satisSiparisSatiriId !== null ? [k.satisSiparisSatiriId] : [])))]
    .sort((a, b) => a - b);
  for (const s of satisSatirlari) await sorgu.siparisKalemiKilidi(db, s);
  const gecerli = satisSatirlari.length === 0 ? [] : (await sevkEdilecekKalemler(db, satisSatirlari)).map((k) => k.siparisSatiriId);
  await sorgu.isinBekleyenleriniCoz(db, id, gecerli);
  return isCevabi((await sorgu.isIptalEt(db, id))!);
}
const ARADA_DEGISTI = 'İş bu sırada değişti; yeniden açıp deneyin.';

// Uyarı yoksa alan hiç gönderilmez; okuma cevaplarıyla aynı biçim kalır.
function uyarili<T extends object>(cevap: T, uyarilar: string[]): T & { uyarilar?: string[] } {
  return uyarilar.length ? { ...cevap, uyarilar } : cevap;
}

// Elle durum: yoldaki iş tamamlanır ya da yapılamayıp havuza döner; havuzdaki iş elle kapanır; tamamlanan yeniden açılır;
// yanlış girilen sonuç geri alınır. Sonuç işin onaylı araçtaki son durağına yazılır; o planın satırı kilitlenir.
export async function isDurumuDegistir(db: Db, id: number, govde: IsDurumuGovdesi, kisiId: number | null = null, gunluk?: Gunluk): Promise<IsCevabi> {
  const ilk = await sorgu.isGetir(db, id);
  if (!ilk || ilk.iptalEdildi) throw bulunamadi('İş bulunamadı ya da iptal edilmiş.');
  const ilkDurak = await sorgu.isinSonOnayliDuragi(db, id);
  const plan = ilkDurak ? await sorgu.planKilitle(db, ilkDurak.tarih) : null;
  // Plandan sonra iş kilitlenir; iş ve durak kilit altında yeniden okunur. Aynı işi aynı anda tamamlayan ikinci istek "zaten tamamlandı"
  // görür, ürün sevki stoğa ikinci kez yansımaz.
  const onceki = await sorgu.isKilitle(db, id);
  if (!onceki || onceki.iptalEdildi) throw bulunamadi('İş bulunamadı ya da iptal edilmiş.');
  const durak = await sorgu.isinSonOnayliDuragi(db, id);
  if (durak?.planId !== ilkDurak?.planId) throw cakisma(ARADA_DEGISTI);
  const yoldan = onceki.durum === 'yolda' && durak !== null;
  const ihlal = durumGecisiIhlali(onceki.durum as IsDurumu, govde.durum, durak?.sonuc ?? null) ?? ileriSonucIhlali(govde.durum, yoldan && durak.ileri)
    ?? yoldaOlmayanSonucIhlali(govde.durum, !yoldan || durak.yolda)
    ?? (govde.durum === 'tamamlandi' ? await teslimOncesiIhlal(db, id) : null);
  if (ihlal) throw gecersiz(ihlal);
  if (govde.durum === 'yapilamadi' || (govde.durum === 'tamamlandi' && yoldan)) await sorgu.durakSonucunuYaz(db, durak!, id, govde.durum, govde.not);
  // Yalnız yeniden yola dönen işin durağı açılır. Havuza dönen iş artık o araçta değildir: durağı sonuçsuz kalırsa iş başka araca verilemez.
  if (govde.durum === 'yolda' && durak?.sonuc) await sorgu.durakSonucunuYaz(db, durak, id, null, null);
  if (govde.durum === 'havuzda' && durak?.sonuc === 'tamamlandi') await sorgu.durakSonucunuYaz(db, durak, id, 'yapilamadi', null);
  // Elle kapatılan iş kapatıldığı günün listesine taşınır; geri alınan iş durağın gününe döner.
  const tarih = govde.durum === 'tamamlandi' && !yoldan ? govde.tarih : govde.durum === 'yolda' ? durak!.tarih : null;
  const sonucu = govde.durum === 'tamamlandi' || govde.durum === 'yapilamadi' ? kisiId : null;
  const yeni = (await sorgu.isDurumunuYaz(db, id, yeniIsDurumu(govde.durum), tarih, sonucu))!;
  // Fasona giden işin teslimi stoğa yansır (kart #1310); tamamlanan iş yeniden açılırsa yansıma geri alınır.
  const teslimDegisti = (yeni.durum === 'tamamlandi') !== (onceki.durum === 'tamamlandi');
  if (teslimDegisti) await fasonSevkiBildir(db, { fasonHareketIdleri: await sorgu.isinFasonHareketleri(db, id), teslim: yeni.durum === 'tamamlandi', kisiId });
  if (yeni.durum !== onceki.durum && (yeni.durum === 'yolda' || yeni.durum === 'tamamlandi')) await sorgu.urunFirmalariniYaz(db, [id]);
  const uyarilar = await urunSevkiBildir(db, { satirlar: await sorgu.islerinUrunSatirlari(db, [id]), onceki: onceki.durum as IsDurumu, yeni: yeni.durum as IsDurumu, kisiId });
  if (teslimDegisti) await kontrolIsTeslimi(db, id, yeni.durum === 'tamamlandi', kisiId, gunluk);
  if (yeni.durum !== onceki.durum && (yeni.durum === 'yolda' || yeni.durum === 'tamamlandi')) uyarilar.push(...await donmusFasonUyarilari(db, id));
  if (yeni.durum !== 'havuzda') return uyarili({ is: isCevabi(yeni) }, uyarilar);
  const alma = await gelmisAlmaIsleriniKapat(db, [{ is: yeni, plan }]);
  if (alma.kapanan.size === 0) return uyarili({ is: isCevabi(yeni) }, [...uyarilar, ...alma.uyarilar]);
  return uyarili({ is: isCevabi((await sorgu.isGetir(db, id))!), kapandi: true }, [...uyarilar, ...alma.uyarilar]);
}
async function donmusFasonUyarilari(db: Db, isId: number): Promise<string[]> {
  const gidisler = await sorgu.isinFasonGidisleri(db, isId);
  const donmus = await donmusFasonGidisleri(db, gidisler.map((g) => g.hareketId));
  const emirler = await emirNolari(db, varolan(gidisler.filter((g) => donmus.has(g.hareketId)).map((g) => g.uretimEmriId)));
  return [...new Set(gidisler.filter((g) => donmus.has(g.hareketId)).map((g) => fasonDonmusUyarisi(g.uretimEmriId === null ? null : emirler.get(g.uretimEmriId) ?? null)))];
}

// Faturanın bağlanacağı iş (260 a): siparişi, taşıdığı ürünün emrinin sipariş satırından okunur; ürünsüz işte ya da siparişsiz emirde null.
// İş ve kalemleri kilitlenir (iptalle aynı sıra): aynı anda yapılan iptal, taşıma değişimi ya da çıkışın geri alınması faturayla sıralanır.
export interface SevkIsiOzeti { tur: IsTuru; firmaId: number | null; siparisId: number | null; iptal: boolean }
export async function sevkIsiOzeti(db: Db, id: number): Promise<SevkIsiOzeti | null> {
  if (await sorgu.isKilitle(db, id) === null) return null;
  await sorgu.isinKalemleri(db, id);
  const is = (await sorgu.isOzeti(db, id))!;
  // 3429-3 F4: emirsiz satış kaleminde satır kalemin kendisindedir.
  const satirId = is.satisSiparisSatiriId ?? (is.uretimEmriId === null ? null : (await uretimEmriOzeti(db, is.uretimEmriId))?.siparisSatiriId ?? null);
  const siparisId = satirId === null ? null : (await siparisSatiriOzetleri(db, [satirId])).get(satirId)?.siparisId ?? null;
  return { tur: is.tur, firmaId: is.firmaId, siparisId, iptal: is.iptal };
}

// 4720: faturanın bağlanacağı, firmanın depodan aldığı kalem; işle giden, çıkmamış ya da çıkışı geri alınmış kalemde null. Kalemi kilitler.
export async function firmaSevkiOzeti(db: Db, kalemId: number): Promise<SevkIsiOzeti | null> {
  const k = await sorgu.firmaAldiKilitle(db, kalemId);
  if (k === null) return null;
  const satirId = k.satisSiparisSatiriId ?? (k.uretimEmriId === null ? null : (await uretimEmriOzeti(db, k.uretimEmriId))?.siparisSatiriId ?? null);
  const satir = satirId === null ? undefined : (await siparisSatiriOzetleri(db, [satirId])).get(satirId);
  return { tur: 'teslimat', firmaId: k.firmaId ?? satir?.firmaId ?? null, siparisId: satir?.siparisId ?? null, iptal: false };
}

// Satış faturasına sevk seçilirken (302 a): siparişin satırlarına bağlı emirlerin ürününü taşıyan teslimat işleri, iptal edilenler işaretli.
// Aynı iş birden çok emrin ürününü taşıyabilir; her emir ayrı satırdır. Siparişsiz ya da sevki olmayan siparişte boş liste.
// 3429-3 F4: emirsiz kalemin (sipariş kaynağı) işleri de gelir; onlarda emir boş, satış satırı doludur.
// 4720: firmanın depodan aldığı kalem işsizdir (isId null) ve çıkış günüyle tamamlanmış sevktir; kimliği kalemId'dir.
export interface SiparisSevki {
  isId: number | null; kalemId: number; durum: IsDurumu; tarih: string; durumZamani: string; firmaId: number | null; belgeNo: string | null; siparisId: number;
  uretimEmriId: number | null; satisSiparisSatiriId: number | null; adet: string | null; malzemeNo: number | null; iptal: boolean;
}
export async function siparisinSevkleri(db: Db, siparisId: number): Promise<SiparisSevki[]> {
  const satirlar = await siparisinSatirOzetleri(db, siparisId);
  const emirler = await siparisSatirlarininEmirleri(db, satirlar.map((s) => s.id));
  const isler = await sorgu.emirlerinIsleri(db, [...emirler.values()].flat());
  const kalemIsleri = await sorgu.siparisKalemlerininIsleri(db, satirlar.map((s) => s.id));
  return [
    ...isler.map((i) => ({ ...i, firmaId: i.firmaId ?? (i.isId === null ? satirlar[0]?.firmaId ?? null : null), siparisId, satisSiparisSatiriId: null })),
    ...kalemIsleri.map((i) => ({ ...i, siparisId, uretimEmriId: null })),
  ].sort((a, b) => a.tarih.localeCompare(b.tarih) || (a.isId ?? 0) - (b.isId ?? 0) || a.kalemId - b.kalemId);
}

// 4929: sipariş iptalinin okuması. Satırlar önce kilitlenir; depo çıkışı da satırdan başlar, ikisi aynı anda olmaz.
export async function siparisinSevkleriniKilitle(db: Db, siparisId: number): Promise<SiparisSevki[]> {
  await satisSatirlariniKilitle(db, (await siparisinSatirOzetleri(db, siparisId)).map((s) => s.id));
  return siparisinSevkleri(db, siparisId);
}

// 3429-3 F4: işe girmiş sipariş kalemi olan satış satırları (SIP-19 kilidi; kablolama.ts).
export const sevkeBagliSiparisSatirlari = (db: Db, satirIdleri: readonly number[]): Promise<ReadonlySet<number>> => sorgu.iseGirmisSiparisSatirlari(db, satirIdleri);

// 3429-3 F4: sipariş değişti (onay, geri alma, iptal, kapanış, düzenleme). Sipariş onaylı değilse ya da kalem emirsiz değilse işe
// girmemiş sipariş kalemleri kaldırılır; işteki kaleme dokunulmaz (sevkiyat işi iptal eder). Tekrarlanabilir.
export async function siparisDegistiYansit(db: Db, olay: { siparisId: number; kullanici: { id: number } }): Promise<void> {
  const satirlar = await siparisinSatirOzetleri(db, olay.siparisId);
  if (satirlar.length === 0) return;
  // Satır kilidi (Risk N1): aynı anda bırakılan kalem eski durumu görüp açılmasın.
  for (const id of satirlar.map((x) => x.id).sort((a, b) => a - b)) await sorgu.siparisKalemiKilidi(db, id);
  const kalemler = await sevkEdilecekKalemler(db, satirlar.map((s) => s.id));
  // 5818: iadenin yerine bırakılmış ama işe girmemiş adet, karar ya da iade azalınca kalkar; kalanı yeniden aday olur.
  const acik = new Map<number, number>();
  for (const x of await sorgu.siparisTakvimAdetleri(db, kalemler.flatMap((k) => (k.karsilama === 'uret' ? [k.siparisSatiriId] : [])))) acik.set(x.satirId, (acik.get(x.satirId) ?? 0) + Number(x.adet));
  const gecerli = new Set(kalemler.filter((k) => k.karsilama !== 'uret' || (acik.get(k.siparisSatiriId) ?? 0) <= Number(k.miktar) + 1e-9).map((k) => k.siparisSatiriId));
  await sorgu.siparisKalemleriniKaldir(db, satirlar.map((s) => s.id).filter((id) => !gecerli.has(id)), olay.kullanici.id);
}

// ---------- bekleme listesi (kart #1310) ----------

// 4726: ürün kaleminin depo çıkışında stoktan düşen, geri alınmamış adet (stok; kablolama.ts). Hareketi yoksa null.
export type CikanAdetCozucusu = (db: Db, uretimEmriId: number, kalemId: number) => Promise<string | null>;
let cikanAdetCozucu: CikanAdetCozucusu | null = null;
export function cikanAdetCozucusuKaydet(cozucu: CikanAdetCozucusu | null): void { cikanAdetCozucu = cozucu; }
export const kalemdenCikanAdet: CikanAdetCozucusu = (db, uretimEmriId, kalemId) => cikanAdetCozucu?.(db, uretimEmriId, kalemId) ?? Promise.resolve(null);

// Biten emrin ürünü Tüm işlerde hazır kalem olur (960): sevkiyata serbest bırakılınca bekleme listesine düşer. Emir bitmeden önceden
// bırakılmışsa (kalemin adedi boş) adet yazılır ve kalem kendiliğinden düşer. Sağlamı olmayan emir gönderilecek bir şey taşımaz.
// 4726: emir bitmeden parçası depodan çıkmışsa çıkan kalem çıkan adediyle kalır, kalan yük yeni kalemde bekler. Çıkan adedi yazılmamış
// kalemde (bu kuraldan önce çıkmış) adet stok hareketinden okunur; hareket yoksa çıkan bilinmez, bütün sağlam onundur.
// 4695: adedi yazılmış kalemi olan emir yeniden bitmiştir; yalnız fark yazılır.
export async function emirBittiYansit(db: Db, olay: EmirBittiOlayi): Promise<void> {
  const emir = await uretimEmriOzeti(db, olay.uretimEmriId);
  // 5818: müşteriden dönenin yerine açılan emrin ürünü siparişin satırından gider, ikinci kez listelenmez.
  if (emir === null || (await iadeYerineKalemleri(db, [emir.id])).size > 0) return;
  const istenenTarih = emir.teslim === null ? null : emir.teslim.slice(0, 10);
  const kalemler = await sorgu.emrinUrunKalemleri(db, emir.id);
  for (const k of kalemler.filter((x) => x.cikti && x.adet === null)) {
    k.adet = await cikanAdetCozucu?.(db, emir.id, k.id) ?? (olay.saglamAdet > 0 ? String(olay.saglamAdet) : null);
    if (k.adet !== null) await sorgu.kalemAdediYaz(db, k.id, k.adet);
  }
  const bekleyen = kalemler.find((k) => !k.cikti && k.adet === null);
  if (bekleyen !== undefined) {
    const kalan = kalanSevk(String(olay.saglamAdet), kalemler);
    if (kalan !== null) await sorgu.kalemHazir(db, bekleyen.id, kalan, istenenTarih);
    return;
  }
  const ilk = kalemler[0];
  if (ilk !== undefined) {
    const f = urunKalemiFarki(kalemler, String(olay.saglamAdet));
    for (const k of f.adetler) await (k.adet === null ? sorgu.bekleyeniKaldir(db, k.id, olay.kisiId) : sorgu.kalemAdediYaz(db, k.id, k.adet));
    if (f.yeni !== null) await sorgu.kalanKalemiAc(db, ilk.id, f.yeni);
    return;
  }
  if (olay.saglamAdet <= 0) return;
  await sorgu.bekleyenEkle(db, {
    kaynak: 'urun', yon: 'gidis', uretimEmriId: emir.id, fasonHareketId: null, talepId: null, firmaId: null, malzemeNo: emir.malzemeNo,
    adet: String(olay.saglamAdet), istenenTarih, isId: null, serbest: null,
  });
}

// Fasona gönderim fabrikadan firmaya teslimat işi olarak gönderim gününün havuzuna düşer. Yük bilinmez ve boş yazılır, planlayıcı
// düzeltir. Firmanın sevkiyat noktası yoksa iş açılmaz, gönderim bekleme listesinde durur; gönderim reddedilmez. Dönüş iş açmaz:
// dönüş, mal geldikten sonra girilir. Üretim akışından yazılan gidiş kendiliğinden serbest bırakılmış sayılır.
export async function fasonHareketiYansit(db: Db, olay: FasonHareketiOlayi): Promise<void> {
  const h = await fasonHareketiOzeti(db, olay.hareketId);
  if (h?.yon === 'donus') {
    await sorgu.fasonKalemleriniKapat(db, h.isEmriId, olay.kisiId, 'donus');
    return;
  }
  if (h === null || h.yon !== 'gidis' || h.adet <= 0) return;
  // Depo çıkışının yazdığı gidiş: kalem zaten var (Tüm işlerden bırakıldı, tetiklendi); yalnız hareketi bağlanır.
  if (olay.sevkKalemiId !== null) {
    await sorgu.fasonHareketiBagla(db, olay.sevkKalemiId, h.id, h.adet, olay.kisiId);
    return;
  }
  // 4315: gidiş Üretim akışından yazıldı; satın almanın alımla açtığı gidiş kalemi kalkar (ikinci gidiş doğmaz), alım beklemez.
  await sorgu.alimGidisleriniKaldir(db, olay.kisiId, { isEmriId: h.isEmriId });
  // Firması seçilmeden giden parçanın taşınacağı yer bilinmez: iş ve kalem açılmaz (5382).
  if (olay.geriyeDonuk === true || h.firmaId === null) return;
  const emir = await uretimEmriOzeti(db, h.uretimEmriId);
  const noktaId = (await sorgu.firmaNoktalari(db, [h.firmaId])).get(h.firmaId) ?? null;
  let isId: number | null = null;
  if (noktaId !== null) {
    const tarih = await sorgu.bugun(db);
    isId = (await sorgu.isEkle(db, {
      ...FASON_ISI, tarih, birakisNoktasiId: noktaId, belgeNo: emir?.emirNo ?? null, aciklama: `Fasona gönderim · ${String(h.adet)} adet`,
    })).id;
  }
  await sorgu.bekleyenEkle(db, {
    kaynak: 'fason', yon: 'gidis', uretimEmriId: h.uretimEmriId, fasonHareketId: h.id, talepId: null, firmaId: h.firmaId, malzemeNo: emir?.malzemeNo ?? null,
    adet: String(h.adet), istenenTarih: null, isId, isEmriId: h.isEmriId, serbest: { tasima: 'biz', yer: 'otomatik', kisiId: olay.kisiId, erken: null },
  });
}
// 4410: fason gidişi düzeltildi: gidişin çıkmamış kalemi net adede iner (net 0: kalkar). Çıkmış kaleme dokunulmaz; belge eski adedi
// taşır, olay işaretlenir (düzelten uyarı ve sevkiyat bildirimi yazar).
export async function fasonGidisiDuzeltildiYansit(db: Db, olay: { gidisHareketId: number; net: number; kisiId: number; kalemCikmis?: boolean }): Promise<void> {
  for (const k of await sorgu.gidisKalemleriKilitle(db, olay.gidisHareketId)) {
    if (k.cikmis) { olay.kalemCikmis = true; continue; }
    await sorgu.gidisKalemiDuzelt(db, k.id, olay.net, olay.kisiId);
  }
}
// 4037: fason adımı tamamlandı; adımın işe çevrilmemiş sevkiyat kalemleri kapanır.
export async function fasonTamamlandiYansit(db: Db, olay: FasonTamamlandiOlayi): Promise<void> {
  await sorgu.fasonKalemleriniKapat(db, olay.isEmriId, olay.kisiId, 'hepsi');
}
const FASON_ISI = {
  tur: 'teslimat', alisNoktasiId: null, agirlikKilogram: null, paletSayisi: null, durakSuresiDakika: null,
  alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, sabitAracId: null,
} as const;

// Talebin siparişi firmadan alım olarak bekler (kart #1310): satırlar talebin alım listesine eşitlenir. İşe çevrilmiş satıra dokunulmaz
// (iş sevkiyatın kaydıdır); listeden çıkan firmanın bekleyen satırı kaldırılır, günü değişenin günü yazılır. Teslim yöntemi kalemin
// taşımasıdır (959 b): "firma getirir" kalemi kaldırmaz, taşıması firma olur; son yazan satın almadır.
// 4068: fason sipariş satırının alımı satırla eşleşir ve emir, kart, adet taşır. Firmanın işe çevrilmiş satırsız (eski) alımı varsa o
// firmanın fason alımı yeniden açılmaz: yük zaten iştedir.
type TasimaliAlim = AlimOlayi['alimlar'][number] & { tasima?: Tasima };
// Fason alımı satırıyla eşleşir. Firma alımı aynı firmanın, fason adımı taşımayan kaydıyla eşleşir (Tüm işler'den satırla açılan alım
// dahil); satırı silinmiş eski fason kaydı firma alımına geçmez, kaldırılır.
const alimEsleyici = (alimlar: readonly TasimaliAlim[]) => {
  const fasonSatirlari = new Set(alimlar.flatMap((a) => (a.siparisSatiriId === undefined ? [] : [a.siparisSatiriId])));
  return (a: TasimaliAlim, sat: sorgu.TalepAlimSatiri): boolean => (a.siparisSatiriId !== undefined
    ? a.siparisSatiriId === sat.siparisSatiriId
    : a.firmaId === sat.firmaId && sat.isEmriId === null && (sat.siparisSatiriId === null || !fasonSatirlari.has(sat.siparisSatiriId)));
};
const alimAlanlari = (a: TasimaliAlim) => ({
  uretimEmriId: a.uretimEmriId ?? null, isEmriId: a.isEmriId ?? null, malzemeNo: a.malzemeNo ?? null, adet: a.adet ?? null,
});
// Uygulanan parçası yazılmamış fason kaleminde dönen parça emrin parçasıdır.
async function emirParcasiyla(db: Db, alimlar: readonly TasimaliAlim[]): Promise<TasimaliAlim[]> {
  const sonuc: TasimaliAlim[] = [];
  for (const a of alimlar) {
    sonuc.push(a.malzemeNo != null || a.uretimEmriId == null ? a : { ...a, malzemeNo: (await uretimEmriOzeti(db, a.uretimEmriId))?.malzemeNo ?? null });
  }
  return sonuc;
}
export async function alimYansit(db: Db, olay: AlimOlayi): Promise<void> {
  const alimlar: readonly TasimaliAlim[] = await emirParcasiyla(db, olay.alimlar);
  const satirlar = await sorgu.talebinAlimlari(db, olay.talepId);
  const alimEsler = alimEsleyici(alimlar);
  for (const sat of satirlar) {
    if (sat.isId !== null) continue;
    const alim = alimlar.find((a) => alimEsler(a, sat));
    if (alim === undefined) {
      await sorgu.bekleyeniKaldir(db, sat.id, olay.kisiId);
      if (sat.gidisBekleyenId !== null) await sorgu.alimGidisleriniKaldir(db, olay.kisiId, { gidisIdleri: [sat.gidisBekleyenId] });
      continue;
    }
    if (alim.istenenTarih !== sat.istenenTarih) await sorgu.bekleyenTarihiYaz(db, sat.id, alim.istenenTarih);
    const alan = alimAlanlari(alim);
    if (alim.siparisSatiriId !== undefined && (alan.uretimEmriId !== sat.uretimEmriId || alan.isEmriId !== sat.isEmriId || alan.malzemeNo !== sat.malzemeNo
      || (alan.adet === null ? sat.adet !== null : sat.adet === null || Number(alan.adet) !== Number(sat.adet)))) {
      await sorgu.bekleyenAlimiYaz(db, sat.id, alan);
    }
    const tasima = alim.tasima ?? 'biz';
    if (sat.tasima !== tasima) await tasimaDegistir(db, olay.kisiId, sat.id, tasima, 'satin-alma');
  }
  const eskiIstekiler = new Set(satirlar.filter((x) => x.isId !== null && x.siparisSatiriId === null && x.isEmriId === null).map((x) => x.firmaId));
  for (const a of alimlar.filter((x) => !satirlar.some((sat) => alimEsler(x, sat)))) {
    if (a.siparisSatiriId !== undefined && eskiIstekiler.has(a.firmaId)) continue;
    const alan = alimAlanlari(a);
    const gidisBekleyenId = alan.isEmriId === null || a.siparisSatiriId === undefined ? null
      : await fasonAlimininGidisi(db, { isEmriId: alan.isEmriId, firmaId: a.firmaId });
    await sorgu.bekleyenEkle(db, {
      kaynak: 'alim', yon: 'gelis', uretimEmriId: alan.uretimEmriId, fasonHareketId: null, talepId: olay.talepId, firmaId: a.firmaId, malzemeNo: alan.malzemeNo,
      adet: alan.adet, istenenTarih: a.istenenTarih, isId: null, isEmriId: alan.isEmriId, siparisSatiriId: a.siparisSatiriId ?? null, gidisBekleyenId,
      serbest: { tasima: a.tasima ?? 'biz', yer: 'satin-alma', kisiId: olay.kisiId, erken: null },
    });
  }
}

const varolan = <T>(x: readonly (T | null)[]): T[] => x.filter((y): y is T => y !== null);

// 4734: kaydında firması olmayan ürün kalemi emrin siparişindeki müşteriyle okunur; noktası da onunkidir.
async function musteriliSatirlar<T extends { kaynak: string; uretimEmriId: number | null; firmaId: number | null }>(db: Db, satirlar: readonly T[]): Promise<T[]> {
  const siparisler = await urunKalemiSiparisleri(db, satirlar.filter((b) => b.firmaId === null));
  return satirlar.map((b) => (b.firmaId !== null || b.kaynak !== 'urun' || b.uretimEmriId === null ? b : { ...b, firmaId: siparisler.get(b.uretimEmriId)?.firmaId ?? null }));
}

export async function bekleyenleriListele(db: Db): Promise<Bekleyen[]> {
  const bekleyenler = await sorgu.acikBekleyenler(db);
  // 4767, 4769: dönüşü ya da malı kabul edilmiş kaleme araç planlanmaz.
  const kabuller = await gelenKabulleri(db, bekleyenler);
  const kapsanan = await gonderimleKapsananAlimlar(db, bekleyenler);
  const satirlar = await musteriliSatirlar(db, bekleyenler.filter((b) => kabuller.get(b.id)?.tamam !== true && !kapsanan.has(b.id)));
  const emirler = await emirNolari(db, varolan(satirlar.map((b) => b.uretimEmriId)));
  const malzemeler = await malzemeAdlari(db, varolan(satirlar.map((b) => b.malzemeNo)));
  const kartlar = await malzemeOzetleri(db, varolan(satirlar.map((b) => b.malzemeNo)));
  const firmaIdleri = varolan(satirlar.map((b) => b.firmaId));
  const firmalar = await firmaAdlari(db, firmaIdleri);
  const noktalar = await sorgu.firmaNoktalari(db, firmaIdleri);
  const talepler = await talepNolari(db, varolan(satirlar.map((b) => b.talepId)));
  return satirlar.map((b) => ({
    id: b.id, kaynak: b.kaynak, yon: b.yon, uretimEmriId: b.uretimEmriId, emirNo: b.uretimEmriId === null ? null : emirler.get(b.uretimEmriId) ?? null,
    talepId: b.talepId, talepNo: b.talepId === null ? null : talepler.get(b.talepId) ?? null, malzemeNo: b.malzemeNo, malzemeAd: b.malzemeNo === null ? null : malzemeler.get(b.malzemeNo) ?? null,
    firmaId: b.firmaId, firmaAd: b.firmaId === null ? b.yerMetni : firmalar.get(b.firmaId) ?? null,
    noktaId: b.firmaId === null ? b.noktaId : noktalar.get(b.firmaId) ?? null,
    adet: b.adet, birim: b.malzemeNo === null ? null : kartlar.get(b.malzemeNo)?.birim ?? null,
    istenenTarih: b.istenenTarih, hazirZamani: b.hazirZamani, aciklama: b.aciklama,
  }));
}

// Okutulan ürünün sevkleri (kart #96): panel emri (lot okutulduysa) ya da kartı verir; ikisi birden ya da hiçbiri verilmez.
export async function urunSevkleri(db: Db, s: { uretimEmriId?: number | undefined; malzemeNo?: number | undefined }): Promise<UrunSevki[]> {
  if ((s.uretimEmriId === undefined) === (s.malzemeNo === undefined)) throw dogrulama('Emir ya da kart verilir, ikisi birden değil.', 'uretimEmriId');
  const satirlar = await musteriliSatirlar(db, (await sorgu.okutulanSevkler(db, { uretimEmriId: s.uretimEmriId ?? null, malzemeNo: s.malzemeNo ?? null })).map((b) => ({ ...b, kaynak: 'urun' })));
  const emirler = await emirNolari(db, varolan(satirlar.map((b) => b.uretimEmriId)));
  const malzemeler = await malzemeAdlari(db, varolan(satirlar.map((b) => b.malzemeNo)));
  const firmalar = await firmaAdlari(db, varolan(satirlar.map((b) => b.firmaId)));
  return satirlar.map((b) => ({
    bekleyenId: b.bekleyenId, uretimEmriId: b.uretimEmriId, emirNo: b.uretimEmriId === null ? null : emirler.get(b.uretimEmriId) ?? null,
    malzemeAd: b.malzemeNo === null ? null : malzemeler.get(b.malzemeNo) ?? null, adet: b.adet, firmaAd: b.firmaId === null ? null : firmalar.get(b.firmaId) ?? null,
    is: b.isId === null || b.durum === null || b.tarih === null ? null : { id: b.isId, tarih: b.tarih, durum: b.durum, belgeNo: b.belgeNo },
  }));
}

const BEKLEYEN_KAPALI = 'Bu kayıt işe çevrilmiş ya da listeden kaldırılmış.';
const BEKLEYEN_CIKTI = 'Bu ürün depodan çıktı; yeniden sevk edilmez. Yanlışsa önce depoda çıkışı geri alın.';
const BEKLEYEN_FIRMADA = 'Bu kalemi firma taşıyor; araçla göndermek için önce taşımasını "Biz götürürüz" yapın.';

// 4720: depodan çıkmış kalem yeniden açılmaz; işe çevrilse, bölünse ya da kaldırılsa ürün ikinci kez sevk edilebilirdi.
async function acikBekleyen(db: Db, id: number): Promise<sorgu.BekleyenSatiri> {
  const b = await sorgu.bekleyenKilitle(db, id);
  if (b === null) throw bulunamadi('Bekleyen kayıt bulunamadı.');
  if (b.isId !== null || b.kaldirildi !== null) throw cakisma(BEKLEYEN_KAPALI);
  if (b.depoZamani !== null) throw cakisma(BEKLEYEN_CIKTI);
  return b;
}

// İşe çevirme: planlayıcının verdiği tarih, nokta ve yükle iş açılır, kayıt işe bağlanır ve listeden düşer.
export async function bekleyeniIseCevir(db: Db, id: number, girdi: IsYazmaGirdisi): Promise<Is> {
  if ((await acikBekleyen(db, id)).tasima === 'firma') throw cakisma(BEKLEYEN_FIRMADA);
  const is = await isEkle(db, girdi);
  await sorgu.bekleyeniIseBagla(db, id, is.id);
  return is;
}

// Kısmi sevk (261 a): açık ürün ya da sipariş kaydından verilen adet ayrı kayda geçer; iki kayıt ayrı işlere çevrilebilir.
export async function bekleyeniBol(db: Db, id: number, govde: BekleyenBolGovdesi): Promise<BekleyenBolCevabi> {
  const b = await acikBekleyen(db, id);
  const birim = b.kaynak === 'siparis' && b.malzemeNo !== null ? (await malzemeOzetleri(db, [b.malzemeNo])).get(b.malzemeNo)?.birim ?? null : null;
  const ihlal = bolmeIhlali(b, govde.adet, birim);
  if (ihlal) throw gecersiz(ihlal);
  return { id, yeniId: await sorgu.bekleyeniBol(db, id, govde.adet) };
}

// İşe çevrilmeden kaldırma (ör. müşteri kendisi aldı); kaldıran kişi yazılır.
export async function bekleyeniKaldir(db: Db, id: number, kisiId: number): Promise<{ id: number }> {
  const b = await acikBekleyen(db, id);
  if (emirsizDonusMu(b)) throw cakisma(EMIRSIZ_DONUS_KALKMAZ);
  // 4731: çıkmamış fason gönderiminden vazgeçilince beklenen dönüşü de kalkar.
  const donus = emirsizFasonMu(b) ? (await sorgu.kalemleriKilitle(db, (await sorgu.donusleri(db, [id])).map((d) => d.id)))[0] : undefined;
  if (donus !== undefined && donus.isId !== null) throw cakisma(EMIRSIZ_DONUS_ISTE);
  await sorgu.bekleyeniKaldir(db, id, kisiId);
  if (donus !== undefined) await sorgu.bekleyeniKaldir(db, donus.id, kisiId);
  return { id };
}

// ---------- gün planı ----------

export interface OncekiSefer { arac: sorgu.PlanAraciSatiri; isler: { isId: number; sonuc: 'tamamlandi' | 'yapilamadi' | null }[] }
export interface GunVerisi {
  tarih: string; plan: PlanSatiri | null; fabrika: NoktaSatiri | null; noktalar: NoktaSatiri[]; araclar: AracSatiri[]; isler: IsSatiri[];
  // O gün elle kapatılan işler: listede görünür, plana girmez.
  kapali: IsSatiri[];
  rotalar: PlanRotasiGirdisi[];
  // Onayda kaydedilen saatler (dakika, planın günü 00:00'dan); ogeler ile hizalı, taslakta null.
  onaySaatleri: Map<number, ({ varis: number; ayrilis: number } | null)[]>;
  sonuclar: sorgu.DurakSonucuSatiri[];
  // Önceki günlerin onaylı seferinden bu güne sarkan araçlar; dakika fabrikaya yaklaşık dönüştür, bu günün başından.
  donmemis: Map<number, { tarih: string; dakika: number }>;
  // Plandaki araçların onayı, şoförü, çıkış saati ve yola çıkışı; kisiler yalnız bu satırlarda adı geçenlerdir.
  seferler: Map<number, sorgu.PlanAraciSatiri>;
  // Aynı gün dönmüş seferler, son seferden öncekiler; oncekiDonus fabrikaya yaklaşık dönüştür (dakika).
  oncekiler: OncekiSefer[];
  oncekiDonus: Map<number, number>;
  kisiler: Map<number, { id: number; ad: string; aktif: boolean; yok: boolean }>;
  depoBekleyen: Map<number, number>;
  // İdari İşler'e bağlı araçların o günkü durumu.
  idari: Map<number, IdariDurum>;
}

const aracOnayi = (v: GunVerisi, aracId: number): string | null => v.seferler.get(aracId)?.onaylandi ?? null;
export const aracOnayli = (v: GunVerisi, aracId: number): boolean => aracOnayi(v, aracId) !== null;
// Son seferin bütün işlerinin sonucu girildi: araç dönmüştür, yeni sefere çıkabilir. Sonucu girilip iptal edilen iş rotada yoktur; tek iş oysa
// araç yine dönmüştür.
export const aracDondu = (v: GunVerisi, aracId: number): boolean => {
  const isler = v.rotalar.filter((r) => r.aracId === aracId).flatMap((r) => r.ogeler.flatMap((o) => ('isId' in o ? [o.isId] : [])));
  return (v.seferler.get(aracId)?.yolaCikis ?? null) !== null && v.sonuclar.some((s) => s.aracId === aracId) && isler.every((id) => v.sonuclar.some((s) => s.aracId === aracId && s.isId === id));
};
// Araçta götürülemeyen iş havuza döner; durağı onaylı araçta geçmiş olarak kalır ve iş yeniden araç bekler.
const birakilanIsler = (v: GunVerisi, aracId: number): Set<number> => new Set(v.sonuclar.filter((s) => s.aracId === aracId && s.sonuc === 'yapilamadi').map((s) => s.isId));
export const aractakiIsler = (v: GunVerisi, aracId: number): number[] => {
  const birakilan = birakilanIsler(v, aracId);
  return v.rotalar.filter((r) => r.aracId === aracId).flatMap((r) => r.ogeler.flatMap((o) => ('araDonus' in o || birakilan.has(o.isId) ? [] : [o.isId])));
};

async function seferKisileri(db: Db, tarih: string, seferler: readonly sorgu.PlanAraciSatiri[]): Promise<GunVerisi['kisiler']> {
  const idler = varolan(seferler.flatMap((s) => [s.soforKisiId, s.yolaCikaranKisiId]));
  if (idler.length === 0) return new Map();
  const adlar = await kisiAdlari(db, idler), aktif = new Set((await kisiSecenekleri(db)).map((k) => k.id)), izinli = new Set(await izinliKisiler(db, tarih));
  return new Map([...adlar].map(([id, ad]) => [id, { id, ad, aktif: aktif.has(id), yok: izinli.has(id) }]));
}

// Yerden fabrikaya yaklaşık yol (dakika); fabrikanın konumu yoksa null.
function donusYolu(noktalar: readonly NoktaSatiri[], araclar: readonly AracSatiri[]): ((aracId: number, noktaId: number) => number) | null {
  const konum = (n: NoktaSatiri): [number, number] => [Number(n.boylam), Number(n.enlem)], fabrika = noktalar.find((n) => n.tur === 'fabrika' && n.aktif);
  if (fabrika === undefined) return null;
  return (aracId, noktaId) => {
    const nokta = noktalar.find((n) => n.id === noktaId)!;
    return nokta.elleDakika ?? yaklasikAyak(konum(nokta), konum(fabrika)).dakika / ARAC_HIZ_KATSAYISI[araclar.find((a) => a.id === aracId)!.tur as AracTuru];
  };
}
// Dönüş = son durağın onaydaki ayrılışı + o yerden fabrikaya yaklaşık yol; gün içinde biten sefer sarkmaz.
function donusleriTahminEt(seferler: readonly sorgu.AcikSeferSatiri[], noktalar: readonly NoktaSatiri[], araclar: readonly AracSatiri[]): GunVerisi['donmemis'] {
  const donusler: GunVerisi['donmemis'] = new Map(), yol = donusYolu(noktalar, araclar);
  if (yol === null) return donusler;
  for (const s of seferler) {
    const dakika = s.ayrilis + yol(s.aracId, s.noktaId);
    if (dakika > (donusler.get(s.aracId)?.dakika ?? 0)) donusler.set(s.aracId, { tarih: s.tarih, dakika });
  }
  return donusler;
}
// Bir önceki seferin son durağından dönüş. Son sonuç aynı gün hesaplanandan erken yazıldıysa araç da erken dönmüştür.
function oncekiDonusler(onceki: readonly sorgu.PlanAraciSatiri[], duraklar: readonly sorgu.PlanDuragiSatiri[], isler: ReadonlyMap<number, IsSatiri>, yol: ReturnType<typeof donusYolu>): Map<number, number> {
  const donusler = new Map<number, number>();
  for (const s of onceki) {
    const son = duraklar.filter((x) => x.aracId === s.aracId && x.seferNo === s.seferNo && x.isId !== null && x.tahminiAyrilis !== null).at(-1), is = son === undefined ? undefined : isler.get(son.isId!);
    const nokta = is === undefined ? null : son!.alis ? is.alisNoktasiId : is.birakisNoktasiId;
    if (nokta === null || yol === null) continue;
    const sonuc = Math.max(...duraklar.filter((x) => x.aracId === s.aracId && x.seferNo === s.seferNo).map((x) => x.sonucDakika ?? -1));
    donusler.set(s.aracId, (sonuc >= 0 ? Math.min(sonuc, son!.tahminiAyrilis!) : son!.tahminiAyrilis!) + yol(s.aracId, nokta));
  }
  return donusler;
}

export async function gunVerisi(db: Db, tarih: string, plan: PlanSatiri | null): Promise<GunVerisi> {
  // Tek bağlantıda sorgular sırayla: aynı bağlantıya eşzamanlı sorgu gönderilmez.
  const noktalar = await noktalariOku(db), araclar = await sorgu.araclariGetir(db), isler = await sorgu.gununIsleri(db, tarih);
  const gecerliIs = new Set(isler.map((i) => i.id));
  let rotalar: PlanRotasiGirdisi[] = [];
  const onaySaatleri = new Map<number, ({ varis: number; ayrilis: number } | null)[]>();
  const tumSeferler = plan ? await sorgu.planSeferleri(db, plan.id) : [], durak = plan ? await sorgu.planDuraklari(db, plan.id) : [];
  const planArac = [...new Map(tumSeferler.map((a) => [a.aracId, a])).values()], sonSefer = new Map(planArac.map((a) => [a.aracId, a.seferNo]));
  if (plan) {
    rotalar = planArac.map((planAraci) => {
      // Günün geçerli işi olmayan satır (iptal ya da gün değişikliği) ve kalan anlamsız ara dönüşler ayıklanır.
      const satirlar = durak.filter((d) => d.aracId === planAraci.aracId && d.seferNo === planAraci.seferNo && (d.isId === null || gecerliIs.has(d.isId)));
      const ogeler = araDonusleriTemizle(satirlar.map((d) => (d.isId === null ? { araDonus: true as const } : { isId: d.isId, alis: d.alis! })));
      if (planAraci.onaylandi !== null) onaySaatleri.set(planAraci.aracId, satirlar.map((d) => (d.tahminiVaris === null || d.tahminiAyrilis === null ? null : { varis: d.tahminiVaris, ayrilis: d.tahminiAyrilis })));
      return { aracId: planAraci.aracId, kilitli: planAraci.kilitli, ogeler };
    });
  }
  // Taslakta pasif aracın rotası gösterilmez (işleri bekleyene düşer); onaylı araç kalır.
  const onayliAraclar = new Set(planArac.filter((a) => a.onaylandi !== null).map((a) => a.aracId));
  const gorunenAraclar = araclar.filter((a) => a.aktif || onayliAraclar.has(a.id));
  const gorunenIdler = new Set(gorunenAraclar.map((a) => a.id));
  rotalar = rotalar.filter((r) => gorunenIdler.has(r.aracId));
  const tumSonuclar = plan ? await sorgu.planSonuclari(db, plan.id) : [], sonuclar = tumSonuclar.filter((s) => s.seferNo === sonSefer.get(s.aracId));
  const oncekiler = tumSeferler.filter((s) => s.seferNo !== sonSefer.get(s.aracId)).map((arac): OncekiSefer => ({
    arac, isler: [...new Set(varolan(durak.filter((x) => x.aracId === arac.aracId && x.seferNo === arac.seferNo).map((x) => x.isId)))]
      .map((isId) => ({ isId, sonuc: tumSonuclar.find((s) => s.aracId === arac.aracId && s.seferNo === arac.seferNo && s.isId === isId)?.sonuc ?? null })),
  }));
  // Önceki seferde götürülen iş yeniden planlanmaz.
  const goturulen = new Set(oncekiler.flatMap((o) => o.isler.filter((i) => i.sonuc !== 'yapilamadi').map((i) => i.isId)));
  // Elle kapatılıp hiçbir araçta olmayan iş planlanmaz (hesaba ve dağıtmaya girmez).
  const birakilan = new Set(sonuclar.filter((s) => s.sonuc === 'yapilamadi').map((s) => `${String(s.aracId)}|${String(s.isId)}`));
  const rotadaki = new Set(rotalar.flatMap((r) => r.ogeler.flatMap((o) => ('araDonus' in o || birakilan.has(`${String(r.aracId)}|${String(o.isId)}`) ? [] : [o.isId]))));
  const planlanabilir = isler.filter((i) => rotadaki.has(i.id) || (i.durum !== 'tamamlandi' && !goturulen.has(i.id)));
  return {
    tarih, plan, fabrika: noktalar.find((n) => n.tur === 'fabrika' && n.aktif) ?? null, noktalar, araclar: gorunenAraclar,
    isler: planlanabilir, kapali: isler.filter((i) => !rotadaki.has(i.id) && (i.durum === 'tamamlandi' || goturulen.has(i.id))), rotalar, onaySaatleri, sonuclar,
    donmemis: donusleriTahminEt(await sorgu.acikSeferler(db, tarih), noktalar, araclar),
    idari: await idariDurumlar(db, gorunenAraclar, tarih),
    seferler: new Map(planArac.map((a) => [a.aracId, a])), kisiler: await seferKisileri(db, tarih, tumSeferler), oncekiler,
    oncekiDonus: oncekiDonusler(tumSeferler.filter((s) => s.seferNo + 1 === sonSefer.get(s.aracId)), durak, new Map(isler.map((i) => [i.id, i])), donusYolu(noktalar, araclar)),
    depoBekleyen: new Map(plan && onayliAraclar.size > 0 ? (await sorgu.depoBekleyenSayilari(db, plan.id)).map((x) => [x.aracId, x.sayi]) : []),
  };
}

// Kendiliğinden dağıtma şoförü seçilmemiş ya da İdari İşler'de kapalı araca iş vermez; onun rotası kilitli gibi olduğu yerde kalır.
export function atlananAraclar(v: GunVerisi): { idler: number[]; nedeni: (neden: string) => string } {
  const soforsuz = v.araclar.filter((a) => v.seferler.get(a.id)?.soforKisiId == null);
  if (soforsuz.length > 0 && soforsuz.length === v.araclar.length) throw gecersiz(SOFORSUZ_DAGITIM);
  const engelli = v.araclar.flatMap((a) => { const engel = v.idari.get(a.id)?.engel ?? null; return engel === null || aracOnayli(v, a.id) ? [] : [{ ...a, engel }]; });
  const idler = [...new Set([...soforsuz, ...engelli].map((a) => a.id))];
  if (engelli.length > 0 && v.araclar.every((a) => idler.includes(a.id) || aracOnayli(v, a.id))) throw gecersiz(`${KAPALI_DAGITIM} ${[...engelli.map((a) => `${a.ad}: ${a.engel}`), ...v.araclar.filter((a) => aracOnayli(v, a.id)).map((a) => `${a.ad}: onaylı`)].join('; ')}.`);
  const not = (soforsuz.length === 0 ? '' : ` Şoförü seçilmediği için atlanan: ${soforsuz.map((a) => a.ad).join(', ')}.`)
    + (engelli.length === 0 ? '' : ` Seçilemediği için atlanan: ${engelli.map((a) => `${a.ad} (${a.engel})`).join(', ')}.`);
  return { idler, nedeni: (neden) => (not === '' ? neden : `${neden.replace(/\.$/, '')}.${not}`) };
}
export const KAPALI_DAGITIM = 'İş verilebilecek araç yok; işler kendiliğinden dağıtılamıyor.';
export const SOFORSUZ_DAGITIM = 'Hiçbir araca şoför seçilmemiş; işler kendiliğinden dağıtılamıyor. Önce şoför seçin ya da aracı seçerek verin.';

// Onaylı araçta götürülemeyen iş aynı gün başka araca girebilir; onaylı aracın rotası o işin kopyasıyla hesaplanır ki çözücü tek işi iki araçta görmesin.
const KOPYA_AYRACI = '@';
export const cozucuIsNo = (anahtar: string): number => Number(anahtar.split(KOPYA_AYRACI)[0]);
const kopyaMi = (anahtar: string): boolean => anahtar.includes(KOPYA_AYRACI);
function cozucuGirdisi(v: GunVerisi) {
  const kopyalar: CozucuIsi[] = [], tum = new Map([...v.isler, ...v.kapali].map((i) => [i.id, i]));
  const baslangic = v.rotalar.map((r) => {
    const birakilan = birakilanIsler(v, r.aracId), kopya = (id: number) => `${String(id)}${KOPYA_AYRACI}${String(r.aracId)}`;
    for (const id of birakilan) if (r.ogeler.some((o) => 'isId' in o && o.isId === id)) kopyalar.push({ ...cozucuIsi(tum.get(id)!), anahtar: kopya(id) });
    return { arac: String(r.aracId), ogeler: cozucuOgeleri(r.ogeler).map((o) => ('is' in o && birakilan.has(Number(o.is)) ? { ...o, is: kopya(Number(o.is)) } : o)) };
  });
  return {
    fabrika: cozucuNoktasi(v.fabrika!),
    noktalar: v.noktalar.filter((n) => n.aktif && n.tur !== 'fabrika').map(cozucuNoktasi),
    isler: [...v.isler.map(cozucuIsi), ...kopyalar], araclar: v.araclar.map((a) => cozucuAraci(a, v.seferler.get(a.id)?.cikisSaati ?? null, v.oncekiDonus.get(a.id) ?? 0)), baslangic,
  };
}

// Amaçlar sırayla, tek iş parçacığında çözülür (4115); ana iş parçacığı beklemez.
export async function coz(paket: HaritaPaketi, v: GunVerisi, amaclar: readonly Amac[], kip: CozumKipi, kilitli: readonly number[]): Promise<FiloPlani[]> {
  const girdi = cozucuGirdisi(v), gun = gunTipi(v.tarih);
  const istekler = amaclar.map((amac) => ({
    fabrika: girdi.fabrika, noktalar: girdi.noktalar, isler: girdi.isler, araclar: girdi.araclar,
    secenek: { gun, amac, kip, baslangic: girdi.baslangic, kilitliAraclar: kilitli.map(String), yinelemeSiniri: yinelemeButcesi(v.isler.length), sureSiniriMs: COZUCU_SURE_SINIRI_MS },
  }));
  const sonuc = await ayriCoz({ ag: paket.ag, istekler, matris: matrisAl(paket, gun) });
  if (sonuc.matris) matrisSakla(paket, gun, sonuc.matris);
  return sonuc.planlar;
}

function rotaHesabi(paket: HaritaPaketi, v: GunVerisi, r: FiloRotasi): RotaHesabi {
  const konum = new Map(v.noktalar.map((n) => [String(n.id), { boylam: Number(n.boylam), enlem: Number(n.enlem) }]));
  const fabrika = konum.get(String(v.fabrika!.id))!, donmemis = v.donmemis.get(Number(r.arac));
  const donusUyarisi = donmemis !== undefined && r.cikis < donmemis.dakika ? [`${tarihMetni(donmemis.tarih)} seferinden dönmemiş görünüyor: fabrikaya yaklaşık ${saatMetni(donmemis.dakika)} saatinde dönüyor`] : [];
  return {
    cikis: r.cikis, donus: r.donus, kilometre: r.kilometre, yaklasik: r.yaklasik, surusDakika: r.surusDakika, beklemeDakika: r.beklemeDakika, maliyet: r.maliyet,
    enCokKilogram: r.enCokKilogram, enCokPalet: r.enCokPalet, bilinmeyenKilogram: r.bilinmeyenKilogram, bilinmeyenPalet: r.bilinmeyenPalet, kesin: r.kesin, kurallaraUygun: r.kurallaraUygun, uyarilar: [...donusUyarisi, ...r.uyarilar],
    duraklar: r.duraklar.map((d) => ({
      isId: d.is === null ? null : cozucuIsNo(d.is), alis: d.alis, noktaId: Number(d.nokta),
      varis: d.varis, bekleme: d.bekleme, baslama: d.baslama, ayrilis: d.ayrilis, yukKilogram: d.yukKilogram, yukPalet: d.yukPalet, bilinmeyenKilogram: d.bilinmeyenKilogram, bilinmeyenPalet: d.bilinmeyenPalet, uyarilar: d.uyarilar,
    })),
    seferler: r.seferler.map((s) => {
      const sira = s.noktalar.map((n) => konum.get(n)!);
      return {
        baslangic: s.baslangic, cikis: s.cikis, bitis: s.bitis, noktaIdleri: s.noktalar.map(Number), durakSureleri: s.durakSureleri, yukKilogram: s.yukKilogram, yukPalet: s.yukPalet, bilinmeyenKilogram: s.bilinmeyenKilogram, bilinmeyenPalet: s.bilinmeyenPalet,
        google: googleBaglantisi(sira, fabrika, true), yandex: yandexBaglantisi(sira, fabrika, true),
      };
    }),
    cizgi: r.ayaklar.map((a) => a.duz ?? ayakCizgisi(paket.ag, a.kenarlar)),
  };
}

// Şoför engelleri onaylı araçta da sınanır: onaydan sonra değişen şoför aynı kurala uyar. yalniz: engeli aranan araçlar.
export function soforleriDenetle(v: GunVerisi, rotalar: readonly { aracId: number; ogeler: PlanRotasiGirdisi['ogeler']; hesap: { cikis: number; donus: number } | null }[], yalniz: readonly number[]): string[] {
  // Harita paketi yokken saat hesaplanmaz. Taslağın onayı zaten kapalıdır; onaylı araçta sefer bütün günü kaplar sayılır.
  const ad = new Map(v.araclar.map((a) => [a.id, a.ad])), hesapsizDonus = yalniz.some((id) => aracOnayli(v, id)) ? Infinity : 0;
  return soforEngelleri(rotalar.filter((r) => r.ogeler.some((o) => 'isId' in o)).map((r) => {
    const id = v.seferler.get(r.aracId)?.soforKisiId ?? null;
    return { aracAdi: ad.get(r.aracId)!, sofor: id === null ? null : v.kisiler.get(id) ?? null, cikis: r.hesap?.cikis ?? 0, donus: r.hesap?.donus ?? hesapsizDonus };
  }), new Set(yalniz.map((id) => ad.get(id)!)));
}

export async function gunPlaniCevabi(v: GunVerisi, kaynak: HaritaKaynagi): Promise<GunPlaniCevabi> {
  const amac = (v.plan?.amac ?? 'sure') as Amac;
  const yerdekiler = new Set(v.rotalar.flatMap((r) => aractakiIsler(v, r.aracId)));
  const paket = v.fabrika ? await kaynak() : null;
  const kilitli = new Map(v.rotalar.map((r) => [r.aracId, r.kilitli]));
  const ogeler = new Map(v.rotalar.map((r) => [r.aracId, r.ogeler]));
  let hesap: FiloPlani | null = null, karsilastirma: GunPlaniCevabi['karsilastirma'] = [];
  if (paket) {
    const digerleri = AMACLAR.filter((a) => a !== amac);
    const [ilk, ...diger] = await coz(paket, v, [amac, ...digerleri], 'degerlendir', []);
    hesap = ilk!;
    karsilastirma = digerleri.map((a, i) => ({ amac: a, kilometre: diger[i]!.kilometre, surusDakika: diger[i]!.surusDakika, maliyet: diger[i]!.maliyet }));
  }
  const hesapBul = new Map((hesap?.rotalar ?? []).map((r) => [Number(r.arac), r]));
  const hesaplilar = v.araclar.map((a) => {
    const h = hesapBul.get(a.id), s = v.seferler.get(a.id), sofor = v.kisiler.get(s?.soforKisiId ?? 0);
    return {
      sofor: sofor === undefined ? null : { id: sofor.id, ad: sofor.ad, uyari: !sofor.aktif ? 'pasif' as const : sofor.yok ? 'yok' as const : null },
      cikisSaati: s?.cikisSaati ?? null, yolaCikis: s?.yolaCikis ?? null, yolaCikaran: v.kisiler.get(s?.yolaCikaranKisiId ?? 0)?.ad ?? null, depoBekleyen: v.depoBekleyen.get(a.id) ?? 0,
      aracId: a.id, kilitli: kilitli.get(a.id) ?? false, ogeler: ogeler.get(a.id) ?? [], hesap: h && paket ? rotaHesabi(paket, v, h) : null, onaySaatleri: v.onaySaatleri.get(a.id) ?? null,
      idari: v.idari.get(a.id) ?? null, onaylandi: aracOnayi(v, a.id), seferNo: s?.seferNo ?? 1, dondu: aracDondu(v, a.id),
    };
  });
  const isNoktalari = new Map(v.noktalar.map((n) => [n.id, n]));
  const pasifNoktali = (i: IsSatiri) => [i.alisNoktasiId, i.birakisNoktasiId].some((n) => n !== null && !isNoktalari.get(n)?.aktif);
  // Fabrikanın konumu yol ağına bağlanmıyorsa araca konmuş iş rotada hesaplanmaz; onayı engellesin diye burada da sayılır.
  const yolsuz = new Map((hesap?.atanamayan ?? []).filter((a) => YOL_BAGLANTISI_NEDENLERI.has(a.neden)).map((a) => [cozucuIsNo(a.is), a.neden]));
  const planda = v.isler.filter((i) => yerdekiler.has(i.id));
  const atanamayan = planda
    .filter((i) => pasifNoktali(i) || yolsuz.has(i.id))
    .map((i) => ({ isId: i.id, neden: pasifNoktali(i) ? 'Noktası pasifleştirilmiş; işi güncelleyin ya da iptal edin.' : `${yolsuz.get(i.id)!}.` }));
  const engeller = (araclar: readonly number[]): string[] => {
    const isler = new Set(araclar.flatMap((id) => aractakiIsler(v, id))), aractaki = planda.filter((i) => isler.has(i.id));
    return [...onayEngelleri(
      v.araclar.filter((a) => araclar.includes(a.id) && hesapBul.has(a.id)).map((a) => ({ aracAdi: a.ad, kurallaraUygun: hesapBul.get(a.id)!.kurallaraUygun })),
      paket !== null, v.fabrika !== null, aractaki.filter(pasifNoktali).length, isler.size > 0,
      aractaki.filter((i) => !pasifNoktali(i) && yolsuz.has(i.id)).map((i) => yolsuz.get(i.id)!),
    ), ...soforleriDenetle(v, hesaplilar, araclar),
      ...v.araclar.flatMap((a) => { const engel = v.idari.get(a.id)?.engel ?? null; return engel !== null && araclar.includes(a.id) && aractakiIsler(v, a.id).length > 0 ? [`${a.ad}: ${engel}.`] : []; }),
      ...v.araclar.filter((a) => araclar.includes(a.id) && v.oncekiler.some((o) => o.arac.aracId === a.id && o.isler.some((i) => i.sonuc === null))).map((a) => `${a.ad}: önceki seferde sonucu girilmemiş iş var.`)];
  };
  const taslaktakiler = v.araclar.filter((a) => !aracOnayli(v, a.id)).map((a) => a.id);
  const rotalar = hesaplilar.map((r) => ({ ...r, onayEngelleri: r.onaylandi === null && aractakiIsler(v, r.aracId).length > 0 ? engeller([r.aracId]) : [] }));
  return {
    tarih: v.tarih, gunTipi: gunTipi(v.tarih), amac, surum: v.plan?.surum ?? null, onaylandi: v.plan?.onaylandi ?? null,
    fabrika: v.fabrika ? noktaCevabi(v.fabrika) : null, haritaVar: paket !== null,
    isler: [...v.isler, ...v.kapali].map(isCevabi), noktalar: v.noktalar.map(noktaCevabi), araclar: v.araclar.map(aracCevabi),
    sonuclar: v.sonuclar.map(({ aracId, isId, sonuc, not }) => ({ aracId, isId, sonuc, not })),
    oncekiSeferler: v.oncekiler.map((o) => ({ aracId: o.arac.aracId, seferNo: o.arac.seferNo, sofor: v.kisiler.get(o.arac.soforKisiId ?? 0)?.ad ?? null, yolaCikis: o.arac.yolaCikis, isler: o.isler })),
    rotalar, bekleyen: v.isler.filter((i) => !yerdekiler.has(i.id)).map((i) => i.id), atanamayan, yerlesemeyen: [],
    toplam: hesap ? { toplamDakika: hesap.toplamDakika, surusDakika: hesap.surusDakika, kilometre: hesap.kilometre, maliyet: hesap.maliyet, kullanilanArac: hesap.kullanilanArac } : null,
    karsilastirma,
    // Onaylı araç varken geri kalanda iş yoksa onaylanacak bir şey de yoktur; engel yazılmaz.
    onayEngelleri: rotalar.some((r) => r.onaylandi !== null) && taslaktakiler.every((id) => aractakiIsler(v, id).length === 0) ? [] : engeller(taslaktakiler),
  };
}

export const ozet = (db: Db): Promise<OzetCevabi> => sorgu.ozetSay(db);

export async function gunPlani(db: Db, tarih: string, kaynak: HaritaKaynagi): Promise<GunPlaniCevabi> {
  return gunPlaniCevabi(await gunVerisi(db, tarih, await sorgu.planGetir(db, tarih)), kaynak);
}

// Yazma komutunun ortak başı: plan kilitlenir, sürüm denetlenir. Onaylı aracın korunması komutundur; bütünü onaylı eski gün hiç yazılmaz.
export async function planYazmayaAc(db: Db, tarih: string, surum: number | null, amac: Amac): Promise<PlanSatiri> {
  const mevcut = await sorgu.planKilitle(db, tarih);
  if (!surumGuncel(mevcut?.surum ?? null, surum)) throw cakisma('Plan bu arada değiştirildi; ekranı yenileyip yeniden deneyin.');
  if (mevcut) {
    if (!planDegistirilebilir(mevcut.onaylandi)) throw gecersiz('Onaylı plan değiştirilemez; önce onayı kaldırın.');
    return mevcut;
  }
  // Aynı anda iki ilk yazma: ikincisi oluşturamaz, çakışma alır.
  const yeni = await sorgu.planOlustur(db, tarih, amac);
  if (!yeni) throw cakisma('Plan bu arada değiştirildi; ekranı yenileyip yeniden deneyin.');
  return yeni;
}

// Plana alınan iş öteki taslaklardan çıkar ve planın gününde "planlandı" olur; plandan çıkan iş havuza döner.
export async function isDurumlariniPlanaEsitle(db: Db, plan: PlanSatiri): Promise<void> {
  await sorgu.isleriBaskaTaslaklardanCikar(db, plan.id);
  await sorgu.planlananlariEsitle(db, plan);
}

export async function dagit(db: Db, tarih: string, govde: DagitGovdesi, kip: Exclude<CozumKipi, 'degerlendir'>, kaynak: HaritaKaynagi): Promise<GunPlaniCevabi> {
  const plan = await planYazmayaAc(db, tarih, govde.surum, govde.amac);
  const v = await gunVerisi(db, tarih, plan);
  if (!v.fabrika) throw gecersiz('Aktif fabrika noktası tanımlı değil.');
  const paket = await kaynak();
  if (!paket) throw gecersiz('Harita paketi yüklü değil; otomatik dağıtma yapılamıyor.');
  const aktif = new Set(v.araclar.map((a) => a.id));
  const kilitli = govde.kilitliAraclar.filter((id) => aktif.has(id) && !aracOnayli(v, id)), atlanan = atlananAraclar(v);
  const [sonuc] = await coz(paket, v, [govde.amac], kip, [...new Set([...kilitli, ...atlanan.idler, ...onayliAraclar(v)])]);
  if (!sonuc) throw new Error('Rota çözücüsü sonuç vermedi.');
  const yeni = new Map<number, PlanRotasiGirdisi>();
  for (const r of sonuc.rotalar) {
    const aracId = Number(r.arac);
    if (aracOnayli(v, aracId)) continue;
    yeni.set(aracId, { aracId, kilitli: kilitli.includes(aracId), ogeler: araDonusleriTemizle(r.duraklar.map((d) => (d.is === null ? { araDonus: true as const } : { isId: cozucuIsNo(d.is), alis: d.alis }))) });
  }
  // Kilitli araç rotası boş olsa da kilit bilgisi saklanır.
  for (const id of kilitli) if (!yeni.has(id)) yeni.set(id, { aracId: id, kilitli: true, ogeler: [] });
  await sorgu.planRotalariniYaz(db, plan.id, tarih, [...yeni.values()]);
  await isDurumlariniPlanaEsitle(db, plan);
  await sorgu.planSurumunuArtir(db, plan.id, govde.amac);
  const cevap = await gunPlani(db, tarih, kaynak);
  return { ...cevap, yerlesemeyen: sonuc.atanamayan.filter((a) => !kopyaMi(a.is)).map((a) => ({ isId: cozucuIsNo(a.is), neden: atlanan.nedeni(a.neden) })) };
}

export const ONAYLI_ARAC = 'Araç onaylı; işleri ve sırası değişmez. Önce onayını kaldırın.';
export const DONMUS_ARAC = 'Araç seferinden döndü; yeni iş için önce "Yeni sefer" açın.';
export const ONAYLI_ARACTAKI_IS = 'İşlerden biri onaylı araçta; önce o aracın onayını kaldırın.';
const onayliAraclar = (v: GunVerisi): number[] => v.araclar.filter((a) => aracOnayli(v, a.id)).map((a) => a.id);
const ogeAnahtari = (o: PlanRotasiGirdisi['ogeler'][number]): string => ('araDonus' in o ? '-' : `${String(o.isId)}${o.alis ? 'a' : 'b'}`);
const ayniRota = (a: PlanRotasiGirdisi['ogeler'], b: PlanRotasiGirdisi['ogeler']): boolean => a.map(ogeAnahtari).join() === b.map(ogeAnahtari).join();

export async function kaydet(db: Db, tarih: string, govde: KaydetGovdesi, kaynak: HaritaKaynagi): Promise<GunPlaniCevabi> {
  const plan = await planYazmayaAc(db, tarih, govde.surum, govde.amac);
  const v = await gunVerisi(db, tarih, plan);
  // Ekran günün bütün araçlarını yollar; onaylı araç geldiği gibi kalmalıdır.
  for (const r of govde.rotalar.filter((x) => aracOnayli(v, x.aracId))) {
    if (!ayniRota(r.ogeler, v.rotalar.find((x) => x.aracId === r.aracId)?.ogeler ?? [])) throw gecersiz(`${v.araclar.find((a) => a.id === r.aracId)!.ad}: ${ONAYLI_ARAC}`);
  }
  const taslak = govde.rotalar.filter((r) => !aracOnayli(v, r.aracId)), onaylidaki = new Set(onayliAraclar(v).flatMap((id) => aractakiIsler(v, id)));
  if (taslak.some((r) => r.ogeler.some((o) => 'isId' in o && onaylidaki.has(o.isId)))) throw gecersiz(ONAYLI_ARACTAKI_IS);
  // Araçtaki iş alınabilir ve sırası değişebilir; kapalı araca yeni iş konmaz.
  for (const r of taslak) {
    const duran = new Set(aractakiIsler(v, r.aracId)), arac = v.araclar.find((a) => a.id === r.aracId);
    if (arac !== undefined && r.ogeler.some((o) => 'isId' in o && !duran.has(o.isId))) aracAcikOlmali(arac, v.idari);
  }
  const isler = v.isler.filter((i) => !onaylidaki.has(i.id)).map((i) => ({ id: i.id, tur: i.tur as IsTuru }));
  const ihlal = planYapisiIhlalleri(taslak, isler, v.araclar.map((a) => a.id));
  if (ihlal.length) throw ihlalHatasi(ihlal);
  const rotalar = rotalariTamamla(taslak, isler).filter((r) => r.ogeler.length || r.kilitli);
  await sorgu.planRotalariniYaz(db, plan.id, tarih, rotalar);
  await isDurumlariniPlanaEsitle(db, plan);
  await sorgu.planSurumunuArtir(db, plan.id, govde.amac);
  return gunPlani(db, tarih, kaynak);
}

export const BUTUN_GUN_ONAYI = 'Bu günün onayı bütün araçlara birlikte verilmiş; tek araç için kaldırılmaz, günün onayını kaldırın.';
export const DEPODAN_CIKMIS = 'Araçtaki bir kalemin depo işlemi yapılmış; önce depo çıkışını geri alın.';
// Onay anının saatleri durak satırlarına yazılır; rota ile hesap bire bir eşleşmeli.
export function durakSaatleri(rotalar: readonly PlanRotasi[]): { aracId: number; sira: number; varis: number; ayrilis: number }[] {
  const saatler: { aracId: number; sira: number; varis: number; ayrilis: number }[] = [];
  for (const r of rotalar) {
    if (!r.ogeler.length) continue;
    const d = r.hesap?.duraklar ?? [];
    if (d.length !== r.ogeler.length) throw gecersiz('Plan hesabı rotayla eşleşmiyor; planı yeniden kaydedin.');
    r.ogeler.forEach((o, i) => {
      const h = d[i]!;
      if ('araDonus' in o ? h.isId !== null : h.isId !== o.isId || h.alis !== o.alis) throw gecersiz('Plan hesabı rotayla eşleşmiyor; planı yeniden kaydedin.');
      saatler.push({ aracId: r.aracId, sira: i + 1, varis: h.varis, ayrilis: h.ayrilis });
    });
  }
  return saatler;
}
// Onay aracındır: aracId verilirse yalnız o araç, verilmezse işi olan bütün onaysız araçlar onaylanır. Öteki araçlara dokunulmaz.
export async function onayla(db: Db, tarih: string, surum: number, kaynak: HaritaKaynagi, kisiId: number | null = null, aracId: number | null = null): Promise<GunPlaniCevabi> {
  const uyarilar = await onayYaz(db, tarih, surum, kaynak, kisiId, aracId);
  return uyarili(await gunPlani(db, tarih, kaynak), uyarilar);
}
// yenile: onayı aynı işlemde açılmış aracın ilk onayı ve o onaydaki işleri (aracla-gonderim.ts); onlara yazılmaz, yalnız eklenen iş onaylanır.
export async function onayYaz(
  db: Db, tarih: string, surum: number, kaynak: HaritaKaynagi, kisiId: number | null, aracId: number | null, yenile: { ilk: sorgu.IlkOnay; eskiIsler: readonly number[] } | null = null,
): Promise<string[]> {
  const plan = await sorgu.planKilitle(db, tarih);
  if (!plan) throw bulunamadi('Bu gün için plan yok.');
  if (!surumGuncel(plan.surum, surum)) throw cakisma('Plan bu arada değiştirildi; ekranı yenileyip yeniden deneyin.');
  if (!planDegistirilebilir(plan.onaylandi)) throw gecersiz('Plan zaten onaylı.');
  const v = await gunVerisi(db, tarih, plan);
  if (aracId !== null && !v.araclar.some((a) => a.id === aracId)) throw gecersiz('Araç aktif değil ya da yok.');
  if (aracId !== null && aracOnayli(v, aracId)) throw gecersiz('Araç zaten onaylı.');
  const cevap = await gunPlaniCevabi(v, kaynak);
  const hedef = v.araclar.filter((a) => (aracId === null || a.id === aracId) && !aracOnayli(v, a.id) && aractakiIsler(v, a.id).length > 0).map((a) => a.id);
  const engel = aracId === null ? cevap.onayEngelleri : cevap.rotalar.find((r) => r.aracId === aracId)!.onayEngelleri;
  if (engel.length) throw gecersiz(engel.join(' '));
  if (hedef.length === 0) throw gecersiz(aracId === null ? 'Plan zaten onaylı.' : 'Araçta iş yok.');
  const saatler = durakSaatleri(cevap.rotalar.filter((r) => hedef.includes(r.aracId)));
  // Satırlar sıra numarası boşluksuz olacak biçimde yeniden yazılır; saatler bu sıraya göredir.
  await sorgu.planRotalariniYaz(db, plan.id, tarih, v.rotalar);
  await sorgu.tahminiSaatleriYaz(db, plan.id, saatler);
  await sorgu.onayYaz(db, plan.id, hedef, kisiId, yenile?.ilk ?? null);
  const yola = await sorgu.araclardakiIslerinDurumu(db, plan.id, hedef, 'yolda', kisiId, yenile?.eskiIsler);
  await sorgu.urunFirmalariniYaz(db, yola);
  const satirlar = kisiId === null ? await sorgu.islerinUrunSatirlari(db, yola) : await onaydaTetikleVeDenetle(db, kisiId, yola);
  return urunSevkiBildir(db, { satirlar, onceki: 'planlandi', yeni: 'yolda', kisiId });
}

// Kişili onayda ürün stoğu yalnız depo çıkışında oynar (3348-2 a): tetiklenemeyen (hazır olmayan) ürünlü iş eski yoldan onayda
// stoktan düşmesin diye onay reddedilir. Kişisiz onay (iç çağrı) eski yolda kalır.
async function onaydaTetikleVeDenetle(db: Db, kisiId: number, yola: readonly number[]): Promise<Awaited<ReturnType<typeof sorgu.islerinUrunSatirlari>>> {
  await onaydaTetikle(db, kisiId, yola);
  const kalan = await sorgu.islerinUrunSatirlari(db, yola);
  if (kalan.length) {
    const isler = new Set(kalan.map((k) => k.isId)).size;
    throw gecersiz(`${String(isler)} işte depoya düşemeyen ürün var (hazır değil); işi plandan çıkarın ya da Tüm işler'den erken çıkış verin.`);
  }
  return [];
}
// aracId verilirse yalnız o aracın, verilmezse günün bütün araçlarının onayı kalkar.
export async function onayiKaldir(db: Db, tarih: string, surum: number, kaynak: HaritaKaynagi, kisiId: number | null = null, aracId: number | null = null): Promise<GunPlaniCevabi> {
  const plan = await sorgu.planKilitle(db, tarih);
  if (!plan) throw bulunamadi('Bu gün için plan yok.');
  if (!surumGuncel(plan.surum, surum)) throw cakisma('Plan bu arada değiştirildi; ekranı yenileyip yeniden deneyin.');
  if (aracId !== null && !planDegistirilebilir(plan.onaylandi)) throw gecersiz(BUTUN_GUN_ONAYI);
  const hedef = (await sorgu.planAraclari(db, plan.id)).filter((a) => a.onaylandi !== null && (aracId === null || a.aracId === aracId)), idler = hedef.map((a) => a.aracId);
  if (hedef.length === 0) throw gecersiz(aracId === null ? 'Plan onaylı değil.' : 'Araç onaylı değil.');
  if (await sorgu.aractaSonucVarMi(db, plan.id, idler)) throw gecersiz('Teslim sonucu girilmiş plan onaydan çıkarılamaz; önce sonuçları geri alın.');
  if (hedef.some((a) => a.yolaCikis !== null)) throw gecersiz('Yola çıkmış araç var; onay kaldırılamaz. Yanlış basıldıysa önce aracın yola çıkışı geri alınır.');
  // Önce işler, sonra kalemleri kilitlenir: iptal, tetik ve fatura bağlama da bu sırayı izler.
  await sorgu.isleriKilitle(db, varolan((await sorgu.planDuraklari(db, plan.id)).filter((x) => idler.includes(x.aracId)).map((x) => x.isId)));
  if (await sorgu.onaydanSonraDepoIsiVarMi(db, plan.id, idler)) throw gecersiz(DEPODAN_CIKMIS);
  await sorgu.onayKaldir(db, plan.id, idler);
  // Sonuçlu araç onaydan çıkamadığı için bu işlerin hepsi yoldaydı.
  const donen = await sorgu.araclardakiIslerinDurumu(db, plan.id, idler, 'planlandi', null);
  // Satırlar tetik kalkmadan okunur: onayda tetiklenen iş yola çıkış bildirmedi, dönüşü de bildirmez.
  const satirlar = await sorgu.islerinUrunSatirlari(db, donen);
  await onayKalkincaTetikGeriAl(db, donen);
  const uyarilar = await urunSevkiBildir(db, { satirlar, onceki: 'yolda', yeni: 'planlandi', kisiId });
  uyarilar.push(...(await gelmisAlmaIsleriniKapat(db, (await sorgu.isleriKilitle(db, donen)).map((is) => ({ is, plan })))).uyarilar);
  return uyarili(await gunPlani(db, tarih, kaynak), uyarilar);
}

// ---------- tek rota ----------

export interface TekRotaGirdisi {
  tarih: string; cikis: string; arac: AracTuru; amac: Amac; fabrikayaDon: boolean; siraKorunur: boolean;
  duraklar: { noktaId: number; durakSuresiDakika: number | null; rol: 'al' | 'birak' | null; cift: number | null }[];
}

export async function tekRota(db: Db, girdi: TekRotaGirdisi, kaynak: HaritaKaynagi): Promise<TekRotaCevabi> {
  const ihlal = tekRotaIhlalleri(girdi.duraklar); if (ihlal.length) throw ihlalHatasi(ihlal);
  const noktalar = await noktalariOku(db), noktaBul = new Map(noktalar.filter((n) => n.aktif).map((n) => [n.id, n]));
  const fabrika = noktalar.find((n) => n.tur === 'fabrika' && n.aktif);
  for (const d of girdi.duraklar) if (!noktaBul.has(d.noktaId)) throw dogrulama(`Nokta ${d.noktaId} bulunamadı ya da pasif.`, 'duraklar');
  if (!fabrika) return { plan: null, neden: 'Aktif fabrika noktası tanımlı değil.' };
  const paket = await kaynak();
  if (!paket) return { plan: null, neden: 'Harita paketi yüklü değil.' };
  const gun = gunTipi(girdi.tarih), cikis = saattenDakika(girdi.cikis)!;
  const duraklar = girdi.duraklar.map((d, i) => {
    const n = noktaBul.get(d.noktaId)!;
    return { anahtar: `d${i}`, ad: n.ad, boylam: Number(n.boylam), enlem: Number(n.enlem), durakSuresiDakika: d.durakSuresiDakika ?? n.durakSuresiDakika, rol: d.rol, cift: d.cift };
  });
  const fabrikaKonumu = { ad: fabrika.ad, boylam: Number(fabrika.boylam), enlem: Number(fabrika.enlem) };
  const secenek = (amac: Amac) => ({ gun, cikisDakika: cikis, arac: girdi.arac, fabrikayaDon: girdi.fabrikayaDon, siraKorunur: girdi.siraKorunur, amac });
  const plan = tekRotaPlani(paket.ag, fabrikaKonumu, duraklar, secenek(girdi.amac));
  if (!plan) return { plan: null, neden: 'Duraklardan birine yol ağı üzerinden ulaşılamadı.' };
  const durakBul = new Map(duraklar.map((d, i) => [d.anahtar, { ...d, noktaId: girdi.duraklar[i]!.noktaId, girisSirasi: i }]));
  const varis = new Map(plan.varislar.map((x) => [x.anahtar, x]));
  const sira = plan.sira.map((a) => durakBul.get(a)!);
  const karsilastirma = AMACLAR.filter((a) => a !== girdi.amac).flatMap((a) => {
    const digerPlan = tekRotaPlani(paket.ag, fabrikaKonumu, duraklar, secenek(a));
    return digerPlan ? [{ amac: a, kilometre: digerPlan.kilometre, toplamDakika: digerPlan.toplamDakika, maliyet: digerPlan.maliyet }] : [];
  });
  return {
    plan: {
      duraklar: sira.map((d) => ({ girisSirasi: d.girisSirasi, noktaId: d.noktaId, ad: d.ad, rol: d.rol, cift: d.cift, durakSuresiDakika: d.durakSuresiDakika, varis: varis.get(d.anahtar)!.varis, ayrilis: varis.get(d.anahtar)!.ayrilis })),
      donus: girdi.fabrikayaDon ? plan.varislar[plan.varislar.length - 1]!.varis : null,
      toplamDakika: plan.toplamDakika, surusDakika: plan.surusDakika, kilometre: plan.kilometre, maliyet: plan.maliyet, oranlar: plan.oranlar, uyarilar: plan.uyarilar,
      cizgi: plan.ayaklar.map((a) => ayakCizgisi(paket.ag, a.kenarlar)), yolOzeti: yolOzeti(paket.ag, plan.ayaklar),
      cikisTaramasi: cikisTaramasi(paket.ag, plan, gun, girdi.arac), karsilastirma,
      google: googleBaglantisi(sira, fabrikaKonumu, girdi.fabrikayaDon), yandex: yandexBaglantisi(sira, fabrikaKonumu, girdi.fabrikayaDon),
    },
    neden: null,
  };
}

// ---------- harita, trafik, arama ----------

const HARITALAR = new WeakMap<HaritaPaketi, Harita>();
export async function harita(kaynak: HaritaKaynagi): Promise<Harita | null> {
  const paket = await kaynak(); if (!paket) return null;
  let haritaCevabi = HARITALAR.get(paket);
  if (!haritaCevabi) {
    const haritaVerisi = paket.harita, yolVerisi = paket.yol, kenarSayisi = yolVerisi.edges.length / 9, sutun = (k: number) => Array.from({ length: kenarSayisi }, (_, i) => yolVerisi.edges[i * 9 + k]!);
    haritaCevabi = {
      sinir: haritaVerisi.bbox, olcek: haritaVerisi.q, kentsel: haritaVerisi.urban, sanayi: haritaVerisi.industrial, yesil: haritaVerisi.green, su: haritaVerisi.water, havalimani: haritaVerisi.airport,
      demiryolu: haritaVerisi.roads['rail'] ?? [], araSokaklar: haritaVerisi.roads['minor'] ?? [], yerler: haritaVerisi.places,
      yolSinir: yolVerisi.bbox, yolOlcek: yolVerisi.q, yolSiniflari: yolVerisi.classes, kenarSinifi: sutun(2), geometriBaslangici: sutun(7), geometriUzunlugu: sutun(8), geometri: yolVerisi.geom,
    };
    HARITALAR.set(paket, haritaCevabi);
  }
  return haritaCevabi;
}

const TRAFIKLER = new WeakMap<HaritaPaketi, Map<string, number[]>>();
export async function trafik(kaynak: HaritaKaynagi, tarih: string, dakika: number): Promise<TrafikCevabi> {
  const gun = gunTipi(tarih), dilim = Math.round(dakika / 15) * 15;
  const paket = await kaynak();
  if (!paket) return { gunTipi: gun, dakika: dilim, seviyeler: null };
  const anahtar = `${gun}|${dilim}`, bellek = TRAFIKLER.get(paket) ?? new Map<string, number[]>();
  TRAFIKLER.set(paket, bellek);
  let seviye = bellek.get(anahtar);
  if (!seviye) { seviye = trafikSeviyeleri(paket.ag, gun, dilim); bellek.set(anahtar, seviye); }
  return { gunTipi: gun, dakika: dilim, seviyeler: seviye };
}

export async function adresAra(db: Db, metin: string, kaynak: HaritaKaynagi): Promise<AramaCevabi> {
  const noktalar = await noktalariOku(db), paket = await kaynak();
  const aktif = noktalar.filter((n) => n.aktif).map((n) => ({ id: n.id, ad: n.ad, adres: n.adres, boylam: Number(n.boylam), enlem: Number(n.enlem) }));
  const sinir = paket?.yol.bbox ?? null;
  const kayitlar = konumCoz(metin, sinir) === null ? await kayitNoktalari(db, metin) : [];
  const adresler = ara(paket?.arama ?? null, aktif, metin, undefined, sinir);
  return { sonuclar: [...kayitlar, ...adresler].slice(0, ARAMA_SINIRI), kisaBaglanti: konumCoz(metin, sinir) === 'kisa', dizinVar: Boolean(paket?.arama) };
}

// Lot numarasından emre çözücü (2106 a): stok bu modülü okuduğu için bu modül stoğu ithal edemez (ADR 0006); kaydı `sunucu/kablolama.ts`
// yapar. Kayıtsızken lot araması sonuç vermez. Tanınmayan lotta null.
export type LotEmriCozucusu = (db: Db, lotNo: string) => Promise<number | null>;
let lotEmriCozucusu: LotEmriCozucusu | null = null;
// Önceki çözücüyü döner: test kendi çözücüsünü koyup sonra geri yükler.
export function lotEmriCozucusuKaydet(cozucu: LotEmriCozucusu | null): LotEmriCozucusu | null {
  const onceki = lotEmriCozucusu;
  lotEmriCozucusu = cozucu;
  return onceki;
}

// Kısa metin her emir numarasının içinde geçer; adres sonuçları emir satırları altında kaybolmasın diye kayıt araması üç karakterden başlar.
const KAYIT_ARAMA_EN_KISA = 3;
const IS_TURU_ADI: Readonly<Record<sorgu.EmirIsNoktasi['tur'], string>> = { teslimat: 'Teslimat', alim: 'Alım', aktarma: 'Aktarma' };
const IS_DURUMU_ADI: Readonly<Record<sorgu.EmirIsNoktasi['durum'], string>> = { havuzda: 'Havuzda', planlandi: 'Planlandı', yolda: 'Yolda', tamamlandi: 'Tamamlandı' };

// Emir ve lot numarası (2106 a): o emrin kalemini taşıyan işlerin noktası, yeni iş önce. Lot tam numarayla (büyük küçük harf duyarsız), emir
// numaranın bir parçasıyla bulunur; lot önce gelir.
async function kayitNoktalari(db: Db, metin: string): Promise<AramaSonucu[]> {
  const aranan = metin.trim();
  if (aranan.length < KAYIT_ARAMA_EN_KISA) return [];
  const kucuk = aranan.toLocaleLowerCase('tr-TR');
  const kalemli = await sorgu.kalemliEmirler(db);
  if (kalemli.length === 0) return [];
  const nolar = await emirNolari(db, kalemli);
  const lotEmri = lotEmriCozucusu === null ? null : await lotEmriCozucusu(db, aranan);
  const lotlu = lotEmri !== null && nolar.has(lotEmri) ? [lotEmri] : [];
  const emirli = kalemli.filter((id) => !lotlu.includes(id) && (nolar.get(id)?.toLocaleLowerCase('tr-TR').includes(kucuk) ?? false));
  const satirlar = async (idler: number[]) => (idler.length === 0 ? [] : sorgu.emirlerinIsNoktalari(db, idler, ARAMA_SINIRI));
  const sonuc = (r: sorgu.EmirIsNoktasi, kategori: 'Lot' | 'Emir'): AramaSonucu => ({
    ad: r.noktaAd, boylam: Number(r.boylam), enlem: Number(r.enlem), kategori,
    baglam: [kategori === 'Lot' ? aranan : null, nolar.get(r.uretimEmriId) ?? null, IS_TURU_ADI[r.tur], IS_DURUMU_ADI[r.durum], r.tarih.split('-').reverse().join('.')]
      .filter((p) => p !== null).join(' · '),
    tur: 'nokta', noktaId: r.noktaId,
  });
  return [...(await satirlar(lotlu)).map((r) => sonuc(r, 'Lot')), ...(await satirlar(emirli)).map((r) => sonuc(r, 'Emir'))].slice(0, ARAMA_SINIRI);
}


// Takvim (891): işin günü; firma noktanın firmasıdır, yoksa nokta adı. Tamamlanan iş biter. Yetki denetlemez; çağıran sevkiyat.oku'yu denetler.
const TAKVIM_IS_TURU: Readonly<Record<sorgu.TarihliIsSatiri['tur'], string>> = { teslimat: 'Teslimat', alim: 'Alım', aktarma: 'Aktarma' };
const TAKVIM_IS_DURUMU: Readonly<Record<sorgu.TarihliIsSatiri['durum'], string>> = { havuzda: 'Havuzda', planlandi: 'Planlandı', yolda: 'Yolda', tamamlandi: 'Tamamlandı' };
export async function takvimKayitlari(db: Db, baslangic: string, bitis: string): Promise<TakvimKaydi[]> {
  const satirlar = await sorgu.tarihliIsler(db, baslangic, bitis);
  const adlar = await firmaAdlari(db, [...new Set(satirlar.flatMap((s) => (s.firmaId === null ? [] : [s.firmaId])))]);
  return satirlar.map((s): TakvimKaydi => ({
    kaynak: 'sevk', kimlik: String(s.id), tarih: s.tarih, no: s.belgeNo || null,
    baslik: s.belgeNo ? `${TAKVIM_IS_TURU[s.tur]} ${s.belgeNo}` : TAKVIM_IS_TURU[s.tur],
    ilgili: s.firmaId === null ? s.noktaAdi : (adlar.get(s.firmaId) ?? s.noktaAdi), durum: TAKVIM_IS_DURUMU[s.durum], bitti: s.durum === 'tamamlandi',
  }));
}

// Onaylı kapanışın sevkiyat maddesi (1075 a): Üretim Emirleri bu çözücüyü kaydeder (bağ kablolama.ts'te). Bulunamayan, ürün kartı
// olmayan ya da bitmemiş emir haritada yoktur (tek emirde null); madde orada 'bilinmiyor' olur. Salt okur, yetki denetlemez.
export async function kapanisSevkiyatDurumlari(db: Db, uretimEmriIdleri: readonly number[]): Promise<Map<number, KapanisMaddeBilgisi>> {
  const emirler = [...(await uretimEmriOzetleri(db, uretimEmriIdleri)).values()];
  const cikan = new Map((await sorgu.emirlerinCikanUrunu(db, emirler.map((e) => e.id))).map((x) => [x.uretimEmriId, x.adet]));
  return new Map(emirler.flatMap((e) => (e.malzemeNo === null || e.saglamAdet === null ? []
    : [[e.id, kapanisSevki({ adet: e.adet, saglamAdet: e.saglamAdet, cikan: cikan.get(e.id) ?? '0' })] as const])));
}
export const kapanisSevkiyatDurumu = async (db: Db, uretimEmriId: number): Promise<KapanisMaddeBilgisi | null> =>
  (await kapanisSevkiyatDurumlari(db, [uretimEmriId])).get(uretimEmriId) ?? null;

/* ---------------- Şoför kimlik no'su (3694-4) ---------------- */

const KIMLIK_KAPALI = 'Şoför kimlik alanı kapalı: sunucuda kişisel veri anahtarı tanımlı değil.';
// Satır kimliği şifrenin ek doğrulama verisidir (Risk N2).
const kimlikEki = (isId: number): string => `sevkiyat_isi:${String(isId)}`;

async function isVarMi(db: Db, isId: number): Promise<void> {
  const is = await sorgu.isGetir(db, isId);
  if (!is || is.iptalEdildi) throw bulunamadi('İş bulunamadı ya da iptal edilmiş.');
}

export async function soforKimligiDurumu(db: Db, isId: number, anahtar: Buffer | null): Promise<SoforKimligiDurumu> {
  await isVarMi(db, isId);
  const k = await sorgu.soforKimligiGetir(db, isId);
  return { acik: anahtar !== null, var: k !== null, maskeli: k === null ? null : `${'*'.repeat(8)}${k.sonUc}`, yazilma: k?.yazilma ?? null };
}

export async function soforKimligiKaydet(db: Db, isId: number, kimlik: string, anahtar: Buffer | null, kisiId: number): Promise<SoforKimligiDurumu> {
  if (anahtar === null) throw gecersiz(KIMLIK_KAPALI);
  await isVarMi(db, isId);
  if (!kimlikGecerliMi(kimlik)) throw dogrulama('Kimlik no geçerli değil.', 'kimlik');
  await sorgu.soforKimligiYaz(db, isId, kimlikSifrele(kimlik, anahtar, kimlikEki(isId)), kimlik.slice(-3), kisiId);
  return soforKimligiDurumu(db, isId, anahtar);
}

// Tam değer yalnız burada çözülür. Çağıran uç yetkiyi denetler; denetim kaydını uç katmanı yazar (kim, ne zaman, hangi iş; değer yok).
export async function soforKimligiTamOku(db: Db, isId: number, anahtar: Buffer | null): Promise<string> {
  if (anahtar === null) throw gecersiz(KIMLIK_KAPALI);
  const k = await sorgu.soforKimligiGetir(db, isId);
  if (k === null) throw bulunamadi('Bu iş için şoför kimliği kayıtlı değil.');
  const deger = kimlikCoz(k.sifreli, anahtar, kimlikEki(isId));
  if (deger === null) throw gecersiz('Şoför kimliği çözülemedi (anahtar değişmiş ya da kayıt bozulmuş).');
  return deger;
}

export async function soforKimligiSil(db: Db, isId: number): Promise<SoforKimligiDurumu> {
  await sorgu.soforKimligiSil(db, isId);
  return soforKimligiDurumu(db, isId, null);
}

// Süresi dolan kimlikler silinir: sevk tarihinden KIMLIK_SAKLAMA_GUN gün sonra. Dönüş: silinen sayısı.
export function soforKimlikleriniTemizle(db: Db, bugun: string): Promise<number> {
  const sinir = new Date(`${bugun}T00:00:00Z`);
  sinir.setUTCDate(sinir.getUTCDate() - KIMLIK_SAKLAMA_GUN);
  return sorgu.soforKimlikleriniTemizle(db, sinir.toISOString().slice(0, 10));
}
