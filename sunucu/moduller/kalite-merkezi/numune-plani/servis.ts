import { z } from 'zod';
import type { Db } from '#cekirdek/db.ts';
import { kmNumuneKurali } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { KmNumunePlani } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { yururlukteOperasyonlar } from '../../rota/disari.ts';
import { isEmriOperasyonKimlikleri } from '../../uretim-emirleri/disari.ts';
import { parcalarinNumunePlanlari } from '../sorgular.ts';
import { adiminPlani, type OperasyonBagi, type RotaOperasyonu } from './kurallar.ts';

const kurallarSemasi = z.array(kmNumuneKurali);

export interface ParcaPlani extends OperasyonBagi { malzemeNo: number; kurallar: KmNumunePlani['kurallar']; surum: number }
export interface PlanAdimi { isEmriId: number; malzemeNo: number; opNo: number }

// Parçaların planları ve yürürlükteki operasyonları tek okumada. Okunamayan plan sessizce boş sayılmaz (hata olarak görünür).
export async function parcaPlanlari(db: Db, malzemeNolari: readonly number[]): Promise<{ planlar: Map<number, ParcaPlani[]>; rota: Map<number, RotaOperasyonu[]> }> {
  const planlar = new Map<number, ParcaPlani[]>(), rota = new Map<number, RotaOperasyonu[]>();
  const nolar = [...new Set(malzemeNolari)];
  if (nolar.length === 0) return { planlar, rota };
  for (const o of await yururlukteOperasyonlar(db, nolar)) rota.set(o.malzemeId, [...(rota.get(o.malzemeId) ?? []), o]);
  for (const p of await parcalarinNumunePlanlari(db, nolar)) {
    planlar.set(p.malzemeNo, [...(planlar.get(p.malzemeNo) ?? []), { ...p, kurallar: kurallarSemasi.parse(p.kurallar) }]);
  }
  return { planlar, rota };
}

// İş emri başına planı: açık emir açıldığı günkü OP numarasını korur, rota sonradan yeniden dizilmiş olabilir. Planı olmayan adım haritada yoktur.
export async function isEmriPlanlari(db: Db, adimlar: readonly PlanAdimi[]): Promise<Map<number, ParcaPlani>> {
  const { planlar, rota } = await parcaPlanlari(db, adimlar.map((a) => a.malzemeNo));
  if (planlar.size === 0) return new Map();
  const kimlikler = await isEmriOperasyonKimlikleri(db, adimlar.map((a) => a.isEmriId));
  return new Map(adimlar.flatMap((a): [number, ParcaPlani][] => {
    const p = adiminPlani(planlar.get(a.malzemeNo) ?? [], rota.get(a.malzemeNo) ?? [], { operasyonId: kimlikler.get(a.isEmriId) ?? null, opNo: a.opNo });
    return p === undefined ? [] : [[a.isEmriId, p]];
  }));
}
