// Sevkiyat iş kuralları: saf fonksiyonlar ve sabitler; veritabanı ve saat yok.
// Algoritma dosyaları (yol-agi.ts, cozucu.ts) kural sabitlerini buradan alır.
import type { Islem } from '#paylasilan/islemler.ts';
import type { KapanisMaddeBilgisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DEPOSUZ_ELLE_TURLERI } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { Arac, ElleTuru, GunPlaniCevabi, HaftaDurumu, HaftaPlani, KalemKaynagi, KalemYonu, SevkiyatIsi, SevkiyatIsiDurumu, Tasima, TekRotaCevabi, TumIsAsamasi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { RotaOgesi } from './cozucu.ts';
import { sadelestir } from './arama.ts';

export type GunTipi = 'hafta-ici' | 'cuma' | 'cumartesi' | 'pazar';
export type AracTuru = 'binek' | 'kamyonet' | 'kamyon';
export type Amac = 'sure' | 'mesafe' | 'maliyet';
export type IsTuru = 'teslimat' | 'alim' | 'aktarma';
export type YolSinifi = 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary';
export const GUN_TIPLERI: readonly GunTipi[] = ['hafta-ici', 'cuma', 'cumartesi', 'pazar'];
export const ARAC_TURLERI: readonly AracTuru[] = ['binek', 'kamyonet', 'kamyon'];
export const AMACLAR: readonly Amac[] = ['sure', 'mesafe', 'maliyet'];

// ---------- onay bekleyen sayısal varsayımlar (ON-PAKET bölüm 1) ----------
// Kent içi serbest akış hızları (km/sa) ve rampa hızı.
export const SERBEST_HIZ: Record<YolSinifi, number> = { motorway: 88, trunk: 66, primary: 50, secondary: 40, tertiary: 32 };
export const RAMPA_HIZI = 38;
// Araç türünün binek hızına oranı.
export const ARAC_HIZ_KATSAYISI: Record<AracTuru, number> = { binek: 1, kamyonet: 0.93, kamyon: 0.8 };
// TL: kilometre başına yakıt + lastik/bakım, sürücünün saatlik işveren maliyeti, aracın kullanıldığı günün sabit gideri.
export interface MaliyetOranlari { kilometre: number; saat: number; gunluk: number }
// Örnek değerlerdir; araç kaydında oran girilmezse bunlar kullanılır.
export const VARSAYILAN_MALIYET: Record<AracTuru, MaliyetOranlari> = {
  binek: { kilometre: 7, saat: 330, gunluk: 600 },
  kamyonet: { kilometre: 10, saat: 330, gunluk: 1000 },
  kamyon: { kilometre: 21, saat: 400, gunluk: 1800 },
};
// Fabrikada teslimat seferi başında yükleme, alım dönüşünde boşaltma; araç başına günde en çok sefer.
export const YUKLEME_DAKIKA = 15;
export const BOSALTMA_DAKIKA = 15;
export const EN_COK_SEFER = 3;
// Amaç bedelleri: en hızlıda her kullanılan araç ve her ek sefer dakika karşılığı, bekleme süresinin ağırlığı;
// en kısada aynı bedellerin kilometre karşılığı. Az araç ve az sefer tercih edilir.
export const ARAC_BEDELI_DAKIKA = 45, SEFER_BEDELI_DAKIKA = 12, BEKLEME_AGIRLIGI = 0.3;
export const ARAC_BEDELI_KILOMETRE = 25, SEFER_BEDELI_KILOMETRE = 4;
// Tek rotada en çok durak (en iyi sıra kesin aranır) ve Google bağlantısının taşıdığı en çok ara durak.
export const EN_COK_TEK_ROTA_DURAGI = 9;
export const GOOGLE_ARA_DURAK_SINIRI = 9;

export const NOKTA_TURLERI = ['fabrika', 'musteri', 'tedarikci', 'fason', 'kargo', 'diger'] as const;
export type NoktaTuru = (typeof NOKTA_TURLERI)[number];
export const IS_TURLERI: readonly IsTuru[] = ['teslimat', 'alim', 'aktarma'];
export const EN_COK_DURAK_SURESI_DAKIKA = 240;

// "YYYY-AA-GG" tarihinin gün tipi; trafik profili buna göre seçilir. Hesap tarih üzerinden, saat dilimine bakmaz.
export function gunTipi(tarih: string): GunTipi {
  const [yil, ay, ayinGunu] = tarih.split('-').map(Number) as [number, number, number];
  const haftaGunu = new Date(Date.UTC(yil, ay - 1, ayinGunu)).getUTCDay();
  return haftaGunu === 0 ? 'pazar' : haftaGunu === 6 ? 'cumartesi' : haftaGunu === 5 ? 'cuma' : 'hafta-ici';
}

// "SS:DD" ya da "SS:DD:ss" saatini gün içi dakikaya çevirir; geçersizse null.
export function saattenDakika(saat: string | null): number | null {
  if (saat === null) return null;
  const eslesme = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(saat);
  if (!eslesme) return null;
  const saatDegeri = Number(eslesme[1]), dakikaDegeri = Number(eslesme[2]);
  if (saatDegeri > 24 || dakikaDegeri > 59 || (saatDegeri === 24 && dakikaDegeri > 0)) return null;
  return saatDegeri * 60 + dakikaDegeri;
}

export interface IsGirdisi {
  tur: IsTuru;
  alisNoktasiId: number | null; birakisNoktasiId: number | null;
  // Null: bilinmiyor.
  agirlikKilogram: number | null; paletSayisi: number | null;
  durakSuresiDakika: number | null;
  alisEnErken: string | null; alisEnGec: string | null; birakisEnErken: string | null; birakisEnGec: string | null;
}

export interface KuralIhlali { alan: string; ileti: string }

function pencereIhlali(alan: string, erken: string | null, gec: string | null): KuralIhlali | null {
  if ((erken === null) !== (gec === null)) return { alan, ileti: 'Zaman aralığının iki ucu birlikte girilir.' };
  if (erken === null || gec === null) return null;
  const baslangicDakikasi = saattenDakika(erken), bitisDakikasi = saattenDakika(gec);
  if (baslangicDakikasi === null || bitisDakikasi === null) return { alan, ileti: 'Saat SS:DD biçiminde girilir.' };
  if (baslangicDakikasi >= bitisDakikasi) return { alan, ileti: 'Aralığın başı sonundan önce olmalı.' };
  return null;
}

// Teslimat fabrikadan bırakış noktasına, alım alış noktasından fabrikaya, al-bırak iki ayrı nokta arasındadır.
export function isIhlalleri(girdi: IsGirdisi): KuralIhlali[] {
  const ihlal: KuralIhlali[] = [];
  if (girdi.tur === 'teslimat') {
    if (girdi.birakisNoktasiId === null) ihlal.push({ alan: 'birakisNoktasiId', ileti: 'Teslimatın bırakış noktası seçilmeli.' });
    if (girdi.alisNoktasiId !== null) ihlal.push({ alan: 'alisNoktasiId', ileti: 'Teslimat fabrikadan yüklenir; alış noktası seçilmez.' });
  } else if (girdi.tur === 'alim') {
    if (girdi.alisNoktasiId === null) ihlal.push({ alan: 'alisNoktasiId', ileti: 'Alımın alış noktası seçilmeli.' });
    if (girdi.birakisNoktasiId !== null) ihlal.push({ alan: 'birakisNoktasiId', ileti: 'Alım fabrikaya getirilir; bırakış noktası seçilmez.' });
  } else {
    if (girdi.alisNoktasiId === null) ihlal.push({ alan: 'alisNoktasiId', ileti: 'Al-bırak işinin alış noktası seçilmeli.' });
    if (girdi.birakisNoktasiId === null) ihlal.push({ alan: 'birakisNoktasiId', ileti: 'Al-bırak işinin bırakış noktası seçilmeli.' });
    if (girdi.alisNoktasiId !== null && girdi.alisNoktasiId === girdi.birakisNoktasiId) ihlal.push({ alan: 'birakisNoktasiId', ileti: 'Alış ve bırakış aynı nokta olamaz.' });
  }
  const { agirlikKilogram: kg, paletSayisi: palet } = girdi;
  if ((kg !== null && !(kg >= 0)) || (palet !== null && !(palet >= 0 && Number.isInteger(palet)))) ihlal.push({ alan: 'agirlikKilogram', ileti: 'Ağırlık ve palet sayısı eksi olamaz; palet tam sayıdır.' });
  if (girdi.durakSuresiDakika !== null && (!Number.isInteger(girdi.durakSuresiDakika) || girdi.durakSuresiDakika < 0 || girdi.durakSuresiDakika > EN_COK_DURAK_SURESI_DAKIKA)) {
    ihlal.push({ alan: 'durakSuresiDakika', ileti: `Durak süresi 0 ile ${EN_COK_DURAK_SURESI_DAKIKA} dakika arasında olmalı.` });
  }
  const alis = pencereIhlali('alisEnErken', girdi.alisEnErken, girdi.alisEnGec);
  if (alis) ihlal.push(alis);
  else if (girdi.alisEnErken !== null && girdi.tur === 'teslimat') ihlal.push({ alan: 'alisEnErken', ileti: 'Teslimatta alış fabrikadadır; alış aralığı girilmez.' });
  const birakis = pencereIhlali('birakisEnErken', girdi.birakisEnErken, girdi.birakisEnGec);
  if (birakis) ihlal.push(birakis);
  else if (girdi.birakisEnErken !== null && girdi.tur === 'alim') ihlal.push({ alan: 'birakisEnErken', ileti: 'Alımda bırakış fabrikadadır; bırakış aralığı girilmez.' });
  return ihlal;
}

export interface AracGirdisi {
  kapasiteKilogram: number; kapasitePalet: number; musaitBaslangic: string; musaitBitis: string;
  kilometreMaliyeti: number | null; saatMaliyeti: number | null; gunlukMaliyet: number | null;
}

export function aracIhlalleri(girdi: AracGirdisi): KuralIhlali[] {
  const ihlal: KuralIhlali[] = [];
  if (!(girdi.kapasiteKilogram > 0)) ihlal.push({ alan: 'kapasiteKilogram', ileti: 'Ağırlık kapasitesi sıfırdan büyük olmalı.' });
  if (!(girdi.kapasitePalet >= 0) || !Number.isInteger(girdi.kapasitePalet)) ihlal.push({ alan: 'kapasitePalet', ileti: 'Palet kapasitesi sıfır ya da pozitif tam sayıdır.' });
  const a = saattenDakika(girdi.musaitBaslangic), b = saattenDakika(girdi.musaitBitis);
  if (a === null || b === null) ihlal.push({ alan: 'musaitBaslangic', ileti: 'Saat SS:DD biçiminde girilir.' });
  else if (a >= b) ihlal.push({ alan: 'musaitBitis', ileti: 'Müsaitlik bitişi başlangıçtan sonra olmalı.' });
  for (const [alan, deger] of [['kilometreMaliyeti', girdi.kilometreMaliyeti], ['saatMaliyeti', girdi.saatMaliyeti], ['gunlukMaliyet', girdi.gunlukMaliyet]] as const) {
    if (deger !== null && !(deger >= 0)) ihlal.push({ alan, ileti: 'Maliyet eksi olamaz; boş bırakılırsa araç türünün örnek değeri kullanılır.' });
  }
  return ihlal;
}

// ---------- gün planı yapısı ----------

export interface PlandakiIs { id: number; tur: IsTuru }
export interface PlanRotasiGirdisi { aracId: number; kilitli: boolean; ogeler: ({ isId: number; alis: boolean } | { araDonus: true })[] }

// Elle kaydedilen planın yapısı: her işin her ucu en çok bir kez, uç işin türüne uygun, araç ve iş bu güne ait.
// Zaman, kapasite ve sıra ihlalleri yapı hatası değildir: kaydedilir ve uyarı olarak gösterilir.
export function planYapisiIhlalleri(rotalar: readonly PlanRotasiGirdisi[], isler: readonly PlandakiIs[], aracIdleri: readonly number[]): KuralIhlali[] {
  const ihlal: KuralIhlali[] = [], isBul = new Map(isler.map((i) => [i.id, i])), aracVar = new Set(aracIdleri);
  const gorulenArac = new Set<number>(), gorulenUc = new Set<string>();
  for (const r of rotalar) {
    if (!aracVar.has(r.aracId)) ihlal.push({ alan: 'rotalar', ileti: `Araç ${r.aracId} aktif değil ya da yok.` });
    if (gorulenArac.has(r.aracId)) ihlal.push({ alan: 'rotalar', ileti: `Araç ${r.aracId} planda iki kez var.` });
    gorulenArac.add(r.aracId);
    for (const o of r.ogeler) {
      if ('araDonus' in o) continue;
      const is = isBul.get(o.isId);
      if (!is) { ihlal.push({ alan: 'rotalar', ileti: `İş ${o.isId} bu güne ait değil ya da iptal edilmiş.` }); continue; }
      if (o.alis && is.tur === 'teslimat') ihlal.push({ alan: 'rotalar', ileti: `İş ${o.isId} teslimattır; alış ucu yoktur.` });
      if (!o.alis && is.tur === 'alim') ihlal.push({ alan: 'rotalar', ileti: `İş ${o.isId} alımdır; bırakış ucu yoktur.` });
      const anahtar = `${o.isId}:${o.alis}`;
      if (gorulenUc.has(anahtar)) ihlal.push({ alan: 'rotalar', ileti: `İş ${o.isId} planda iki kez var.` });
      gorulenUc.add(anahtar);
    }
  }
  return ihlal;
}

// Al-bırak işinin iki ucu aynı araçta olmalı; tek ucu verilen iş rotaya diğer ucuyla tamamlanır (alış önce, bırakış sonra).
export function rotalariTamamla(rotalar: readonly PlanRotasiGirdisi[], isler: readonly PlandakiIs[]): PlanRotasiGirdisi[] {
  const tur = new Map(isler.map((i) => [i.id, i.tur])), sonuc: PlanRotasiGirdisi[] = [];
  const tasindi = new Map<number, number>(); // al-bırak işi -> ilk görüldüğü araç
  for (const r of rotalar) for (const o of r.ogeler) if (!('araDonus' in o) && tur.get(o.isId) === 'aktarma' && !tasindi.has(o.isId)) tasindi.set(o.isId, r.aracId);
  for (const r of rotalar) {
    const ogeler: PlanRotasiGirdisi['ogeler'] = [];
    for (const o of r.ogeler) {
      if ('araDonus' in o) { ogeler.push(o); continue; }
      if (tur.get(o.isId) === 'aktarma' && tasindi.get(o.isId) !== r.aracId) continue;
      ogeler.push(o);
    }
    for (const o of ogeler.slice()) {
      if ('araDonus' in o || tur.get(o.isId) !== 'aktarma') continue;
      const alisVar = ogeler.some((x) => !('araDonus' in x) && x.isId === o.isId && x.alis), birakisVar = ogeler.some((x) => !('araDonus' in x) && x.isId === o.isId && !x.alis);
      if (!alisVar) ogeler.splice(ogeler.findIndex((x) => !('araDonus' in x) && x.isId === o.isId), 0, { isId: o.isId, alis: true });
      if (!birakisVar) ogeler.push({ isId: o.isId, alis: false });
    }
    sonuc.push({ ...r, ogeler: araDonusleriTemizle(ogeler) });
  }
  return sonuc;
}

// 5104 Araca ver: işin bu günün aracına girmesini engelleyen neden; engel yoksa null.
// ileriden: depodan araçla gönderim ileri günün onaysız aracındaki yükü bugüne alır (5416); Sevkiyat ekranı önce aracından aldırır.
export function aracaVermeEngeli(is: { durum: string; tarih: string; iptalEdildi: boolean } | null, tarih: string, ileriden = false): string | null {
  if (is === null || is.iptalEdildi) return 'İş bulunamadı ya da iptal edilmiş; listeyi yenileyin.';
  if (is.durum === 'yolda') return 'Bu işin aracı onaylı; önce aracın onayını kaldırın.';
  if (is.durum === 'tamamlandi') return 'Bu iş tamamlanmış; araca verilmez.';
  if (!ileriden && is.durum === 'planlandi' && is.tarih > tarih) return 'Bu iş ileri bir günün aracında; önce o günün aracından alın.';
  return null;
}
// Çözücü yer bulamadığında iş, aracın aynı noktaya son uğradığı yere, yoksa sonuna girer.
export function aracaKoy(rotalar: readonly PlanRotasiGirdisi[], is: PlandakiIs & { noktaId: number | null }, aracId: number, noktasi: (isId: number) => number | null): PlanRotasiGirdisi[] {
  const uclar = [...(is.tur === 'teslimat' ? [] : [{ isId: is.id, alis: true }]), ...(is.tur === 'alim' ? [] : [{ isId: is.id, alis: false }])];
  const liste = rotalar.some((r) => r.aracId === aracId) ? rotalar : [...rotalar, { aracId, kilitli: false, ogeler: [] }];
  return liste.map((r) => {
    if (r.aracId !== aracId) return r;
    const ayniYer = is.tur === 'aktarma' ? -1 : r.ogeler.findLastIndex((o) => !('araDonus' in o) && noktasi(o.isId) === is.noktaId);
    const yer = ayniYer < 0 ? r.ogeler.length : ayniYer + 1;
    return { ...r, ogeler: [...r.ogeler.slice(0, yer), ...uclar, ...r.ogeler.slice(yer)] };
  });
}

// Baştaki, sondaki ve art arda gelen ara dönüşler anlamsızdır.
export function araDonusleriTemizle<T extends { isId: number; alis: boolean } | { araDonus: true }>(ogeler: readonly T[]): T[] {
  const o: T[] = [];
  for (const x of ogeler) { if ('araDonus' in x && (!o.length || 'araDonus' in o[o.length - 1]!)) continue; o.push(x); }
  while (o.length && 'araDonus' in o[o.length - 1]!) o.pop();
  return o;
}

export const cozucuOgeleri = (ogeler: PlanRotasiGirdisi['ogeler']): RotaOgesi[] =>
  ogeler.map((o) => ('araDonus' in o ? { araDonus: true as const } : { is: String(o.isId), alis: o.alis }));

// ---------- nokta ve iş kayıt kuralları ----------

// Aynı anda tek aktif fabrika: başka aktif fabrika varken bir nokta fabrika olamaz.
export const ikinciFabrikaMi = (yeniTur: string, aktifFabrikaId: number | null, kendiId: number | null): boolean =>
  yeniTur === 'fabrika' && aktifFabrikaId !== null && aktifFabrikaId !== kendiId;
// İşte kullanılan nokta fabrikaya çevrilemez (fabrika işin noktası olamaz).
export const fabrikayaCevrilemez = (oncekiTur: string, yeniTur: string, isteKullaniliyor: boolean): boolean =>
  yeniTur === 'fabrika' && oncekiTur !== 'fabrika' && isteKullaniliyor;
// Fabrika kaldırılamaz (karar, açık soru 8): aktif fabrika pasifleştirilmez, türü değiştirilmez; fabrika taşınınca
// konum Sistem Ayarları'nda güncellenir (930 a). Rotalar fabrikadan çıkar; fabrikasız gün planı onaylanamaz.
// Firma bağı yalnız firmanın kendisi olan noktada (kargo, fabrika, diğer firmanın yeri değildir).
export const firmaBaglanabilir = (tur: string): boolean => tur === 'musteri' || tur === 'tedarikci' || tur === 'fason';
// 1264 a: müşteri, tedarikçi ve fason noktası firma kartına bağlı yazılır; adı karttan gelir. Bağsız eski nokta listede kalır,
// düzeltilirken firmaya bağlanır.
export const NOKTA_FIRMASI_GEREKIR = 'Müşteri, tedarikçi ve fason noktası bir firmaya bağlanır; firmayı seçin.';
export const noktaFirmasizMi = (tur: string, firmaId: number | null): boolean => firmaBaglanabilir(tur) && firmaId === null;
// 1289 a: bağlı noktanın konumu seçilen firma adresidir; adres seçilmemişse merkez adresi. Firmada koordinatlı adres yoksa null döner ve
// nokta kendi konumunu korur (koordinat zorunlu, firmasız kalan konum kaybolmasın).
export interface FirmaKonumuSecenegi { adresId: number | null; enlem: number; boylam: number; adres: string | null }
export function noktaKonumuSec<K extends FirmaKonumuSecenegi>(konumlar: readonly K[], adresId: number | null): K | null {
  return konumlar.find((k) => k.adresId === adresId) ?? null;
}
export const ADRES_FIRMASIZ = 'Adres yalnız firmaya bağlı noktada seçilir.';

// 2133-1 b: firma kaydedilince açılan noktanın türü. Fason işaretli firma fason, iki yönlü firma müşteri noktası olur (formdaki
// öneriyle aynı; tür sonradan elle değiştirilebilir).
export function firmaNoktaTuru(f: { tur: 'musteri' | 'tedarikci' | 'ikisi'; fason: boolean }): 'musteri' | 'tedarikci' | 'fason' {
  if (f.fason) return 'fason';
  return f.tur === 'tedarikci' ? 'tedarikci' : 'musteri';
}
// Kendiliğinden açılan ya da adresi kalkan noktanın konumu: önce merkez, sonra teslim, şube, fatura adresi; kaldırılan adres seçilmez.
const KONUM_ONCELIGI: readonly string[] = ['merkez', 'teslim', 'sube', 'fatura'];
export function otomatikKonumSec<K extends FirmaKonumuSecenegi & { tur: string }>(konumlar: readonly K[], haricAdresId: number | null = null): K | null {
  const adaylar = konumlar.filter((k) => haricAdresId === null || k.adresId !== haricAdresId);
  for (const tur of KONUM_ONCELIGI) {
    const k = adaylar.find((x) => x.tur === tur);
    if (k) return k;
  }
  return adaylar[0] ?? null;
}
// Aynı adlı başka aktif nokta varsa (ad tekildir) firmanın kodu, kodu yoksa numarası eklenir.
export function otomatikNoktaAdi(f: { id: number; ad: string; kod: string | null }, adKullaniliyor: boolean): string {
  const ad = f.ad.trim().slice(0, 100);
  return adKullaniliyor ? `${ad} (${f.kod?.trim() || `#${f.id}`})` : ad;
}
export const OTOMATIK_DURAK_SURESI = 20;
export const FABRIKA_NOKTASI_ADI = 'Fabrika';

// 2133-3 a: firma adresinden çevrimdışı dizinde aranacak metinler, en ayrıntılıdan en kabaya. Dizin araması her kelimenin eşleşmesini
// ister; kapı numarası, kat ve "mahallesi", "caddesi" gibi ekler aramayı boşa düşürür, bu yüzden atılır. Sonuç yalnız öneridir.
const ADRES_DOLGUSU = new Set([
  'no', 'numara', 'kat', 'daire', 'd', 'k', 'blok', 'apt', 'apartmani', 'mah', 'mahallesi', 'mh', 'cad', 'caddesi', 'cd', 'sok', 'sokak',
  'sokagi', 'sk', 'bulvari', 'blv', 'bul', 'osb', 'organize', 'sanayi', 'bolgesi', 'site', 'sitesi', 'is', 'merkezi', 'tr', 'turkiye',
]);
const ADRES_ARAMA_EN_COK = 10;
export function adresAramaMetinleri(adres: string | null, ilce: string | null, il: string | null): string[] {
  const kelimeler = sadelestir(adres ?? '').split(' ')
    .filter((k) => k !== '' && !ADRES_DOLGUSU.has(k) && (/^\d+$/.test(k) ? k.length >= 3 : k.length >= 2));
  const ilceMetni = sadelestir(ilce ?? '');
  const ilMetni = sadelestir(il ?? '');
  const bolge = ilceMetni !== '' && !kelimeler.includes(ilceMetni) ? ` ${ilceMetni}` : '';
  const sonuc: string[] = [];
  const ekle = (m: string) => { const t = m.trim(); if (t !== '' && !sonuc.includes(t)) sonuc.push(t); };
  if (kelimeler.length >= 2) ekle(`${kelimeler[0]} ${kelimeler[1]}${bolge}`);
  if (kelimeler.length >= 1) ekle(`${kelimeler[0]}${bolge}`);
  for (let i = 0; i + 1 < kelimeler.length && i < 4; i++) ekle(`${kelimeler[i]} ${kelimeler[i + 1]}`);
  for (const k of kelimeler.slice(0, 4)) if (k.length >= 4) ekle(k);
  ekle(ilceMetni);
  if (sonuc.length === 0) ekle(ilMetni);
  return sonuc.slice(0, ADRES_ARAMA_EN_COK);
}
export const ADRES_FIRMADA_YOK = 'Seçilen adres bu firmanın değil ya da koordinatı yok.';

export const AKTIF_FABRIKA_KALDIRILAMAZ = 'Aktif fabrika noktası pasifleştirilemez ya da başka türe çevrilemez; fabrika taşındıysa konumunu Sistem Ayarları\'nda güncelleyin.';
export const FABRIKA_KONUMU_AYARDA = 'Fabrikanın konumu Sistem Ayarları > Firma ve görünüm > Firma bilgileri\'nde girilir; önce orada girin.';
export function fabrikaKaldirilir(onceki: { tur: string; aktif: boolean }, yeniTur: string | null): boolean {
  return onceki.tur === 'fabrika' && onceki.aktif && yeniTur !== 'fabrika';
}

// Onaylı plan korunur (karar, açık soru 12): bugün ya da ileri tarihli onaylı planda kullanılan araç ve nokta, onay
// kaldırılmadan değiştirilemez ve pasifleştirilemez. Geçmiş planlar kayıttır; aracın bugünkü hâlini kilitlemez.
export function onayliPlanIletisi(ne: 'Araç' | 'Nokta', tarihler: readonly string[]): string | null {
  if (tarihler.length === 0) return null;
  const liste = tarihler.slice(0, 3).join(', ') + (tarihler.length > 3 ? ` ve ${tarihler.length - 3} gün daha` : '');
  return `${ne} onaylı planda kullanılıyor (${liste}); önce o günün onayını kaldırın.`;
}

// Fabrikadan tek yön yol: km ile süre birlikte yazılır, fabrikanın kendisine yazılmaz.
export function elleYolIhlali(tur: string, y: { elleKilometre: number | null; elleDakika: number | null }): KuralIhlali | null {
  if ((y.elleKilometre === null) !== (y.elleDakika === null)) return { alan: y.elleKilometre === null ? 'elleKilometre' : 'elleDakika', ileti: 'Km ve süre birlikte yazılır; ikisini de yazın ya da ikisini de boş bırakın.' };
  if (tur === 'fabrika' && y.elleKilometre !== null) return { alan: 'elleKilometre', ileti: 'Km ve süre fabrikadan ölçülür; fabrikanın kendisine yazılmaz.' };
  return null;
}
// İşin noktası var, aktif ve fabrika değil.
export function isNoktasiIhlali(alan: string, nokta: { tur: string; aktif: boolean } | null): KuralIhlali | null {
  if (!nokta || !nokta.aktif) return { alan, ileti: 'Seçilen nokta bulunamadı ya da pasif.' };
  if (nokta.tur === 'fabrika') return { alan, ileti: 'Fabrika işin başı ya da sonudur; nokta olarak seçilmez.' };
  return null;
}
// Gün ya da tür değişen iş planda yerini yitirir ve bekleyene döner.
export const plandanCikarilmali = (onceki: { tarih: string; tur: string }, yeni: { tarih: string; tur: string }): boolean =>
  onceki.tarih !== yeni.tarih || onceki.tur !== yeni.tur;
// Ekranın gördüğü sürüm (plan yoksa null) güncel sürümle aynı olmalı; değilse başkası arada yazmıştır.
export const surumGuncel = (guncelSurum: number | null, gorulenSurum: number | null): boolean => guncelSurum === gorulenSurum;

// Onaylı araç değişmez; değiştirmek için önce onayı kaldırılır.
export const planDegistirilebilir = (onaylandi: unknown): boolean => onaylandi === null;

// Kural ihlali (geç kalma, kapasite, al-bırak sırası, müsaitlik, sefer sınırı) olan plan onaylanamaz; bekleyen iş kalabilir.
export function onayEngelleri(
  rotalar: readonly { aracAdi: string; kurallaraUygun: boolean }[], haritaVar: boolean, fabrikaVar: boolean, pasifNoktaliIs = 0,
  atanmisIsVar = rotalar.length > 0, yolsuzNedenleri: readonly string[] = [],
): string[] {
  const engel: string[] = [];
  if (!fabrikaVar) engel.push('Aktif fabrika noktası tanımlı değil.');
  // Harita yokken rota hesabı da yoktur; araçtaki işler varken "iş yok" denmez, engel haritanın kendisidir.
  if (!haritaVar) engel.push('Harita paketi yüklü değil; varış saatleri hesaplanamıyor, plan onaylanamaz.');
  if (!atanmisIsVar) engel.push('Planda araca atanmış iş yok.');
  for (const r of rotalar) if (!r.kurallaraUygun) engel.push(`${r.aracAdi} rotasında kural ihlali var.`);
  if (pasifNoktaliIs > 0) engel.push(`Planda noktası pasifleştirilmiş ${pasifNoktaliIs} iş var.`);
  // G6: yol ağına bağlanamayan iş pasif noktalı sayılmaz; her neden kendi adıyla ve iş sayısıyla yazılır.
  const sayi = new Map<string, number>();
  for (const n of yolsuzNedenleri) sayi.set(n, (sayi.get(n) ?? 0) + 1);
  for (const [n, k] of sayi) engel.push(`${n}: planda ${k} iş.`);
  return engel;
}

// Onay şoförsüz, pasif şoförlü ve aynı şoförü saatleri çakışan iki araca yazan planı durdurur; biri biterken öteki başlıyorsa çakışma değildir.
export interface SeferSoforu { aracAdi: string; sofor: { id: number; ad: string; aktif: boolean } | null; cikis: number; donus: number }
// yalniz verilirse öteki araçların eksiği sayılmaz: bir araç, başkası eksik ya da yolda diye onaysız ya da şoförsüz kalmaz.
export function soforEngelleri(seferler: readonly SeferSoforu[], yalniz?: ReadonlySet<string>): string[] {
  const ilgili = (s: SeferSoforu) => yalniz === undefined || yalniz.has(s.aracAdi);
  // Şoförsüz araçlar tek satırdır: her yeni gün böyle başlar, araç başına satır iş tablosunu ekrandan iter. Hangisi olduğu araç kartında yazar.
  const soforsuz = seferler.filter((s) => s.sofor === null && ilgili(s));
  const engel: string[] = soforsuz.length === 0 ? [] : [soforsuz.length === 1 ? `${soforsuz[0]!.aracAdi}: şoför seçilmedi.` : `${String(soforsuz.length)} araçta şoför seçilmedi.`];
  seferler.forEach((s, i) => {
    if (s.sofor === null) return;
    if (!s.sofor.aktif && ilgili(s)) engel.push(`${s.aracAdi}: ${s.sofor.ad} artık pasif; başka şoför seçin.`);
    for (const o of seferler.slice(i + 1)) {
      if (o.sofor?.id === s.sofor.id && s.cikis < o.donus && o.cikis < s.donus && (ilgili(s) || ilgili(o))) engel.push(`${s.sofor.ad} aynı saatlerde iki araçta: ${s.aracAdi} ve ${o.aracAdi}.`);
    }
  });
  return engel;
}
// Yola çıkış: onaylı araç, şoförü belli, gidecek yükü depodan çıkmış; bir kez.
export function yolaCikisEngeli(k: { onayli: boolean; isVar: boolean; soforVar: boolean; yolda: boolean; depoBekleyen: number }): string | null {
  if (!k.onayli) return 'Araç onaylanmadan yola çıkamaz.';
  if (!k.isVar) return 'Araçta iş yok.';
  if (k.yolda) return 'Araç zaten yolda.';
  if (!k.soforVar) return 'Önce şoför seçin.';
  return k.depoBekleyen > 0 ? `Gidecek ${String(k.depoBekleyen)} kalem depodan çıkmadı; önce depo çıkışı yapılır.` : null;
}
// Yeni sefer araç dönünce açılır: yola çıkmış ve bütün işlerinin sonucu girilmiş olmalı.
export function yeniSeferEngeli(s: { yolda: boolean; sonucsuz: number }): string | null {
  if (!s.yolda) return 'Araç yola çıkmadı; yeni sefer araç dönünce açılır.';
  return s.sonucsuz > 0 ? `Araçta sonucu girilmemiş ${String(s.sonucsuz)} iş var; yeni sefer hepsinin sonucu girilince açılır.` : null;
}
// Yeni seferin önerilen çıkışı: hesaplanan dönüş geçtiyse şimdiki saat, beş dakikaya yukarı yuvarlanır; araç daha yoldaysa ya da müsait saat bittiyse boş.
export function yeniSeferCikisi(simdi: number, donus: number, arac: { musaitBaslangic: string; musaitBitis: string }): string | null {
  const dakika = Math.ceil(simdi / 5) * 5;
  if (dakika <= donus || dakika >= 24 * 60) return null;
  const saat = `${String(Math.floor(dakika / 60)).padStart(2, '0')}:${String(dakika % 60).padStart(2, '0')}`;
  return cikisSaatiIhlali(saat, arac) === null ? saat : null;
}
export function cikisSaatiIhlali(cikis: string, arac: { musaitBaslangic: string; musaitBitis: string }): string | null {
  return cikis < arac.musaitBaslangic || cikis >= arac.musaitBitis ? `Çıkış saati aracın müsait saatleri içinde olmalı (${arac.musaitBaslangic}-${arac.musaitBitis}).` : null;
}


// Tek rota: en çok 9 durak; al-bırak çiftinin iki ucu da listede olmalı ve aynı çift numarası bir kez alış, bir kez bırakış olmalı.
export interface TekRotaDuragiGirdisi { noktaId: number; durakSuresiDakika: number | null; rol: 'al' | 'birak' | null; cift: number | null }
export function tekRotaIhlalleri(duraklar: readonly TekRotaDuragiGirdisi[]): KuralIhlali[] {
  const ihlal: KuralIhlali[] = [];
  if (!duraklar.length) ihlal.push({ alan: 'duraklar', ileti: 'En az bir durak seçilmeli.' });
  if (duraklar.length > EN_COK_TEK_ROTA_DURAGI) ihlal.push({ alan: 'duraklar', ileti: `En çok ${EN_COK_TEK_ROTA_DURAGI} durak seçilebilir.` });
  const ciftler = new Map<number, { al: number; birak: number }>();
  for (const d of duraklar) {
    if ((d.rol === null) !== (d.cift === null)) { ihlal.push({ alan: 'duraklar', ileti: 'Al-bırak durağında rol ve çift numarası birlikte verilir.' }); continue; }
    if (d.rol === null || d.cift === null) continue;
    const sayac = ciftler.get(d.cift) ?? { al: 0, birak: 0 }; sayac[d.rol]++; ciftler.set(d.cift, sayac);
  }
  for (const [ciftNo, sayac] of ciftler) if (sayac.al !== 1 || sayac.birak !== 1) ihlal.push({ alan: 'duraklar', ileti: `${ciftNo}. al-bırak çiftinde bir alış ve bir bırakış olmalı.` });
  return ihlal;
}

// Çözücü bütçesi: iş sayısıyla artar, üst sınırlı (istek süresini sınırlar).
export const yinelemeButcesi = (isSayisi: number): number => Math.min(4000, 1500 + 150 * isSayisi);
// Otomatik dağıtımda aramanın en çok süresi (ms): kalabalık günde yineleme bütçesi saniyelerce sürebilir; istek o kadar bekler.
export const COZUCU_SURE_SINIRI_MS = 2000;

// ---------- iş durumu ----------
// Havuzda: araca verilmemiş (yapılamayıp dönen de buradadır). Planlandı: taslak plandadır. Yolda: onaylı plandadır.
// Tamamlandı: teslim edildi ya da alındı; yeniden açılırsa havuza döner.
export const IS_DURUMLARI = ['havuzda', 'planlandi', 'yolda', 'tamamlandi'] as const;
export type IsDurumu = (typeof IS_DURUMLARI)[number];
// Elle istenen durum: yapılamadı işi havuza döndürür ve durağa sonuç yazar; yolda, yanlış işaretlenen sonucu geri alır.
export type IstenenDurum = 'tamamlandi' | 'yapilamadi' | 'havuzda' | 'yolda';

// Geçiş kuralı: izin varsa null, yoksa kullanıcıya gösterilecek ileti.
// sonucluDurak: işin onaylı plandaki son durağının sonucu (yoksa null).
export function durumGecisiIhlali(onceki: IsDurumu, hedef: IstenenDurum, sonucluDurak: 'tamamlandi' | 'yapilamadi' | null): string | null {
  if (hedef === 'tamamlandi') {
    if (onceki === 'yolda' || onceki === 'havuzda') return null;
    return onceki === 'planlandi' ? 'İş taslak plandadır; önce planı onaylayın ya da işi plandan çıkarın.' : 'İş zaten tamamlandı.';
  }
  if (hedef === 'yapilamadi') return onceki === 'yolda' ? null : 'Yalnız yoldaki iş yapılamadı olarak işaretlenir.';
  if (hedef === 'havuzda') return onceki === 'tamamlandi' ? null : 'Yalnız tamamlanmış iş yeniden açılır.';
  // Sonucu geri al: iş başka plana girmeden, onaylı plandaki durağın sonucu silinir ve iş yeniden yoldadır.
  if (sonucluDurak === null) return 'Geri alınacak teslim sonucu yok.';
  return onceki === 'havuzda' || onceki === 'tamamlandi' ? null : 'İş başka bir plana alınmış; sonuç geri alınamaz.';
}
// Teslim ya da yapılamadı sonucu planın gününden önce girilmez: ileri tarihli onaylı plandaki araç henüz yola çıkmamıştır.
export const YOLA_CIKMADAN_SONUC = 'Araç yola çıkmadan sonuç girilmez; önce araçta "Yola çıktı" işaretlenir.';
export const yoldaOlmayanSonucIhlali = (hedef: IstenenDurum, aracYolda: boolean): string | null =>
  ((hedef === 'tamamlandi' || hedef === 'yapilamadi') && !aracYolda ? YOLA_CIKMADAN_SONUC : null);
export function ileriSonucIhlali(hedef: IstenenDurum, yoldakiPlanIleri: boolean): string | null {
  return (hedef === 'tamamlandi' || hedef === 'yapilamadi') && yoldakiPlanIleri
    ? 'Plan ileri bir güne ait; teslim sonucu planın gününde girilir.' : null;
}
// Teslimden önce depo (3925): tetiklenmiş işte stok "Çıkış yap" ile düşer; ondan önce yazılan teslim, stokta duran malı teslim
// edilmiş gösterirdi. Tetiksiz eski yolda teslimin kendisi kalemi bitirir ve sevki stoğa bildirir (kendiliğinden açılan ürün;
// hareketi olan fason). Orada iki kalem teslim yazdırmaz: hazır olmayan (erken çıkışı da verilmemiş) kalem ve teslimin stoğa
// yazmadığı gidiş kalemi (Tüm işler'den bırakılan ürün, hareketi açılmamış fason): onun malını yalnız depo çıkışı taşır (Test hat 3).
// Yalnız gidiş kalemi bakılır; geliş kabulü araç dönünce yapılır.
export const TESLIM_CIKISSIZ = 'İşin gidiş kalemi depodan çıkmadı; teslim, Yükle adımında "Çıkış yap"tan sonra yazılır.';
export const TESLIM_DEPOSUZ = 'İşin gidiş kalemi depodan geçmedi; teslim, kalem plan onayıyla depoya düşüp "Çıkış yap"tan sonra yazılır.';
export const TESLIM_HAZIRSIZ = 'İşin kalemi hazır değil; hazır olunca ya da sevkiyat sorumlusunun erken çıkışıyla teslim yazılır.';
export function teslimDepoIhlali(
  hedef: IstenenDurum, tetiklendi: boolean,
  kalemler: readonly { yon: KalemYonu; depoYapildi: boolean; hazir: boolean; stogaYazmaz: boolean }[],
): string | null {
  if (hedef !== 'tamamlandi') return null;
  const bekleyen = kalemler.filter((k) => k.yon === 'gidis' && !k.depoYapildi);
  if (tetiklendi) return bekleyen.length > 0 ? TESLIM_CIKISSIZ : null;
  if (bekleyen.some((k) => k.stogaYazmaz)) return TESLIM_DEPOSUZ;
  return bekleyen.some((k) => !k.hazir) ? TESLIM_HAZIRSIZ : null;
}
export const yeniIsDurumu = (hedef: IstenenDurum): IsDurumu => (hedef === 'yapilamadi' ? 'havuzda' : hedef);
// Yoldaki ya da tamamlanmış iş düzenlenemez ve iptal edilemez; önce sonucu geri alınır ya da yeniden açılır.
export const isDuzenlenebilir = (durum: IsDurumu): boolean => durum === 'havuzda' || durum === 'planlandi';
export const DUZENLENEMEZ_IS = 'Yoldaki ya da tamamlanmış iş değiştirilemez; önce sonucu geri alın ya da işi yeniden açın.';

// 4720: iptal edilen işin ürün ya da satış yükü yeni açık kayda geçer. Depodan çıkmış yük açılırsa ikinci kez sevk edilir; faturalı işin yükü
// açılırsa ikinci kez faturalanır.
export function isIptalIhlali(kalemler: readonly { kaynak: string; depoZamani: string | null }[], faturaNolari: readonly string[]): string | null {
  if (kalemler.some((k) => (k.kaynak === 'urun' || k.kaynak === 'siparis') && k.depoZamani !== null)) return 'Bu işin ürünü depodan çıktı; önce depoda geri alın, sonra işi iptal edin.';
  return faturaliIsIhlali(faturaNolari);
}
export const faturaliIsIhlali = (faturaNolari: readonly string[]): string | null =>
  (faturaNolari.length === 0 ? null : `Sevk işi faturalandı (${faturaNolari.join(', ')}); önce faturayı iptal edin ya da iade kesin.`);

// 5416: kalem işinden yalnız onaysız ve faturasız işte ayrılır; onaylı araçtaki yükü planın onayı kalkmadan kimse alamaz.
export const ARAC_ONAYLI_AYRILMAZ = 'Araç onaylı; firma alacaksa önce planın onayını kaldırın.';
export const KALEM_ISI_DEGISTI = 'İş bu sırada değişti; yeniden açıp deneyin.';
export const KALEM_ISI_IPTAL = 'Bu kalemin sevkiyat işi iptal edildi; listeyi yenileyin.';
export const ALMA_ISI_DEGISTI = 'Bu malın alma işi bu sırada araca verildi; kabulü yeniden kaydedin.';
export const almaIsiOnayli = (aracAd: string | null): string => `Araç bu malı almaya gidecek görünüyor${aracAd === null ? '' : ` (${aracAd})`}. Sevkiyata haber verin, plandan çıkarsın.`;
export const almaIsiKapanmadi = (neden: string): string => `Mal kabul edildi ama alma işi açık kaldı: ${neden}`;
// 5477: kalemi seçilerek kabul edilen mal kalemin depo işlemidir, seçilmeden kabul edilen siparişinin ya da adımının kabulünden okunur.
export const malGeldiMi = (depoZamani: string | null, kabul: { tamam: boolean } | undefined): boolean => depoZamani !== null || kabul?.tamam === true;
export const gelmisAlmaIsi = (firmaAd: string | null): string => `Malı gelmiş alma işi kapandı, yeniden araca verilmez${firmaAd === null ? '' : `: ${firmaAd}`}.`;
export const istenAyirmaIhlali = (is: { durum: string }, faturaNolari: readonly string[]): string | null =>
  (is.durum === 'yolda' ? ARAC_ONAYLI_AYRILMAZ : is.durum === 'tamamlandi' ? DUZENLENEMEZ_IS : faturaliIsIhlali(faturaNolari));

// 4726: biten emrin sağlamından, depodan çıkmış ve bekleyen ürün kalemlerinin dışında kalan yük; yoksa null.
export function kalanSevk(saglam: string, kalemler: readonly { adet: string | null }[]): string | null {
  const kalan = kalemler.reduce((t, k) => t - (k.adet === null ? 0n : binde(k.adet) ?? 0n), binde(saglam) ?? 0n);
  return kalan > 0n ? bindeMetni(kalan) : null;
}

// 4695: yeniden açılıp yeniden biten emrin ürün kalemleri yeni sağlama eşitlenir; ilk bitişte yazılan adet ikinci kez yazılmaz. Artış açık
// (işe çevrilmemiş, depodan çıkmamış, kaldırılmamış) kaleme yazılır, açık kalem yoksa yeni kalem olur. Düşüş açık kalemlerden sondan başa
// alınır; adedi biten kalem kalkar (null), gönderilmiş adet geri alınamaz. Kaldırılmış kalemin adedi yazılmış sayılır: planlamacının
// kaldırdığı parça geri gelmez.
export interface UrunKalemiAdedi { id: number; adet: string | null; acik: boolean }
export interface UrunKalemiFarki { adetler: { id: number; adet: string | null }[]; yeni: string | null }
export function urunKalemiFarki(kalemler: readonly UrunKalemiAdedi[], saglam: string): UrunKalemiFarki {
  const adedi = (k: UrunKalemiAdedi): bigint => (k.adet === null ? 0n : binde(k.adet) ?? 0n);
  let fark = kalemler.reduce((t, k) => t - adedi(k), binde(saglam) ?? 0n);
  const acik = kalemler.filter((k) => k.acik);
  const ilk = acik[0];
  if (fark > 0n) return ilk === undefined ? { adetler: [], yeni: bindeMetni(fark) } : { adetler: [{ id: ilk.id, adet: bindeMetni(adedi(ilk) + fark) }], yeni: null };
  const adetler: UrunKalemiFarki['adetler'] = [];
  for (const k of acik.reverse()) {
    if (fark === 0n) break;
    const yeni = adedi(k) + fark;
    adetler.push({ id: k.id, adet: yeni > 0n ? bindeMetni(yeni) : null });
    fark = yeni > 0n ? 0n : yeni;
  }
  return { adetler, yeni: null };
}

// ---------- kısmi sevk (261 a) ----------
const ADET_ONDALIK = 4;
// numeric(18, 4) adet sayıya çevrilmeden karşılaştırılır: ölçek 10^4 ile tam sayı.
function binde(metin: string): bigint | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(metin);
  if (!m || (m[2] ?? '').replace(/0+$/, '').length > ADET_ONDALIK) return null;
  return BigInt(m[1]! + (m[2] ?? '').padEnd(ADET_ONDALIK, '0').slice(0, ADET_ONDALIK));
}
const bindeMetni = (v: bigint): string => `${String(v / 10n ** BigInt(ADET_ONDALIK))}.${String(v % 10n ** BigInt(ADET_ONDALIK)).padStart(ADET_ONDALIK, '0')}`;
const sadeAdet = (v: bigint): string => bindeMetni(v).replace(/\.?0+$/, '');
// Adedi bilinen ürün ve sipariş kaydı bölünür; parça sıfırdan büyük, kalan da sıfırdan büyük olmalı (bütünü göndermek bölme değildir).
// 4935: sipariş kaydının iki parçası da depodan çıkabilmeli: adetle sayılan tam sayı, öteki birim stoğun duyarlığı kadar (üç ondalık).
const BOLUNEN_KAYNAKLAR: readonly string[] = ['urun', 'siparis'];
export function bolmeIhlali(kayit: { kaynak: string; adet: string | null }, parca: string, birim: string | null = null): string | null {
  if (!BOLUNEN_KAYNAKLAR.includes(kayit.kaynak)) return 'Yalnız ürün ve sipariş kaydı bölünür.';
  const toplam = kayit.adet === null ? null : binde(kayit.adet);
  if (toplam === null) return 'Adedi bilinmeyen kayıt bölünemez.';
  const p = binde(parca);
  if (p === null) return `Adet en çok ${ADET_ONDALIK} ondalık basamaklı pozitif sayı olmalı.`;
  if (p <= 0n) return 'Ayrılacak adet sıfırdan büyük olmalı.';
  if (p >= toplam) return 'Ayrılacak adet kayıttaki adetten az olmalı; bütünü göndermek için kaydı bölmeden işe çevirin.';
  if (kayit.kaynak !== 'siparis') return null;
  const tam = (birim ?? 'adet').toLocaleLowerCase('tr') === 'adet';
  const adim = tam ? 10_000n : 10n;
  if (p % adim === 0n && (toplam - p) % adim === 0n) return null;
  return tam ? 'Bu kart adetle sayılır; ayrılan da kalan da tam sayı olmalı.' : 'Miktar en çok üç ondalık olabilir; ayrılan da kalan da.';
}

