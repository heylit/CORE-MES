import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type HTMLAttributes, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { csvIndir, type CsvDegeri } from '../veri/csv.ts';
import { etkiAcik } from '../veri/etki.ts';
import { sutunGizle, sutunGizliMi, useGizliSutunlar, useGrupSecimi, useTabloDuzeni, useYogunluk, type Yogunluk } from '../veri/tablo-tercihi.ts';
import { sonrakiSiralama, type Siralama } from '../veri/liste-durumu.ts';
import { Girdi, Secim, type Secenek } from './Alan.tsx';
import { Dugme } from './Dugme.tsx';
import { DurumKutusu } from './DurumKutusu.tsx';
import { FiltreCipleri, type FiltreCipi } from './FiltreCipleri.tsx';
import { kisaAdi, kisaDuzen, KisaKayitIcerigi, type KisaTarif } from './KisaKayit.tsx';
import type { RozetTonu } from './Rozet.tsx';
import { Sayfalama, type SayfalamaOzellikleri } from './Sayfalama.tsx';
import { Simge } from './Simge.tsx';
import {
  BaslikMenusu, BOS_DEGER_ADI, duzenGenislik, duzenSabit, GenislikTutamagi, izgaraSirasi, sutunTasi, SutunSuzgeci, suzgecEtkin, useIzgaraOlcusu,
  useSutunSuruklemesi, type TabloIzgarasi, type TabloSutunSuzgeci,
} from './tablo-izgara.tsx';
import { Pencere } from './Pencere.tsx';
import type { SiraDegeri } from './sira-degeri.ts';
import { TabloYanCubuk } from './TabloYanCubuk.tsx';
import { useTelefon } from './telefon.ts';
import { sutunSiralanir, useYerelSiralama } from './yerel-siralama.ts';
import './tablo.css';

export interface Sutun<S> {
  anahtar: string;
  baslik: string;
  hucre: (satir: S) => ReactNode;
  hizala?: 'sol' | 'sag';
  mono?: boolean;
  // Tarih, kod gibi bölününce okunmayan değer: tablo kipinde tek satırda kalır, sıkışmayı diğer sütunlar karşılar.
  kirilmaz?: boolean;
  // Sıralama alanı `anahtar`dır. Bütün satırları tarayıcıda olan tabloda değeri olan her sütun kendiliğinden sıralanır; `false` kapatır.
  // Sıralamayı ekran ya da sunucu yapıyorsa (`siralamaDegistir`) yalnız `true` olan sütun sıralanır.
  sirala?: boolean;
  // Sıralamada kullanılan değer; verilmezse CSV değeri, o da yoksa hücrenin yazısı. Biçimli sayı ve tarih ("1.250,5", "15.12.2026",
  // "3 gün") kendiliğinden okunur; "Termin 3 gün geçti" gibi cümlede ya da durum sırasında verilir.
  siraDegeri?: (satir: S) => SiraDegeri;
  // CSV'deki değeri. Verilmezse hücre metin ya da sayıysa o yazılır, değilse boş kalır; false sütunu CSV'ye almaz (eylem sütunu).
  csv?: ((satir: S) => CsvDegeri) | false;
  // Yalnız `kip="kaydir"` tabloda: sütun yatay kayarken yerinde kalır. 'sol' yalnız ilk sütunda, 'sag' yalnız son sütunda anlamlıdır.
  sabit?: 'sol' | 'sag';
  // Yalnız `kip="kaydir"` tabloda: uzun yazı tek satırda sütun genişliğinde "…" ile kesilir; tamamı imlecin ipucunda (CSV değeri).
  // Verilmezse (ve `kirilmaz` değilse) ızgarada uzun düz yazı varsayılan üst genişlikte alt satıra iner; tek sütun tabloyu ekrandan itmez.
  kes?: boolean;
  // Hücresi birkaç parçadan oluşan sütun (rozet, kod, düğme birlikte): kart kipinde değer başlığın yanına sıkışmaz, altında tam satıra iner.
  kartTamSatir?: boolean;
  // Kart kipinde sütunun görünüp görünmeyeceği; tablo kipinde etkisizdir. `kip="kayit"` kartı kompakttır: ilk başlıklı sütun
  // kartın başlığı, `durum` anahtarlı (ya da kartRozet) sütun başlığın yanında rozet, `kartta: true` olanlar alt satırlarda görünür;
  // hiçbiri işaretlenmemişse ilk üç başlıklı sütun görünür. Sağa sabitli (eylem) sütun her zaman kalır. Öteki kart kiplerinde
  // yalnız `kartta: false` olan gizlenir.
  kartta?: boolean;
  // Kompakt kartta sütun başlığın yanında, etiketsiz rozet olarak durur.
  kartRozet?: boolean;
  // 3748: listedeki bütün satırlarda boşsa (null, undefined, '') sütun çizilmez; CSV'de kalır.
  bossaGizle?: boolean;
  // Sütun kapalı gelir, kişi "Tablo seçenekleri"nden açar. Yalnız `arac.gorunum` verilmiş tabloda; verilmemişse sütun açıktır.
  ilkGizli?: boolean;
  // 3881: bu sütunun başlık menüsünde süzgeç girdisi yoktur (metni sayfaya göre gelen sütun).
  suzgecsiz?: boolean;
  // Satır eylemi sütunu (ör. PDF düğmesi): ızgarada başlığında menü, genişlik tutamağı ve sürükleme yoktur; sütun içeriği kadar dar kalır.
  eylem?: boolean;
  // 4284: süzgeçte, değer listesinde ve aramada kullanılan metin; verilmezse CSV değeri (ör. CSV'de ISO tarih, süzgeçte "15.12.2026").
  suzgecMetni?: (satir: S) => string | null;
}

export type TabloSuzgeci = FiltreCipi;

// Araç çubuğu yalnız denetimleri çizer; arama ve süzme ekranın işidir (istemcide ya da sunucuda).
export interface TabloAraci<S> {
  arama?: { deger: string; degistir: (deger: string) => void; etiket?: string; yerTutucu?: string };
  suzgec?: { etiket: string; secenekler: readonly TabloSuzgeci[]; secili: string; sec: (deger: string) => void };
  // Ekranda görünen satırlar aktarılır; sayfalı listede bütün liste isteniyorsa `satirlar` verilir.
  // `indir` verilirse dosyayı ekran hazırlar (sunucuda sayfalanan listenin bütün sayfaları); boş listede yine pasiftir.
  csv?: { ad: string; satirlar?: readonly S[]; indir?: () => void };
  sag?: ReactNode;
  // 4133: araç satırının solunda ekranın kendi süzgeç çipleri ve sayacı; tablo üstü tek satır kalsın diye burada çizilir.
  sol?: ReactNode;
  // 3748: "Görünüm" menüsü (4133'ten beri tek "Tablo seçenekleri" menüsünün bölümü): satır aralığı (bütün tablolar) ve bu tablonun sütunları. `anahtar` gizlenen sütunların saklandığı
  // tablo adıdır (ekranlar arasında tekil). İlk sütun gizlenmez; gizlenen sütun CSV'de kalır.
  // 3797: `gruplar` verilince menüde "Grupla" seçimi çıkar (Yok + seçenekler); seçim tabloya göre saklanır, ilk açılışta
  // `varsayilanGrup` (verilmezse Yok) geçer. Tabloya ayrıca `grup` verilmişse o geçerlidir, seçim çıkmaz.
  gorunum?: { anahtar: string; gruplar?: readonly TabloGrupSecenegi<S>[]; varsayilanGrup?: string };
  // 4424: "Görünümü kaydet" araç satırında ayrı düğme değil, "Tablo seçenekleri" menüsünün ilk öğesidir.
  gorunumKaydet?: () => void;
  // 4714: satır seçimini ekran çiziyorsa (alt satırları seçilen tablo) seçimi açan öğe aynı menüdedir; araç satırına düğme girmez.
  topluSec?: () => void;
  // 5363: 'arac' verilirse seçimi açan düğme menüde değil araç satırındadır (dar kapta yalnız simgesi görünür).
  topluSecYeri?: 'menu' | 'arac';
  // 4867: ekranın kendi araçları; telefonda ayrı düğme satırı açmasın diye aynı menüde durur.
  secenekler?: readonly { anahtar: string; baslik: string; simge: SimgeAdi; sec: () => void }[];
}

export interface TabloGrupSecenegi<S> {
  anahtar: string;
  baslik: string;
  yol: (satir: S) => readonly string[];
  // Grup başlığında yazılan; verilmezse yolun son parçası.
  grupBasligi?: (yol: readonly string[]) => ReactNode;
}

// Satırlar dıştan içe başlıklarla gruplanır (kart 3284). Grup sırası satırların ilk göründüğü sıradır; ekran satırları
// grup sırasına göre dizer. Sayı verilmezse grubun bu tablodaki satır sayısı yazılır; sayfalı listede ekran toplamı verir.
export interface TabloGrubu<S> {
  // Satırın grup yolu, dıştan içe (ör. ['hammadde', 'metal']). Boş yol: satır grupsuz, başlıksız çizilir.
  yol: (satir: S) => readonly string[];
  baslik: (yol: readonly string[]) => ReactNode;
  sayi?: (yol: readonly string[]) => number;
  // Başlığın önünde ek denetim (ör. grubu seçen kutu); katlama düğmesinin dışındadır.
  on?: (yol: readonly string[], satirlar: readonly S[]) => ReactNode;
}

type Ogesi<S> = { tur: 'grup'; yol: readonly string[]; satirlar: S[] } | { tur: 'satir'; satir: S };

const YOL_AYRACI = '\u001f';
const yolAnahtari = (yol: readonly string[]) => yol.join(YOL_AYRACI);

