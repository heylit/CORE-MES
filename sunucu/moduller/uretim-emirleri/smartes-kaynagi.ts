import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { smartesKilitliMi, smartesYazarIsareti } from './sorgular.ts';

export const SMARTES_EMRI_ILETISI = "Bu emir SmartES'ten gelir; üretim kaydı ve değişiklik SmartES'te yapılır, CORE'a senkronla gelir.";

// Terminal, tezgah, elle hareket ve geçmiş giriş komutlarının kapısı (emir kilitlendikten sonra): kural tetikleyicide de durur, burada
// kullanıcıya nedeniyle 409 döner. Kaynak çağıranın zaten okuduğu emir satırından gelir: CORE emrinde sorgu yok (kayıt başına sorgu
// sayısı değişmez); yalnız SmartES emrinde senkron işareti okunur.
export async function smartesEmriEngeli(db: Db, emirId: number, smartesKaynakli: boolean): Promise<void> {
  if (smartesKaynakli && (await smartesKilitliMi(db, emirId))) throw cakisma(SMARTES_EMRI_ILETISI);
}

// 4531 D3a: SmartES kaynaklı emri yalnız SmartES senkronu yazar. İşaret transaction'a yereldir ve iş bitince (hata olsa da) kapanır:
// aynı bağlantıda sonraki yazma kilide takılır. Veritabanı tetikleyicisi (uretim_emri_smartes_salt_okunur) işaretsiz yazmayı durdurur.
export async function smartesYazariyla<T>(db: Db, is: () => Promise<T>): Promise<T> {
  await smartesYazarIsareti(db, true);
  try {
    return await is();
  } finally {
    // İptal olmuş transaction'da sorgu reddedilir; geri alma işareti zaten siler. Yakalanıp sürdürülen hatada işaret burada kapanır.
    await smartesYazarIsareti(db, false).catch(() => undefined);
  }
}