// ---------- tüm işler (960) ----------
// Kalemi sahibi modülün yazma işlemi ya da sevkiyat.is-yaz serbest bırakır (941 c). Uç bu listeden biriyle açılır, kalem başına
// sahibin işlemi ayrıca aranır.
export const KALEM_SAHIBI: Record<KalemKaynagi, Islem> = {
  urun: 'uretim-emirleri.duzenle', fason: 'uretim-emirleri.fason', 'fason-donus': 'uretim-emirleri.fason', alim: 'satin-alma.yaz', elle: 'sevkiyat.is-yaz',
  // 3429-3 F4: emirsiz satış kalemini sevkiyat bırakır (yetki modeli değişmez).
  siparis: 'sevkiyat.is-yaz',
};
export const SERBEST_BIRAKMA_ISLEMLERI = ['sevkiyat.is-yaz', 'uretim-emirleri.duzenle', 'uretim-emirleri.fason', 'satin-alma.yaz'] as const satisfies readonly Islem[];
// 4655 (kart sürüm 3 a, dar yol): depo üretim emrine bağlı ürün ve fason gidiş kalemini sevkiyatı beklemeden bırakır. Yalnız bırakma
// komutu açılır; Tüm işler okuması, sipariş, alım, elle ve fason dönüş kalemi bu işlemle açılmaz, erken çıkış yine sevkiyat.onayla.
export const DEPO_SERBEST_ISLEMI = 'stok.transfer' satisfies Islem;
export const DEPO_SERBEST_KAYNAKLARI: readonly KalemKaynagi[] = ['urun', 'fason'];
// Erken çıkışı yalnız sevkiyat sorumlusu ya da yönetici zorlar (956 b, 963 a): planı onaylayan işlem.
export const ERKEN_CIKIS_ISLEMI = 'sevkiyat.onayla' satisfies Islem;
export const KAYNAK_YONU: Record<Exclude<KalemKaynagi, 'elle'>, KalemYonu> = { urun: 'gidis', fason: 'gidis', 'fason-donus': 'gelis', alim: 'gelis', siparis: 'gidis' };

