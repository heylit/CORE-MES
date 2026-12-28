/* Kart #1194 (AR-BI-1): biten işte sayaç kapalıdır. Sunucu da biten işin sonucunda sayı ve durum değişikliğini reddeder
   (sunucu/moduller/arkon/kurallar.ts bitmisIsReddi); ekran düğmeleri kapalı göstererek ret almadan önce durdurur. */
export interface SayimIsi { state?: string; empty?: boolean; hazirlikDurdu?: boolean | undefined; pkg?: { tmi?: object | null } | null }

// 3173: sayımı SmartES'ten gelen istasyonda iyi parçayı terminal saymaz; aynı üretim iki kez stoğa girmez. Sunucu da bu sayımı reddeder.
// Hurda ve hatalı terminalde kalır (SmartES red adedi CORE'a işlenmiyor).
export const SMARTES_SAYIM_ILETISI = 'Bu istasyonda sayım SmartES’ten gelir';
export const smartesSayimi = (is: SayimIsi | null | undefined): boolean => (is?.pkg?.tmi as { sayimKaynagi?: unknown } | null | undefined)?.sayimKaynagi === 'smartes';

// 3760: iş SmartES'ten üretiliyorsa (işin makinesi ya da istasyonun bütün makineleri SmartES'te) terminalde başlat, bitir, sayım, hurda
// ve duruş kapalıdır; sunucu da reddeder (uretim-emirleri SMARTES_URETIMI). Seçili makinelerden biri SmartES'teyse de öyledir.
export const SMARTES_URETIM_ILETISI = 'Bu makinede üretim SmartES’ten gelir · başlat, bitir, sayım, hurda ve duruş SmartES’ten girilir';
type SmartesTmi = { uretimKaynagi?: unknown; smartesMakineleri?: unknown } | null | undefined;
export const smartesMakineleri = (is: SayimIsi | null | undefined): string[] => {
  const m = (is?.pkg?.tmi as SmartesTmi)?.smartesMakineleri;
  return Array.isArray(m) ? m.filter((x): x is string => typeof x === 'string') : [];
};
export const smartesUretimi = (is: SayimIsi | null | undefined, seciliMakineler: readonly string[] = []): boolean =>
  (is?.pkg?.tmi as SmartesTmi)?.uretimKaynagi === 'smartes' || seciliMakineler.some((m) => smartesMakineleri(is).includes(m));

// 4623 B3: Terminal + SmartES istasyonunda adımın SmartES'teki çalışması (sunucu/moduller/arkon/kurallar.ts smartesCalismaAlaniniEkle).
// basladi: CORE'daki çalışmayı SmartES başlattı (düğmeler kapalı, uretimKaynagi 'smartes'). Kişi eşlemesi bekleyen işte düğmeler açıktır.
export interface SmartesCalismasi { an: string | null; makineKodu: string | null; kullanici: string | null; kisiBekliyor: boolean; eski: boolean; basladi: boolean }
export const SMARTES_BASLATTI_ILETISI = 'Bu işi SmartES başlattı · adet ve duruş SmartES’ten gelir';
const metinMi = (x: unknown): x is string | null => x === null || typeof x === 'string';
export function smartesCalismasi(is: SayimIsi | null | undefined): SmartesCalismasi | null {
  const c = (is?.pkg?.tmi as { smartesCalisma?: unknown } | null | undefined)?.smartesCalisma;
  if (typeof c !== 'object' || c === null) return null;
  const x = c as Record<string, unknown>;
  if (!metinMi(x['an']) || !metinMi(x['makineKodu']) || !metinMi(x['kullanici'])) return null;
  return { an: x['an'], makineKodu: x['makineKodu'], kullanici: x['kullanici'], kisiBekliyor: x['kisiBekliyor'] === true, eski: x['eski'] === true, basladi: x['basladi'] === true };
}
// "SmartES’te başladı · 10:42 · ORN-OP1"; kişi eşlemesi ve eski bilgi önce yazılır (dar şeritte kesilen kuyruk olmasın).
// Makine kodu yazılmaz: terminal başlığında makine zaten görünür.
export function smartesCalismaMetni(c: SmartesCalismasi, saat: (iso: string) => string): string {
  const parcalar = [c.kisiBekliyor ? 'Kişi eşlemesi bekliyor' : null, c.eski ? 'bilgi eski' : null, c.basladi ? 'SmartES’te başladı' : 'SmartES’te çalışıyor',
    c.an === null ? null : saat(c.an), c.kullanici];
  return parcalar.filter((p): p is string => p !== null && p !== '').join(' · ');
}

