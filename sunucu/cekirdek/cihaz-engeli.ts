import type { FastifyInstance } from 'fastify';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import { HATA_DURUMU } from '#paylasilan/hata.ts';
import { cerezOku } from './cerez.ts';

// Otomatik cihaz engeli (4119 a). Karar Güvenlik Merkezi'nindir (tablo ve tarama orada); çekirdek modül ithal etmez, yalnız
// taramanın verdiği listeyi süreç belleğinde tutar ve isteği kapıda durdurur. Kapı veritabanına gitmez: engellenen cihazın
// her isteği bir sorgu doğursaydı engel saldırıyı ucuzlatırdı. Liste her taramada (dakikada bir) baştan kurulur; süreç yeniden
// başlayınca ilk taramaya kadar engel uygulanmaz.

// tum: bütün istekler; giris: yalnız giriş kapıları (modül giriş ucunda sorar).
export type CihazEngelKapsami = 'tum' | 'giris';

export interface CihazEngeli {
  ip: string;
  kapsam: CihazEngelKapsami;
  bitisMs: number;
  // Başvuru kodu: kullanıcı yöneticiye bunu söyler, yönetici kaydı Güvenlik Merkezi'nde bununla bulur.
  kod: string;
}

// Kayıtlı ortak cihaz (istasyon, atölye tableti) engellenmez: paylaşılan terminal durursa üretim durur. Hangi çerezin kayıtlı
// cihaz olduğunu oturum modülü bilir; çekirdek yalnız isteğin çerez okuyucusunu verir.
export type CerezOkuyucu = (ad: string) => string | null;
export type MuafMi = (cerez: CerezOkuyucu) => boolean;

// Kişi engeli (kural 3, yetki reddi serisi): kişi süre boyunca giremez ve oturumlu ucu kullanamaz. Cihaz muafiyeti kişiye
// uygulanmaz (4119 eki 2); son etkin yönetici muafiyetini tarama verir (o kişiye engel yazılmaz).
export interface KisiEngeli {
  kisiId: number;
  bitisMs: number;
  kod: string;
}

interface Durum {
  engeller: ReadonlyMap<string, readonly CihazEngeli[]>;
  muafMi: MuafMi;
  kisiler: ReadonlyMap<number, KisiEngeli>;
}

const BOS: Durum = { engeller: new Map(), muafMi: () => false, kisiler: new Map() };
let durum: Durum = BOS;

export function cihazEngelleriniKur(engeller: readonly CihazEngeli[], muafMi: MuafMi): void {
  const harita = new Map<string, CihazEngeli[]>();
  for (const e of engeller) harita.set(e.ip, [...(harita.get(e.ip) ?? []), e]);
  durum = { ...durum, engeller: harita, muafMi };
}

export function kisiEngelleriniKur(engeller: readonly KisiEngeli[]): void {
  const harita = new Map<number, KisiEngeli>();
  // Aynı kişiye iki engel varsa geç biten geçerlidir.
  for (const e of engeller) if ((harita.get(e.kisiId)?.bitisMs ?? 0) < e.bitisMs) harita.set(e.kisiId, e);
  durum = { ...durum, kisiler: harita };
}

export function kisiEngeliniKaldir(kisiId: number): void {
  const harita = new Map(durum.kisiler);
  harita.delete(kisiId);
  durum = { ...durum, kisiler: harita };
}

export function kisiEngeliBul(kisiId: number, simdiMs: number = Date.now()): KisiEngeli | null {
  const e = durum.kisiler.get(kisiId);
  return e !== undefined && e.bitisMs > simdiMs ? e : null;
}

// Yöneticinin kaldırdığı engel bir sonraki taramayı beklemeden kalkar.
export function cihazEngeliniKaldir(ip: string, kapsam: CihazEngelKapsami): void {
  const kalan = (durum.engeller.get(ip) ?? []).filter((e) => e.kapsam !== kapsam);
  const harita = new Map(durum.engeller);
  if (kalan.length === 0) harita.delete(ip);
  else harita.set(ip, kalan);
  durum = { ...durum, engeller: harita };
}

export function cihazEngelleriniSifirla(): void {
  durum = BOS;
}

// Giriş sorulduğunda bütün isteklere konmuş engel de sayılır.
export function cihazEngeliBul(ip: string | null, kapsam: CihazEngelKapsami, cerez: CerezOkuyucu, simdiMs: number = Date.now()): CihazEngeli | null {
  if (ip === null || ip === '') return null;
  const etkin = (durum.engeller.get(ip) ?? []).find((e) => e.bitisMs > simdiMs && (e.kapsam === 'tum' || e.kapsam === kapsam));
  if (etkin === undefined) return null;
  return durum.muafMi(cerez) ? null : etkin;
}

// Engellenen tarafa neden, eşik, kalan süre ya da sayaç söylenmez (kullanıcı kararı 01.12, 4119 eki 1): sınırı öğrenen onun
// altında kalır. Bütün engel türleri aynı durum, kod ve iletiyle döner; iletide yalnız başvuru kodu değişir, tür ayırt edilemez.
// 403: 429 istemcide eş zamanlı giriş sayılıp yeniden denenir. Kapı cevabı hata işleyicisine uğramaz; giriş ucundaki ret
// kişisiz olduğundan yetki reddi defterine de düşmez (red-kaydi.ts isleyiciReddiniKaydet).
export const ENGEL_ILETISI = 'Bu cihazdan erişim geçici olarak durduruldu. Yöneticinize başvurun.';
export const ENGEL_DURUMU = HATA_DURUMU.YETKI_YOK;

export const engelIletisi = (kod: string): string => `${ENGEL_ILETISI} Başvuru kodu: ${kod}`;

export function engelGovdesi(engel: Pick<CihazEngeli, 'kod'>): HataGovdesi {
  return { kod: 'YETKI_YOK', mesaj: engelIletisi(engel.kod) };
}

// Kapı ret kaydı yazmaz: engellenen cihazın her isteği deftere düşseydi saldırı defteri şişirirdi; engel kendi tablosundadır.
export function cihazEngeliKapisiniKur(app: FastifyInstance): void {
  app.addHook('onRequest', async (istek, yanit) => {
    const engel = cihazEngeliBul(istek.ip, 'tum', (ad) => cerezOku(istek.headers.cookie, ad));
    if (engel === null) return undefined;
    return yanit.code(ENGEL_DURUMU).send(engelGovdesi(engel));
  });
}