// Aşamanın girdisi: kalem yoksa serbest false. erken: gerekçeyle hazır olmadan çıkabilir. depoTamam: depo son çıkışı ya da kabulü bitti.
export interface AsamaGirdisi {
  hazir: boolean; serbest: boolean; erken: boolean; tasima: Tasima | null; depoTamam: boolean;
  is: { durum: IsDurumu; tetiklendi: boolean } | null;
}
// Hazır olmadan gerekçesiz bırakılmış eski kalem bekler (945 a); kaynağı bitince sevkiyata düşer. Yenisi bırakılmaz (3361).
export function tumIsAsamasi(k: AsamaGirdisi): TumIsAsamasi {
  if (k.depoTamam) return 'tamamlandi';
  if (!k.serbest) return k.hazir ? 'hazir' : 'hazir-degil';
  if (!k.hazir && !k.erken) return 'bekliyor';
  if (k.tasima === 'firma') return 'depoda';
  if (k.is === null) return 'havuzda';
  if (k.is.tetiklendi) return 'depoda';
  return k.is.durum;
}

// 5104: ekranda görünen durum. Depo çıkışı işi bitirmez: araçla giden kalem teslimi yazılana kadar yüklüdür, götürülemeyen yük araçta kalır.
// Gelen işi teslim sonucu değil depo kabulü bitirir. Kalemi olmayan işte depo hareketi yoktur, son durum işin kendisidir.
export interface GorunenGirdi {
  asama: TumIsAsamasi; yon: KalemYonu; tasima: Tasima | null; kalemli: boolean;
  is: { durum: IsDurumu; yapilamadiSayisi: number } | null;
  // İşin aracı yola çıktı ve işin sonucu daha yazılmadı.
  aracYolda: boolean;
}
export function sevkiyatIsiDurumu(k: GorunenGirdi): { durum: SevkiyatIsiDurumu; aractaKaldi: boolean } {
  const sade = (durum: SevkiyatIsiDurumu) => ({ durum, aractaKaldi: false });
  const aracli = k.is !== null && k.tasima !== 'firma';
  if (aracli && k.aracYolda && k.is!.durum === 'yolda') return sade('yolda');
  if (k.asama === 'tamamlandi') {
    if (!aracli || !k.kalemli || k.yon === 'gelis' || k.is!.durum === 'tamamlandi') return sade('tamamlandi');
    return { durum: 'yuklendi', aractaKaldi: k.is!.yapilamadiSayisi > 0 && k.is!.durum !== 'yolda' };
  }
  if (k.asama === 'hazir' || k.asama === 'hazir-degil' || k.asama === 'bekliyor') return sade(k.asama);
  if (!aracli) return sade(k.asama === 'depoda' ? 'depoda' : 'arac-bekliyor');
  if (k.is!.durum === 'tamamlandi') return sade('depoda');
  return sade(k.is!.durum === 'havuzda' ? 'arac-bekliyor' : k.is!.durum === 'planlandi' ? 'aracta' : 'onayli');
}

