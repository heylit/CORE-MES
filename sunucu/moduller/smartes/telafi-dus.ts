import type { Db } from '#cekirdek/db.ts';
import type { SayimKaydi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bildirimGonder } from '../bildirim/disari.ts';
import { adimGelenAsimi, isEmriOzeti, smartesSayimi, toplamEmirleriniKilitle } from '../uretim-emirleri/disari.ts';
import { acikTelafileriKilitle, telafiIsaretle, telafiKapanislariYaz } from './sorgular/telafi/sorgular.ts';
import { sayimdanDus } from './telafi-kurallar.ts';

export const TELAFI_FAZLA_TURU = 'smartes.telafi-fazla' as const;

// SmartES sayımının CORE'a yazılması: önce açık telafi düşülür, artan sayılır. Kuyruk satırının kendi ara noktasında çağrılır, satır düşerse
// telafi de geri döner. Telafi emir kilidinden sonra okunur: aynı anda yazılan telafi görülmeden sayım yazılmaz. isaret: girilmeyecek
// denen telafiden sonraki ilk sayım.
export async function sayimiTelafiyleYaz(db: Db, kisiId: number, emirId: number, govde: SayimKaydi, yer: { onayKimligi: number; isEmriId: number; an?: string }): Promise<{ isaret: boolean }> {
  await toplamEmirleriniKilitle(db, [yer.isEmriId]);
  const acik = await acikTelafileriKilitle(db, yer.isEmriId, govde.tur);
  if (acik.length === 0) {
    await smartesSayimi(db, kisiId, emirId, govde, yer);
    return { isaret: false };
  }
  const asim = govde.adet > 0 ? await adimGelenAsimi(db, emirId, yer.isEmriId, govde.adet) : 0;
  const { paylar, yazilacak, fazla, isaretlenen } = sayimdanDus(govde.adet, acik, (kalan) => Math.max(0, asim - (govde.adet - kalan)));
  await telafiKapanislariYaz(db, paylar, yer.onayKimligi);
  if (yazilacak !== 0) await smartesSayimi(db, kisiId, emirId, { ...govde, adet: yazilacak }, yer);
  await telafiIsaretle(db, isaretlenen, yer.onayKimligi);
  if (fazla > 0) {
    const ie = (await isEmriOzeti(db, yer.isEmriId))!;
    await bildirimGonder(db, {
      tur: TELAFI_FAZLA_TURU, kayitNo: ie.emirNo, kaynakKimlik: `${String(yer.isEmriId)}:${String(yer.onayKimligi)}`, yol: '/uretim-akisi',
      baslik: `SmartES, girilmeyecek denen adedi saydı: ${ie.emirNo}`,
      metin: `OP ${String(ie.opNo)}: ${String(fazla)} adet gelen adedi aştığı için ikinci kez yazılmadı; CORE'dan yazılan telafi kapandı.`,
    });
  }
  return { isaret: isaretlenen.length > 0 };
}
