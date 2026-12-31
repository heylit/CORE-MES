import { z } from 'zod';
import type { Db } from '#cekirdek/db.ts';
import { kmNumuneKurali } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { KmNumunePlani } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { yururlukteOperasyonlar } from '../../rota/disari.ts';
import { isEmriOperasyonKimlikleri, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { adimPlanlari as adimPlanlariGetir, bostaPlanlar, type EmirPlaniSatiri } from '../emir-plani/sorgular.ts';
import { parcalarinNumunePlanlari } from '../sorgular.ts';
import { adiminPlani, sahipsizPlan, type OperasyonBagi, type RotaOperasyonu } from './kurallar.ts';

const kurallarSemasi = z.array(kmNumuneKurali);

export interface ParcaPlani extends OperasyonBagi { malzemeNo: number; kurallar: KmNumunePlani['kurallar']; surum: number }
export interface PlanAdimi { isEmriId: number; malzemeNo: number; opNo: number }
// emreOzel: plan parçanın değil, yalnız bu üretim emrinin (5682).
export interface GecerliPlan { kurallar: KmNumunePlani['kurallar']; surum: number; emreOzel: boolean }
export interface EmirPlani extends Omit<EmirPlaniSatiri, 'kurallar'> { kurallar: KmNumunePlani['kurallar'] | null }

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

const cozulmus = (p: EmirPlaniSatiri): EmirPlani => ({ ...p, kurallar: p.kurallar === null ? null : kurallarSemasi.parse(p.kurallar) });
// Emrin adımına yazılmış planlar. Adım silinip aynı operasyonla yeniden açıldıysa eski adımın planı ona geçer; kuralı null olan satır, kişinin
// parçanın planına döndüğünü söyler.
export async function emirPlanlari(
  db: Db, isEmriIdleri: readonly number[], kimlikler: ReadonlyMap<number, number | null>,
): Promise<Map<number, EmirPlani>> {
  const sonuc = new Map((await adimPlanlariGetir(db, isEmriIdleri)).map((p) => [p.isEmriId!, cozulmus(p)]));
  const kalan = isEmriIdleri.filter((id) => !sonuc.has(id));
  if (kalan.length === 0) return sonuc;
  const ozetler = await isEmriOzetleri(db, kalan);
  const bosta = await bostaPlanlar(db, [...new Set([...ozetler.values()].map((a) => a.uretimEmriId))]);
  for (const [id, a] of ozetler) {
    const p = sahipsizPlan(bosta.filter((x) => x.uretimEmriId === a.uretimEmriId), { operasyonId: kimlikler.get(id) ?? null, opNo: a.opNo });
    if (p !== undefined) sonuc.set(id, cozulmus(p));
  }
  return sonuc;
}

// Adımların planı: emre özel plan varsa bütünüyle o, yoksa parçanınki. Açık emir açıldığı günkü OP numarasını korur, rota sonradan yeniden
// dizilmiş olabilir. Planı olmayan adım `gecerli`de yoktur; `parca` emre özel plan yazılmasa geçecek olandır.
export interface AdimPlanlari {
  rota: Map<number, RotaOperasyonu[]>; kimlikler: Map<number, number | null>; gecerli: Map<number, GecerliPlan>; parca: Map<number, ParcaPlani>; emir: Map<number, EmirPlani>;
}
export async function adimPlanlari(db: Db, adimlar: readonly PlanAdimi[]): Promise<AdimPlanlari> {
  const idler = [...new Set(adimlar.map((a) => a.isEmriId))];
  const { planlar, rota } = await parcaPlanlari(db, adimlar.map((a) => a.malzemeNo));
  const kimlikler = await isEmriOperasyonKimlikleri(db, idler);
  const emir = await emirPlanlari(db, idler, kimlikler);
  const parca = new Map(adimlar.flatMap((a): [number, ParcaPlani][] => {
    const p = adiminPlani(planlar.get(a.malzemeNo) ?? [], rota.get(a.malzemeNo) ?? [], { operasyonId: kimlikler.get(a.isEmriId) ?? null, opNo: a.opNo });
    return p === undefined ? [] : [[a.isEmriId, p]];
  }));
  const gecerli = new Map(idler.flatMap((id): [number, GecerliPlan][] => {
    const ozel = emir.get(id), p = parca.get(id);
    if (ozel !== undefined && ozel.kurallar !== null) return [[id, { kurallar: ozel.kurallar, surum: ozel.surum, emreOzel: true }]];
    return p === undefined ? [] : [[id, { kurallar: p.kurallar, surum: p.surum, emreOzel: false }]];
  }));
  return { rota, kimlikler, gecerli, parca, emir };
}