// 4623 B4b: makinede SmartES'te çalışan ama CORE'da emri olmayan iş (tezgâh şeridi okumasından).
export function smartesEmirsizMetni(e: { isEmriNo: string; baslangic: string | null }, saat: (iso: string) => string): string {
  return [`SmartES’te ${e.isEmriNo} çalışıyor`, 'CORE’da emri yok', e.baslangic === null ? null : saat(e.baslangic)].filter((p): p is string => p !== null).join(' · ');
}

// 4851: makinede terminal işi çalışırken SmartES'in gösterdiği başka iş; terminal işi durmaz, kişi SmartES'teki seçimi düzeltir.
export const smartesBaskaIsMetni = (e: { isEmriNo: string; emirNo: string | null; opNo: number | null }): string =>
  `SmartES bu tezgâhta başka iş gösteriyor: ${e.emirNo === null ? e.isEmriNo : `${e.emirNo}${e.opNo === null ? '' : ` Op ${e.opNo}`}`}`;

export const BITMIS_IS_ILETISI = 'Bu iş bitti · sayı değişmez';
export const BASLAMAMIS_IS_ILETISI = 'İş başlamadı · önce başlat';
export const DURUSTA_SAYIM_ILETISI = 'Duruşta sayım yapılmaz · önce devam et';
export const HAZIRLIKTA_SAYIM_ILETISI = 'Hazırlıkta sayım yapılmaz · önce ilk parça onayı';

// Hazırlık sürerken açılan duruş: iş `setup` kalır (başlamamıştır), ekran ve kayıt bu hâli ayrı bilir.
export const HAZIRLIK_DURDU = 'hazirlik-durdu';
export const gorunenHal = (is: { state?: string; hazirlikDurdu?: boolean | undefined }): string =>
  (is.state === 'setup' && is.hazirlikDurdu === true ? HAZIRLIK_DURDU : is.state ?? '');
// Durum kaydına yazılan hâl: hazırlık duruşu da `stopped` olarak gider, sunucu işin başlamadığını bilir.
export const kayitHali = (is: { state?: string; hazirlikDurdu?: boolean | undefined }): string => (gorunenHal(is) === HAZIRLIK_DURDU ? 'stopped' : is.state ?? '');

// CORE sayımı yalnız başlamış ve durmamış emirde kabul eder (sunucu/moduller/uretim-emirleri/kurallar.ts sayimIhlali): ekran o durumlarda
// düğmeyi kapatır, sayı önce değişip sonra geri dönmez. Hazırlıkta iyi parça sayılmaz (sunucu da reddeder, arkon/kurallar.ts sayimKomutu):
// onaysız ilk parçalar işin sonunda iyi parçaya katılıyordu. Hazırlık hurdası sayılır.
export function sayimKapaliNedeni(is: SayimIsi | null | undefined, tur: 'good' | 'scrap' = 'scrap', seciliMakineler: readonly string[] = []): string | null {
  if (!is || is.empty || is.state === 'done') return BITMIS_IS_ILETISI;
  if (smartesUretimi(is, seciliMakineler)) return smartesCalismasi(is)?.basladi === true ? SMARTES_BASLATTI_ILETISI : SMARTES_URETIM_ILETISI;
  if (tur === 'good' && smartesSayimi(is)) return SMARTES_SAYIM_ILETISI;
  if (is.state === 'queued') return BASLAMAMIS_IS_ILETISI;
  if (gorunenHal(is) === HAZIRLIK_DURDU) return DURUSTA_SAYIM_ILETISI;
  if (is.state === 'setup' && tur === 'good') return HAZIRLIKTA_SAYIM_ILETISI;
  return is.state === 'stopped' ? DURUSTA_SAYIM_ILETISI : null;
}