// 4767: dönüş sipariş satırından ya da Üretim akışından da kabul edilir; o kabul kalemi seçmez. Firmadan dönen adedin kalemlere yazılmayan
// kısmı, kalemlerin firmada kalandan fazla beklediği kadar, eskiden yeniye kabul edilmiş sayılır. İki sınır birlikte aranır: gönderilmemiş
// gidişin dönüşü dönmüş sayılmaz (gidişi depodan çıkmamış kalem hiç katılmaz), kalemi açılmadan dönen adet yeni kalemi kapatmaz. Kapanmış kalem yalnız kabulüyle sayılır; adedi ya da
// işi bilinmeyen kalem değişmez. Dönen yalnız değişen kalemlerdir.
export interface DonusKalemi { id: number; isEmriId: number; adet: string | null; kabulAdet: string | null; kapali: boolean; gidisBekliyor: boolean }
export interface KalemsizKabul { kabulAdet: string | null; tamam: boolean }
export function kalemsizKabuller(kalemler: readonly DonusKalemi[], isler: ReadonlyMap<number, { fasonda: number; donen: number }>): Map<number, KalemsizKabul> {
  const sonuc = new Map<number, KalemsizKabul>();
  for (const [isEmriId, is] of isler) {
    const kendi = kalemler.filter((k) => k.isEmriId === isEmriId);
    const acik = kendi.filter((k) => !k.kapali && !k.gidisBekliyor && k.adet !== null).map((k) => ({ id: k.id, kabul: Number(k.kabulAdet ?? 0), bekleyen: Number(k.adet) - Number(k.kabulAdet ?? 0) }))
      .filter((k) => k.bekleyen > 0).sort((a, b) => a.id - b.id);
    const yazili = kendi.reduce((t, k) => t + Number(k.kabulAdet ?? (k.kapali ? k.adet ?? 0 : 0)), 0);
    let kalan = Math.min(is.donen - yazili, acik.reduce((t, k) => t + k.bekleyen, 0) - is.fasonda);
    for (const k of acik) {
      if (kalan <= 0) break;
      const kabul = Math.min(k.bekleyen, kalan);
      kalan -= kabul;
      sonuc.set(k.id, { kabulAdet: String(k.kabul + kabul), tamam: kabul === k.bekleyen });
    }
  }
  return sonuc;
}
// 4769: alım kalemi seçilmeden sipariş satırından yapılan mal kabul. Satırlı kalem satırının, satırsız kalem talebin o firmadaki
// bütün malzeme satırlarının teslimiyle dolar; satırı okunamayan kalem beklemeye devam eder.
export interface AlimKalemi { id: number; talepId: string | null; firmaId: number | null; siparisSatiriId: number | null; adet: string | null; kabulAdet: string | null }
export interface AlimSatiriKalani { id: number; talepId: string; firmaId: number | null; fason: boolean; kalan: string }
export const alimSatirlari = (k: Pick<AlimKalemi, 'talepId' | 'firmaId' | 'siparisSatiriId'>, satirlar: readonly AlimSatiriKalani[]): AlimSatiriKalani[] =>
  satirlar.filter((s) => (k.siparisSatiriId !== null ? s.id === k.siparisSatiriId : s.talepId === k.talepId && s.firmaId === k.firmaId && !s.fason));
