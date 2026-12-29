// 5416: kalem sevkiyat işinden ayrılınca iş boş kalır (bir işte tek kalem vardır); iş onaysız araçtan düşer ve iptal olur. Kilit sırası
// iş komutlarıyla aynıdır: önce plan, sonra iş, sonra kalem.
import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { acikSevkFaturaNolari } from '../finans/disari.ts';
import { istenAyirmaIhlali, KALEM_ISI_DEGISTI, KALEM_ISI_IPTAL } from './kurallar.ts';
import * as sorgu from './sorgular.ts';

export interface KilitliIs { is: sorgu.IsSatiri; plan: sorgu.PlanSatiri | null }
export async function planiylaKilitle(db: Db, isId: number): Promise<KilitliIs> {
  const kilitli = await acikIsiKilitle(db, isId);
  if (kilitli === null) throw cakisma(KALEM_ISI_IPTAL);
  return kilitli;
}
// null: iş iptal edilmiş.
export async function acikIsiKilitle(db: Db, isId: number): Promise<KilitliIs | null> {
  const ilk = await sorgu.isGetir(db, isId);
  if (ilk === null || ilk.iptalEdildi) return null;
  const plan = await sorgu.planKilitle(db, ilk.tarih);
  const is = await sorgu.isKilitle(db, isId);
  if (is === null || is.iptalEdildi) return null;
  if (is.tarih !== ilk.tarih) throw cakisma(KALEM_ISI_DEGISTI);
  return { is, plan };
}
export const ayirmaEngeli = async (db: Db, is: Pick<sorgu.IsSatiri, 'id' | 'durum'>, kalemId: number | null = null): Promise<string | null> =>
  istenAyirmaIhlali(is, await acikSevkFaturaNolari(db, { isId: is.id, kalemId }));
// Kalem kilitli gelir. İrsaliye numarası iptal edilen işte kalır.
export async function istenAyir(db: Db, kalemId: number, { is, plan }: KilitliIs): Promise<void> {
  const engel = await ayirmaEngeli(db, is);
  if (engel !== null) throw cakisma(engel);
  await sorgu.kalemiIstenAyir(db, kalemId);
  if (plan !== null && await sorgu.isTaslaktaMi(db, plan.id, is.id)) {
    await sorgu.isiPlandanCikar(db, is.id);
    await sorgu.planSurumunuArtir(db, plan.id, plan.amac);
  }
  await sorgu.isIptalEt(db, is.id);
}
