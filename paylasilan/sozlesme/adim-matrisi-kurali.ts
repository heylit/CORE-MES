// zod taşımaz: istemci değer olarak ithal eder (eslint.config.js ZODSUZ).
// Adım Durumu matrisi (3604): toplu elle statü yazımının kalem kararı. Sunucu bu karara göre yazar, ekran aynı karardan "yazılır / atlanır"
// sayımını önceden gösterir; ikisi tek dosyadan okur ki sayım ile sonuç ayrışmasın.
import { tesisGunu } from '../tesis-zamani.ts';
import type { AdimMatrisiCevabi, AdimStatusu, ElleYazilanStatu, EmirDurumu, HazirlikMaddesi } from './uretim-emirleri.ts';

// Tek istekte en çok kalem ve ekranın ek onay istediği eşik (Kurgu 3604).
export const TOPLU_EN_COK_KALEM = 100;
export const TOPLU_EK_ONAY_ESIGI = 50;
export const ADIM_NOTU_EN_COK = 500;
// 4293: emir başına son durum notunun en çok uzunluğu.
export const SON_DURUM_EN_COK = 300;

// Sistem statüsü terminalde canlı çalışmayı söyleyen adımlar: elle statü operatörün ekranında canlı durumu örter (Arayüz Y4).
export const CALISAN_STATULER = ['uretimde', 'duraklatildi', 'durdu'] as const satisfies readonly AdimStatusu[];
export const calisanMi = (statu: AdimStatusu): boolean => (CALISAN_STATULER as readonly string[]).includes(statu);

export type AtlamaNedeni = 'emir-kapali' | 'beklemede' | 'adim-bitti' | 'calisiyor' | 'elle-yok';
export const ATLAMA_METNI: Readonly<Record<AtlamaNedeni, string>> = {
  'emir-kapali': 'emir bitti ya da iptal',
  beklemede: 'emir beklemede',
  'adim-bitti': 'adım bitti',
  calisiyor: 'adım şu an çalışıyor',
  'elle-yok': 'elle statü yok',
};
export const ATLAMA_SIRASI: readonly AtlamaNedeni[] = ['emir-kapali', 'beklemede', 'adim-bitti', 'calisiyor', 'elle-yok'];

export interface KalemGirdisi {
  emirDurumu: EmirDurumu;
  // Adımın şu anki sistem statüsü (sunucuda hesaplanan; ekranda matrisin gösterdiği).
  sistemStatusu: AdimStatusu;
  elleVar: boolean;
  // statu: yazılacak statü; null: otomatiğe dön.
  statu: ElleYazilanStatu | null;
  // Tek hücreden uyarıyla yazım: çalışan adım yalnız bu açıkken yazılır (toplu yazımda kapalı, Risk kararı 3604).
  calisanOnay: boolean;
}
export type KalemKarari = { yazilir: true } | { yazilir: false; neden: AtlamaNedeni };

export function kalemKarari(g: KalemGirdisi): KalemKarari {
  if (g.emirDurumu === 'bitti' || g.emirDurumu === 'iptal') return { yazilir: false, neden: 'emir-kapali' };
  if (g.statu === null) return g.elleVar ? { yazilir: true } : { yazilir: false, neden: 'elle-yok' };
  // 3050 a: emir beklemedeyse statü bekletmeden gelir, elle statü onu örtmez.
  if (g.sistemStatusu === 'beklemede') return { yazilir: false, neden: 'beklemede' };
  // Biten adımın sistem statüsü bir daha değişmez; elle statü "sistem statüsü değişince düşer" güvencesini yitirir (3604, tek ve toplu yol).
  if (g.sistemStatusu === 'bitti') return { yazilir: false, neden: 'adim-bitti' };
  if (calisanMi(g.sistemStatusu) && !g.calisanOnay) return { yazilir: false, neden: 'calisiyor' };
  return { yazilir: true };
}

export interface YazimSayimi {
  yazilir: number;
  atlanir: number;
  // Atlanan kalemin nedeni başına sayı, ATLAMA_SIRASI sırasıyla; yalnız sayısı olanlar.
  nedenler: { neden: AtlamaNedeni; sayi: number }[];
  // Yazılacak kalemlerden sistem statüsü çalışan olanların sayısı (tek hücre uyarısı için).
  calisanUyarisi: number;
}
export function yazimSayimi(kalemler: readonly KalemGirdisi[]): YazimSayimi {
  const sayi = new Map<AtlamaNedeni, number>();
  let yazilir = 0;
  let calisanUyarisi = 0;
  for (const k of kalemler) {
    const karar = kalemKarari(k);
    if (karar.yazilir) {
      yazilir += 1;
      if (k.statu !== null && calisanMi(k.sistemStatusu)) calisanUyarisi += 1;
    } else sayi.set(karar.neden, (sayi.get(karar.neden) ?? 0) + 1);
  }
  const nedenler = ATLAMA_SIRASI.flatMap((neden) => (sayi.has(neden) ? [{ neden, sayi: sayi.get(neden) ?? 0 }] : []));
  return { yazilir, atlanir: kalemler.length - yazilir, nedenler, calisanUyarisi };
}