export function alimKabulleri(kalemler: readonly AlimKalemi[], satirlar: readonly AlimSatiriKalani[]): Map<number, KalemsizKabul> {
  const sonuc = new Map<number, KalemsizKabul>();
  for (const k of kalemler) {
    const kendi = alimSatirlari(k, satirlar);
    if (kendi.length === 0) continue;
    const tamam = kendi.every((s) => binde(s.kalan) === 0n);
    const yazili = binde(k.kabulAdet ?? '0') ?? 0n;
    const gelen = k.siparisSatiriId === null || k.adet === null ? yazili : (binde(k.adet) ?? 0n) - (binde(kendi[0]!.kalan) ?? 0n);
    if (tamam || gelen > yazili) sonuc.set(k.id, { kabulAdet: gelen > yazili ? sadeAdet(gelen) : k.kabulAdet, tamam });
  }
  return sonuc;
}
// 5588: sipariş satırı olan malzeme alımı siparişsiz kabul edilmez; edilse sipariş beklemeye devam eder ve aynı mal ikinci kez alınır.
// Satırı okunamayan ya da mal hiç gelmeden kapanan siparişin alımında karşılaştıracak satır yoktur, kabul geçer.
export type AlimKabulSatiri = AlimSatiriKalani & { siparisNo: string; durum: 'bekler' | 'alindi' | 'kapandi' | 'bos' };
export const ALIM_BASKA_SIPARIS = 'Bu sipariş satırı kalemin siparişinden değil.';
export function alimKabulEngeli(k: Pick<AlimKalemi, 'talepId' | 'firmaId' | 'siparisSatiriId'>, satirlar: readonly AlimKabulSatiri[], siparisSatiriId: number | null): string | null {
  const kendi = alimSatirlari(k, satirlar) as AlimKabulSatiri[];
  if (siparisSatiriId !== null) return kendi.length === 0 || kendi.some((s) => s.id === siparisSatiriId) ? null : ALIM_BASKA_SIPARIS;
  const nolar = (d: AlimKabulSatiri['durum']): string => [...new Set(kendi.filter((s) => s.durum === d).map((s) => s.siparisNo))].join(', ');
  const bekleyen = nolar('bekler'), kapanan = nolar('kapandi'), alinan = nolar('alindi');
  if (bekleyen !== '') return `Bu mal ${bekleyen} siparişiyle bekleniyor. Sipariş satırından kabul edin.`;
  if (kapanan !== '') return `${kapanan} siparişinin kalanı kapatıldı. Gelen mal için satın almaya haber verin.`;
  return alinan === '' ? null : `${alinan} siparişinin malı alındı. Fazla geldiyse sipariş satırından kabul edin.`;
}
// Depoda işi kalmayan dönüş tamamlanmıştır; aracı henüz yola çıkmamış iş planda görünür kalır (sevkiyat iptal eder).
export const kabulluAsama = (asama: TumIsAsamasi, iste: boolean, tamam: boolean): TumIsAsamasi => (tamam && (!iste || asama === 'depoda') ? 'tamamlandi' : asama);

export type SerbestBirakmaIhlali = { tur: 'yetki' | 'durum'; ileti: string };
// yetkili: kişinin işlemi var mı. Erken gerekçesi yalnız hazır olmayana yazılır; toplu seçimde hazır olan onu yok sayar.
export function serbestBirakmaIhlali(
  k: { kaynak: KalemKaynagi; asama: TumIsAsamasi }, erkenGerekce: string | null, yetkili: (islem: Islem) => boolean,
): SerbestBirakmaIhlali | null {
  const depo = DEPO_SERBEST_KAYNAKLARI.includes(k.kaynak) && yetkili(DEPO_SERBEST_ISLEMI);
  if (!yetkili('sevkiyat.is-yaz') && !yetkili(KALEM_SAHIBI[k.kaynak]) && !depo) return { tur: 'yetki', ileti: 'Bu kalemi serbest bırakma yetkiniz yok.' };
  if (k.asama === 'bekliyor' && erkenGerekce !== null) {
    return yetkili(ERKEN_CIKIS_ISLEMI) ? null : { tur: 'yetki', ileti: ERKEN_YETKISIZ };
  }
  if (k.asama !== 'hazir' && k.asama !== 'hazir-degil') return { tur: 'durum', ileti: 'Bu kalem zaten serbest bırakılmış.' };
  if (k.asama === 'hazir-degil') {
    if (erkenGerekce === null) return { tur: 'durum', ileti: HAZIR_DEGIL };
    if (!yetkili(ERKEN_CIKIS_ISLEMI)) return { tur: 'yetki', ileti: ERKEN_YETKISIZ };
  }
  return null;
}
// Hazır olmayan kalem gerekçesiz bırakılmaz (3361): fason önceki adım, ürün bütün adımlar bitince serbest bırakılır.
const HAZIR_DEGIL = 'Kalem hazır değil: fason önceki adım, ürün bütün adımlar bitince serbest bırakılır. Beklemeden çıkarmak için sevkiyat sorumlusu gerekçeyle erken çıkış verir.';
const ERKEN_YETKISIZ = 'Hazır olmayan kalemi erken çıkışa yalnız sevkiyat sorumlusu ya da yönetici verir.';

// Tetik (Sevk et / Al): işin bütün kalemleri çıkabilir olmalı; dönüş, gidişi depodan çıkmadan alınmaz.
export interface TetikKalemi { hazir: boolean; erken: boolean; gidisCikti: boolean | null; deposuz?: boolean }
export function tetikIhlali(is: { durum: IsDurumu; tetiklendi: boolean }, kalemler: readonly TetikKalemi[]): string | null {
  if (is.tetiklendi) return 'Bu iş zaten tetiklendi.';
  if (is.durum === 'tamamlandi') return 'Tamamlanmış iş tetiklenmez.';
  if (kalemler.length === 0) return 'İşte serbest bırakılmış kalem yok; tetik yalnız Tüm işler kalemi taşıyan işte verilir.';
  if (kalemler.some((k) => k.deposuz)) return 'Bu işin depo hareketi yok; sonucu girilince kapanır.';
  if (kalemler.some((k) => !k.hazir && !k.erken)) return 'İşte hazır olmayan kalem var; hazır olunca ya da erken çıkışla tetiklenir.';
  if (kalemler.some((k) => k.gidisCikti === false)) return 'Gidiş henüz depodan çıkmadı; dönüş alınamaz.';
  return null;
}
export const tetikGeriAlIhlali = (is: { tetiklendi: boolean }, depoYapildi: boolean): string | null =>
  !is.tetiklendi ? 'Bu iş tetiklenmemiş.' : depoYapildi ? 'Depo çıkışı ya da kabulü yapılmış iş geri alınmaz; önce depoda geri alın.' : null;