export const sayimKapali = (is: SayimIsi | null | undefined, tur: 'good' | 'scrap' = 'scrap'): boolean => sayimKapaliNedeni(is, tur) !== null;

// Sunucu CORE'da biten emrin paketine okumada `tmi.bitti` yazar (sunucu/moduller/arkon/kurallar.ts bitenEmirIsareti).
export const tmiBitti = (paket: { tmi?: { bitti?: unknown } | null } | null | undefined): boolean => paket?.tmi?.bitti === true;

// Kuyruk listesi: açık işler önce, biten işler ayrı başlık altında; sıra numarası listedeki yeridir (seçim onunla yapılır).
export function bitenleriAyir<T extends SayimIsi>(isler: readonly T[]): { acik: [T, number][]; biten: [T, number][] } {
  const sirali = isler.map((is, sira): [T, number] => [is, sira]);
  return { acik: sirali.filter(([is]) => is.state !== 'done'), biten: sirali.filter(([is]) => is.state === 'done') };
}

// Sunucunun reddettiği sayım kaydı (kayıt isteğinin `reddedilen` listesi ya da 4xx) terminaldeki sayıyı geri çevirir: ekran sunucunun
// kabul etmediği adedi göstermez.
export interface SayimGeriAlma { orderNo: string; pkgId: string | null; alan: 'good' | 'scrap'; fark: number }

export function sayimGeriAlma(detay: unknown): SayimGeriAlma | null {
  const d = detay as { kind?: unknown; row?: Record<string, unknown> } | null | undefined;
  const row = d?.row;
  if (d?.kind !== 'counts' || !row) return null;
  const { kind, delta, orderNo, pkgId } = row;
  if ((kind !== 'good' && kind !== 'scrap') || typeof delta !== 'number' || !Number.isSafeInteger(delta) || delta === 0) return null;
  if (typeof orderNo !== 'string' || orderNo === '') return null;
  return { orderNo, pkgId: typeof pkgId === 'string' ? pkgId : null, alan: kind, fark: -delta };
}

interface SayacliIs { no?: unknown; pkg?: { id?: unknown } | null; good: number; scrap: number }

export const geriAlinacakIs = (is: SayacliIs, g: SayimGeriAlma): boolean =>
  is.no === g.orderNo && ((is.pkg?.id ?? null) === g.pkgId);

export function sayimGeriUygula<T extends SayacliIs>(isler: readonly T[], g: SayimGeriAlma): T[] {
  return isler.map((is) => (geriAlinacakIs(is, g) ? { ...is, [g.alan]: Math.max(0, is[g.alan] + g.fark) } : is));
}

// Kayıt isteğinin cevabı: CORE'a işlenmeyen satırlar `reddedilen` listesinde döner (paylasilan/sozlesme/arkon.ts).
// `tmiDurum`: reddedilen durum kaydında işin CORE'daki hâli; varsa ekran kendi gösterdiğini buna eşitler. `tmiHazirlik`: başlamamış işin
// hazırlığı sürüyor ya da durmuş.
export function logRetleri(cevap: unknown): { cid: string; ileti: string; tmiDurum?: string; tmiHazirlik?: string }[] {
  const liste = (cevap as { reddedilen?: unknown } | null | undefined)?.reddedilen;
  if (!Array.isArray(liste)) return [];
  return liste.filter((r): r is { cid: string; ileti: string; tmiDurum?: string; tmiHazirlik?: string } => !!r && typeof r.cid === 'string' && typeof r.ileti === 'string');
}