export function grupOgeleri<S>(satirlar: readonly S[], yolu: (satir: S) => readonly string[]): Ogesi<S>[] {
  interface Dugum { yol: readonly string[]; satirlar: S[]; cocuk: Map<string, Dugum>; sira: ({ grup: Dugum } | { satir: S })[] }
  const kok: Dugum = { yol: [], satirlar: [], cocuk: new Map(), sira: [] };
  for (const satir of satirlar) {
    let d = kok;
    for (const parca of yolu(satir)) {
      let c = d.cocuk.get(parca);
      if (!c) { c = { yol: [...d.yol, parca], satirlar: [], cocuk: new Map(), sira: [] }; d.cocuk.set(parca, c); d.sira.push({ grup: c }); }
      c.satirlar.push(satir);
      d = c;
    }
    d.sira.push({ satir });
  }
  const cikti: Ogesi<S>[] = [];
  const gez = (d: Dugum) => {
    for (const o of d.sira) {
      if ('grup' in o) { cikti.push({ tur: 'grup', yol: o.grup.yol, satirlar: o.grup.satirlar }); gez(o.grup); }
      else cikti.push({ tur: 'satir', satir: o.satir });
    }
  };
  gez(kok);
  return cikti;
}

const SIRA_METNI = { artan: 'artan sıralı', azalan: 'azalan sıralı' } as const;
const ARIA_SIRA = { artan: 'ascending', azalan: 'descending' } as const;

interface Ozellikler<S> {
  etiket: string;
  sutunlar: readonly Sutun<S>[];
  satirlar: readonly S[];
  satirAnahtari: (satir: S) => string | number;
  satirSec?: (satir: S) => void;
  bosMesaj?: string;
  // Boş listenin altındaki düğme ("Süzgeci temizle" ya da ilk kaydı açan düğme); boş iletinin yanında durur.
  bosEylem?: ReactNode;
  siralama?: Siralama | null;
  siralamaDegistir?: (siralama: Siralama | null) => void;
  // Satır sırasının kendisi bilgidir (rota adımı, ağaç, öncelik sırası, elle dizilen liste): başlıktan sıralama çıkmaz. Sunucuda sayfalanıp sayfa çubuğu
  // tablonun dışında duran listede de verilir: yalnız görünen sayfayı dizmek yanıltır.
  sabitSira?: boolean;
  // Verilince tablonun altında sayfalama çizilir; satır sayısını tablo kendisi bildirir.
  sayfalama?: Omit<SayfalamaOzellikleri, 'satirSayisi'>;
  // Liste sunucuda değil tarayıcıda sayfalanıyorsa bütün satırlar; tablo önce hepsini dizer, sonra `sayfalama` sayfasını keser.
  // `satirlar` sıralanmamış sayfadır.
  butunSatirlar?: readonly S[];
  // Yeni sayfa beklenirken eski satırlar yerinde kalır ve soluk görünür.
  mesgul?: boolean;
  // Verilince tablonun üstünde arama, süzgeç çipleri ve CSV düğmesi çizilir; boş listede de görünür (aramayı geri almak için).
  arac?: TabloAraci<S>;
  // İlk yükleme: satır yokken sütun başlıklarıyla iskelet satırlar çizilir (kart 2090, karar 2081-16). Etki kapatıldıysa
  // "Yükleniyor" kutusu görünür.
  yukleniyor?: boolean;
  // Kart kipinde (dar kap) satır sola kaydırılınca açılan tek hızlı eylem (kart 2090, karar 2081-20). Hangi listede ve hangi
  // eylemle kullanılacağı bağlamada ekran ekran kararlaştırılır (2090-1). Düğme klavye ve ekran okuyucuyla da erişilir.
  satirEylemi?: SatirEylemi<S>;
  // Verilince satırlar seçilebilir ve seçim olunca tablonun altında toplu işlem çubuğu çıkar (kart 2092, karar 2081-24).
  // Hangi listede hangi eylemin olacağı bağlamada kararlaştırılır. Etki kapatıldıysa seçim sütunu çizilmez.
  // `buyukSecim`: telefonda seçim kutusu dokunma boyunda (44 px); yalnız açan ekranda, varsayılan kapalı.
  // `secilmez`: işlemin zaten geri çevireceği satır. `neden` dolu satırın kutusu kapalıdır, "Tümünü seç" onu atlar; kutuya basılınca `bildir`
  // çağrılır, nedeni ekran gösterir (telefonda üstüne gelme yoktur).
  // `tumunuSec`: kart kipinde çubukta "Tümünü seç" düğmesi; toplu işlemi pencere açmadan yazan listede açılmaz (5276).
  toplu?: {
    eylemler: readonly TopluEylem<S>[]; buyukSecim?: boolean; tumunuSec?: boolean;
    secilmez?: { neden: (satir: S) => string | null; bildir: (satir: S, neden: string) => void };
  };
  // 'kaydir': sığmayan tablo kart kipine geçmez, kendi kabında yalnız yana kayar; dikeyde sayfayla kayar, başlık görünen alanın
  // üstünde, `sabit` sütunlar yanlarda kalır (4802). Çok sütunlu izleme listeleri içindir. Verilmezse uyarlanır (sığmayınca kart kipi).
  // 'kayit': kayıt listesi. Geniş ekranda 'kaydir' gibi, telefonda her zaman karttır (kart 3676); matris ve rapor tabloları 'kaydir' kalır.
  kip?: 'uyarlanir' | 'kaydir' | 'kayit';
  // Telefonda kayıt kartının solunda durum şeridi (kart 3676): yeşil yalnız tamam, mavi bilgi (çalışıyor, toplanıyor), turuncu uyarı
  // (kısmi), kırmızı hata (gecikti), gri pasif (bekliyor, planlı); verilmeyen satırda şerit yoktur. Ton rozetin tonudur; renk tek başına anlam taşımaz,
  // rozet metni durumu söyler.
  serit?: (satir: S) => RozetTonu | null | undefined;
  // Satırın türü (`data-tur`, boşlukla ayrılmış sözcükler): ekran satıra göre biçim verir. Biçim `tr[data-tur~="..."]` ile yazılır;
  // `tr:has(...)` yazılmaz (4392: büyük tabloda yazılan her harf bütün hücrelerin stilini yeniden hesaplatıyordu).
  satirTuru?: (satir: S) => string | undefined;
  // Verilince satırlar katlanır başlıklarla gruplanır (kart 3284); katlama tablo açık kaldıkça sürer.
  grup?: TabloGrubu<S>;
  // 3797: verilince satırın solunda açma oku çıkar; açılan satırın altında tam genişlikte bu içerik durur (kalem alt tablosu gibi).
  // null dönen satırda ok yoktur. `satirSec` verilmemişse satıra basmak da açar ve kapatır.
  ayrinti?: (satir: S) => ReactNode;
  // 4440: verilince açma oku satırın alt satırlarını da açar (siparişin kalemleri gibi). Alt satırlar aynı sütunlarla, aynı ızgarada
  // üst satırın hemen altında çizilir; yana kayınca üst satırla birlikte kayar. Seçime, CSV'ye ve durum şeridine girmez; sıralama
  // ve gruplama üst satıra göredir. Anahtarı `<üst anahtar>/<alt anahtar>` olur. null ya da boş dizi dönen satırda alt satır yoktur.
  altSatirlar?: (satir: S) => readonly S[] | null;
  // 4678: açık satırları ekran tutar (adresten açık gelen satır, hücredeki düğmeyle açma); anahtar `satirAnahtari`nın metnidir. Verilmezse
  // tablo kendisi tutar.
  acikSatir?: { acik: ReadonlySet<string>; degistir: (anahtar: string) => void };
  // 4678: satırın hemen üstünde, tam genişlikte içerik (araya kayıt ekleme yeri ve formu); null dönen satırda çizilmez.
  satirOncesi?: (satir: S) => ReactNode;
  // 3881: veri ızgarası (sütun genişliği, sırası, sabitleme, başlık menüsü ve içindeki sütun süzgeci); yalnız yana kayan tabloda etkilidir.
  izgara?: TabloIzgarasi;
  // 5238: telefonda satır kısa kayıttır, `kip` ne olursa olsun; kısa kayıtta yazmayan sütunlar (kartta görünenler) ve `ayrinti` ile
  // `altSatirlar` tek "Ayrıntı" düğmesiyle açılır. Süzgeci olan listede sıralama da süzgeç penceresine girer. Toplu seçim açıkken
  // kart bugünkü gibi bütün alanlarıyla durur: seçilecek kayıt açılmadan okunur.
  kisa?: KisaTarif<S>;
}

export interface TopluEylem<S> {
  anahtar: string;
  baslik: string;
  simge: SimgeAdi;
  yap: (secili: readonly S[]) => void;
  ton?: 'birincil' | 'tehlike';
}

// Satırın içeriği değişince (canlı veri) satır bir an vurgulanır (kart 2092, karar 2081-21). Karşılaştırma içerikledir:
// ekran her çizimde yeni nesne üretse de değişmeyen satır vurgulanmaz. İlk çizimde ve yeni gelen satırda (sayfa değişimi)
// vurgu yoktur.
const VURGU_MS = 1400;
// İmza yalnız kendisiyle karşılaştırılır. Bir geçişte aynı nesne (satırların paylaştığı alt kayıt) bir kez yazıya çevrilir: büyük
// listede her satır aynı üst kaydı taşıyınca JSON.stringify satır sayısının karesiyle büyüyordu (4387). Döngülü satırın imzası yoktur.
// İkili veri (dosya baytı, Blob) gezilmez, yalnız türü ve boyu yazılır: 1 MB'lık PDF'i taşıyan satırın imzası milyon anahtarlı bir yazı
// olup sekmeyi bellek yetersizliğinden çökertiyordu (4488). Aynı boyda başka içerikle değişen dosya bu yüzden vurgulanmaz.
export function satirImzacisi(): (satir: unknown) => string | null {
  const onbellek = new Map<object, string>();
  const yol = new Set<object>();
  const yaz = (d: unknown): string => {
    if (typeof d === 'function' || typeof d === 'symbol' || d === undefined) return '';
    if (d === null || typeof d !== 'object') return JSON.stringify(d) ?? '';
    const ikili = ikiliImza(d);
    if (ikili !== null) return ikili;
    const hazir = onbellek.get(d);
    if (hazir !== undefined) return hazir;
    const j = (d as { toJSON?: unknown }).toJSON;
    if (typeof j === 'function') return yaz((j as () => unknown).call(d));
    if (yol.has(d)) throw new Error('döngü');
    yol.add(d);
    const metin = Array.isArray(d)
      ? `[${d.map(yaz).join(',')}]`
      : `{${Object.keys(d).map((k) => `${JSON.stringify(k)}:${yaz((d as Record<string, unknown>)[k])}`).join(',')}}`;
    yol.delete(d);
    onbellek.set(d, metin);
    return metin;
  };
  return (satir) => { try { return yaz(satir); } catch { yol.clear(); return null; } };
}

