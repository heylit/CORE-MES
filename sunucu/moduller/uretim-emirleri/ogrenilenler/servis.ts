import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { DERS_YAZMA_ISLEMLERI, type Ders, type ParcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { kisiAdlari, kisininRolleri } from '../../kisiler/disari.ts';
import { dersKaldirabilirMi, dersOku } from './kurallar.ts';
import * as s from './sorgular.ts';

async function yoneticiMi(db: Db, k: Kullanici): Promise<boolean> {
  return (await kisininRolleri(db, k.id)).some((r) => r.yonetici);
}

// 4320: parçanın öğrenilen notları (kaldırılmamış). Okuma yetkisi uçta (emri okuyabilen herkes).
export async function parcaOgrenilenleri(db: Db, kullanici: Kullanici, malzemeNo: number): Promise<ParcaOgrenilenleriCevabi> {
  const satirlar = await s.parcaDersleri(db, malzemeNo);
  const adlar = await kisiAdlari(db, satirlar.map((d) => d.yazanId));
  const yonetici = satirlar.some((d) => d.yazanId !== kullanici.id) && await yoneticiMi(db, kullanici);
  const dersler: Ders[] = satirlar.map((d) => dersOku(d, adlar, dersKaldirabilirMi(d.yazanId, kullanici.id, yonetici)));
  return { malzemeNo, dersler, yazabilir: DERS_YAZMA_ISLEMLERI.some((i) => islemVarMi(kullanici, i)) };
}