// 4711: Hazırlık listesinin tek kuralı. Emrin sıradaki işi, hazırlık maddelerinin beş konuda toplanmış hâli ve planlanan başlangıcın günü
// burada bulunur; liste ve hazırlık sayısı gösteren öteki sayfalar aynı işlevi çağırır ki iki ekranda farklı sayı çıkmasın.
// Maddenin hâlini sahibi modül verir; burası yalnız toplar.

// Sıra, işin hazırlanma sırasıdır: satırın yapılacağı ilk açık konudur. Terminal sondadır, öteki konular bitince gönderilir.
export const KONULAR = ['malzeme', 'program', 'baglama', 'kalite', 'terminal'] as const;
export type Konu = (typeof KONULAR)[number];

// 'operator': maddeyi operatör, iş terminale gittikten sonra işaretler. Hazırlığa sayılsaydı terminale gönderme hep "önce onu bitir" derdi.
// Tip bütün maddeleri ister: sözleşmeye eklenen yeni madde konusu yazılmadan derlenmez.
export const MADDE_KONUSU: Readonly<Record<HazirlikMaddesi, Konu | 'operator'>> = {
  malzeme: 'malzeme', sertifika: 'malzeme', 'depo-yeri': 'malzeme', 'kaynak-sarf': 'malzeme', ambalaj: 'malzeme',
  cnc: 'program', cizim: 'program', rota: 'program', wps: 'program', 'markalama-icerik': 'program', 'markalama-program': 'program',
  'kenar-sarti': 'program',
  'takim-omru': 'baglama', 'takim-hazirla': 'baglama', makine: 'baglama', aparat: 'baglama', ayna: 'baglama', 'sifir-noktasi': 'baglama',
  banyo: 'baglama', 'el-aleti': 'baglama', 'ek-madde': 'baglama',
  'olcu-aleti': 'kalite', 'kontrol-plani': 'kalite', irsaliye: 'kalite', 'paket-etiketi': 'kalite',
  yayin: 'terminal',
  talimat: 'operator', 'talimat-okundu': 'operator',
};

type MatrisAdimi = AdimMatrisiCevabi['emirler'][number]['adimlar'][number];
type MaddeHali = MatrisAdimi['maddeler'][number]['hal'];

// bekliyor: eksik ama kapatacak iş başkasında sürüyor (hammadde talebi ya da siparişi açık). sirada: terminale gönderme sırası gelmedi.
export type KonuHali = 'hazir' | 'eksik' | 'bekliyor' | 'sirada' | 'bilinmiyor' | 'gerekmez';
// denetimsiz: konunun maddesi şablonda kapalıdır; hâli yazılır ve yapılacak işi çıkar ama hazırlık sayısına girmez.
export interface KonuDurumu { hal: KonuHali; eksikler: HazirlikMaddesi[]; denetimsiz?: true }
export type KonuDurumlari = Readonly<Record<Konu, KonuDurumu>>;
export interface HazirlanacakAdim {
  maddeler: readonly { madde: HazirlikMaddesi; hal: MaddeHali }[];
  tedarik?: readonly { fason: boolean }[] | undefined;
  terminal?: 'gonderildi' | 'gonderilmedi' | null | undefined;
}

export const acikKonuMu = (hal: KonuHali): boolean => hal === 'eksik' || hal === 'bekliyor';

// 5363: terminale gitmeyen adımda gönderme sorulmaz (madde açık olsa da); madde kapalıyken işin gönderilip gönderilmediği yine söylenir.
function terminalKonusu(d: KonuDurumu, terminal: HazirlanacakAdim['terminal']): KonuDurumu {
  if (terminal === null) return { hal: 'gerekmez', eksikler: [] };
  if (d.hal !== 'gerekmez' || terminal === undefined) return d;
  return terminal === 'gonderildi' ? { hal: 'hazir', eksikler: [], denetimsiz: true } : { hal: 'eksik', eksikler: ['yayin'], denetimsiz: true };
}

function konuHali(haller: readonly MaddeHali[]): KonuHali {
  if (haller.includes('eksik')) return 'eksik';
  if (haller.some((h) => h === 'tamam' || h === 'muaf')) return 'hazir';
  return haller.includes('bilinmiyor') ? 'bilinmiyor' : 'gerekmez';
}

