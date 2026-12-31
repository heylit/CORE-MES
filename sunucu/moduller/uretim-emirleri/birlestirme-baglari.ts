import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { ustDonusIhlali } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4673: üst emrine dönen parti (kolu geri al, ana emre geri kat) kapanır; ona bağlı fason siparişi, gidiş kalemi ya da üretim lotu
// kapanan emirde sahipsiz kalırdı. Satın alma, sevkiyat ve stok bu modülün üstündedir; kablolama tek çözücüyle bağlar. Bağlı değilse o
// koşul yok sayılmaz: komut reddeder.
export interface UstDonusCozuculeri {
  // İş emirlerine bağlı, açık satın alma talebi ve siparişi.
  tedarikler: (db: Db, isEmriIdleri: readonly number[]) => Promise<readonly { isEmriId: number | null; asama: 'talep' | 'siparis'; talepNo: string; siparisNo: string | null }[]>;
  // Emrin depodan çıkmamış, kaldırılmamış fason gidiş kalemi.
  acikGidisVar: (db: Db, emirId: number) => Promise<boolean>;
  // Emre hazırlanmış açık üretim lotu ya da lotu doğuracak süren hazırlık listesi.
  uretimLotuVar: (db: Db, emirId: number) => Promise<boolean>;
  // Adımlara bağlı talepleri kilitler: sipariş talep kilidiyle yazılır, verilmekte olan sipariş bitene dek beklenir.
  talepleriKilitle?: (db: Db, isEmriIdleri: readonly number[]) => Promise<unknown>;
}
let cozuculer: UstDonusCozuculeri | null = null;
export function ustDonusCozuculeriKaydet(c: UstDonusCozuculeri | null): UstDonusCozuculeri | null {
  const onceki = cozuculer;
  cozuculer = c;
  return onceki;
}

// Fason adımlarına bağlı, açık satın alma siparişlerinin numaraları (5326).
export async function acikFasonSiparisleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, string[]>> {
  const sonuc = new Map<number, string[]>();
  if (isEmriIdleri.length === 0) return sonuc;
  if (cozuculer === null) throw cakisma('Fason adımının siparişi bu sunucuda okunamıyor; emir kapatılamaz.');
  for (const t of await cozuculer.tedarikler(db, isEmriIdleri)) {
    if (t.isEmriId !== null && t.asama === 'siparis') sonuc.set(t.isEmriId, [...(sonuc.get(t.isEmriId) ?? []), t.siparisNo ?? t.talepNo]);
  }
  return sonuc;
}

// Emir satırından önce alınır: sipariş yolu da talepten başlar.
export async function adimTaleplerineKilit(db: Db, isEmriIdleri: readonly number[]): Promise<void> {
  await cozuculer?.talepleriKilitle?.(db, isEmriIdleri);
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
