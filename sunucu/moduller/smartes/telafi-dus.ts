import type { Db } from '#cekirdek/db.ts';
import type { SayimKaydi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { ToplamTuru } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import { bildirimGonder } from '../bildirim/disari.ts';
import { adimGelenAsimi, isEmriOzeti, smartesSayimi, toplamEmirleriniKilitle } from '../uretim-emirleri/disari.ts';
import { acikTelafileriKilitle, telafiIsaretle, telafiKapanislariYaz, telafiNetleri } from './sorgular/telafi/sorgular.ts';
import { sayimdanDus, telafiKapat } from './telafi-kurallar.ts';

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
      tur: TELAFI_FAZLA_TURU, kayitNo: ie.emirNo, kaynakKimlik: `${String(yer.isEmriId)}:${String(yer.onayKimligi)}`, yol: `/uretim-emirleri/${String(ie.uretimEmriId)}`,
      baslik: `SmartES, girilmeyecek denen adedi saydı: ${ie.emirNo}`,
      metin: `OP ${String(ie.opNo)}: ${String(fazla)} adet gelen adedi aştığı için ikinci kez yazılmadı; CORE'dan yazılan telafi kapandı.`,
    });
  }
  return { isaret: isaretlenen.length > 0 };
}

// SmartES'te azalan hurda CORE'da kendiliğinden geri alınmaz; kişi azaltmayı önceden yazıp sonra girileceğini söylediyse aynı azalma telafiyi
// kapatır, hiçbir şey yazılmaz. Tamamı karşılanmıyorsa false döner ve telafi değişmez.
export async function eksiHurdayiTelafidenDus(db: Db, isEmriId: number, adet: number, onayId: number): Promise<boolean> {
  await toplamEmirleriniKilitle(db, [isEmriId]);
  const { paylar, kalan } = telafiKapat((await acikTelafileriKilitle(db, isEmriId, 'hurda')).filter((t) => t.kip === 'gelecek'), adet);
  if (kalan !== 0) return false;
  await telafiKapanislariYaz(db, paylar, onayId);
  return true;
}

// 4850: CORE'a yazılmadan kapanan SmartES adedi, kişinin "SmartES'e sonra girilecek" dediği adetse telafisi de kapanır; açık kalsa sonraki gerçek
// sayım eksik yazılırdı. Telafisi olmayan adımda emir kilitlenmez.
export async function kapananiTelafidenDus(db: Db, isEmriId: number, tur: ToplamTuru, adet: number): Promise<void> {
  if (adet === 0 || (await telafiNetleri(db, [isEmriId])).get(isEmriId) === undefined) return;
  await toplamEmirleriniKilitle(db, [isEmriId]);
  await telafiKapanislariYaz(db, telafiKapat((await acikTelafileriKilitle(db, isEmriId, tur)).filter((t) => t.kip === 'gelecek'), adet).paylar, null);
}
