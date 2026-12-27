import type { Db } from '#cekirdek/db.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import { hataliFormuKagidi } from '#paylasilan/hatali-formu.ts';
import { formYaziTipleri } from '#paylasilan/pdf/yazi-tipleri-oku.ts';
import { satinAlmaFormPdf } from '#paylasilan/satin-alma-form-pdf.ts';
import { formBandi, formLogosu } from './gkk-formu-pdf.ts';
import { formKurulu } from './hatali-kurul/servis.ts';
import { hataliIncelemeOku } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 4694: hatalı parça inceleme formunun PDF'i: son kaydedilen inceleme, karar verildiyse kararıyla. GET hiçbir şey yazmaz.
// Dosya adında yalnız lot no (yoksa emir no) vardır: parça ve kişi adı girmez.
export async function hataliFormuDosyasi(db: Db, kayitId: number): Promise<IkiliCevap> {
  const inceleme = await hataliIncelemeOku(db, kayitId);
  const kanit = await sorgular.bagliBelgeAdlari(db, 'hatali', String(kayitId));
  const kagit = hataliFormuKagidi({ inceleme, kanit, kurul: await formKurulu(db, kayitId, inceleme.kayit.karar !== null) }, await formBandi(db, 'hatali-formu'), await formLogosu(db));
  const pdf = Buffer.from(await satinAlmaFormPdf(kagit, await formYaziTipleri()));
  const { kayit } = inceleme;
  return { tur: 'application/pdf', ad: `Hatali-${kayit.lot?.karantina ?? `${kayit.uretimEmri.emirNo}-${kayit.id}`}.pdf`, boyut: pdf.length, akis: async function* () { yield pdf; } };
}
