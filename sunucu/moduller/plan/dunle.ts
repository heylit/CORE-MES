import type { Db } from '#cekirdek/db.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { DunkuPlanCevabi } from '#paylasilan/sozlesme/plan-dunle.ts';
import * as sorgular from './sorgular.ts';

// 4236 K4: seçilen andaki onaylı plan, bugünkü onaylı plan ve aradaki canlıya almalar (Kokpit "Dünle karşılaştır"). Yalnız okur.
// Uç kapısı planlama okumasıdır; onaylı planı okumak GET /plan'ın yetkisini de ister (canli-farki gibi, 506 a): iki okumanın birleşimi
// yetkiyi genişletmez.
const planOkurMu = (k: Kullanici) => islemVarMi(k, 'plan.oku') || islemVarMi(k, 'plan.yaz');

export async function dunkuPlan(db: Db, kullanici: Kullanici, an: string): Promise<DunkuPlanCevabi> {
  if (!planOkurMu(kullanici)) throw yetkiYok('Dünkü planı görmek plan okuma yetkisi de ister.');
  const bas = await sorgular.canliGecmisiBasi(db);
  return {
    an: new Date(an).toISOString(),
    kayitVar: bas !== null && new Date(an).getTime() >= bas.getTime(),
    kayitBasi: bas === null ? null : bas.toISOString(),
    isler: [], canliyaAlmalar: [], defter: [],
  };
}
