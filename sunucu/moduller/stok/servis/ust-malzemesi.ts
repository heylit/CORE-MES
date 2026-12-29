import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirDurumlari, emirlerinBirlesmisKollari, emirlerinFiresizIhtiyaci, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde, ihtiyacToplami, serbestYerMi, type UstFazlasi, ustFazlasi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi } from './kol-emri.ts';

// 5464: üretim lotu ana işin adına verildikten sonra bölünen iş (kısmi fason, partilere dağıtma) kendi adedinin malzemesini o lottan alır. Ana
// işin içeride kalan adedi de aynı lottan harcar: bölünen iş yalnız ondan fazlasını alabilir.
// ustler: işin ayrıldığı işler. fazla: lotlarında kalan ihtiyaçlarından fazlası.
export interface UstMalzemesi { ustler: number[]; fazla: UstFazlasi }

const YOK: UstFazlasi = { iyi: 0n, red: 0n, bekleyen: 0n };
export async function ustMalzemesi(db: Db, malzemeId: number, uretimEmriId: number): Promise<UstMalzemesi> {
  const ustler = (await emirAilesi(db, [uretimEmriId])).ustleri(uretimEmriId);
  if (ustler.length === 0) return { ustler, fazla: YOK };
  const lotlar = (await sorgular.hammaddeBakiyeleri(db, malzemeId)).filter((b) => b.uretimEmriId !== null && ustler.includes(b.uretimEmriId));
  const [hepsi, kendi] = [await sorgular.gidemeyenHam(db, malzemeId, ustler), await sorgular.gidemeyenHam(db, malzemeId, [])];
  const kotu = { red: binde(hepsi.red) - binde(kendi.red), bekleyen: binde(hepsi.bekleyen) - binde(kendi.bekleyen) };
  if (lotlar.length === 0 && kotu.red <= 0n && kotu.bekleyen <= 0n) return { ustler, fazla: YOK };
  const topla = (l: typeof lotlar): bigint => l.reduce((t, b) => t + binde(b.miktar) - binde(b.ayrilan), 0n);
  // Ana işin sevkiyat alanında bekleyeni ile firmadaki malzemesi onun ihtiyacını karşılar.
  const [alandaki, yerinde] = [lotlar.filter((b) => b.konumTur === 'sevkiyat'), lotlar.filter((b) => serbestYerMi(b.konumTur))];
  const gereken = await kalanIhtiyac(db, malzemeId, ustler) - topla(alandaki);
  return { ustler, fazla: ustFazlasi({ iyi: topla(yerinde), ...kotu }, gereken) };
}
// Firesiz ihtiyaçtan harcanan ve firmadaki düşülür. Bütünüyle dağıtılmış ve kapanmış iş harcamaz; üstüne katılmış kolun harcadığı üstünkidir.
async function kalanIhtiyac(db: Db, malzemeId: number, emirler: readonly number[]): Promise<bigint> {
  const [ozetler, durumlar] = [await uretimEmriOzetleri(db, [...emirler]), await emirDurumlari(db, [...emirler])];
  const ureten = emirler.filter((e) => ozetler.get(e)?.ustKayit === false && (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(e) ?? ''));
  if (ureten.length === 0) return 0n;
  const [ihtiyaclar, kollar] = [await emirlerinFiresizIhtiyaci(db, ureten), await emirlerinBirlesmisKollari(db, ureten)];
  const birimler = ureten.map((e) => [e, ...kollar.get(e) ?? []]);
  const harcanan = new Map((await sorgular.emirlerinHamTuketimi(db, [malzemeId], birimler.flat())).map((x) => [x.uretimEmriId, binde(x.miktar)]));
  const firmadaki = await sorgular.firmadakiHamlar(db, [malzemeId]);
  return ureten.reduce((t, e, i) => {
    const birim = birimler[i]!;
    const ihtiyac = ihtiyacToplami((ihtiyaclar.get(e) ?? []).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut }))).get(malzemeId) ?? 0n;
    const kalan = ihtiyac - birim.reduce((s, x) => s + (harcanan.get(x) ?? 0n), 0n) - firmadaki.reduce((s, x) => (birim.includes(x.uretimEmriId) ? s + binde(x.miktar) : s), 0n);
    return kalan > 0n ? t + kalan : t;
  }, 0n);
}