function ikiliImza(d: object): string | null {
  if (ArrayBuffer.isView(d)) return `{"$ikili":${JSON.stringify(d.constructor.name)},"n":${d.byteLength}}`;
  if (d instanceof ArrayBuffer) return `{"$ikili":"ArrayBuffer","n":${d.byteLength}}`;
  if (typeof Blob !== 'undefined' && d instanceof Blob) return `{"$ikili":${JSON.stringify(d.type)},"n":${d.size}}`;
  return null;
}

export interface SatirEylemi<S> {
  etiket: (satir: S) => string;
  simge: SimgeAdi;
  yap: (satir: S) => void;
  ton?: 'birincil' | 'tehlike';
}

const ISKELET_SATIRI = 5;
// Birkaç kartlık listede üstte sıralama alanı, kartların kendisinden çok yer tutar.
const KARTTA_SIRALANAN_EN_AZ = 6;
// Kaydırma eşiği ve sürüklenme sayılan en az yol; sürüklenen satıra bırakınca gelen tıklama satırı açmaz.
const KAYDIRMA_ESIGI_PX = 48;
const SURUKLEME_PX = 8;

// Kesilen hücrenin tam metni: yazı ya da sayıysa kendisi, değilse sütunun CSV değeri.
// Varsayılan üst genişlik yalnız düz yazıya uygulanır: kendi düzeni olan hücre (ad + kod satırı, rozetler, resim) olduğu gibi
// kalır; böyle sütun uzun olabilecekse kendi sınırını ya da `kes`i taşır.
function duzMetin(icerik: ReactNode): boolean {
  return typeof icerik === 'string' || typeof icerik === 'number';
}

function kesIpucu<S>(s: Sutun<S>, satir: S, icerik: ReactNode): string | undefined {
  if (typeof icerik === 'string' || typeof icerik === 'number') return String(icerik);
  const d = typeof s.csv === 'function' ? s.csv(satir) : null;
  return d === null || d === undefined || d === '' ? undefined : String(d);
}

export function csvHucresi<S>(s: Sutun<S>, satir: S): CsvDegeri {
  if (typeof s.csv === 'function') return s.csv(satir);
  const icerik = s.hucre(satir);
  return typeof icerik === 'string' || typeof icerik === 'number' ? icerik : null;
}

// Satır düğmelerinin (seç, aç) erişilebilir adı: ilk sütunun metni (JSX hücrede CSV değeri), yoksa satır anahtarı.
function satirAdi<S>(s: Sutun<S> | undefined, satir: S, anahtar: string): string {
  const d = s ? csvHucresi(s, satir) : null;
  return d === null || d === undefined || d === '' ? anahtar : String(d);
}

export function tabloCsvSatirlari<S>(sutunlar: readonly Sutun<S>[], satirlar: readonly S[]): { basliklar: string[]; satirlar: CsvDegeri[][] } {
  const alinan = sutunlar.filter((s) => s.csv !== false);
  return { basliklar: alinan.map((s) => s.baslik), satirlar: satirlar.map((satir) => alinan.map((s) => csvHucresi(s, satir))) };
}

const GRUPSUZ = 'yok';
const YOGUNLUK_SECENEKLERI: readonly [Yogunluk | null, string][] = [[null, 'Cihaza göre'], ['rahat', 'Rahat'], ['yogun', 'Yoğun']];

// 4133: araç satırının sağında tek 3 nokta "Tablo seçenekleri": CSV indirme, satır aralığı, gruplama ve sütunlar.
// `gorunum` verilmemiş tabloda yalnız CSV çıkar.
function TabloSecenekleri<S>({ sutunlar, gizli, gizle, gruplar, grupSecili, grupSec, gorunum, csv, gorunumKaydet, topluSec, secenekler = [] }: {
  sutunlar: readonly Sutun<S>[]; gizli: ReadonlySet<string>; gizle: (anahtar: string, gizli: boolean) => void;
  gruplar: readonly TabloGrupSecenegi<S>[]; grupSecili: string; grupSec: (secim: string) => void;
  gorunum: boolean; csv?: { pasif: boolean; indir: () => void } | undefined; gorunumKaydet?: (() => void) | undefined; topluSec?: (() => void) | undefined; secenekler?: TabloAraci<S>['secenekler'];
}) {
  const [yogunluk, yogunlukYaz] = useYogunluk();
  const kok = useRef<HTMLDetailsElement>(null);
  const [acik, acikYaz] = useState(false);
  // Menü dışına basınca ya da Esc ile kapanır; odak düğmeye döner.
  useEffect(() => {
    if (!acik) return undefined;
    const dis = (o: Event) => { if (kok.current && !kok.current.contains(o.target as Node)) acikYaz(false); };
    const tus = (o: KeyboardEvent) => { if (o.key === 'Escape') { acikYaz(false); kok.current?.querySelector('summary')?.focus(); } };
    document.addEventListener('pointerdown', dis);
    document.addEventListener('keydown', tus);
    return () => { document.removeEventListener('pointerdown', dis); document.removeEventListener('keydown', tus); };
  }, [acik]);
  const secilir = gorunum ? sutunlar.filter((s, i) => i > 0 && s.baslik !== '') : [];
  const kimlik = useId();
  return (
    <details
      ref={kok} className="tc-tablo-gorunum" open={acik} onToggle={(o) => { acikYaz(o.currentTarget.open); }}
      // Esc açılır açılmaz da kapatır: belge dinleyicisi açılış olayından sonra bağlanır, araya basılan Esc kaçıyordu.
      onKeyDown={(o) => { if (o.key === 'Escape' && o.currentTarget.open) { o.currentTarget.open = false; acikYaz(false); o.currentTarget.querySelector('summary')?.focus(); } }}
    >
      <summary className="tc-dugme tc-dugme-ikincil tc-dugme-normal" aria-label="Tablo seçenekleri" title="Tablo seçenekleri"><Simge ad="more" /></summary>
      <div className="tc-tablo-gorunum-panel" role="group" aria-label="Tablo seçenekleri">
        {topluSec && (
          <Dugme simge="check" onClick={() => { topluSec(); acikYaz(false); }}>Toplu seç</Dugme>
        )}
        {gorunumKaydet && (
          <Dugme simge="plus" onClick={() => { gorunumKaydet(); acikYaz(false); }}>Görünümü kaydet</Dugme>
        )}
        {secenekler.map((x) => <Dugme key={x.anahtar} simge={x.simge} onClick={() => { x.sec(); acikYaz(false); }}>{x.baslik}</Dugme>)}
        {csv && (
          <Dugme simge="download" disabled={csv.pasif} onClick={() => { csv.indir(); acikYaz(false); }}>CSV dışa aktar</Dugme>
        )}
        {gorunum && (
          <fieldset>
            <legend>Satır aralığı</legend>
            {YOGUNLUK_SECENEKLERI.map(([d, b]) => (
              <label key={b}><input type="radio" name="tc-tablo-yogunluk" checked={yogunluk === d} onChange={() => { yogunlukYaz(d); }} /> {b}</label>
            ))}
          </fieldset>
        )}
        {gruplar.length > 0 && (
          <fieldset>
            <legend>Grupla</legend>
            {[{ anahtar: GRUPSUZ, baslik: 'Yok' }, ...gruplar].map((g) => (
              <label key={g.anahtar}><input type="radio" name={`tc-tablo-grup-${String(kimlik)}`} checked={grupSecili === g.anahtar} onChange={() => { grupSec(g.anahtar); }} /> {g.baslik}</label>
            ))}
          </fieldset>
        )}
        {secilir.length > 0 && (
          <fieldset>
            <legend>Sütunlar</legend>
            {secilir.map((s) => (
              <label key={s.anahtar}><input type="checkbox" checked={!sutunGizliMi(gizli, s)} onChange={(o) => { sutunGizle(gizle, s, !o.target.checked); }} /> {s.baslik}</label>
            ))}
          </fieldset>
        )}
      </div>
    </details>
  );
}

// Başlıksız, CSV'ye girmeyen (eylem, simge) ve süzgeçsiz işaretli sütun süzülmez.
const suzulebilir = <S,>(s: Sutun<S>) => s.baslik !== '' && s.csv !== false && !s.suzgecsiz;

function suzgecMetni(sz: TabloSutunSuzgeci, anahtar: string): string {
  const parcalar: string[] = [];
  const m = (sz.degerler[anahtar] ?? '').trim();
  if (m) parcalar.push(`"${m}"`);
  const sec = sz.secim?.[anahtar];
  if (sec) parcalar.push(sec.length === 0 ? 'hiçbiri' : sec.length <= 2 ? sec.map((d) => d || BOS_DEGER_ADI).join(', ') : `${sec.slice(0, 2).map((d) => d || BOS_DEGER_ADI).join(', ')} +${String(sec.length - 2)}`);
  return parcalar.join(' · ');
}

// 4284: etkin sütun süzgeçleri araç satırının altında çip olarak durur (her ölçüde); çip süzgeci kaldırır.
function EtkinSuzgecler<S>({ sutunlar, sz }: { sutunlar: readonly Sutun<S>[]; sz: TabloSutunSuzgeci }) {
  const etkin = sutunlar.filter((s) => suzulebilir(s) && suzgecEtkin(sz, s.anahtar));
  if (etkin.length === 0) return null;
  const kaldir = (a: string) => { sz.degistir(a, ''); sz.secimDegistir?.(a, null); };
  return (
    <div className="tc-tablo-etkin-suzgec" role="group" aria-label="Etkin sütun süzgeçleri">
      {etkin.map((s) => (
        <button key={s.anahtar} type="button" className="tc-tablo-suzgec-cip" aria-label={`${s.baslik} süzgecini kaldır: ${suzgecMetni(sz, s.anahtar)}`} title={`${s.baslik}: ${suzgecMetni(sz, s.anahtar)}`} onClick={() => { kaldir(s.anahtar); }}>
          <Simge ad="suzgec" boyut="k" />
          <span className="tc-tablo-suzgec-cip-metin"><span className="tc-tablo-suzgec-cip-ad">{s.baslik}:</span> {suzgecMetni(sz, s.anahtar)}</span>
          <Simge ad="x" boyut="k" />
        </button>
      ))}
      {etkin.length > 1 && (
        <button type="button" className="tc-tablo-suzgec-temizle" onClick={() => { for (const s of etkin) kaldir(s.anahtar); }}>Tümünü temizle</button>
      )}
    </div>
  );
}