// Taşıma depo yapmadan değişir. Tetiklenmiş işin kalemi önce tetiği geri alır; firma taşımasında bırakma tetik sayılır, depo
// başlamadıysa (kısmi kabul yok) sevkiyata geri alınabilir.
export function tasimaIhlali(k: { asama: TumIsAsamasi; tasima: Tasima | null; depoBasladi: boolean; deposuz?: boolean }, yeni: Tasima): string | null {
  if (k.tasima === yeni) return null;
  if (k.deposuz) return DEPOSUZ_TASIMA;
  if (k.asama === 'tamamlandi' || k.depoBasladi) return 'Depo yapmış kalemin taşıması değişmez.';
  if (k.asama === 'depoda' && k.tasima !== 'firma') return 'Depoda bekleyen kalemin taşıması değişmez; önce tetiği geri alın.';
  if (k.asama === 'hazir' || k.asama === 'hazir-degil') return 'Taşıma serbest bırakılırken seçilir.';
  return null;
}

// Siparişsiz malzeme alma, evrak ve araç bakımının depo hareketi yoktur (5104 K16); firma taşımasını kapatan yalnız depo olduğundan araçla yapılır.
export const deposuzMu = (k: { elleTuru: ElleTuru | null }): boolean => k.elleTuru !== null && DEPOSUZ_ELLE_TURLERI.includes(k.elleTuru);
export const DEPOSUZ_TASIMA = 'Malzeme alma, evrak ve araç işi bizim araçla yapılır; firma getirecekse bu işe gerek yok.';
// Elle iş (958 a): iade dönüşsüzdür, dönüş yalnız gidişte açılır ve gidişten önce olamaz.
export function elleKalemIhlalleri(g: {
  tur: Exclude<ElleTuru, 'fason'>; yon: KalemYonu; istenenTarih: string; donusTarihi: string | null; firmaId: number | null; yerMetni: string | null; tasima: Tasima;
}): KuralIhlali[] {
  if (g.firmaId === null && g.yerMetni === null) return [{ alan: 'firmaId', ileti: 'Firmayı seçin ya da adresi yazın.' }];
  if (g.firmaId !== null && g.yerMetni !== null) return [{ alan: 'yerMetni', ileti: 'Kayıtlı firma seçildi; ayrıca adres yazılmaz.' }];
  if (g.tur === 'malzeme' && g.yon === 'gidis') return [{ alan: 'yon', ileti: 'Malzeme alma geliş işidir.' }];
  if (g.tur === 'arac' && g.yon === 'gelis') return [{ alan: 'yon', ileti: 'Araç bakımı gidiş işidir.' }];
  if (deposuzMu({ elleTuru: g.tur })) {
    if (g.tasima === 'firma') return [{ alan: 'tasima', ileti: DEPOSUZ_TASIMA }];
    if (g.donusTarihi !== null) return [{ alan: 'donusTarihi', ileti: 'Bu türde dönüş açılmaz; gerekirse ikinci iş girin.' }];
  }
  if (g.donusTarihi === null) return [];
  if (g.tur === 'iade') return [{ alan: 'donusTarihi', ileti: 'İade dönüşsüzdür.' }];
  if (g.yon === 'gelis') return [{ alan: 'donusTarihi', ileti: 'Dönüş yalnız gidişte açılır.' }];
  if (g.donusTarihi < g.istenenTarih) return [{ alan: 'donusTarihi', ileti: 'Dönüş günü gidişten önce olamaz.' }];
  return [];
}

export function yerIsaretlemeIhlali(k: { yerMetni: string | null; noktaId: number | null; isId: number | null; depoZamani: string | null }): string | null {
  if (k.yerMetni === null) return 'Bu işin yeri kayıtlı firmadır; konumu Noktalar sayfasında verilir.';
  if (k.noktaId !== null || k.isId !== null) return 'Bu işin yeri işaretlenmiş; değişecekse Noktalar sayfasında düzeltin.';
  return k.depoZamani !== null ? 'Depodan çıkmış işin yeri işaretlenmez.' : null;
}

// Aday (kalemi olmayan kaynak). Fason adımı sırası gelmiş ve gidecek parça varsa hazırdır; emir bitince ürün kalemi kendiliğinden açılır,
// bitmemiş emir hazır değildir. Tarihsiz aday ve günü aralığın sonundan önce olan (gecikmiş dahil) listede kalır.
export const fasonAdayiHazir = (g: { siradaki: boolean; gonderilebilir: number; gonderilen: number }): boolean => g.siradaki && g.gonderilebilir > g.gonderilen;
export const FASON_GIDISI_ACIK = 'Bu fason adımının gidişi zaten bırakılmış; listeyi yenileyin.';
// 4699: gidecek adedi olan fason adımının yeri ve bırakma anahtarı. kalem: hareketi yazılmamış açık gidiş kalemi; yoksa adım adaydır ve
// gidişi adım anahtarıyla açılır. Firması seçilmemiş adım bırakılmaz (gidiş firmasız yazılmaz).
export function gidisYeri(f: { isEmriId: number; firmaId: number | null }, kalem: { id: number; asama: TumIsAsamasi; gonderilebilir: boolean } | null): { asama: 'birakilir' | 'depoda' | 'sevkiyatta' | 'firma-yok'; birak: string | null } {
  if (f.firmaId === null) return { asama: 'firma-yok', birak: null };
  if (kalem === null) return { asama: 'birakilir', birak: `fason:${String(f.isEmriId)}` };
  if (kalem.asama === 'hazir') return { asama: 'birakilir', birak: `kalem:${String(kalem.id)}` };
  return { asama: kalem.gonderilebilir ? 'depoda' : 'sevkiyatta', birak: null };
}
export const adayListede = (hazirTarihi: string | null, bitis: string): boolean => hazirTarihi === null || hazirTarihi <= bitis;
export function emirIlerlemesi(tamam: number, toplam: number, siradakiOp: number | null): string | null {
  if (toplam === 0) return null;
  return siradakiOp === null ? `${String(tamam)}/${String(toplam)} adım` : `${String(tamam)}/${String(toplam)} adım · OP ${String(siradakiOp)} sırada`;
}

// 4389: dağıtımda partilere geçebilen ürün kalemi: listede, işe girmemiş, depodan çıkmamış ve adedi boş (emir bitmeden serbest bırakılmış).
// İşteki ya da çıkmış kalem taşınırsa aynı yük iki kez sevk edilebilir; anada kalır, satırı uyarır.
export const urunKalemiTasinabilir = (k: { kaldirildi: string | null; isId: number | null; depoZamani: string | null; adet: string | null }): boolean =>
  k.kaldirildi === null && k.isId === null && k.depoZamani === null && k.adet === null;
export const UST_KAYIT_KALEMI = 'Emir partilere dağıtıldı; bu kalem dolmaz, kaldırın.';
export const ustKayitBirakildi = (emirNo: string | null): string => `${emirNo ?? 'Emir'} partilere dağıtılmış; yerine partileri bırakıldı.`;
export const ANA_KALEMI_ACIK = 'Ana emrin kalemi partilere geçemedi; çift sevke dikkat.';
export const CIKAN_ADET_GEREKLI = 'Bu ürünün stoğu izlenmiyor ve emri bitmedi; siparişe sayılacak adet bilinmiyor. Çıkan adedi Depo sevk ekranında yazın.';
export const UST_KAYIT_PARTISIZ = 'Emir partilere dağıtılmış ve bırakılacak açık partisi yok; listeyi yenileyin.';

// G8: ayrı "Sevk et" / "Al" düğmesi yoktur (3348 a); kalem bizim taşımamızda plan onayıyla, firma taşımasında serbest bırakılınca depoya düşer.
// 4037: fason gönderimi araç beklemeden kapandı (parça döndü ya da adım tamamlandı); iş yine yola çıkar ya da tamamlanır, stok hareketi yazılmaz.
export const fasonDonmusUyarisi = (emirNo: string | null): string =>
  `${emirNo ?? 'Fason gönderimi'}: bu işin fason parçası firmadan döndü ya da adımı tamamlandı; bu iş stok taşımaz. Araç seferi gerekmiyorsa işi havuza alıp iptal edin.`;
export const KALEM_DEPODA_DEGIL = 'Kalem henüz depoya düşmedi: bizim taşımamızda sevkiyat planı onaylanınca, firma taşımasında serbest bırakılınca depoya düşer.';
// Depo (944, 966 b): gidiş son çıkış, geliş kabul bekler; yalnız tetiklenmiş (firma taşımasında serbest bırakılmış) kalem depodadır.
export function depoIhlali(k: { yon: KalemYonu; asama: TumIsAsamasi }, is: 'cikis' | 'kabul'): string | null {
  if (k.asama === 'tamamlandi') return is === 'cikis' ? 'Bu kalemin son çıkışı yapılmış.' : 'Bu kalemin kabulü tamamlanmış.';
  if ((k.yon === 'gidis') !== (is === 'cikis')) return is === 'cikis' ? 'Geliş kalemi çıkış yapmaz; mal kabulle girer.' : 'Gidiş kalemi kabul edilmez; son çıkışı yapılır.';
  if (k.asama !== 'depoda') return KALEM_DEPODA_DEGIL;
  return null;
}
// 5416: depo, bırakılmış ve çıkabilir (hazır ya da erken bırakılmış) gidişi araç planını beklemeden gönderir. Elle açılan iş yalnız depoya düşünce
// çıkar. Gidişi Üretim akışından yazılmış fason parçası firmada sayılır; çıkışı geri alınmışsa yine depodadır.
export interface GonderimKalemi { yon: KalemYonu; asama: TumIsAsamasi; elle: boolean; hareketli: boolean; cikisGeriAlindi: boolean }
export function depodanGonderilebilir(k: GonderimKalemi): boolean {
  if (k.yon !== 'gidis') return false;
  if (k.asama === 'depoda') return true;
  return (k.asama === 'havuzda' || k.asama === 'planlandi' || k.asama === 'yolda') && !k.elle && (!k.hareketli || k.cikisGeriAlindi);
}
export const ELLE_BURADAN_GITMEZ = 'Elle açılan iş bu pencereden gönderilmez; Depo sevk listesinden çıkışını yapın.';
export const ARAC_ONAYLI_DEGISMEZ = 'Kalem onaylı araçta; aracı ve şoförü değiştirmek için önce Sevkiyat planından onayı kaldırın.';
export const PLANDA_SOFOR_VAR = 'Kalemin aracında şoför seçili; şoförü Sevkiyat planından değiştirin.';
export const ARACI_FIRMA_SECMEZ = 'Araç ve şoför yalnız "Bizim araç" gönderimde seçilir.';
export const ARAC_SECME_YETKISI = 'Araç ve şoför seçmek için sevkiyat planlama yetkisi gerekir.';
export const GUN_TOPLU_ONAYLI = 'Bu günün onayı bütün araçlara birlikte verilmiş; araca yük eklenmez.';
export const ARACLA_YETKISI = 'Aracı onaylayıp göndermek için sevkiyat planı yazma ve onaylama yetkisi gerekir.';
export const HARITADA_YERI_YOK = 'Firmanın haritada yeri yok; araçla gönderilemez.';
export const NOKTASI_PASIF = 'İşin haritadaki yeri pasif; araçla gönderilemez.';
export const YOLDAKI_ARAC = 'Araç yola çıkmış; yük eklenmez. Dönünce yeni seferi açılır.';
export const BASKA_ARACTA_ONAYLI = (arac: string): string => `Kalem onaylı araçta (${arac}); önce onun onayını kaldırın.`;
export const ZATEN_ARAC_BEKLIYOR = 'Bu kalem zaten araç bekliyor; listeyi yenileyin.';
export const PLANA_BIZ_KALIR = 'Araç planına yalnız "Bizim araç" bırakılır.';
// Çıkmamış gidişin neyi, kimden beklediği; firma alıyorsa beklenen yoktur. haritada: iş açılmamış kalemin firmasının haritada yeri var.
export function aracBeklemesi(k: { tasima: Tasima | null; is: { tarih: string; durum: IsDurumu; aracAd: string | null; soforVar: boolean } | null; haritada: boolean }): string | null {
  if (k.tasima !== 'biz') return null;
  if (k.is?.durum === 'yolda') return 'Onaylı araca yüklenecek.';
  if (k.is?.durum === 'planlandi') return `Araç onayı bekliyor: ${k.is.aracAd ?? 'araç'}${k.is.soforVar ? '' : ', şoför seçilmedi'} (${k.is.tarih.split('-').reverse().join('.')}). Beklenen: sevkiyat.`;
  return k.is === null && !k.haritada ? 'Araca verilemiyor: firmanın haritada yeri yok. Beklenen: sevkiyat.' : 'Araca verilmesi bekleniyor. Beklenen: sevkiyat.';
}
// Depo çıkışının geri alınması (943 a, teslim geri almanın yerine): yalnız gidiş; dönüşü kabul edilmişse geri alınmaz.
export function depoGeriAlIhlali(k: { yon: KalemYonu; depoTamam: boolean }, donusKabulu: boolean): string | null {
  if (k.yon !== 'gidis') return 'Kabul mal kabul belgesinin düzeltmesiyle geri alınır.';
  if (!k.depoTamam) return 'Bu kalemin son çıkışı yapılmamış.';
  if (donusKabulu) return 'Dönüşü kabul edilmiş gidişin çıkışı geri alınmaz.';
  return null;
}
// Kısmi kabul (957 a): kalan firmada, kalem açık. Adedi bilinmeyen kalem, siparişinin satırlarından da okunamıyorsa (alimSatirlari) ilk kabulde kapanır.
export function kabulTamamMi(adet: string | null, onceki: string | null, gelen: string): boolean {
  if (adet === null) return true;
  const a = binde(adet), o = onceki === null ? 0n : binde(onceki), g = binde(gelen);
  return a === null || o === null || g === null || o + g >= a;
}

