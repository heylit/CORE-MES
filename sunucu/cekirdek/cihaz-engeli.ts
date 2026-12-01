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
}

// Kayıtlı ortak cihaz (istasyon, atölye tableti) engellenmez: paylaşılan terminal durursa üretim durur. Hangi çerezin kayıtlı
// cihaz olduğunu oturum modülü bilir; çekirdek yalnız isteğin çerez okuyucusunu verir.
export type CerezOkuyucu = (ad: string) => string | null;
export type MuafMi = (cerez: CerezOkuyucu) => boolean;

interface Durum {
  engeller: ReadonlyMap<string, readonly CihazEngeli[]>;
  muafMi: MuafMi;
}

const BOS: Durum = { engeller: new Map(), muafMi: () => false };
let durum: Durum = BOS;

export function cihazEngelleriniKur(engeller: readonly CihazEngeli[], muafMi: MuafMi): void {
  const harita = new Map<string, CihazEngeli[]>();
  for (const e of engeller) harita.set(e.ip, [...(harita.get(e.ip) ?? []), e]);
  durum = { engeller: harita, muafMi };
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

// Engellenen tarafa neden, eşik, kalan süre ya da sayaç söylenmez (kullanıcı kararı 01.12): sınırı öğrenen onun altında kalır.
// Bütün engel türleri aynı durum, kod ve iletiyle döner; tür cevaptan ayırt edilemez. Ayrıntı yalnız Güvenlik Merkezi kaydındadır.
// 429 seçildi: 403 hata işleyicisinde yetki reddi olarak deftere düşer, kişisiz giriş reddi oraya yazılamaz.
export const ENGEL_ILETISI = 'Erişim geçici olarak kısıtlandı. Yöneticinize başvurun.';
export const ENGEL_DURUMU = HATA_DURUMU.COK_ISTEK;

export function engelGovdesi(): HataGovdesi {
  return { kod: 'COK_ISTEK', mesaj: ENGEL_ILETISI };
}

// Kapı ret kaydı yazmaz: engellenen cihazın her isteği deftere düşseydi saldırı defteri şişirirdi; engel kendi tablosundadır.
export function cihazEngeliKapisiniKur(app: FastifyInstance): void {
  app.addHook('onRequest', async (istek, yanit) => {
    const engel = cihazEngeliBul(istek.ip, 'tum', (ad) => cerezOku(istek.headers.cookie, ad));
    if (engel === null) return undefined;
    return yanit.code(ENGEL_DURUMU).send(engelGovdesi());
  });
}
