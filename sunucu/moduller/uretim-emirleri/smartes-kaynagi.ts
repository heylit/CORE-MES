import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { smartesKilitliMi, smartesYazarIsareti, yerineAcilanEmir } from './sorgular.ts';

export const SMARTES_EMRI_ILETISI = "Bu emir SmartES'ten gelir; üretim kaydı ve değişiklik SmartES'te yapılır, CORE'a senkronla gelir.";

// Terminal, tezgah, elle hareket ve geçmiş giriş komutlarının kapısı (emir kilitlendikten sonra): kural tetikleyicide de durur, burada
// kullanıcıya nedeniyle 409 döner. Yöneten çağıranın zaten okuduğu emir satırından gelir: CORE'un yönettiği emirde sorgu yok (kayıt başına sorgu
// sayısı değişmez); yalnız SmartES emrinde senkron işareti okunur.
// 4607 a: adımı verilen komut, adım SmartES satırına bağlı değilse geçer (SmartES'te olmayan adım CORE'da sayılır); adımsız (emir
// düzeyi) komut SmartES emrinde yine 409.
export async function smartesEmriEngeli(db: Db, emirId: number, smartesYonetiyor: boolean, isEmriId: number | null = null): Promise<void> {
  if (!smartesYonetiyor) return;
  // 4531 D3c: SmartES makine kaydı (sayım, hareket) SmartES emrine senkronun kendisidir: kapı geçer, işaret kapsam boyunca açılır.
  const kapsam = senkronKapsamlari.get(db);
  if (kapsam !== undefined) {
    if (!kapsam.acik) {
      await smartesYazarIsareti(db, 'evet');
      kapsam.acik = true;
    }
    return;
  }
  if (await smartesKilitliMi(db, emirId, isEmriId)) throw cakisma(SMARTES_EMRI_ILETISI);
}

// 4531 D3c: SmartES'in "hatalı parça" (rework) kaydı SmartES emrine yazılmaz: CORE'da hatalı kayıt emre kol ve tekrar adımı ekler, SmartES
// emrinin adımları ise SmartES'tedir. Kayıt nedeniyle "yazılamadı"da görünür; hurda ve sayım düzeltmesi yazılır.
export const SMARTES_HATALI_ILETISI = "SmartES'ten gelen emirde hatalı parça (rework) CORE'a yazılmaz; SmartES'te izlenir.";
export async function hataliKaydiEngeli(db: Db, emirId: number, smartesYonetiyor: boolean): Promise<void> {
  if (!smartesYonetiyor) return;
  if (senkronKapsamlari.has(db)) throw cakisma(SMARTES_HATALI_ILETISI);
  await smartesEmriEngeli(db, emirId, true);
}

// SmartES kaynağıyla yazılan kayıt kapsamı (uretim-emirleri smartesKaynagiyla). İşaret yalnız kapsamda bir SmartES emrine dokunulunca
// açılır (CORE emrinde ek sorgu yok) ve kapsam bitince kapanır.
const senkronKapsamlari = new WeakMap<Db, { acik: boolean }>();
export async function smartesSenkronKapsami<T>(db: Db, is: () => Promise<T>): Promise<T> {
  const kapsam = { acik: false };
  senkronKapsamlari.set(db, kapsam);
  try {
    return await is();
  } finally {
    senkronKapsamlari.delete(db);
    if (kapsam.acik) await smartesYazarIsareti(db, null).catch(() => undefined);
  }
}

// 4531 D3a: SmartES kaynaklı emri yalnız SmartES senkronu yazar. İşaret transaction'a yereldir ve iş bitince (hata olsa da) kapanır:
// aynı bağlantıda sonraki yazma kilide takılır. Veritabanı tetikleyicisi (uretim_emri_smartes_salt_okunur) işaretsiz yazmayı durdurur.
export async function smartesYazariyla<T>(db: Db, is: () => Promise<T>, isaret: 'evet' | 'telafi' = 'evet'): Promise<T> {
  await smartesYazarIsareti(db, isaret);
  try {
    return await is();
  } finally {
    // İptal olmuş transaction'da sorgu reddedilir; geri alma işareti zaten siler. Yakalanıp sürdürülen hatada işaret burada kapanır.
    await smartesYazarIsareti(db, null).catch(() => undefined);
  }
}

// 4850: bağı koparılmış emre gelen kayıt.
export const kopmusEmir = (yeniEmirNo: string): string => `Emrin SmartES bağı koparıldı; aynı iş ${yeniEmirNo} numaralı emirle sürüyor. Kaydı o emre yazın.`;
// Terminalin çevrimdışı tuttuğu ya da eski kartla gelen kayıt kendiliğinden yeni emre yazılmaz; hangisi olduğunu kişi görür.
export async function yerineAcilaniSoyle(db: Db, emirId: number): Promise<void> {
  const yeni = await yerineAcilanEmir(db, emirId);
  if (yeni !== null) throw cakisma(kopmusEmir(yeni.no));
}