// Sayım kaydı bekleyip sonradan CORE'a yazılamadıysa sunucu `$tmiRet` iletisi yayar (cevaptaki ret o istekte sonuçlananları taşır).
// Yalnız sayımı yapan kişinin tableti uygular; ayrıntı cevaptaki retle aynıdır, ekran aynı yoldan sayıyı geri çevirir.
export function gecikmeliRet(m: unknown, kullaniciId: string | undefined): { store: string; kind: string; id: string; cid: string; row: Record<string, unknown>; msg: string } | null {
  const d = m as { type?: unknown; kind?: unknown; cid?: unknown; row?: unknown; ileti?: unknown } | null | undefined;
  if (d?.type !== '$tmiRet' || d.kind !== 'counts' || typeof d.cid !== 'string' || typeof d.ileti !== 'string') return null;
  const row = d.row as Record<string, unknown> | null | undefined;
  if (!row || typeof row !== 'object' || kullaniciId === undefined || String(row.userId) !== String(kullaniciId)) return null;
  return { store: 'log_counts', kind: 'counts', id: d.cid, cid: d.cid, row, msg: d.ileti };
}

// CORE durum kaydını reddetti ve işin CORE'daki hâlini bildirdi: ekran o hâli gösterir (duraklatma yazılmadıysa iş çalışıyor görünür,
// devam reddedildiyse ama iş CORE'da çalışıyorsa çalışıyor görünür). Eşitleme yeni durum kaydı yazmaz.
const HAZIRLIK_HALI: Readonly<Record<string, string>> = { suruyor: 'setup', durdu: HAZIRLIK_DURDU };
const ESITLENEN_DURUMLAR = new Set(['running', 'paused', 'stopped', 'queued', 'done']);
// pkgId undefined: emrin bu istasyondaki bütün işleri (CORE hâli emrin hâlidir).
// adimPaketi: CORE'un bildirdiği hâl yalnız bu adımındır; bölünmüş adımın parçaları (`<paket>-p<no>`) aynı hâli paylaşır.
export interface DurumEsitleme { orderNo: string; pkgId: string | null | undefined; state: string; adimPaketi?: string }

export function durumunIsiMi(is: { no?: unknown; pkg?: { id?: unknown } | null }, e: DurumEsitleme): boolean {
  const id = is.pkg?.id ?? null;
  if (is.no !== e.orderNo || (e.pkgId !== undefined && id !== e.pkgId)) return false;
  return e.adimPaketi === undefined || id === e.adimPaketi || (typeof id === 'string' && id.startsWith(`${e.adimPaketi}-p`));
}

export function durumEsitleme(detay: unknown): DurumEsitleme | null {
  const d = detay as { kind?: unknown; row?: Record<string, unknown>; tmiDurum?: unknown; tmiHazirlik?: unknown } | null | undefined;
  const row = d?.row;
  if (d?.kind !== 'events' || !row || typeof d.tmiDurum !== 'string' || !ESITLENEN_DURUMLAR.has(d.tmiDurum)) return null;
  const { orderNo, pkgId } = row;
  if (typeof orderNo !== 'string' || orderNo === '') return null;
  return { orderNo, pkgId: typeof pkgId === 'string' ? pkgId : null, state: (d.tmiDurum === 'queued' ? HAZIRLIK_HALI[String(d.tmiHazirlik)] : undefined) ?? d.tmiDurum };
}

export function durumEsitle<T extends DurumluIs>(isler: readonly T[], e: DurumEsitleme): T[] {
  return isler.map((is) => {
    if (!durumunIsiMi(is, e) || gorunenHal(is) === e.state) return is;
    const hazirlikDurdu = e.state === HAZIRLIK_DURDU, state = hazirlikDurdu ? 'setup' : e.state;
    return { ...is, state, hazirlikDurdu, ...(state === 'queued' || state === 'setup' ? { startedAt: undefined } : null) };
  });
}

// Makine devralınınca CORE iki işin yeni hâlini `$durum` iletisiyle yayar (sunucu `devralmaHaliniYay`): istasyonun tableti o emri eşitler.
export function durumIletisi(m: unknown, istasyon: string): DurumEsitleme | null {
  const d = m as { type?: unknown; machine?: unknown; orderNo?: unknown; state?: unknown; pkgId?: unknown } | null | undefined;
  if (d?.type !== '$durum' || d.machine !== istasyon || typeof d.orderNo !== 'string' || d.orderNo === '') return null;
  if (typeof d.state !== 'string' || !ESITLENEN_DURUMLAR.has(d.state)) return null;
  return { orderNo: d.orderNo, pkgId: undefined, state: d.state, ...(typeof d.pkgId === 'string' ? { adimPaketi: d.pkgId } : {}) };
}

