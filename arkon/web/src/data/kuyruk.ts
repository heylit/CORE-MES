/* Gönderim kuyruğu öğesinin sahibi. Ortak tablette bir kişinin bağlantısızken yaptığı yazma, sonra giren kişinin oturumuyla
   gönderilmemeli: sunucu kişi alanlarını oturumdan yazar, kayıt yanlış kişiye geçer. Öğe yalnız kuyruğa alan kişinin oturumunda
   gönderilir; başkasının oturumunda kuyrukta bekler. Sahipsiz öğe (bu sürümden önce kuyruğa girmiş) eskisi gibi gider. */
export interface SahipliOge { uid?: string }

export function kuyrukGonderilir(oge: SahipliOge, oturumdaki: string | null | undefined): boolean {
  if (oge.uid === undefined) return true;
  return oturumdaki !== null && oturumdaki !== undefined && oge.uid === oturumdaki;
}

/* 4724: bağlantı yokken verilen lot kararı kuyruk öğesinin kendisinde durur (`karar`), sonuç belgesinin aynasında durmaz. Kuyruk öğesi
   belgenin gönderim anındaki halini yollar; terminalin ilerleme yazımı (durdurma, bitirme) aynayı kararsız belgeyle değiştirince karar
   sessizce siliniyordu. Öğede durunca kararı veren kişinin oturumuyla gider ve reddi ilerlemeyi düşürmez. */
export interface KararliOge extends SahipliOge { op?: string; store?: string; id?: string; karar?: unknown }

// Sunucunun henüz kaydetmediği (kayıt numarası basılmamış) lot kararı.
export function kayitsizKarar(belge: unknown): unknown {
  const lk = belge && typeof belge === 'object' ? (belge as { lotKarari?: unknown }).lotKarari : undefined;
  return lk && typeof lk === 'object' && !(lk as { kayit?: unknown }).kayit ? lk : undefined;
}
export function karariAyir<T>(belge: T): T {
  if (kayitsizKarar(belge) === undefined) return belge;
  const { lotKarari: _karar, ...kalan } = belge as T & { lotKarari?: unknown };
  return kalan as T;
}
// Okunan belge bekleyen kararı da taşır; belgeyi okuyup geri yazan (ortak cihazda başka kişi olabilir) aynı kararı ikinci kez göndermez.
export const kararKuyrukta = (kuyruk: readonly KararliOge[], kimlik: string, karar: unknown): boolean =>
  kuyruk.some((x) => x.op === 'put' && x.store === 'results' && x.id === kimlik && x.karar !== undefined && (x.karar as { at?: unknown }).at === (karar as { at?: unknown }).at);
// Kuyrukta bekleyen karar ekranda belgeyle birlikte görünür; kaydı olan karar değişmez.
export function bekleyenKararla<T>(belge: T, kuyruk: readonly KararliOge[], kimlik: string): T {
  const oge = kuyruk.filter((x) => x.op === 'put' && x.store === 'results' && x.id === kimlik && x.karar !== undefined).at(-1);
  const kayit = (belge as { lotKarari?: { kayit?: { no?: unknown } } } | undefined)?.lotKarari?.kayit;
  // Reddedilen lotun yeniden kararı (4816) o ret kaydının numarasını taşır; ret ekranda durursa kişi aynı kararı ikinci kez verir.
  if (oge === undefined || (kayit && (oge.karar as { yeniden?: unknown }).yeniden !== kayit.no)) return belge;
  return { ...(belge ?? { id: kimlik }), lotKarari: oge.karar } as T;
}

/* 4754: kayıtsız (kişisel) cihaz veriyi bellekte tutar (738 a), yalnız gönderilmemiş üretim kaydı cihaza yazılır ki sayfa yenilenince
   sayım kaybolmasın. Kişi çözünce ya da kayıt gidince silinir; kişi adı yazılmaz (sunucu kişiyi oturumdan bilir). Çok bekleyen kayıt
   gönderilmez, "karar bekliyor" olarak kişiye kalır: günler sonra yazılan sayım o günün üretimini bozar. */
interface KayitOgesi extends SahipliOge { op?: string; kind?: string; at?: number; row?: Record<string, unknown>; red?: { cozum?: unknown } }
const DISKE_YAZILAN_TURLER: ReadonlySet<string | undefined> = new Set(['events', 'counts', 'meas']);
export const KISISEL_KUYRUK_SURESI_MS = 24 * 3600e3;
export const SURESI_GECTI_ILETISI = 'Kayıt 24 saatten uzun bekledi; gönderilmedi. Gerekiyorsa yeniden girin.';

export const uretimKaydiMi = (oge: KayitOgesi | null | undefined): boolean => oge?.op === 'log' && DISKE_YAZILAN_TURLER.has(oge.kind);
export const diskteDurur = (oge: KayitOgesi | null | undefined): boolean => uretimKaydiMi(oge) && oge?.red?.cozum === undefined;
export function diskKopyasi<T extends KayitOgesi>(oge: T): T {
  const { userName: _ad, ...row } = oge.row ?? {};
  return { ...oge, row };
}
export const suresiGecti = (oge: KayitOgesi, simdi: number): boolean => uretimKaydiMi(oge) && typeof oge.at === 'number' && simdi - oge.at > KISISEL_KUYRUK_SURESI_MS;

// Sayfa kapanırsa bekleyenlerden ne silinir: hepsi (üretim kaydı da bellekte), yalnız belgeler (ölçüm, not) ya da hiçbiri.
export type Silinme = 'yok' | 'belge' | 'hepsi';
export function silinecekler(bekleyen: readonly { oge: KayitOgesi | null | undefined; diskte: boolean }[]): Silinme {
  const bellekte = bekleyen.filter((b) => !b.diskte);
  return bellekte.length === 0 ? 'yok' : bellekte.some((b) => uretimKaydiMi(b.oge)) ? 'hepsi' : 'belge';
}
