import { createHash } from 'node:crypto';
import { vtBaglantiDoldu, vtDiskDolu, vtGeciciCakisma, vtHataIzi, vtSureDoldu, vtBaglantisindanMi } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { IstekAdimi, TakilmaAni } from '#cekirdek/istek-izleme.ts';
import type { IsHatasi, SayiUyusmazligi, SunucuHatasi } from '#cekirdek/sorun-bildirimi.ts';
import { BILINMEYEN_EKRAN, ekranAdi, ekranKalibi } from '#paylasilan/ekran-yollari.ts';
import { isAdi } from '#paylasilan/is-adlari.ts';
import type { KapanmaNedeni } from '#paylasilan/sozlesme/saglik.ts';
import type { SorunDurumu, SorunEylemi, SorunTuru } from '#paylasilan/sorun-degerleri.ts';

// ---- Görülme: bir hatanın sorun kaydına giden hâli ----
export interface Gorulme {
  parmakIzi: string;
  tur: SorunTuru;
  neden: string;
  baslik: string;
  sayfa: string | null;
  uc: string | null;
  an: Date;
  kisiId: number | null;
  // Hatayı üreten kodun derlemesi. 'calisan': sunucunun kendi hatası. Ekranda, sekmenin açıldığı derlemenin commit'i (bilinmiyorsa null).
  // Kapanmada kapanan süreçtir; hangi sürüm olduğu kapanış anından anlaşılır.
  derleme: 'calisan' | 'kapanan' | { commit: string | null; ad: string | null };
  hataKodu: string | null;
  ileti: string | null;
  yigin: string | null;
  // Kişinin hatadan önceki istekleri; kişiye bağlı değilse verilmez.
  adimlar?: readonly IstekAdimi[];
}

export const ILETI_EN_COK = 300;
export const YIGIN_EN_COK = 2000;
// Sunucu her istekte birkaç yüz milisaniye meşgul olabilir; kişinin fark ettiği duraklama sorun sayılır.
export const TAKILMA_SORUN_ESIGI_MS = 1000;
const IZDEKI_ISLEV_SAYISI = 3;

const parmak = (...parcalar: readonly (string | null)[]): string =>
  createHash('sha256').update(parcalar.map((p) => p ?? '').join('\n')).digest('hex').slice(0, 32);

// "Emir 4123 bulunamadı" ile "Emir 4124 bulunamadı" aynı sorundur: sayı ve tırnak içi atılır. Yalnız özete girer.
const KALIP_EN_COK = 2000;
export const iletiKalibi = (ileti: string): string =>
  ileti.slice(0, KALIP_EN_COK).replace(/(?<![\w-])[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?![\w-])/gi, '#').replace(/"[^"]*"|“[^”]*”|‘[^’]*’|`[^`]*`|(?<![\p{L}\d])'[^']*'/gu, '?').replace(/\d+(?:[.,]\d+)*/g, '#').replace(/\s+/g, ' ').trim();

// Yığındaki uygulama işlevleri. Dosya adı, satır ve sütun her derlemede değişir, işlev adı kalır (vite.config.ts keepNames).
// Chrome "at ad (adres)", Firefox ve Safari "ad@adres" yazar. Adsız işlev, tarayıcının kendi işlevi ve paket kodu sayılmaz.
export function yiginIslevleri(yigin: string | null, enCok = IZDEKI_ISLEV_SAYISI): string[] {
  const adlar: string[] = [];
  for (const satir of (yigin ?? '').split('\n')) {
    const p = /^\s*at (?:async )?(?:new )?(.+?) \((.*)\)$/.exec(satir) ?? /^([^@\s]+)@(.*)$/.exec(satir.trim());
    if (p === null) continue;
    const [, tam = '', adres = ''] = p;
    if (/^(?:<anonymous>|native|node:)|node_modules|-extension:\/\//.test(adres)) continue;
    const ad = tam.replace(/ \[as [^\]]*\]$/, '').split(/[./]/).at(-1) ?? '';
    if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(ad)) continue;
    adlar.push(ad);
    if (adlar.length === enCok) break;
  }
  return adlar;
}