export function konuDurumlari(adim: HazirlanacakAdim): KonuDurumlari {
  const bul = (konu: Konu): KonuDurumu => {
    const l = adim.maddeler.filter((m) => MADDE_KONUSU[m.madde] === konu);
    return { hal: konuHali(l.map((m) => m.hal)), eksikler: l.filter((m) => m.hal === 'eksik').map((m) => m.madde) };
  };
  const malzeme = bul('malzeme');
  // Yalnız hammaddenin kendisi eksikse beklenir; sertifika ya da depo yeri de eksikse yapılacak iş vardır.
  if (malzeme.eksikler.length === 1 && malzeme.eksikler[0] === 'malzeme' && (adim.tedarik ?? []).some((t) => !t.fason)) malzeme.hal = 'bekliyor';
  const d = { malzeme, program: bul('program'), baglama: bul('baglama'), kalite: bul('kalite'), terminal: terminalKonusu(bul('terminal'), adim.terminal) };
  if (d.terminal.hal === 'eksik' && KONULAR.some((k) => k !== 'terminal' && acikKonuMu(d[k].hal))) d.terminal.hal = 'sirada';
  return d;
}

export const ilkAcikKonu = (d: KonuDurumlari): Konu | null => KONULAR.find((k) => acikKonuMu(d[k].hal)) ?? null;
// Bilinmeyen konu sayıya girmez: ne hazır ne eksik denir.
export function hazirlikSayisi(d: KonuDurumlari): { hazir: number; toplam: number; eksik: number } {
  const haller = KONULAR.filter((k) => d[k].denetimsiz !== true).map((k) => d[k].hal).filter((h) => h !== 'gerekmez' && h !== 'bilinmiyor');
  return { hazir: haller.filter((h) => h === 'hazir').length, toplam: haller.length, eksik: haller.filter(acikKonuMu).length };
}
// Terminalden önceki her konusu kapalı, yalnız gönderilmesi kalan iş. Eksikle gönderilmiş işin terminali hazırdır, burada sayılmaz.
export const gonderilmeyeHazirMi = (d: KonuDurumlari): boolean => ilkAcikKonu(d) === 'terminal';

export interface SiradakiAdimGirdisi {
  opNo: number; durum: MatrisAdimi['durum']; sistemStatusu: MatrisAdimi['sistemStatusu'];
  planBaslangic?: string | null | undefined;
  // Bitmesi ya da başlaması beklenen önceki adımların iş emirleri; boşsa adım başlatılabilir.
  beklenen?: readonly number[] | undefined;
}
export interface SiradakiEmirGirdisi<A extends SiradakiAdimGirdisi> { durum: AdimMatrisiCevabi['emirler'][number]['durum']; beklemede?: boolean | undefined; adimlar: readonly A[] }

const baslamadi = (a: SiradakiAdimGirdisi): boolean => a.durum === 'bekliyor' && a.sistemStatusu !== 'fasonda';
const planAni = (a: SiradakiAdimGirdisi): number => (a.planBaslangic == null ? Number.POSITIVE_INFINITY : Date.parse(a.planBaslangic));

// Emrin hazırlanacak işi tektir: başlamamış adımlardan önce başlatılabilir olan, eşitlikte planda önce başlayan, sonra küçük OP.
// Süren, biten, iptal edilen ve fasondaki adım hazırlanmaz. Kapalı ve beklemedeki emrin hazırlanacak işi yoktur (null).
export function siradakiAdim<A extends SiradakiAdimGirdisi>(emir: SiradakiEmirGirdisi<A>): A | null {
  if (emir.durum === 'bitti' || emir.durum === 'iptal' || emir.beklemede === true) return null;
  const bekliyor = (a: A): number => ((a.beklenen ?? []).length > 0 ? 1 : 0);
  const plan = (a: A, b: A): number => (planAni(a) === planAni(b) ? 0 : planAni(a) - planAni(b));
  return emir.adimlar.filter(baslamadi).sort((a, b) => bekliyor(a) - bekliyor(b) || plan(a, b) || a.opNo - b.opNo)[0] ?? null;
}

export const GUN_GRUPLARI = ['bugun', 'yarin', 'bu-hafta', 'sonra', 'planlanmamis'] as const;
export type GunGrubu = (typeof GUN_GRUPLARI)[number];

const GUN_MS = 86_400_000;
const gunSirasi = (gun: string): number => Date.parse(`${gun}T00:00:00Z`) / GUN_MS;

// Gün atölyenin günüdür (tesis-zamani.ts), hafta pazar günü biter. Başlangıcı geçmiş iş bugünün işidir ve gecikmiştir.
export function gunGrubu(planBaslangic: string | null | undefined, simdi: number): { grup: GunGrubu; gecikti: boolean } {
  if (planBaslangic == null) return { grup: 'planlanmamis', gecikti: false };
  const an = Date.parse(planBaslangic);
  const bugun = gunSirasi(tesisGunu(simdi));
  const fark = gunSirasi(tesisGunu(an)) - bugun;
  if (fark <= 0) return { grup: 'bugun', gecikti: an < simdi };
  if (fark === 1) return { grup: 'yarin', gecikti: false };
  const haftaninGunu = (new Date(bugun * GUN_MS).getUTCDay() + 6) % 7;
  return { grup: fark <= 6 - haftaninGunu ? 'bu-hafta' : 'sonra', gecikti: false };
}
