import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { ustDonusIhlali } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4673: üst emrine dönen parti (kolu geri al, ana emre geri kat) kapanır; ona bağlı fason siparişi, gidiş kalemi ya da üretim lotu
// kapanan emirde sahipsiz kalırdı. Satın alma, sevkiyat ve stok bu modülün üstündedir; kablolama tek çözücüyle bağlar. Bağlı değilse o
// koşul yok sayılmaz: komut reddeder.
export interface UstDonusCozuculeri {
  // İş emirlerine bağlı, açık satın alma talebi ve siparişi.
  tedarikler: (db: Db, isEmriIdleri: readonly number[]) => Promise<readonly { asama: 'talep' | 'siparis'; talepNo: string; siparisNo: string | null }[]>;
  // Emrin depodan çıkmamış, kaldırılmamış fason gidiş kalemi.
  acikGidisVar: (db: Db, emirId: number) => Promise<boolean>;
  // Emre hazırlanmış açık üretim lotu ya da lotu doğuracak süren hazırlık listesi.
  uretimLotuVar: (db: Db, emirId: number) => Promise<boolean>;
}
let cozuculer: UstDonusCozuculeri | null = null;
export function ustDonusCozuculeriKaydet(c: UstDonusCozuculeri | null): UstDonusCozuculeri | null {
  const onceki = cozuculer;
  cozuculer = c;
  return onceki;
}

export async function ustDonusBaglariniDenetle(db: Db, emirId: number): Promise<void> {
  if (cozuculer === null) throw cakisma('Kolu geri alma bu sunucuda bağlı değil.');
  const acikAdimlar = (await s.isEmirleriGetir(db, [emirId])).filter((i) => i.durum !== 'tamam').map((i) => i.id);
  const ihlal = ustDonusIhlali({
    tedarikler: await cozuculer.tedarikler(db, acikAdimlar),
    acikGidisVar: await cozuculer.acikGidisVar(db, emirId),
    uretimLotuVar: await cozuculer.uretimLotuVar(db, emirId),
  });
  if (ihlal !== null) throw cakisma(ihlal);
}