// Kabulün geri alınması (1405 a): kalemin kabul adedinden geri alınan düşer; kalan sıfırsa adet boştur. Kalan kalemi kapatmıyorsa
// kalem açılır ve depoda yeniden kabul bekler. Kayıttaki adet kalemdekini aşamaz; aşarsa (bozuk veri) kalan sıfır sayılır.
export function kabulGeriAlimi(adet: string | null, kabulAdet: string | null, geriAlinan: string): { kabulAdet: string | null; acik: boolean } {
  const onceki = kabulAdet === null ? 0n : binde(kabulAdet) ?? 0n;
  const g = binde(geriAlinan) ?? 0n;
  const kalan = onceki > g ? onceki - g : 0n;
  if (kalan === 0n) return { kabulAdet: null, acik: true };
  const metin = sadeAdet(kalan);
  // Adedi bilinmeyen kalemi siparişinin teslimi kapatır (4769); düzeltilen teslim yeniden beklenebilir.
  return { kabulAdet: metin, acik: adet === null || !kabulTamamMi(adet, null, metin) };
}

// ---------- emirsiz fason (4731) ----------
// Üretim emri olmayan parçanın fasona gidişi ve beklenen dönüşü elle kalem çiftidir; dönüşün kabul adedi firmadan dönen ve firmada
// hurda ya da kayıp yazılan GİDEN miktardır.
export const emirsizFasonMu = (k: { kaynak: string; elleTuru: string | null }): boolean => k.kaynak === 'elle' && k.elleTuru === 'fason';
export const emirsizDonusMu = (k: { kaynak: string; elleTuru: string | null; yon: KalemYonu }): boolean => emirsizFasonMu(k) && k.yon === 'gelis';
export const EMIRSIZ_DONUS_KALKMAZ = 'Fason dönüşü tek başına listeden kaldırılmaz; gidişini kaldırın.';
export const EMIRSIZ_DONUS_ISTE = 'Bu gönderimin dönüşü bir sevkiyat işinde; önce o işi iptal edin.';
export function donusKalani(adet: string | null, kabulAdet: string | null): string {
  const kalan = (binde(adet ?? '0') ?? 0n) - (binde(kabulAdet ?? '0') ?? 0n);
  return kalan > 0n ? sadeAdet(kalan) : '0';
}
// Dönen parçanın kapatacağı gönderim. Başka sipariş satırına bağlı gönderim aday değildir. Düzeltmede eski belgenin kapattığı gönderim
// yeniden seçilir (onceki, belge sırasıyla); öteki çoklukta kişi seçer, ilk bulunan alınmaz.
export type EmirsizDonusSecimi<T> = { tur: 'yok' } | { tur: 'siparis-farkli' } | { tur: 'tek'; donus: T } | { tur: 'secim'; donusler: T[] };
export function emirsizDonusSec<T extends { kalemId: number; siparisSatiriId: number | null }>(
  adaylar: readonly T[], siparisSatirId: number | null, onceki: readonly number[],
): EmirsizDonusSecimi<T> {
  if (adaylar.length === 0) return { tur: 'yok' };
  const uyan = adaylar.filter((a) => siparisSatirId === null || a.siparisSatiriId === null || a.siparisSatiriId === siparisSatirId);
  if (uyan.length === 0) return { tur: 'siparis-farkli' };
  if (uyan.length === 1) return { tur: 'tek', donus: uyan[0]! };
  for (const id of onceki) {
    const ayni = uyan.find((a) => a.kalemId === id);
    if (ayni !== undefined) return { tur: 'tek', donus: ayni };
  }
  return { tur: 'secim', donusler: uyan };
}
// Aynı dönüş iki satırda beklenmez: sipariş satırının kalanından fasonda kayıtlı olan ve firmada hurda yazılan düşer. kapsanan null: birimin
// karşılığı bilinmiyor, satır uyarıyla kalır. null: beklenecek bir şey kalmadı.
export const FASONDA_KAYITLI_GONDERIM = 'Fasonda kayıtlı gönderim var';
export function alimdanKalan(kalan: string, kapsanan: string | null | undefined): { adet: string; uyari: boolean } | null {
  if (kapsanan === undefined) return { adet: kalan, uyari: false };
  if (kapsanan === null) return { adet: kalan, uyari: true };
  const fark = (binde(kalan) ?? 0n) - (binde(kapsanan) ?? 0n);
  return fark > 0n ? { adet: sadeAdet(fark), uyari: false } : null;
}
export const adetTopla = (a: string, b: string): string => sadeAdet((binde(a) ?? 0n) + (binde(b) ?? 0n));

// ---------- maliyet görünürlüğü ----------
// 180, 200 a: araç oranı ve rota maliyeti yalnız finans.maliyet-oku olana gider; öteki için alan null (sıfır uydurulmaz).
// Sıra ve yol seçimi aynı kalır, yalnız rakam gizlenir.
export const MALIYET_OKUMA = 'finans.maliyet-oku';
export const aracMaliyetsiz = (a: Arac): Arac => ({ ...a, kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null, varsayilanMaliyet: null });
export function gunPlaniMaliyetsiz(p: GunPlaniCevabi): GunPlaniCevabi {
  return {
    ...p,
    araclar: p.araclar.map(aracMaliyetsiz),
    rotalar: p.rotalar.map((r) => ({ ...r, hesap: r.hesap && { ...r.hesap, maliyet: null } })),
    toplam: p.toplam && { ...p.toplam, maliyet: null },
    karsilastirma: p.karsilastirma.map((k) => ({ ...k, maliyet: null })),
  };
}
export function tekRotaMaliyetsiz(c: TekRotaCevabi): TekRotaCevabi {
  if (c.plan === null) return c;
  return { ...c, plan: { ...c.plan, maliyet: null, oranlar: null, karsilastirma: c.plan.karsilastirma.map((k) => ({ ...k, maliyet: null })) } };
}
// Maliyeti görmeyen aracı düzenlerse gönderemediği oranlar silinmez: kayıttaki değer korunur.
export function korunanOranlar<T extends { kilometreMaliyeti: number | null; saatMaliyeti: number | null; gunlukMaliyet: number | null }>(
  govde: T, onceki: { kilometreMaliyeti: string | null; saatMaliyeti: string | null; gunlukMaliyet: string | null } | null,
): T {
  const sayi = (x: string | null | undefined): number | null => (x == null ? null : Number(x));
  return { ...govde, kilometreMaliyeti: sayi(onceki?.kilometreMaliyeti), saatMaliyeti: sayi(onceki?.saatMaliyeti), gunlukMaliyet: sayi(onceki?.gunlukMaliyet) };
}

// Onaylı kapanışın sevkiyat maddesi (1075 a; hedef 1228 a): emir adedi ile sağlam adedin küçüğü kadar ürün depodan çıktıysa
// tamam; fazla sağlam stokta kalır. Sağlamsız emirde gerekmez (1079 a). Çıkan adet numeric metnidir.
export function kapanisSevki(g: { adet: number; saglamAdet: number; cikan: string }): KapanisMaddeBilgisi {
  if (g.saglamAdet <= 0) return { durum: 'gerekmez', ayrinti: 'Sağlam parça yok' };
  const hedef = Math.min(g.adet, g.saglamAdet);
  const cikan = binde(g.cikan) ?? 0n;
  const metin = `${adetMetni(cikan)} / ${String(hedef)} depodan çıktı`;
  return { durum: cikan >= BigInt(hedef) * 10n ** BigInt(ADET_ONDALIK) ? 'tamam' : 'eksik', ayrinti: metin };
}
function adetMetni(b: bigint): string {
  const olcek = 10n ** BigInt(ADET_ONDALIK);
  const kesir = (b % olcek).toString().padStart(ADET_ONDALIK, '0').replace(/0+$/, '');
  return kesir === '' ? String(b / olcek) : `${String(b / olcek)},${kesir}`;
}