// Sunucunun reddettiği başlatma (kayıttan önceki 409 ya da CORE reddi): iş başlamadı, terminal çalışıyor göstermez. Üretimi olmayan iş
// kuyruğa, üretimi olan iş duraklamaya döner.
export interface BaslatmaGeriAlma { orderNo: string; pkgId: string | null }

export function baslatmaGeriAlma(detay: unknown): BaslatmaGeriAlma | null {
  const d = detay as { kind?: unknown; row?: Record<string, unknown> } | null | undefined;
  const row = d?.row;
  if (d?.kind !== 'events' || !row || row.state !== 'running') return null;
  const { orderNo, pkgId } = row;
  if (typeof orderNo !== 'string' || orderNo === '') return null;
  return { orderNo, pkgId: typeof pkgId === 'string' ? pkgId : null };
}

// Kayıttan önce reddedilen öteki durum değişikliği (ör. birleşecek parti gelmeden bitirme): cevapta işin CORE'daki hâli yoktur, iş
// değişiklikten önceki hâline döner. Bu arada başka hâle geçmiş işe dokunulmaz.
export interface DurumGeriAlma { orderNo: string; pkgId: string | null; state: string }

export function durumGeriAlma(detay: unknown): DurumGeriAlma | null {
  const d = detay as { kind?: unknown; row?: Record<string, unknown> } | null | undefined;
  const row = d?.row;
  if (d?.kind !== 'events' || !row || typeof row.state !== 'string' || row.state === 'running') return null;
  const { orderNo, pkgId } = row;
  if (typeof orderNo !== 'string' || orderNo === '') return null;
  return { orderNo, pkgId: typeof pkgId === 'string' ? pkgId : null, state: row.state };
}

interface DurumluIs { no?: unknown; pkg?: { id?: unknown } | null; state?: string; hazirlikDurdu?: boolean; good: number; scrap: number; startedAt?: number }

export function baslatmaGeriUygula<T extends DurumluIs>(isler: readonly T[], g: BaslatmaGeriAlma): T[] {
  return isler.map((is) => {
    if (is.no !== g.orderNo || (is.pkg?.id ?? null) !== g.pkgId || is.state !== 'running') return is;
    return is.good + is.scrap > 0 ? { ...is, state: 'paused' } : { ...is, state: 'queued', startedAt: undefined };
  });
}

// Bağlantı yokken kuyrukta beklemiş üretim kaydı reddedilince kaybolmaz (karar 3158 a): kuyruk öğesi `red` ile işaretlenir ve kişi çözene kadar
// gönderilmez. `yazildi`: sunucu kaydı yazmış ama CORE'a işlememiştir; aynı kimlik sunucuda elendiğinden cihazdan yeniden denenemez.
// `yenidenDenendi`: kişi bir kez yeniden denedi ve yine kesinleşmedi; aynı kayıt ikinci kez denenmez.
export interface KuyrukReddi { ileti: string; at: number; yazildi: boolean; yenidenDenendi?: boolean; cozum?: 'vazgecildi' | 'duzeltildi'; cozumAt?: number }
interface KuyrukKaydi { op?: unknown; kind?: unknown; row?: unknown; at?: unknown; uid?: unknown; red?: KuyrukReddi; onceki?: unknown }

export const KUYRUK_BITTI_OLAYI = 'arkon-kuyruk-bitti';
// Yeniden denenen sayım yazıldı ya da sunucuda yeniden sıraya girdi: ret anında geri alınan adet ekranda yeniden eklenir.
export const SAYIM_YENIDEN_YAZILDI_OLAYI = 'arkon-sayim-yeniden-yazildi';
const COZULMUS_IZ_SURESI_MS = 24 * 3600e3;
// Üretim kaydı kuyruktan düştükten sonra sunucunun kararı (4049): ekran düşen kaydı ancak bu olayla "kesin" ya da "reddedildi" yazar.
// 200 cevabın `reddedilen` listesindeki kayıt da reddedilmiştir; cevap gelmeden düşen kaydın sonucu bilinmez sayılır.
export const KAYIT_SONUCU_OLAYI = 'arkon-kayit-sonucu';
export interface KayitSonucu { cid: string; sonuc: 'kesin' | 'reddedildi'; neden: string | null }

