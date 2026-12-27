import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import * as sorgular from './sorgular.ts';
import { HABER_OMRU_MS, haberAni, sessizIstasyonlar } from './uretim-panosu-saha-kurallar.ts';

// 5338: haber oturum nabzıyla gelir. Yalnız istasyona bağlanmış cihaz ve terminali kullanabilen kişi yazar; ötekiler sessizce düşer.
export async function terminalHaberiYaz(db: Db, kullanici: Kullanici, cihaz: string, simdi: number): Promise<void> {
  if (!islemVarMi(kullanici, 'sayfa.uretim-terminali')) return;
  await sorgular.terminalHaberiYaz(db, cihaz, haberAni(simdi));
}

export async function terminaliSusanIstasyonlar(db: Db, acikIsliIstasyonlar: ReadonlyMap<number, number>, simdi: number): Promise<number[]> {
  return sessizIstasyonlar(acikIsliIstasyonlar, await sorgular.terminalHaberleri(db, new Date(simdi - HABER_OMRU_MS)), simdi);
}