interface SiraOzellikleri { siralama: Siralama | null; degistir: (siralama: Siralama | null) => void; secenekler: readonly Secenek[] }

// Kartta sütun başlığı yoktur: sütun seçilir, yön yanındaki düğmeyle çevrilir. Seçim kaydedilecek bir yazı değildir (`data-yazi-degil`).
function SiraSecimi({ siralama, degistir, secenekler }: SiraOzellikleri) {
  return (
    <div className="tc-tablo-siralar" role="group" aria-label="Sıralama">
      <Secim etiket="Sırala" data-yazi-degil="" value={siralama?.alan ?? ''} bosSecenek="Seçiniz" secenekler={secenekler}
        onChange={(o) => { degistir(o.target.value === '' ? null : { alan: o.target.value, yon: 'artan' }); }} />
      {siralama && (
        <Dugme simge={siralama.yon === 'artan' ? 'up' : 'down'} onClick={() => { degistir({ alan: siralama.alan, yon: siralama.yon === 'artan' ? 'azalan' : 'artan' }); }}>
          {siralama.yon === 'artan' ? 'Artan' : 'Azalan'}
        </Dugme>
      )}
    </div>
  );
}

// 4284: telefonda (kart kipinde) sütun başlığı yoktur; süzgeçler araç satırındaki düğmeyle açılan yan pencerededir. `sira` verilince
// (kısa kayıt) sıralama da aynı penceredir: listenin üstünde ayrı satır tutmaz.
function SuzgecPenceresi<S>({ sutunlar, sz, sira }: { sutunlar: readonly Sutun<S>[]; sz: TabloSutunSuzgeci; sira?: SiraOzellikleri | undefined }) {
  const [acik, acikYaz] = useState(false);
  const liste = sutunlar.filter(suzulebilir);
  const sayi = liste.filter((s) => suzgecEtkin(sz, s.anahtar)).length;
  if (liste.length === 0 && !sira) return null;
  const ad = sira ? 'Süzgeç ve sırala' : 'Süzgeç';
  return (
    <>
      <Dugme simge="suzgec" aria-haspopup="dialog" onClick={() => { acikYaz(true); }}>{sayi > 0 ? `${ad} (${String(sayi)})` : ad}</Dugme>
      <Pencere acik={acik} kapat={() => { acikYaz(false); }} baslik={sira ? ad : 'Sütun süzgeçleri'} tur="yan"
        alt={(
          <>
            {sayi > 0 && <Dugme simge="x" onClick={() => { for (const s of liste) { sz.degistir(s.anahtar, ''); sz.secimDegistir?.(s.anahtar, null); } }}>Tümünü temizle</Dugme>}
            <Dugme tur="birincil" onClick={() => { acikYaz(false); }}>Sonuçları göster</Dugme>
          </>
        )}>
        <div className="tc-tablo-suzgec-pencere">
          {sira && sira.secenekler.length > 0 && <SiraSecimi {...sira} />}
          {liste.map((s) => (
            <details key={s.anahtar} className="tc-tablo-suzgec-bolum" open={suzgecEtkin(sz, s.anahtar) || undefined}>
              <summary>
                <span>{s.baslik}</span>
                {suzgecEtkin(sz, s.anahtar) && <span className="tc-tablo-suzgec-ozet">{suzgecMetni(sz, s.anahtar)}</span>}
              </summary>
              <SutunSuzgeci
                baslik={s.baslik} deger={sz.degerler[s.anahtar] ?? ''} degistir={(d) => { sz.degistir(s.anahtar, d); }}
                secili={sz.secim?.[s.anahtar] ?? null} secimDegistir={sz.secimDegistir ? (x) => { sz.secimDegistir?.(s.anahtar, x); } : undefined}
                secenekler={sz.secenekler ? () => sz.secenekler?.(s.anahtar) ?? [] : undefined}
              />
            </details>
          ))}
        </div>
      </Pencere>
    </>
  );
}

function AracCubugu<S>({ arac, sutunlar, satirlar, gizli, gizle, grupSecili, grupSec, grupSecilir, suzgec: sutunSuzgeci, suzgecPenceresi, sira }: {
  arac: TabloAraci<S>; sutunlar: readonly Sutun<S>[]; satirlar: readonly S[];
  gizli: ReadonlySet<string>; gizle: (anahtar: string, gizli: boolean) => void;
  grupSecili: string; grupSec: (secim: string) => void; grupSecilir: boolean;
  suzgec?: TabloSutunSuzgeci; suzgecPenceresi: boolean; sira: SiraOzellikleri | undefined;
}) {
  const { arama, suzgec, csv, sag, sol, gorunum, gorunumKaydet, topluSec, topluSecYeri = 'menu', secenekler } = arac;
  const menudeSec = topluSecYeri === 'menu' ? topluSec : undefined;
  const aktarilan = csv?.satirlar ?? satirlar;
  return (
    <>
    <div className="tc-tablo-arac">
      {sol}
      {arama && (
        <div className="tc-tablo-arama">
          <Girdi
            etiket={arama.etiket ?? 'Ara'} type="search" value={arama.deger} placeholder={arama.yerTutucu ?? 'Ara'}
            onChange={(o) => { arama.degistir(o.target.value); }}
          />
        </div>
      )}
      {suzgec && suzgec.secenekler.length > 0 && (
        <FiltreCipleri etiket={suzgec.etiket} secenekler={suzgec.secenekler} secili={suzgec.secili} sec={suzgec.sec} />
      )}
      {(csv || sag || gorunum || gorunumKaydet || topluSec || secenekler || (sutunSuzgeci && suzgecPenceresi)) && (
        <div className="tc-tablo-arac-sag">
          {topluSec && menudeSec === undefined && <Dugme simge="check" className="tc-tablo-toplu-sec" aria-label="Toplu seç" title="Toplu seç" onClick={topluSec}><span>Toplu seç</span></Dugme>}
          {sag}
          {sutunSuzgeci && suzgecPenceresi && <SuzgecPenceresi sutunlar={sutunlar} sz={sutunSuzgeci} sira={sira} />}
          {(gorunum || csv || gorunumKaydet || menudeSec || secenekler) && (
            <TabloSecenekleri
              sutunlar={sutunlar} gizli={gizli} gizle={gizle} gruplar={gorunum && grupSecilir ? (gorunum.gruplar ?? []) : []}
              grupSecili={grupSecili} grupSec={grupSec} gorunum={gorunum !== undefined} gorunumKaydet={gorunumKaydet} topluSec={menudeSec} secenekler={secenekler}
              csv={csv && {
                pasif: aktarilan.length === 0,
                indir: csv.indir ?? (() => {
                  const { basliklar, satirlar: veri } = tabloCsvSatirlari(sutunlar, aktarilan);
                  csvIndir(csv.ad, basliklar, veri);
                }),
              }}
            />
          )}
        </div>
      )}
    </div>
    {sutunSuzgeci && <EtkinSuzgecler sutunlar={sutunlar} sz={sutunSuzgeci} />}
    </>
  );
}