// ---------- hafta (4316) ----------
// Gün aritmetiği takvim günüyle (saat dilimi yok): "YYYY-AA-GG" UTC gece yarısı olarak okunur.
export function gunKaydir(gun: string, fark: number): string {
  const t = new Date(`${gun}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + fark);
  return t.toISOString().slice(0, 10);
}
// Hafta pazartesi başlar.
export function haftaBasi(gun: string): string {
  const haftaGunu = (new Date(`${gun}T00:00:00Z`).getUTCDay() + 6) % 7;
  return gunKaydir(gun, -haftaGunu);
}

// Sevkiyatçının sorusu "bu kalem için ne yapacağım": günü verilmemiş hazır kalem plana alınır (şerit), kaynağı hazır olmayan
// bekler; işi olan kalem işin durumuyla. Havuzdaki kalem işsizse bekleme listesindedir, yani o da plana alınacaktır.
export function haftaDurumu(asama: TumIsAsamasi, isVar: boolean): HaftaDurumu {
  switch (asama) {
    case 'hazir': return 'plana-alinacak';
    case 'hazir-degil': case 'bekliyor': return 'hazir-olunca';
    case 'havuzda': return isVar ? 'planda' : 'plana-alinacak';
    case 'planlandi': return 'aracta';
    case 'yolda': return 'yolda';
    case 'depoda': return 'depoda';
    case 'tamamlandi': return 'tamamlandi';
  }
}

export interface HaftaSatiri { asama: TumIsAsamasi; isTarihi: string | null; depoGunu: string | null; hazirTarihi: string | null; istenenTarih: string | null }
// Sevkiyat işleriyle aynı gün: işin günü; kapanmışta depo günü; yoksa kaynağın hazır ya da istenen günü.
export function haftaGunu(s: HaftaSatiri): string | null {
  if (s.isTarihi !== null) return s.isTarihi;
  if (s.asama === 'tamamlandi' && s.depoGunu !== null) return s.depoGunu;
  return s.hazirTarihi ?? s.istenenTarih;
}
// Gecikmiş: plana alınacak kalemde istenen gün geçti; işi olan açık kalemde günü geçti. Kaynağı hazır olmayan gecikmiş sayılmaz
// (sevkiyatın elinde değil; Sevkiyat işlerindeki "geç kalacak" uyarısı onu söyler).
export function haftaGecikti(s: HaftaSatiri, durum: HaftaDurumu, bugun: string): boolean {
  if (durum === 'tamamlandi' || durum === 'hazir-olunca') return false;
  if (durum === 'plana-alinacak') return s.istenenTarih !== null && s.istenenTarih < bugun;
  const gun = haftaGunu(s);
  return gun !== null && gun < bugun;
}

// Kalemsiz iş (Sevk planında elle açılan): alım fabrikaya gelir, teslimat ve aktarma gider.
export const isYonu = (tur: IsTuru): KalemYonu => (tur === 'alim' ? 'gelis' : 'gidis');
export function kalemsizIsDurumu(durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi'): HaftaDurumu {
  return durum === 'havuzda' ? 'planda' : durum === 'planlandi' ? 'aracta' : durum;
}
// Gün, işi olan seferlerin hepsi onaylıysa onaylıdır; biri taslaksa güne hâlâ iş eklenir.
export const gunPlaniDurumu = (p: { eskiOnayli: boolean; seferSayisi: number; onayliSefer: number } | undefined): HaftaPlani =>
  (p === undefined ? 'yok' : p.eskiOnayli || (p.seferSayisi > 0 && p.onayliSefer === p.seferSayisi) ? 'onayli' : 'taslak');

// 4819: sevk kalemi takvim satırının (takvimsizde kalemin) kalanını aşarsa yazılmadan önce sorulur (fazla-sevk.ts).
// isteki: kaleme bağlı sayılan sevk kalemleri (yazılan dahil); takvimId sipariş kaleminin satırı ya da ürün kaleminde emrin
// satırı. Satıra bağlı kalemler satırın adedini, bütün kalemler kalemin miktarını aşamaz; satır fazlası kalem fazlasından düşülür (iki kez
// sayılmaz). Silinmiş satıra bağlı kalem bağsız sayılır.
export interface SevkFazlasi { takvimId: number | null; sira: number | null; fazla: number }
export function sevkFazlalari(
  kalem: { miktar: string; takvim: readonly { id: number; sira: number; adet: string }[] }, isteki: readonly { takvimId: number | null; adet: number }[],
): SevkFazlasi[] {
  const yuvarla = (x: number): number => Math.round(x * 10_000) / 10_000;
  const sonuc: SevkFazlasi[] = [];
  let satirFazlasi = 0;
  for (const t of kalem.takvim) {
    const fazla = yuvarla(isteki.filter((k) => k.takvimId === t.id).reduce((x, k) => x + k.adet, 0) - Number(t.adet));
    if (fazla > 0) { sonuc.push({ takvimId: t.id, sira: t.sira, fazla }); satirFazlasi += fazla; }
  }
  const kalemFazlasi = yuvarla(isteki.reduce((x, k) => x + k.adet, 0) - Number(kalem.miktar) - satirFazlasi);
  if (kalemFazlasi > 0) sonuc.push({ takvimId: null, sira: null, fazla: kalemFazlasi });
  return sonuc;
}

// 4819: komutun kalemleri (simdiki) yüzünden artan fazlalar. Komuttan önce de var olan fazla (eski ya da onaylı) ilgisiz sevkte sorulmaz.
export interface SayilanSevk { id: number; takvimId: number | null; adet: number }
// siparis: siparişin kendi adedi; hedef: iadenin yerine gidecekle birlikte gönderilecek adet (5818), iadesizde aynıdır.
export interface ArtanFazla extends SevkFazlasi { siparis: number; hedef: number; onceki: number; simdiki: number; satirdaSayilan: number; sayilanlar: number[]; simdikiler: number[] }
export function artanFazlalar(
  kalem: { miktar: string; takvim: readonly { id: number; sira: number; adet: string }[] }, isteki: readonly SayilanSevk[], simdiki: ReadonlySet<number>,
  siparisin: { miktar: string; takvim: readonly { id: number; adet: string }[] } = kalem,
): ArtanFazla[] {
  const adedi = (k: typeof siparisin, takvimId: number | null): number => Number(takvimId === null ? k.miktar : k.takvim.find((t) => t.id === takvimId)!.adet);
  const yuvarla = (x: number): number => Math.round(x * 10_000) / 10_000;
  const toplam = (l: readonly SayilanSevk[]): number => yuvarla(l.reduce((t, k) => t + k.adet, 0));
  const once = sevkFazlalari(kalem, isteki.filter((k) => !simdiki.has(k.id)));
  const sonra = sevkFazlalari(kalem, isteki);
  const satirFazlasi = yuvarla(sonra.reduce((t, f) => t + (f.takvimId === null ? 0 : f.fazla), 0));
  return sonra.filter((f) => f.fazla > (once.find((o) => o.takvimId === f.takvimId)?.fazla ?? 0)).map((f) => {
    const ilgili = f.takvimId === null ? isteki : isteki.filter((k) => k.takvimId === f.takvimId);
    const yeni = ilgili.filter((k) => simdiki.has(k.id));
    return {
      ...f, siparis: adedi(siparisin, f.takvimId), hedef: adedi(kalem, f.takvimId),
      onceki: toplam(ilgili.filter((k) => !simdiki.has(k.id))), simdiki: toplam(yeni), satirdaSayilan: f.takvimId === null ? satirFazlasi : 0,
      sayilanlar: ilgili.map((k) => k.id), simdikiler: yeni.map((k) => k.id),
    };
  });
}
// Fazla, görüldüğü anda sayılan kalemler için onaylıdır: aynı kalemlerin sonraki adımı (depo çıkışı) yeniden sorulmaz. Kapsamda olmayan
// kalem, büyüyen fazla ya da değişen sipariş adedi yeniden sorulur.
export interface FazlaOnayi { takvimId: number | null; siparisAdedi: string; fazla: string; kapsanan: readonly number[] }
export const fazlaOnayliMi = (f: Pick<ArtanFazla, 'takvimId' | 'siparis' | 'fazla' | 'simdikiler'>, onaylar: readonly FazlaOnayi[]): boolean =>
  onaylar.some((o) => o.takvimId === f.takvimId && Number(o.siparisAdedi) === f.siparis && Number(o.fazla) >= f.fazla && f.simdikiler.every((id) => o.kapsanan.includes(id)));

// 4827: fazlayı yazan sevk kaleminin neden doğrudan düzeltilemediği; işi iptal edilebiliyorsa null.
export function sevkDuzeltmeEngeli(k: { kaynak: string; depoZamani: string | null; isDurumu: IsDurumu | null }, faturaNolari: readonly string[]): string | null {
  return isIptalIhlali([k], faturaNolari) ?? (k.isDurumu === null || isDuzenlenebilir(k.isDurumu) ? null : DUZENLENEMEZ_IS);
}

const fazlaMetni = (x: number): string => x.toLocaleString('tr-TR', { maximumFractionDigits: 4 });
// Onay penceresini bilmeyen istemci de nedeni okur.
// SIP-78 (4929): iptal edilmiş siparişin ürünü sevk işine girmez, depodan çıkmaz; bitmiş ürün depoda kalır.
export function iptalSiparisReddi(satirlar: Iterable<{ siparisNo: string; siparisDurumu: string }>): string | null {
  const nolar = [...new Set([...satirlar].flatMap((s) => (s.siparisDurumu === 'iptal' ? [s.siparisNo] : [])))];
  return nolar.length === 0 ? null : `${nolar.join(', ')}: sipariş iptal edildi; ürünü sevk edilemez, depoda kalır.`;
}

export const fazlaSevkIletisi = (l: readonly { siparisNo: string; kalemSira: number; teslimSira: number | null; teslimSayisi: number; birim: string | null; siparis: number; iadeYerine?: number | undefined; bekleyenIade?: number | undefined; fazla: number }[]): string =>
  `Siparişten fazla sevk onay ister. ${l.map((f) => `${f.siparisNo} kalem ${String(f.kalemSira)}${f.teslimSira === null ? '' : ` teslim ${String(f.teslimSira)}/${String(f.teslimSayisi)}`}: `
    + `sipariş ${fazlaMetni(f.siparis)}${f.iadeYerine === undefined ? '' : `, iade yerine ${fazlaMetni(f.iadeYerine)}`}, fazla ${fazlaMetni(f.fazla)} ${f.birim ?? 'adet'}`).join('; ')}.`
  + l.flatMap((f) => (f.bekleyenIade === undefined ? [] : [` Kalem ${String(f.kalemSira)}: ${fazlaMetni(f.bekleyenIade)} ${f.birim ?? 'adet'} iade var; yenisi gönderiliyorsa önce siparişte karar verin.`])).join('');

// 4323 D4a: emirsiz satış kaleminin sevke kalanı. Takvimsiz kalemde tek aday (kalem miktarı - açık sevk kalemleri). Takvimli kalemde aday
// satır başınadır: satıra bağlı açık kalemler o satırdan, satırsız (göç öncesi ya da satırı silinmiş) kalemler en erken satırlardan düşülür.
// Satır kalanı eksiye inmez (Risk n2: satır adedi bağlı kalemlerin altına inmiş olabilir) ve adaylar toplamı kalemin kalanını geçmez.
export interface SevkKalani { takvimId: number | null; sira: number | null; termin: string | null; kalan: number }
export function sevkKalanlari(
  kalem: { miktar: string; termin: string | null; takvim: readonly { id: number; adet: string; termin: string }[] },
  acilan: readonly { takvimId: number | null; adet: number }[],
): SevkKalani[] {
  const yuvarla = (x: number): number => Math.round(x * 10_000) / 10_000;
  const toplam = (l: readonly { adet: number }[]): number => l.reduce((t, a) => t + a.adet, 0);
  let butce = Number(kalem.miktar) - toplam(acilan);
  if (kalem.takvim.length === 0) return butce > 1e-9 ? [{ takvimId: null, sira: null, termin: kalem.termin, kalan: yuvarla(butce) }] : [];
  const kimlikler = new Set(kalem.takvim.map((t) => t.id));
  let satirsiz = toplam(acilan.filter((a) => a.takvimId === null || !kimlikler.has(a.takvimId)));
  const sirali = kalem.takvim.map((t, i) => ({ ...t, sira: i + 1 })).sort((a, b) => a.termin.localeCompare(b.termin) || a.sira - b.sira);
  const sonuc: SevkKalani[] = [];
  for (const t of sirali) {
    let kalan = Math.max(Number(t.adet) - toplam(acilan.filter((a) => a.takvimId === t.id)), 0);
    const dus = Math.min(kalan, satirsiz);
    kalan -= dus;
    satirsiz -= dus;
    kalan = Math.min(kalan, Math.max(butce, 0));
    butce -= kalan;
    if (kalan > 1e-9) sonuc.push({ takvimId: t.id, sira: t.sira, termin: t.termin, kalan: yuvarla(kalan) });
  }
  return sonuc;
}

// ---------- sevk formu (5681) ----------
export const SEVK_FORMU_GELEN = 'Sevk formu yalnız giden işte basılır.';
export const SEVK_FORMU_MALSIZ = 'Malzeme alma, evrak ve araç işinin sevk formu olmaz.';
export const SEVK_FORMU_ADETSIZ = 'Gidecek adet daha belli değil; emir bitince ya da adet yazılınca sevk formu basılır.';
export function sevkFormuEngeli(r: { yon: KalemYonu; elleTuru: ElleTuru | null }, adet: string | null): string | null {
  if (r.yon !== 'gidis') return SEVK_FORMU_GELEN;
  if (deposuzMu(r)) return SEVK_FORMU_MALSIZ;
  return adet === null || Number(adet) <= 0 ? SEVK_FORMU_ADETSIZ : null;
}
export interface SevkFormuKalemi { r: SevkiyatIsi; adet: string }
export interface SevkFormuGrubu { fason: boolean; cikti: boolean; tarih: string | null; kalemler: SevkFormuKalemi[] }
// Bir form bir teslimdir: aynı firma, tür, gün, yer, araç ve irsaliye no. Çıkmış kalem taslakla, bir müşterinin malı başkasınınkiyle aynı
// kâğıda girmez; firması bilinmeyen iki kalem başka müşterilerin olabilir, her biri kendi kâğıdındadır.
export function sevkFormuGruplari(kalemler: readonly SevkFormuKalemi[]): SevkFormuGrubu[] {
  const gruplar = new Map<string, SevkFormuGrubu>();
  for (const x of kalemler) {
    const { r } = x;
    const fason = r.kaynak === 'fason' || emirsizFasonMu(r);
    const cikis = r.depo?.zaman ?? null;
    const tarih = cikis?.slice(0, 10) ?? r.is?.tarih ?? null;
    const anahtar = JSON.stringify([fason, cikis !== null, tarih, r.firmaId ?? r.firmaAd ?? r.anahtar, r.yer?.noktaId ?? null, r.tasima, r.belgeNo,
      r.arac === null ? [r.depo?.arac ?? null, r.depo?.sofor ?? null] : [r.arac.id, r.arac.seferNo, r.arac.sofor]]);
    const grup = gruplar.get(anahtar);
    if (grup === undefined) gruplar.set(anahtar, { fason, cikti: cikis !== null, tarih, kalemler: [x] });
    else grup.kalemler.push(x);
  }
  return [...gruplar.values()];
}
export function firmaAdresMetni(f: { adres: string | null; postaKodu: string | null; ilce: string | null; il: string | null }): string | null {
  const dolu = (l: readonly (string | null)[]) => l.filter((x): x is string => x !== null && x.trim() !== '');
  return dolu([f.adres, dolu([f.postaKodu, dolu([f.ilce, f.il]).join(' / ')]).join(' ')]).join('\n') || null;
}