// Sunucu ve cihaz adresi, klasör yolu (içinde kullanıcı adı olur), sorgu dizgesi ve yoldaki kimlik kayda girmez; dosyanın depo içindeki yeri kalır.
const ADRES = '[adres]';
const temizle = (metin: string): string => metin
  .replace(/\b(?:https?|wss?|ftp):\/\/[^/\s)?#'"]+\/?/gi, (adres) => (adres.endsWith('/') ? '/' : ADRES))
  .replace(/(?:file:\/\/\/?)?(?:[A-Za-z]:)?[\\/][^\n():]*?[\\/](?=(?:sunucu|paylasilan|istemci|node_modules)[\\/])/g, '')
  .replace(/(?<![\w.])\/(?=(?:assets|sunucu|paylasilan|istemci|node_modules)\/)/g, '')
  .replace(/(?<![\w])[A-Za-z]:[\\/][^\s"'<>|()]*|\\\\[\w.$-]+\\[^\s"'<>|()]*|(?<![\w.\]])\/(?:home|Users|root|tmp|var)\/[^\s"'():]*/g, '[klasör]')
  .replace(/(?<=[\w/\]])[?#][^\s:)'"]+/g, '')
  .replace(/(?<![\w.])(?:\/[\w.:-]+)+/g, (yol) => yol.replace(/(?<=\/)(?:\d+|[\da-f]{8}-[\da-f-]{27})(?=$|[/.:])/gi, ':id'))
  .replace(/\b(getaddrinfo [A-Z_]+|connect [A-Z_]+|(?:read|write) [A-Z]{4,}) [^\s,;)]+/g, `$1 ${ADRES}`)
  .replace(/(?<=\bconnect to )[\w.-]+(?::\d+)?/gi, ADRES)
  .replace(/(?<![\w./\\-])[A-Za-z][\w-]*(?:\.[\w-]+)*\.(?!(?:[cm]?[jt]sx?|css|json|sql):)[A-Za-z]{2,}:\d{2,5}(?![\w:])/g, ADRES)
  .replace(/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?![\d.])/g, ADRES)
  .replace(/(?<![\w:])(?:[\da-f]{0,4}:){2,7}(?::?[\da-f]{1,4}){1,2}(?![\w:])/gi, (m) => (m.split('::').length === 2 || (!m.includes('::') && m.split(':').length > 4) ? ADRES : m))
  .replace(/[^\s@<>"'(]+@[\w-]+\.[\w.-]+/g, ADRES);
// Çok uzun metnin tamamı temizlenirse sunucu saniyelerce durur: önce kesilir. Kesilen yerdeki yarım adres tanınmaz, son sözcük atılır.
const kesTemizle = (metin: string, enCok: number): string => {
  const pay = enCok * 4;
  return temizle(metin.length > pay ? metin.slice(0, pay).replace(/\S+$/, '') : metin).slice(0, enCok);
};
export const yiginTemizle = (yigin: string): string => kesTemizle(yigin, YIGIN_EN_COK);
export const iletiTemizle = (ileti: string): string => kesTemizle(ileti, ILETI_EN_COK);

const kirp = (metin: string, enCok: number): string => (metin.length > enCok ? `${metin.slice(0, enCok - 1)}…` : metin);

// Tanınan hata kalıpları. Tanınmayan hata "beklenmeyen hata" yazar; neden uydurulmaz.
const TANINAN: readonly { neden: string; ad: string; kalip: RegExp }[] = [
  { neden: 'bos-deger', ad: 'boş değer okundu', kalip: /Cannot (?:read|set) propert|(?:undefined|null) is not an object|can't access property|Cannot destructure/ },
  { neden: 'olmayan-islev', ad: 'olmayan işlev çağrıldı', kalip: /is not a function/ },
  { neden: 'gecersiz-tarih', ad: 'geçersiz tarih', kalip: /Invalid (?:time value|Date)|invalid date/ },
  { neden: 'liste-degil', ad: 'liste beklenirken başka değer geldi', kalip: /is not iterable/ },
  { neden: 'sonsuz-dongu', ad: 'kendini tekrar eden işlem', kalip: /Maximum (?:call stack|update depth)|Too many re-renders|too much recursion/ },
  { neden: 'tanimsiz-ad', ad: 'tanımsız ad kullanıldı', kalip: /is not defined|before initialization/ },
  { neden: 'bozuk-veri', ad: 'okunamayan veri geldi', kalip: /in JSON at|JSON\.parse|not valid JSON|Unexpected end of JSON/ },
];
const BEKLENMEYEN = { neden: 'beklenmeyen', ad: 'beklenmeyen hata' };
export const taninanNedenAdi = (neden: string): string => TANINAN.find((t) => t.neden === neden)?.ad ?? BEKLENMEYEN.ad;
const tani = (ileti: string): { neden: string; ad: string } =>
  TANINAN.find((t) => t.kalip.test(ileti)) ?? BEKLENMEYEN;

// Güncellemeden sonra açık kalmış sekmenin eski dosyayı istemesi (HataSiniri.tsx parcaYuklenemedi ile aynı iletiler).
const ESKI_SEKME = /dynamically imported module|Importing a module script failed|error loading dynamically|Unable to preload CSS/i;

// İstemcinin kendi bildirimleri kişinin adımı değildir.
const BILDIRIM_UCLARI: ReadonlySet<string> = new Set(['/saglik/ekran-hatalari', '/saglik/ekran-acilislari']);
export const adimlarlaGorulme = (g: Gorulme, adimlar: readonly IstekAdimi[]): Gorulme => {
  const asil = adimlar.filter((a) => a.uc === null || !BILDIRIM_UCLARI.has(a.uc));
  return asil.length === 0 ? g : { ...g, adimlar: asil };
};

export interface EkranHatasiGirdisi { sayfa: string; hata: string; yigin: string | null; surum: string | null; commit?: string | null }

export function ekranGorulmesi(g: EkranHatasiGirdisi, kisiId: number, an: Date): Gorulme {
  const sayfa = ekranKalibi(g.sayfa);
  const ortak = {
    tur: 'ekran' as const, uc: null, an, kisiId, hataKodu: null, ileti: iletiTemizle(g.hata), yigin: g.yigin === null ? null : yiginTemizle(g.yigin),
    derleme: { commit: g.commit ?? null, ad: g.surum },
  };
  if (ESKI_SEKME.test(g.hata)) {
    // Hangi ekranda ve hangi kurulumdan sonra olursa olsun aynı durumdur.
    return { ...ortak, parmakIzi: parmak('eski-sekme'), neden: 'eski-sekme', baslik: 'Güncellemeden sonra yenilenmemiş sekme', sayfa: null };
  }
  const { neden, ad } = tani(g.hata);
  const ekran = sayfa === BILINMEYEN_EKRAN ? 'Bilinmeyen ekranda' : `${ekranAdi(sayfa)} ekranında`;
  return { ...ortak, parmakIzi: parmak('ekran', sayfa, iletiKalibi(g.hata), ...yiginIslevleri(g.yigin)), neden, baslik: `${ekran} hata: ${ad}`, sayfa };
}

// Hangi uçta görülürse görülsün tek neden: veritabanı yok, disk dolu, bağlantı kalmadı.
function ortakNeden(hata: unknown): { neden: string; baslik: string } | null {
  const kod = hata instanceof UygulamaHatasi ? hata.kod : null;
  if (kod === 'MESGUL' || vtGeciciCakisma(hata) || vtBaglantiDoldu(hata)) return { neden: 'mesgul', baslik: 'Sunucu meşgul' };
  if (vtDiskDolu(hata)) return { neden: 'disk-dolu', baslik: 'Sunucunun diski dolu' };
  if (kod === 'VERITABANI_YOK' || vtBaglantisindanMi(hata)) return { neden: 'vt-yok', baslik: 'Veritabanına ulaşılamadı' };
  return null;
}

// Veritabanı hatası günlükle aynı süzgeçten geçer (vtHataIzi): satır değeri taşıyan ayrıntı alanları alınmaz.
function hataMetni(hata: unknown): { ad: string; ileti: string; yigin: string | null; kod: string | null } {
  const iz = vtHataIzi(hata);
  if (iz !== null) return { ad: `${iz.code ?? '?'}${iz.constraint === undefined ? '' : ` ${iz.constraint}`}`, ileti: iz.message, yigin: iz.stack ?? null, kod: iz.code ?? null };
  if (hata instanceof Error) return { ad: hata.name, ileti: hata.message, yigin: hata.stack ?? null, kod: null };
  return { ad: 'Hata', ileti: 'Hata nesnesi olmayan bir değer fırlatıldı', yigin: null, kod: null };
}

export function sunucuGorulmesi(g: SunucuHatasi, an: Date): Gorulme {
  const uc = `${g.yontem} ${g.uc ?? 'bilinmeyen uç'}`.slice(0, 200);
  const h = hataMetni(g.hata);
  const ortak = {
    tur: 'sunucu' as const, sayfa: null, an, kisiId: g.kisiId, derleme: 'calisan' as const, hataKodu: g.istekKodu,
    ileti: iletiTemizle(`${h.ad}: ${h.ileti}`), yigin: h.yigin === null ? null : yiginTemizle(h.yigin),
  };
  const tek = ortakNeden(g.hata);
  if (tek !== null) return { ...ortak, ...tek, uc: null, parmakIzi: parmak('sunucu', tek.neden) };
  const { neden, ad } = vtSureDoldu(g.hata) ? { neden: 'sure-doldu', ad: 'sorgu süreyi aştı' } : h.kod?.startsWith('42') === true ? { neden: 'bozuk-sorgu', ad: 'veritabanı sorgusu çalışmadı' } : tani(h.ileti);
  return { ...ortak, uc, neden, baslik: kirp(`${uc} hata döndü: ${ad}`, 300), parmakIzi: parmak('sunucu', uc, h.ad, iletiKalibi(h.ileti), ...yiginIslevleri(h.yigin)) };
}

export function takilmaGorulmesi(t: Pick<TakilmaAni, 'an' | 'takilmaMs' | 'suphe'>): Gorulme | null {
  if (t.takilmaMs < TAKILMA_SORUN_ESIGI_MS) return null;
  const uc = t.suphe === null ? null : `${t.suphe.yontem} ${t.suphe.kalip}`.slice(0, 200);
  return {
    parmakIzi: parmak('takilma', uc), tur: 'takilma', neden: 'takilma', sayfa: null, uc, an: new Date(t.an), kisiId: null, derleme: 'calisan', hataKodu: null, yigin: null,
    baslik: uc === null ? 'Sunucu takıldı' : kirp(`${uc} sürerken sunucu takıldı`, 300),
    ileti: `Sunucu ${(t.takilmaMs / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} saniye hiçbir isteğe cevap veremedi.`,
  };
}

// Kişinin kendi isteğiyle kapanış sorun değildir.
const KAPANMA_BASLIKLARI: Record<KapanmaNedeni, string | null> = {
  'bellek-tasmasi': 'Sunucu kapandı: bellek yetmedi',
  'yakalanmamis-hata': 'Sunucu kapandı: yakalanmamış hata',
  donma: 'Sunucu dondu, yeniden açıldı',
  bilinmiyor: 'Sunucu kapandı: neden bilinmiyor',
  'ekrandan-yeniden-baslatma': null,
  guncelleme: null,
};

export function kapanmaGorulmesi(k: { neden: KapanmaNedeni; an: Date; kapaliSn: number; yigin: string | null }): Gorulme | null {
  const baslik = KAPANMA_BASLIKLARI[k.neden];
  if (baslik === null) return null;
  return {
    // Yakalanmamış hatalar birbirinden yığınlarıyla ayrılır; öteki nedenler tek sorundur.
    parmakIzi: parmak('kapanma', k.neden, ...(k.neden === 'yakalanmamis-hata' ? yiginIslevleri(k.yigin) : [])),
    tur: 'kapanma', neden: k.neden, baslik, sayfa: null, uc: null, an: k.an, kisiId: null, derleme: 'kapanan', hataKodu: null,
    ileti: `${String(k.kapaliSn)} saniye kapalı kaldı.`, yigin: k.yigin === null ? null : yiginTemizle(k.yigin),
  };
}

// Denetim her koştuğunda aynı sorun sayılır: hangi satırların tutmadığı denetimin kendi listesindedir.
export const sayiGorulmesi = (u: SayiUyusmazligi, an: Date): Gorulme => ({
  parmakIzi: parmak('sayi', u.denetim), tur: 'sayi', neden: u.denetim, baslik: 'Stok sayıları hareketlerle uyuşmuyor', sayfa: null, uc: null, an, kisiId: null,
  derleme: 'calisan', hataKodu: null, ileti: `${String(u.farkSayisi)} stok satırı hareketlerin toplamını tutmuyor.`, yigin: null,
});

// Stok farkını yalnız eksi stoğu onaylayan görür; sorun kaydı aynı bilgiyi başka kapıdan göstermez.
export const gizliTurler = (islemler: readonly string[]): readonly SorunTuru[] => (islemler.includes('stok.eksi-onayla') ? [] : ['sayi']);

export const SORUN_ISI = 'saglik-sorun';

export function isGorulmesi(g: IsHatasi, an: Date): Gorulme | null {
  // Sorun yazan işin kendi hatası sorun açmaz: döngü olmaz, günlükte kalır.
  if (g.ad === SORUN_ISI) return null;
  const h = hataMetni(g.hata);
  const ortak = { sayfa: null, an, kisiId: null, derleme: 'calisan' as const, hataKodu: null, ileti: iletiTemizle(`${h.ad}: ${h.ileti}`), yigin: h.yigin === null ? null : yiginTemizle(h.yigin) };
  const tek = ortakNeden(g.hata);
  // Veritabanı yokken bütün işler düşer; istek hatasıyla aynı tek sorundur.
  if (tek !== null) return { ...ortak, ...tek, tur: 'sunucu', uc: null, parmakIzi: parmak('sunucu', tek.neden) };
  return { ...ortak, tur: 'is', neden: 'is-dustu', uc: g.ad, baslik: kirp(`Zamanlanmış iş düştü: ${isAdi(g.ad)}`, 300), parmakIzi: parmak('is', g.ad, h.ad, iletiKalibi(h.ileti)) };
}

// ---- Durum akışı ----
export const COZULDU_GUNU = 7;
export const YOK_EN_AZ = 20;
export const YOK_KATI = 10;
export const YOK_TABAN_GUN = 7;

export interface CalisanSurum {
  commit: string | null;
  // Kurulumun adı (2026.12.25-1); güncelleyiciyle kurulmadıysa null.
  yayin: string | null;
  // Kurulu paketin içerdiği commit'ler; paket yazmadıysa null (bilinmiyor).
  commitler: ReadonlySet<string> | null;
  // Bu sürümün ilk açıldığı an; commit bilinmiyorsa null.
  ilkAcilis: Date | null;
}

export interface SorunDurumBilgisi {
  durum: SorunDurumu;
  surumSorusu: boolean;
  duzeltmeAn: Date | null;
  duzeltmeCommit: string | null;
  izlenenGun: number;
  yokEsik: number | null;
  yokGun: string | null;
  yokTaban: number | null;
}

// Hatayı üreten derleme şu an çalışan sürüm mü? Eski sekmenin hatası ve sürümü bilinmeyen hata durumu değiştirmez, yalnız sayılır.
export function calisanSurumdenMi(g: Pick<Gorulme, 'derleme' | 'an'>, c: CalisanSurum): boolean {
  if (c.commit === null) return false;
  if (g.derleme === 'calisan') return true;
  if (g.derleme === 'kapanan') return c.ilkAcilis !== null && g.an > c.ilkAcilis;
  return g.derleme.commit === c.commit;
}

export type DuzeltmeVarMi = 'var' | 'yok' | 'olabilir' | 'bilinmiyor';

// Düzeltme çalışan sürümde mi? Commit yazıldıysa paketin listesine bakılır. Yazılmadıysa düzeltmeden sonra ilk kez açılan sürümde
// olabilir; düzeltmeden önce de açılmış sürümde (eskiye dönüş) yoktur.
export function duzeltmeVarMi(s: Pick<SorunDurumBilgisi, 'duzeltmeAn' | 'duzeltmeCommit'>, c: CalisanSurum): DuzeltmeVarMi {
  const { duzeltmeCommit: kisa, duzeltmeAn } = s;
  if (c.commit === null || c.ilkAcilis === null || duzeltmeAn === null) return 'bilinmiyor';
  if (kisa !== null) {
    if (c.commit.startsWith(kisa)) return 'var';
    if (c.commitler === null) return 'bilinmiyor';
    for (const commit of c.commitler) if (commit.startsWith(kisa)) return 'var';
    return 'yok';
  }
  return c.ilkAcilis > duzeltmeAn ? 'olabilir' : 'yok';
}

export interface DurumDegisimi {
  durum: SorunDurumu;
  surumSorusu: boolean;
  // İzleme yeniden başlar: gün sayacı sıfırlanır.
  izlemeBaslar?: true;
  // Bugün düzeltildi sayılır (kişi "hayır, düzeltme bu sürümde değil" dedi).
  duzeltmeYenilenir?: true;
}

const degisim = (durum: SorunDurumu, ek: Omit<DurumDegisimi, 'durum' | 'surumSorusu'> = {}): DurumDegisimi => ({ durum, surumSorusu: false, ...ek });

// Sürüm açılınca ve kişi "düzeltildi" deyince: düzeltme bu sürümdeyse kurulum beklemez.
export const kurulumBittiMi = (s: Pick<SorunDurumBilgisi, 'duzeltmeAn' | 'duzeltmeCommit'>, c: CalisanSurum): boolean =>
  ['var', 'olabilir'].includes(duzeltmeVarMi(s, c));

// Sorun yeniden görülünce durum değişir mi? `calisanMi`: hatayı üreten derleme şu an çalışan sürüm mü (eski sekme yalnız sayılır).
export function gorulunceDegisim(s: SorunDurumBilgisi, g: { calisanMi: boolean; bugun: string; bugunkuKez: number }, c: CalisanSurum): DurumDegisimi | null {
  if (s.durum === 'yok') {
    const kez = g.bugunkuKez - (s.yokGun === g.bugun ? s.yokTaban ?? 0 : 0);
    return s.yokEsik !== null && kez >= s.yokEsik ? degisim('yeni') : null;
  }
  if (!['kurulum', 'izleniyor', 'cozuldu'].includes(s.durum) || !g.calisanMi) return null;
  const varMi = duzeltmeVarMi(s, c);
  if (varMi === 'var') return degisim('geri');
  if (varMi !== 'olabilir' || s.surumSorusu) return null;
  // Çözülmüş sorunun sorusu görünmez kalmasın: yeniden izlenir.
  return { durum: 'izleniyor', surumSorusu: true, izlemeBaslar: true };
}

// Yok sayılan sorunu yeniden açan günlük sayı: son 7 günün ortalamasının 10 katı, en az 20.
export const yokEsigi = (sonGunlerinToplami: number): number => Math.max(YOK_EN_AZ, Math.ceil((sonGunlerinToplami / YOK_TABAN_GUN) * YOK_KATI));

const ACIK: readonly SorunDurumu[] = ['yeni', 'geri', 'bakiliyor'];
const KAYNAK: Record<SorunEylemi, readonly SorunDurumu[]> = {
  bak: ['yeni', 'geri'],
  duzeltildi: ACIK,
  'yok-say': ACIK,
  'yeniden-ac': ['kurulum', 'izleniyor', 'cozuldu', 'yok'],
  coz: ['izleniyor'],
  'surum-evet': ['kurulum', 'izleniyor'],
  'surum-hayir': ['kurulum', 'izleniyor'],
};

export function eylemGecerliMi(s: Pick<SorunDurumBilgisi, 'durum' | 'surumSorusu' | 'izlenenGun'>, eylem: SorunEylemi): boolean {
  if (!KAYNAK[eylem].includes(s.durum)) return false;
  if (eylem === 'surum-evet' || eylem === 'surum-hayir') return s.surumSorusu;
  if (eylem === 'coz') return !s.surumSorusu && s.izlenenGun >= COZULDU_GUNU;
  return true;
}

export const gecerliEylemler = (s: Pick<SorunDurumBilgisi, 'durum' | 'surumSorusu' | 'izlenenGun'>): SorunEylemi[] =>
  (Object.keys(KAYNAK) as SorunEylemi[]).filter((e) => eylemGecerliMi(s, e));

// Kişinin eyleminin sonucu; `simdi` anında, `yeniCommit` "düzeltildi" ile yazılan commit. İzinsiz geçişte null.
export function eylemSonucu(s: SorunDurumBilgisi, eylem: SorunEylemi, c: CalisanSurum, simdi: Date, yeniCommit: string | null): DurumDegisimi | null {
  if (!eylemGecerliMi(s, eylem)) return null;
  switch (eylem) {
    case 'bak':
    case 'yeniden-ac': return degisim('bakiliyor');
    case 'yok-say': return degisim('yok');
    case 'coz': return degisim('cozuldu');
    case 'surum-evet': return degisim('geri');
    case 'surum-hayir': return degisim('kurulum', { duzeltmeYenilenir: true });
    case 'duzeltildi': return kurulumBittiMi({ duzeltmeAn: simdi, duzeltmeCommit: yeniCommit }, c) ? degisim('izleniyor', { izlemeBaslar: true }) : degisim('kurulum');
  }
}

export const COMMIT_LISTESI_DOSYASI = 'surum-commitleri.txt';

// Kurulu paketin commit listesi: satır başına bir commit, ilki paketin kendisi. Tanınmayan satır listeyi güvenilmez kılar: bilinmiyor sayılır.
export function commitListesiCoz(metin: string): ReadonlySet<string> | null {
  const satirlar = metin.split('\n').map((s) => s.trim()).filter((s) => s !== '');
  return satirlar.length > 0 && satirlar.every((s) => /^[0-9a-f]{40}$/.test(s)) ? new Set(satirlar) : null;
}