// Tablo kabına sığmayınca her satır karta döner; sütun başlığı hücrenin önünde yazılır, sütun gizlenmez.
// Eşik ekran genişliği değildir: aynı ekranda dar tablo sığar, geniş tablo sığmaz; ölçü içerikten gelir.
function TabloIskeleti<S>({ etiket, sutunlar }: { etiket: string; sutunlar: readonly Sutun<S>[] }) {
  return (
    <div className="tc-tablo-kap" data-olcer="" aria-busy="true">
      <span className="tc-gizli-etiket" role="status">Yükleniyor</span>
      <table className="tc-tablo tc-tablo-iskelet" aria-label={etiket} aria-hidden="true">
        <thead><tr>{sutunlar.map((s) => <th key={s.anahtar} scope="col">{s.baslik}</th>)}</tr></thead>
        <tbody>
          {Array.from({ length: ISKELET_SATIRI }, (_, i) => (
            <tr key={i}>{sutunlar.map((s) => <td key={s.anahtar}><span className="tc-iskelet" /></td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Kaydirma { x0: number; y0: number; dx: number; kimlik: number; satir: HTMLTableRowElement; acikti: boolean }

// Tarayıcı :focus-visible seçicisini tanımıyorsa (eski motor, test ortamı) klavye odağı sayılmaz.
const odakGorunur = (el: Element): boolean => { try { return el.matches(':focus-visible'); } catch { return false; } };

// Kart kipinde satır sola kaydırılınca hızlı eylem açılır; eşiği geçmeyen kaydırma kapanır. Aynı anda tek satır açıktır.
function useSatirKaydirma(etkin: boolean) {
  const suren = useRef<Kaydirma | null>(null);
  const acik = useRef<HTMLTableRowElement | null>(null);
  const yutulacak = useRef(false);
  const kapat = (tr: HTMLTableRowElement | null) => {
    tr?.removeAttribute('data-eylem-acik');
    tr?.style.removeProperty('--kaydir-x');
  };
  const olaylar = (): Pick<HTMLAttributes<HTMLTableRowElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onClickCapture' | 'onFocus' | 'onBlur'> => {
    if (!etkin) return {};
    return {
      // Satırın içinde klavye odağı varken eylem görünür. CSS'te `tr:has(:focus-visible)` yazılmaz: :has sayfadaki her değişiklikte
      // bütün hücreleri yeniden hesaplatır (4392); odak işareti satıra buradan yazılır.
      onFocus: (o: FocusEvent<HTMLTableRowElement>) => {
        if (o.target === o.currentTarget) return;
        if (odakGorunur(o.target)) o.currentTarget.setAttribute('data-ic-odak', '');
        else o.currentTarget.removeAttribute('data-ic-odak');
      },
      onBlur: (o: FocusEvent<HTMLTableRowElement>) => {
        if (!(o.relatedTarget instanceof Node && o.currentTarget.contains(o.relatedTarget))) o.currentTarget.removeAttribute('data-ic-odak');
      },
      onPointerDown: (o: PointerEvent<HTMLTableRowElement>) => {
        if (o.button !== 0 || !etkiAcik('satir-kaydirma')) return;
        if (o.target instanceof Element && o.target.closest('.tc-tablo-eylem')) return;
        const tr = o.currentTarget;
        if (acik.current && acik.current !== tr) { kapat(acik.current); acik.current = null; }
        suren.current = { x0: o.clientX, y0: o.clientY, dx: 0, kimlik: o.pointerId, satir: tr, acikti: tr.hasAttribute('data-eylem-acik') };
      },
      onPointerMove: (o: PointerEvent<HTMLTableRowElement>) => {
        const k = suren.current;
        if (k?.kimlik !== o.pointerId) return;
        const dx = o.clientX - k.x0;
        if (Math.abs(dx) < SURUKLEME_PX && k.dx === 0) return;
        if (k.dx === 0 && Math.abs(o.clientY - k.y0) > Math.abs(dx)) { suren.current = null; return; }
        k.dx = dx;
        k.satir.setAttribute('data-kaydiriliyor', '');
        k.satir.style.setProperty('--kaydir-x', `${String(Math.min(0, dx + (k.acikti ? -KAYDIRMA_ESIGI_PX * 2 : 0)))}px`);
      },
      onPointerUp: (o: PointerEvent<HTMLTableRowElement>) => {
        const k = suren.current;
        if (k?.kimlik !== o.pointerId) return;
        suren.current = null;
        k.satir.removeAttribute('data-kaydiriliyor');
        if (k.dx === 0) {
          if (k.acikti) { kapat(k.satir); acik.current = null; yutulacak.current = true; }
          return;
        }
        yutulacak.current = true;
        k.satir.style.removeProperty('--kaydir-x');
        const ac = k.acikti ? k.dx < KAYDIRMA_ESIGI_PX : k.dx < -KAYDIRMA_ESIGI_PX;
        if (ac) { k.satir.setAttribute('data-eylem-acik', ''); acik.current = k.satir; }
        else { kapat(k.satir); acik.current = null; }
      },
      onPointerCancel: () => {
        const k = suren.current;
        suren.current = null;
        if (k) { k.satir.removeAttribute('data-kaydiriliyor'); k.satir.style.removeProperty('--kaydir-x'); }
      },
      onClickCapture: (o) => {
        if (!yutulacak.current) return;
        yutulacak.current = false;
        if (o.target instanceof Element && o.target.closest('.tc-tablo-eylem')) return;
        o.stopPropagation();
      },
    };
  };
  return olaylar;
}

// 2993 a: girilmemiş değer soluk çizgiyle görünür ("yok" sıfır ya da "hayır" gibi okunuyordu); ipucu ve ekran okuyucu "Girilmemiş" der.
export const BOS_HUCRE_METNI = 'Girilmemiş';
function BosHucre() {
  return <span className="tc-tablo-yok" title={BOS_HUCRE_METNI}><span aria-hidden="true">—</span><span className="tc-gizli-etiket">{BOS_HUCRE_METNI}</span></span>;
}

const bosDeger = (d: ReactNode) => d === null || d === undefined || d === '';

// Tablo yalnız sıralama simgelerinin eni yüzünden sığmıyorsa simgeler başlığın iç boşluğuna taşınır (dar-siralama.css): sıralama
// eklenince tablo karta düşmesin ya da yana kaymaya başlamasın. Yine sığmıyorsa simgeler yerinde kalır; yalnız kayan tabloda, sağ sütunun
// yapışmadığı 1024 altında taşınmış kalır: satırın işlem düğmeleri sıralama yüzünden daha uzağa itilmez.
function siralamaylaSigar(kap: HTMLElement, kayar = false): boolean {
  kap.removeAttribute('data-dar-siralama');
  if (kap.scrollWidth <= kap.clientWidth) return true;
  if (!kap.querySelector('thead .tc-tablo-sirala')) return false;
  kap.setAttribute('data-dar-siralama', '');
  if (kap.scrollWidth <= kap.clientWidth) return true;
  if (!kayar || window.matchMedia?.('(max-width: 1023px)').matches !== true) kap.removeAttribute('data-dar-siralama');
  return false;
}

export function Tablo<S>({
  etiket, sutunlar: tumSutunlar, satirlar: verilenSatirlar, satirAnahtari, satirSec, bosMesaj, bosEylem, siralama: verilenSiralama = null,
  siralamaDegistir: ekranSiralar, sabitSira = false, sayfalama, butunSatirlar, mesgul = false, arac,
  yukleniyor = false, satirEylemi, toplu, kip = 'uyarlanir', serit, satirTuru, grup: verilenGrup, ayrinti, altSatirlar, acikSatir, satirOncesi, izgara, kisa,
}: Ozellikler<S>) {
  const [katli, katliYaz] = useState<ReadonlySet<string>>(() => new Set());
  const [gizliSutunlar, gizliYaz] = useGizliSutunlar(arac?.gorunum?.anahtar ?? null);
  const [yogunluk] = useYogunluk();
  const [grupTercihi, grupSec] = useGrupSecimi(arac?.gorunum?.gruplar?.length ? arac.gorunum.anahtar : null);
  const grupSecenekleri = arac?.gorunum?.gruplar ?? [];
  const grupSecili = grupSecenekleri.some((g) => g.anahtar === grupTercihi) || grupTercihi === GRUPSUZ
    ? (grupTercihi ?? GRUPSUZ) : (arac?.gorunum?.varsayilanGrup ?? GRUPSUZ);
  const secilenGrup = grupSecenekleri.find((g) => g.anahtar === grupSecili);
  const grup: TabloGrubu<S> | undefined = verilenGrup ?? (secilenGrup
    ? { yol: secilenGrup.yol, baslik: secilenGrup.grupBasligi ?? ((yol) => yol[yol.length - 1]) } : undefined);
  const anahtar = (satir: S) => String(satirAnahtari(satir));
  // Sayfalı listede yalnız görünen satırları dizmek yanıltır; araya kayıt eklenen tabloda satırın yeri bilgidir.
  const yerelSiralanir = ekranSiralar === undefined && !sabitSira && (sayfalama === undefined || butunSatirlar !== undefined) && satirOncesi === undefined;
  const yerel = useYerelSiralama({
    acik: yerelSiralanir, satirlar: verilenSatirlar, butunSatirlar, sutunlar: tumSutunlar, anahtar, grupYolu: grup?.yol, sayfalama,
  });
  const satirlar = yerel.satirlar;
  const siralama = yerelSiralanir ? yerel.siralama : verilenSiralama;
  const siralamaDegistir = yerelSiralanir ? yerel.degistir : ekranSiralar;
  const [acikSatirlar, acikSatirlarYaz] = useState<ReadonlySet<string>>(() => new Set());
  // İlk sütun satırın kimliğidir: kullanıcı gizleyemez, boş olsa da çizilir.
  const gorunenSutunlar = tumSutunlar.filter((s, i) => i === 0 || !(
    (arac?.gorunum && sutunGizliMi(gizliSutunlar, s)) || (s.bossaGizle && satirlar.length > 0 && satirlar.every((r) => bosDeger(s.hucre(r))))
  ));
  const telefon = useTelefon();
  const topluAcik = toplu !== undefined && toplu.eylemler.length > 0 && etkiAcik('toplu-islem');
  const kisaTarif = telefon && !topluAcik ? kisa : undefined;
  const kayitKarti = telefon && (kip === 'kayit' || kisaTarif !== undefined);
  const kaydir = kisaTarif === undefined && (kip === 'kaydir' || (kip === 'kayit' && !telefon));
  const [duzen, duzenYaz] = useTabloDuzeni(izgara?.anahtar ?? null);
  const izgaraEtkin = izgara !== undefined && kaydir;
  const sutunlar = izgaraEtkin ? izgaraSirasi(gorunenSutunlar, duzen) : gorunenSutunlar;
  // Taşıma sırası gizli sütunları da tutar: gizlenen sütun açılınca eski yerine döner.
  const tamSira = izgaraSirasi(tumSutunlar.map((s) => ({ anahtar: s.anahtar })), { ...duzen, sabit: {} }).slice(1).map((s) => s.anahtar);
  const sutunTasiyici = (tasinan: string, hedef: string) => { duzenYaz({ ...duzen, sira: sutunTasi(tamSira, tasinan, hedef) }); };
  const surukleme = useSutunSuruklemesi(sutunTasiyici);
  const kartBasligi = sutunlar.find((s) => s.baslik !== '' && s.kartta !== false);
  const acikIsaretli = sutunlar.some((s) => s.kartta === true);
  const ilkUc = new Set(sutunlar.filter((s) => s.baslik !== '').slice(0, 3));
  const rozetMi = (s: Sutun<S>) => s.kartRozet === true || (s.anahtar === 'durum' && s.kartta !== false);
  // Kompakt kartta sütunun görünürlüğü; kartta olmayan kiplerde yalnız `kartta: false` gizler. İşaretsiz listenin kısa kaydında üç sütun
  // sınırı yoktur: kalanı "Ayrıntı"dadır.
  const kartGizli = (s: Sutun<S>) => (kayitKarti && kip === 'kayit'
    ? s.kartta === false || !(s === kartBasligi || rozetMi(s) || s.sabit === 'sag' || (acikIsaretli ? s.kartta === true : kisaTarif !== undefined || ilkUc.has(s)))
    : s.kartta === false);
  const kap = useRef<HTMLDivElement>(null);
  const [kart, kartYaz] = useState(false);
  const kaydirma = useSatirKaydirma(kart && satirEylemi !== undefined);
  useIzgaraOlcusu(kap, izgaraEtkin && !kart, duzen, `${sutunlar.map((s) => s.anahtar).join(',')}|${yogunluk ?? ''}`, satirlar);
  const imzalar = useRef<Map<string, { satir: S; imza: string | null }> | null>(null);
  const [secili, seciliYaz] = useState<ReadonlySet<string>>(() => new Set());
  const kimlik = useId();

  // Yalnız satır listesi değişince karşılaştırılır; aynı satır nesnesinin imzası yeniden çıkarılmaz (4387: büyük listede her çizimde
  // bütün satırları yazıya çevirmek ekranı saniyelerce kilitliyordu).
  useLayoutEffect(() => {
    const onceki = imzalar.current;
    const imzala = satirImzacisi();
    const yeni = new Map(satirlar.map((satir) => {
      const k = anahtar(satir);
      const o = onceki?.get(k);
      return [k, { satir, imza: o !== undefined && o.satir === satir ? o.imza : imzala(satir) }] as const;
    }));
    imzalar.current = yeni;
    const el = kap.current;
    if (!onceki || !el || !etkiAcik('canli-vurgu')) return;
    for (const tr of el.querySelectorAll<HTMLTableRowElement>('tbody tr[data-satir]')) {
      const k = tr.getAttribute('data-satir') ?? '';
      const eski = onceki.get(k)?.imza;
      if (eski === undefined || eski === null || eski === yeni.get(k)?.imza) continue;
      tr.removeAttribute('data-degisti');
      void tr.offsetWidth;
      tr.setAttribute('data-degisti', '');
      setTimeout(() => { tr.removeAttribute('data-degisti'); }, VURGU_MS);
    }
  }, [satirlar]);

  const secilmez = toplu?.secilmez?.neden;
  // Listede artık olmayan ya da seçilemez olan satır seçimden düşer (sayfa değişti, kayıt silindi, durumu değişti).
  useEffect(() => {
    seciliYaz((onceki) => {
      if (onceki.size === 0) return onceki;
      const var_ = new Set(satirlar.filter((satir) => (secilmez?.(satir) ?? null) === null).map((satir) => String(satirAnahtari(satir))));
      const kalan = [...onceki].filter((k) => var_.has(k));
      return kalan.length === onceki.size ? onceki : new Set(kalan);
    });
  }, [satirlar, satirAnahtari, secilmez]);

  const bos = satirlar.length === 0;
  const secilebilen = topluAcik && secilmez ? satirlar.filter((satir) => secilmez(satir) === null) : satirlar;
  const hepsiSecili = secili.size > 0 && secili.size === secilebilen.length;
  const hepsiniSec = () => { seciliYaz(new Set(secilebilen.map(anahtar))); };
  // Kart kipinde başlık satırı görünmez; "Tümünü seç" isteyen listede seçim çubuğuna iner.
  const tumunuSecCubukta = kart && toplu?.tumunuSec === true;

  useLayoutEffect(() => {
    const el = kap.current;
    if (kaydir) { kartYaz(false); return undefined; }
    if (kayitKarti) { kartYaz(true); return undefined; }
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let sonEn = -1;
    // Sığma yalnız tablo kipinde ölçülür. Kart kipinden ölçüm için çıkmak sayfayı kısaltıp kaydırma yerini
    // oynatır; bu yüzden kart kipinde yalnız kabın genişliği değişince yeniden ölçülür, içerik değişince değil.
    const olc = () => {
      const en = el.clientWidth;
      const kartta = el.hasAttribute('data-kip');
      if (kartta && en === sonEn) return;
      sonEn = en;
      el.removeAttribute('data-kip');
      const sigmiyor = !siralamaylaSigar(el);
      if (kartta) el.setAttribute('data-kip', 'kart');
      kartYaz(sigmiyor);
    };
    const izleyen = new ResizeObserver(olc);
    izleyen.observe(el);
    const tablo = el.querySelector('table');
    if (tablo) izleyen.observe(tablo);
    olc();
    // Yazı tipi sonradan yüklenince genişlikler değişir; ilk ölçüm yedek yazı tipiyle yapılmış olabilir.
    let canli = true;
    void document.fonts?.ready.then(() => { if (canli) { sonEn = -1; olc(); } });
    return () => { canli = false; izleyen.disconnect(); };
  }, [bos, kaydir, kayitKarti]);

  // Kayan tabloda yapışık kimlik sütunu ile son sütun kaba birlikte sığmazsa kimlik sütunu satırla akar: yoksa sona kaydırınca
  // son sütundaki eylem düğmesi kimliğin altında kalır (4015). Ölçü yapışıklıktan bağımsızdır (genişlik değişmez), döngü olmaz.
  useLayoutEffect(() => {
    const el = kap.current;
    if (!kaydir || !el || typeof ResizeObserver === 'undefined') return undefined;
    const olc = () => {
      siralamaylaSigar(el, true);
      const ornekler = [...el.querySelectorAll<HTMLTableRowElement>('tbody tr[data-satir]')].slice(0, 30);
      let akar = false;
      for (const tr of ornekler) {
        const son = tr.lastElementChild;
        const kimlik = tr.querySelector(':scope > td.tc-tablo-sabit-sol')
          ?? (window.matchMedia?.('(max-width: 767px)').matches ? tr.querySelector(':scope > td:not(.tc-tablo-sec)') : null);
        if (!kimlik || !son || kimlik === son) continue;
        // Konum değil genişlik toplanır: yapışık hücrenin konumu kaydırma payını içerir, sağdayken ölçüm yanılırdı.
        let solu = 0;
        for (let h: Element | null = tr.firstElementChild; h; h = h.nextElementSibling) {
          solu += h.getBoundingClientRect().width;
          if (h === kimlik) break;
        }
        if (solu + son.getBoundingClientRect().width > el.clientWidth + 1) { akar = true; break; }
      }
      if (akar) el.setAttribute('data-sabit-akar', ''); else el.removeAttribute('data-sabit-akar');
    };
    const izleyen = new ResizeObserver(olc);
    izleyen.observe(el);
    const tablo = el.querySelector('table');
    if (tablo) izleyen.observe(tablo);
    olc();
    return () => { izleyen.disconnect(); };
  }, [bos, kaydir, satirlar]);

  const sayfaDegistir = (sayfa: number) => {
    sayfalama?.degistir(sayfa);
    // Sayfalama listenin altındadır: yeni sayfa baştan okunsun diye liste başı görünür yere alınır.
    const el = kap.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView?.({ block: 'start' });
  };
  // Arama ya da sütun süzgeci değişince ilk sayfaya dönülür: süzülen liste kısalır, eski sayfada kalan kullanıcı süzgeç işe
  // yaramıyor sanır (4616). Ekran kendisi döndürmese de (adresten gelen arama, unutulan çağrı) tablo döndürür; zaten ilk
  // sayfadaysa çağrı yapılmaz.
  const suzgecImzasi = JSON.stringify([arac?.arama?.deger ?? '', izgara?.suzgec?.degerler ?? null, izgara?.suzgec?.secim ?? null]);
  const sonSuzgec = useRef(suzgecImzasi);
  const sayfalamaRef = useRef(sayfalama);
  sayfalamaRef.current = sayfalama;
  useEffect(() => {
    if (sonSuzgec.current === suzgecImzasi) return;
    sonSuzgec.current = suzgecImzasi;
    const s = sayfalamaRef.current;
    if (s && s.sayfa > 1) s.degistir(1);
  }, [suzgecImzasi]);
  const alt = sayfalama && <Sayfalama {...sayfalama} degistir={sayfaDegistir} satirSayisi={satirlar.length} />;

  // Tek satırlık listede dizilecek bir şey yoktur; sıralama açıkken satır teke inerse düğme kalır ki kaldırılabilsin.
  const kendiligindenSiralanir = (yerelSiralanir && (satirlar.length > 1 || siralama !== null)) || (ekranSiralar !== undefined && izgara?.butunListe === true);
  const siralanan = kendiligindenSiralanir ? sutunlar.filter((s) => sutunSiralanir(s, satirlar))
    : ekranSiralar ? sutunlar.filter((s) => s.sirala) : [];
  const sutunSuzgeci = izgara?.suzgec;
  const siraOzellikleri = siralamaDegistir && {
    siralama, degistir: siralamaDegistir, secenekler: siralanan.map((s) => ({ deger: s.anahtar, baslik: s.baslik })),
  };
  // Süzgeç penceresi araç satırındadır; araç satırı ya da süzgeci olmayan listede sıralama kartların üstünde kalır.
  const siraPencerede = kisaTarif !== undefined && arac !== undefined && sutunSuzgeci !== undefined;
  const ust = arac && <AracCubugu arac={arac} sutunlar={tumSutunlar} satirlar={satirlar} gizli={gizliSutunlar} gizle={gizliYaz} grupSecili={grupSecili} grupSec={grupSec} grupSecilir={verilenGrup === undefined}
    suzgec={sutunSuzgeci} suzgecPenceresi={!izgaraEtkin} sira={siraPencerede ? siraOzellikleri : undefined} />;

  if (bos && yukleniyor) {
    return <>{ust}{etkiAcik('tablo-iskelet') ? <TabloIskeleti etiket={etiket} sutunlar={sutunlar} /> : <DurumKutusu durum="yukleniyor" />}</>;
  }
  // Sütun süzgeci hiçbir satıra uymazsa başlık (ve açık süzgeç menüsü) yerinde kalır; boş iletisi gövdede çıkar (4133).
  // Izgara yalnız kaydırma kipinde etkindir; kart kipinde süzgeç araç satırındaki pencerededir, boş iletisi modülün `bosMesaj`ıdır (çipler üstte).
  const suzgecBos = bos && izgaraEtkin && tumSutunlar.some((s) => suzgecEtkin(izgara.suzgec, s.anahtar));
  if (bos && !suzgecBos) return <>{ust}<DurumKutusu durum="bos" mesaj={bosMesaj}>{bosEylem}</DurumKutusu>{alt}</>;

  const sabitSinif = (s: Sutun<S>) => (kaydir && s.sabit ? `tc-tablo-sabit-${s.sabit}` : undefined);
  const yon = (s: Sutun<S>) => (siralama?.alan === s.anahtar ? siralama.yon : null);
  const sirala = (s: Sutun<S>) => siralamaDegistir?.(sonrakiSiralama(siralama, s.anahtar));
  const ok = (s: Sutun<S>) => {
    const y = yon(s);
    if (y) return <Simge ad={y === 'artan' ? 'up' : 'down'} boyut="k" />;
    return <span className="tc-tablo-sirasiz"><Simge ad="sort" boyut="k" /></span>;
  };

  const suzuluyor = (s: Sutun<S>) => izgaraEtkin && suzulebilir(s) && suzgecEtkin(izgara?.suzgec, s.anahtar);
  const izgaraMenusu = (s: Sutun<S>, i: number) => {
    if (!izgara) return null;
    const komsu = (yon: -1 | 1) => {
      const k = sutunlar[i + yon];
      return k && k.anahtar !== tumSutunlar[0]?.anahtar && s.anahtar !== tumSutunlar[0]?.anahtar && k.sabit === s.sabit ? k : undefined;
    };
    const gizle = izgara.gizle ? () => { izgara.gizle?.(s.anahtar); }
      : arac?.gorunum ? () => { sutunGizle(gizliYaz, s, true); } : undefined;
    const grupMetni = izgara.grupla?.secenekler[s.anahtar];
    const sz = izgara.suzgec;
    return (
      <BaslikMenusu
        baslik={s.baslik} sutun={s.anahtar} ilk={s.anahtar === tumSutunlar[0]?.anahtar} sabit={s.sabit}
        genislikli={duzen.genislik[s.anahtar] !== undefined} siralanir={siralanan.includes(s)}
        siralama={siralama} siralamaDegistir={siralamaDegistir}
        sola={komsu(-1) !== undefined} saga={komsu(1) !== undefined}
        tasi={(yon) => { const k = komsu(yon); if (k) sutunTasiyici(s.anahtar, k.anahtar); }}
        sabitle={(y) => { duzenYaz(duzenSabit(duzen, s.anahtar, y)); }}
        sigdir={() => { duzenYaz(duzenGenislik(duzen, s.anahtar, null)); }}
        gizle={gizle}
        grupla={grupMetni !== undefined && izgara.grupla ? { metin: grupMetni, sec: () => { izgara.grupla?.sec(s.anahtar); } } : undefined}
        suzgec={sz && suzulebilir(s) ? {
          deger: sz.degerler[s.anahtar] ?? '', degistir: (d) => { sz.degistir(s.anahtar, d); },
          secili: sz.secim?.[s.anahtar] ?? null, secimDegistir: sz.secimDegistir ? (x) => { sz.secimDegistir?.(s.anahtar, x); } : undefined,
          secenekler: sz.secenekler ? () => sz.secenekler?.(s.anahtar) ?? [] : undefined,
          ozel: sz.ozel?.(s.anahtar),
        } : undefined}
      />
    );
  };

  const acilir = ayrinti !== undefined || altSatirlar !== undefined;
  const sutunSayisi = sutunlar.length + (topluAcik ? 1 : 0) + (acilir ? 1 : 0) + (kart && satirEylemi ? 1 : 0);
  const acKapa = (k: string) => {
    if (acikSatir) { acikSatir.degistir(k); return; }
    acikSatirlarYaz((o) => { const y = new Set(o); if (y.has(k)) y.delete(k); else y.add(k); return y; });
  };
  const ogeler: Ogesi<S>[] = grup ? grupOgeleri(satirlar, grup.yol) : satirlar.map((satir) => ({ tur: 'satir', satir }));
  // Katlanmış grubun altındaki satırlar ve alt gruplar çizilmez.
  const gizli = (yol: readonly string[], kendisi: boolean) => {
    for (let n = 1; n <= yol.length - (kendisi ? 1 : 0); n++) if (katli.has(yolAnahtari(yol.slice(0, n)))) return true;
    return false;
  };
  const grupCiz = (yol: readonly string[], grupSatirlari: readonly S[]) => {
    if (!grup || gizli(yol, true)) return null;
    const k = yolAnahtari(yol);
    const kapali = katli.has(k);
    return (
      <tr key={`grup:${k}`} className="tc-tablo-grup" data-duzey={yol.length}>
        <th scope="rowgroup" colSpan={sutunSayisi}>
          <span className="tc-tablo-grup-ic">
            {grup.on?.(yol, grupSatirlari)}
            <button
              type="button" className="tc-tablo-grup-dugme" aria-expanded={!kapali}
              onClick={() => { katliYaz((o) => { const y = new Set(o); if (kapali) y.delete(k); else y.add(k); return y; }); }}
            >
              <Simge ad="chev-right" boyut="k" />
              {grup.baslik(yol)}
              <span className="tc-tablo-grup-sayi">{grup.sayi ? grup.sayi(yol) : grupSatirlari.length}</span>
            </button>
          </span>
        </th>
      </tr>
    );
  };
  // Alt satırın boş hücresi boş kalır: kalem satırında üst satırın durum, işlem gibi sütunları çizgiyle dolup kalabalık etmesin.
  // `kalan`: kısa kaydın "Ayrıntı"sında açılan sütunlar; başlık ve rozet kısa kayıtta yazar, burada her sütun etiketli düz satırdır.
  const hucreler = (satir: S, alt = false, kalan?: readonly Sutun<S>[]) => (kalan ?? sutunlar).map((s) => {
    const icerik = s.hucre(satir);
    const kartta = kayitKarti && kalan === undefined;
    const sinif = [s.hizala === 'sag' && 'tc-tablo-sag', s.mono && 'mono', s.kirilmaz && 'tc-tablo-kirilmaz', s.kartTamSatir && 'tc-tablo-tam', kartta && s === kartBasligi && 'tc-tablo-kart-baslik', sabitSinif(s)].filter(Boolean).join(' ');
    return (
      <td key={s.anahtar} data-sutun={s.anahtar} data-kimlik={s === sutunlar[0] ? '' : undefined} data-durum={rozetMi(s) ? '' : undefined} data-baslik={s.baslik} data-kart-gizli={kartGizli(s) ? '' : undefined} data-kart-rozet={kartta && rozetMi(s) && s !== kartBasligi ? '' : undefined} className={sinif || undefined}>
        {bosDeger(icerik) ? (alt ? null : <BosHucre />)
          : kaydir && s.kes ? <span className="tc-tablo-kes" title={kesIpucu(s, satir, icerik)}>{icerik}</span>
            : kaydir && !s.kirilmaz && duzMetin(icerik) ? <span className="tc-tablo-sinir">{icerik}</span> : icerik}
      </td>
    );
  });
  // Alt satır üst satırın sütunlarını kullanır; seçim, açma ve kaydırma eylemi hücreleri boş kalır ki sütunlar hizalı dursun.
  const altSatirCiz = (ust: string, alt: S, id: string) => {
    const k = `${ust}/${anahtar(alt)}`;
    return (
      <tr
        key={`${ust}:alt:${anahtar(alt)}`} id={id} data-alt-satir={k} data-ust-satir={ust}
        data-tur={satirTuru?.(alt) || undefined}
        className={satirSec ? 'tc-tablo-secilir' : undefined}
        tabIndex={satirSec ? 0 : undefined}
        onClick={satirSec ? () => satirSec(alt) : undefined}
        onKeyDown={satirSec ? (o) => {
          if (o.target !== o.currentTarget || (o.key !== 'Enter' && o.key !== ' ')) return;
          o.preventDefault();
          satirSec(alt);
        } : undefined}
      >
        {topluAcik && <td className="tc-tablo-sec" data-baslik="" />}
        {acilir && <td className="tc-tablo-ac" data-baslik="" />}
        {hucreler(alt, true)}
        {kart && satirEylemi && <td className="tc-tablo-eylem" />}
      </tr>
    );
  };
  // Kısa kaydın çizimi, "Ayrıntı"da açılacak sütunlar ve kapalıyken de görünen işlem sütunu. İşlemi kapalı kayıtta başka bir şey
  // tutuyorsa (`sag`) sütunun kendisi "Ayrıntı"dadır. Boş işlem hücresi çizilmez.
  const kisaKaydi = (tarif: KisaTarif<S>, satir: S) => {
    const sutunu = (a: string) => tumSutunlar.find((s) => s.anahtar === a);
    const hucre = (a: string) => sutunu(a)?.hucre(satir);
    const duzen = kisaDuzen(tarif(satir, (a) => ({ icerik: hucre(a), sutunlar: [a] })), (a) => arac?.gorunum !== undefined && sutunGizliMi(gizliSutunlar, sutunu(a) ?? { anahtar: a }), hucre);
    const acilan = sutunlar.filter((s) => !kartGizli(s) && !duzen.yazilan.has(s.anahtar));
    const islem = acilan.filter((s) => s.sabit === 'sag' && !bosDeger(s.hucre(satir)));
    const oteki = acilan.filter((s) => s.sabit !== 'sag');
    const kalan = [...oteki.filter((s) => duzen.uyaran.has(s.anahtar)), ...oteki.filter((s) => !duzen.uyaran.has(s.anahtar))];
    return duzen.sag === undefined ? { duzen, kalan, islem } : { duzen, kalan: [...kalan, ...islem], islem: [] };
  };
  const satirCiz = (satir: S) => {
    if (grup && gizli(grup.yol(satir), false)) return null;
    const k = anahtar(satir);
    const icerik = ayrinti ? ayrinti(satir) : null;
    const altlar = altSatirlar?.(satir) ?? [];
    const altVar = acilir && (!bosDeger(icerik) || altlar.length > 0);
    const kk = kisaTarif ? kisaKaydi(kisaTarif, satir) : null;
    const acilabilir = altVar || (kk !== null && kk.kalan.length > 0);
    const acik = acilabilir && (acikSatir?.acik ?? acikSatirlar).has(k);
    const once = satirOncesi?.(satir);
    const ayrintiKimligi = `${kimlik}-ayrinti-${k}`;
    const acilanlar = [...altlar.map((_, i) => `${ayrintiKimligi}-${i}`), ...(bosDeger(icerik) ? [] : [ayrintiKimligi])].join(' ');
    const satirTiklama = satirSec ? () => satirSec(satir) : altVar ? (o: MouseEvent) => {
      // Satırdaki bağlantı, düğme ya da girdiye basmak satırı açıp kapatmaz.
      if ((o.target as Element).closest('a, button, input, select, textarea, label')) return;
      acKapa(k);
    } : undefined;
    return [
            !bosDeger(once) && (
              <tr key={`${String(satirAnahtari(satir))}:once`} className="tc-tablo-once"><td colSpan={sutunSayisi}>{once}</td></tr>
            ),
            <tr
              key={satirAnahtari(satir)}
              data-satir={anahtar(satir)}
              data-secili={topluAcik && secili.has(anahtar(satir)) ? '' : undefined}
              data-serit={kayitKarti ? (serit?.(satir) ?? undefined) : undefined}
              data-acik={acik && altVar ? '' : undefined}
              data-kisa={kk ? (acik ? 'acik' : acilabilir ? 'kapali' : 'tam') : undefined}
              data-tur={satirTuru?.(satir) || undefined}
              data-eylemli={kart && satirEylemi ? '' : undefined}
              className={satirSec || altVar ? 'tc-tablo-secilir' : undefined}
              tabIndex={satirSec ? 0 : undefined}
              {...kaydirma()}
              onClick={satirTiklama}
              onKeyDown={satirSec ? (o) => {
                if (o.target !== o.currentTarget || (o.key !== 'Enter' && o.key !== ' ')) return;
                o.preventDefault();
                satirSec(satir);
              } : undefined}
            >
              {topluAcik && (
                <td className="tc-tablo-sec" data-baslik="Seç" title={secilmez?.(satir) ?? undefined} onClick={(o) => { o.stopPropagation(); }}>
                  <input
                    type="checkbox" aria-disabled={(secilmez?.(satir) ?? null) !== null || undefined}
                    aria-label={[`Seç: ${satirAdi(sutunlar[0], satir, anahtar(satir))}`, secilmez?.(satir)].filter(Boolean).join('. ')}
                    checked={secili.has(anahtar(satir))}
                    onChange={(o) => {
                      const neden = secilmez?.(satir) ?? null;
                      if (neden !== null) { toplu?.secilmez?.bildir(satir, neden); return; }
                      const k = anahtar(satir);
                      const acik = o.target.checked;
                      seciliYaz((onceki) => { const y = new Set(onceki); if (acik) y.add(k); else y.delete(k); return y; });
                    }}
                  />
                </td>
              )}
              {kk && <td className="tc-tablo-kisa"><KisaKayitIcerigi d={kk.duzen} acik={acik} /></td>}
              {kk && acilabilir && (
                <td className="tc-tablo-ac" data-baslik="">
                  <button type="button" className="tc-tablo-ac-dugme" aria-expanded={acik} aria-controls={acik && altVar ? acilanlar : undefined}
                    aria-label={`${acik ? 'Ayrıntıyı gizle' : 'Ayrıntı'}: ${satirAdi(sutunlar[0], satir, kisaAdi(kk.duzen) || k)}`} onClick={(o) => { o.stopPropagation(); acKapa(k); }}>
                    <Simge ad="chev-right" boyut="k" />
                    <span className="tc-tablo-ac-metin" aria-hidden="true">{acik ? 'Ayrıntıyı gizle' : 'Ayrıntı'}</span>
                  </button>
                </td>
              )}
              {acilir && !kk && (
                <td className="tc-tablo-ac" data-baslik="">
                  {acilabilir && (
                    <button type="button" className="tc-tablo-ac-dugme" aria-expanded={acik} aria-controls={acik ? acilanlar : undefined}
                      aria-label={`${acik ? 'Kapat' : 'Aç'}: ${satirAdi(sutunlar[0], satir, k)}`} onClick={(o) => { o.stopPropagation(); acKapa(k); }}>
                      <Simge ad="chev-right" boyut="k" />
                      <span className="tc-tablo-ac-metin" aria-hidden="true">{acik ? 'Kapat' : 'Ayrıntı'}</span>
                    </button>
                  )}
                </td>
              )}
              {!kk ? hucreler(satir)
                : !acik && kk.duzen.sag !== undefined ? !bosDeger(kk.duzen.sag) && <td className="tc-tablo-kisa-sag">{kk.duzen.sag}</td>
                  : hucreler(satir, false, acik ? [...kk.kalan, ...kk.islem] : kk.islem)}
              {kart && satirEylemi && (
                <td className="tc-tablo-eylem">
                  <button
                    type="button" className={`tc-tablo-eylem-dugme${satirEylemi.ton === 'tehlike' ? ' tc-tablo-eylem-tehlike' : ''}`}
                    onClick={(o) => { o.stopPropagation(); o.currentTarget.closest('tr')?.removeAttribute('data-eylem-acik'); satirEylemi.yap(satir); }}
                  >
                    <Simge ad={satirEylemi.simge} />
                    <span>{satirEylemi.etiket(satir)}</span>
                  </button>
                </td>
              )}
            </tr>,
            ...(acik ? altlar.map((alt, i) => altSatirCiz(k, alt, `${ayrintiKimligi}-${i}`)) : []),
            acik && !bosDeger(icerik) && (
              <tr key={`${String(satirAnahtari(satir))}:ayrinti`} className="tc-tablo-ayrinti" id={ayrintiKimligi}>
                <td colSpan={sutunSayisi}>{icerik}</td>
              </tr>
            ),
    ];
  };

  return (
    <>
      {ust}
      <div ref={kap} className="tc-tablo-kap" data-olcer={kaydir ? undefined : ''} data-kaydir={kaydir ? '' : undefined} data-sabit-sol={kaydir && sutunlar.some((s) => s.sabit === 'sol') ? '' : undefined} data-kip={kart ? 'kart' : undefined} data-kompakt={kayitKarti ? '' : undefined} data-buyuk-secim={topluAcik && toplu?.buyukSecim ? '' : undefined} data-yogunluk={yogunluk ?? undefined} aria-busy={mesgul || undefined} {...(yerelSiralanir ? yerel.odak : {})}>
        {/* Kart kipinde sütun başlığı görünmez; sıralama düğmeleri kartların üstüne taşınır. */}
        {kart && !siraPencerede && siralanan.length > 0 && (yerelSiralanir ? siraOzellikleri && (satirlar.length >= KARTTA_SIRALANAN_EN_AZ || siralama !== null) && (
          <SiraSecimi {...siraOzellikleri} />
        ) : (
          <div className="tc-tablo-siralar" role="group" aria-label="Sıralama">
            {siralanan.map((s) => {
              const y = yon(s);
              return (
                <Dugme key={s.anahtar} aria-label={`${s.baslik}: ${y ? SIRA_METNI[y] : 'sıralı değil'}`} aria-pressed={y !== null} onClick={() => sirala(s)}>
                  {s.baslik}{ok(s)}
                </Dugme>
              );
            })}
          </div>
        ))}
        <table className="tc-tablo" aria-label={etiket}>
          <thead>
            <tr>
              {topluAcik && (
                <th scope="col" className="tc-tablo-sec">
                  {/* Çubukta düğmesi varken gizli başlıktaki kutu ekran okuyucuya aynı adla ikinci denetim olurdu. */}
                  {!tumunuSecCubukta && <input
                    type="checkbox" aria-label="Tümünü seç"
                    checked={hepsiSecili} disabled={!bos && secilebilen.length === 0}
                    ref={(el) => { if (el) el.indeterminate = secili.size > 0 && !hepsiSecili; }}
                    onChange={(o) => { if (o.target.checked) hepsiniSec(); else seciliYaz(new Set()); }}
                  />}
                </th>
              )}
              {acilir && <th scope="col" className="tc-tablo-ac"><span className="tc-gizli-etiket">Ayrıntı</span></th>}
              {sutunlar.map((s, i) => {
                const siralanir = siralanan.includes(s);
                const y = yon(s);
                const baslik = siralanir && !kart
                  ? <button type="button" className="tc-tablo-sirala" onClick={() => sirala(s)}>{s.baslik}{ok(s)}</button>
                  : s.baslik;
                const ac = izgaraEtkin && !kart && s.baslik !== '' && !s.eylem;
                return (
                  <th
                    key={s.anahtar} scope="col" data-sutun={s.anahtar} data-kimlik={i === 0 ? '' : undefined}
                    // Başlıktaki menü ve tutamak adları sütun adına karışmasın.
                    aria-label={ac ? s.baslik : undefined}
                    className={[s.hizala === 'sag' && 'tc-tablo-sag', sabitSinif(s)].filter(Boolean).join(' ') || undefined}
                    aria-sort={siralanir ? (y ? ARIA_SIRA[y] : 'none') : undefined}
                    data-suzuluyor={suzuluyor(s) || undefined}
                    {...(ac ? surukleme(s.anahtar, s.anahtar !== tumSutunlar[0]?.anahtar && !s.sabit) : {})}
                  >
                    {ac ? (
                      <>
                        <span className="tc-tablo-baslik-ic">
                          {baslik}
                          {suzuluyor(s) && <span className="tc-gizli-etiket">süzülüyor</span>}
                          {izgaraMenusu(s, i)}
                        </span>
                        <GenislikTutamagi
                          baslik={s.baslik} sutun={s.anahtar} genislik={duzen.genislik[s.anahtar]}
                          degistir={(g) => { duzenYaz(duzenGenislik(duzen, s.anahtar, g)); }}
                        />
                      </>
                    ) : baslik}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {suzgecBos && (
              <tr className="tc-tablo-bos-satir"><td colSpan={sutunSayisi}><DurumKutusu durum="bos" mesaj={bosMesaj}>{bosEylem}</DurumKutusu></td></tr>
            )}
            {ogeler.map((o) => (o.tur === 'satir' ? satirCiz(o.satir) : grupCiz(o.yol, o.satirlar)))}
          </tbody>
        </table>
        {kaydir && <TabloYanCubuk />}
      </div>
      {topluAcik && secili.size > 0 && (
        <div className="tc-tablo-toplu" role="toolbar" aria-label={`${etiket}: toplu işlem`}>
          <span className="tc-tablo-toplu-sayi" role="status">{secili.size} seçili</span>
          {/* Hepsi seçilince düğme kalkmaz, kapanır: ikinci dokunuş onun yerine kayan toplu işleme düşmesin. */}
          {tumunuSecCubukta && <Dugme simge="check" disabled={hepsiSecili} onClick={hepsiniSec}>Tümünü seç ({secilebilen.length})</Dugme>}
          {toplu?.eylemler.map((e) => (
            <Dugme key={e.anahtar} simge={e.simge} tur={e.ton ?? 'ikincil'}
              onClick={() => { e.yap(satirlar.filter((satir) => secili.has(anahtar(satir)))); }}>
              {e.baslik}
            </Dugme>
          ))}
          <Dugme simge="x" onClick={() => { seciliYaz(new Set()); }}>Seçimi kaldır</Dugme>
        </div>
      )}
      {alt}
    </>
  );
}