export function kayitSonucu(detay: unknown): KayitSonucu | null {
  const d = detay as { cid?: unknown; sonuc?: unknown; neden?: unknown } | null | undefined;
  if (typeof d?.cid !== 'string' || (d.sonuc !== 'kesin' && d.sonuc !== 'reddedildi')) return null;
  return { cid: d.cid, sonuc: d.sonuc, neden: typeof d.neden === 'string' && d.neden !== '' ? d.neden : null };
}

export const kararBekler = (oge: unknown): boolean => !!(oge as KuyrukKaydi | null | undefined)?.red;

export const cozulmusEskidi = (oge: unknown, simdi: number): boolean => {
  const red = (oge as KuyrukKaydi | null | undefined)?.red;
  return red?.cozum !== undefined && simdi - (red.cozumAt ?? red.at) > COZULMUS_IZ_SURESI_MS;
};

export type BekleyenDurumu = 'bekliyor' | 'gonderiliyor' | 'karar' | 'vazgecildi' | 'duzeltildi';
export interface BekleyenKayit<A = unknown> {
  anahtar: A; tur: string; satir: Record<string, unknown>; zaman: number | null; durum: BekleyenDurumu;
  neden: string | null; yenidenDenenir: boolean;
  // Sayım basılmadan önce ekrandaki sayı: açılışta bekleyen adet bunun üstüne eklenir (4754). Sunucuya gitmez.
  onceki?: number;
}

// Sunucuda yazılmamış kayıt kuyruktan yeniden gönderilir; sunucuda yazılmış ama CORE'un reddettiği kayıttan yalnız sayım yeniden denenir (3167 b).
// İkinci kez kesinleşmeyen kayıt denenmez.
function yenidenDenenir(tur: string, red: KuyrukReddi | undefined): boolean {
  if (!red || red.cozum !== undefined || red.yenidenDenendi) return false;
  return !red.yazildi || tur === 'counts';
}

// Gecikmeli ret iletisi ($tmiRet) cihazda karar bekleyen kayda aitse ekran sayıyı yeniden geri almaz: ret anında zaten geri alınmıştır.
export const kararBekleyenKayitMi = (kuyruk: readonly unknown[], cid: string): boolean =>
  kuyruk.some((o) => { const k = o as KuyrukKaydi | null | undefined; return !!k?.red && k.op === 'log' && (k.row as { cid?: unknown } | null | undefined)?.cid === cid; });

// Kuyruktaki üretim kayıtları (belge yazımları değil), yalnız oturumdaki kişininkiler: ortak tablette başkasının işlemi listelenmez.
export function bekleyenKayitlar<A>(
  kuyruk: readonly (readonly [A, unknown])[], kisiId: string | undefined, yolda: { has(a: A): boolean }, gonderiliyor: boolean,
): BekleyenKayit<A>[] {
  const liste: BekleyenKayit<A>[] = [];
  for (const [anahtar, oge] of kuyruk) {
    const o = oge as KuyrukKaydi | null | undefined;
    if (!o || o.op !== 'log' || typeof o.kind !== 'string' || !o.row || typeof o.row !== 'object' || o.uid !== kisiId) continue;
    const red = o.red;
    const durum: BekleyenDurumu = red ? (red.cozum ?? 'karar') : gonderiliyor || yolda.has(anahtar) ? 'gonderiliyor' : 'bekliyor';
    liste.push({
      anahtar, tur: o.kind, satir: o.row as Record<string, unknown>, zaman: typeof o.at === 'number' ? o.at : null, durum,
      neden: red ? red.ileti : null, yenidenDenenir: yenidenDenenir(o.kind, red),
      ...(typeof o.onceki === 'number' ? { onceki: o.onceki } : {}),
    });
  }
  return liste;
}
