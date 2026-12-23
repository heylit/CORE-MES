import occtimportjs from 'occt-import-js';
import { MODEL_AYARI } from './model-ayari.ts';
import type { OlcumAgi, V3 } from './olcum.ts';

// Yalnız testler için: ölçüsü bilinen sentetik parçalar libcascade ile üretilir, STEP metnine yazılır ve ekrandaki okuyucuyla (aynı ayar) geri okunur.
export type Sekil = object;
interface Uretici {
  BRepPrimAPI_MakeBox: new (x: number, y: number, z: number) => { Shape(): Sekil };
  BRepPrimAPI_MakeCylinder: new (eksen: object, r: number, h: number) => { Shape(): Sekil };
  BRepPrimAPI_MakeCone: new (eksen: object, r1: number, r2: number, h: number) => { Shape(): Sekil };
  BRepPrimAPI_MakeSphere: new (r: number) => { Shape(): Sekil };
  BRepPrimAPI_MakeTorus: new (r1: number, r2: number) => { Shape(): Sekil };
  BRepAlgoAPI_Cut: new (a: Sekil, b: Sekil, i: object) => { Shape(): Sekil };
  BRepAlgoAPI_Common: new (a: Sekil, b: Sekil, i: object) => { Shape(): Sekil };
  BRepBuilderAPI_Transform: new (s: Sekil, t: object, kopya: boolean) => { Shape(): Sekil };
  gp_Trsf: new () => { SetRotation(e: object, aci: number): void; SetTranslation(v: object): void };
  gp_Ax1: new (p: object, d: object) => object;
  gp_Ax2: new (p: object, d: object) => object;
  gp_Vec: new (x: number, y: number, z: number) => object;
  gp_Pnt: new (x: number, y: number, z: number) => object;
  gp_Dir: new (x: number, y: number, z: number) => object;
  Message_ProgressRange: new () => object;
  Interface_Static: { SetCVal(ad: string, deger: string): boolean };
  STEPControl_Writer: new () => { Transfer(s: Sekil, tur: unknown, uyum: boolean, i: object): unknown; Write(ad: string): unknown };
  STEPControl_StepModelType: { STEPControl_AsIs: unknown };
  FS: { readFile(ad: string): Uint8Array; unlink(ad: string): void };
}
// Modül adı değişkenden: paketin 11 MB tip tanımı çözülmez.
const LIBCASCADE = 'libcascade/single/init';
export let oc: Uretici;
let occt: Awaited<ReturnType<typeof occtimportjs>>;
export async function ureticiAc(): Promise<void> {
  const [m, o] = await Promise.all([import(/* @vite-ignore */ LIBCASCADE) as Promise<{ createInstance: () => Promise<unknown> }>, occtimportjs()]);
  oc = (await m.createInstance()) as Uretici;
  occt = o;
}

export const ax = (x: number, y: number, z: number, d: V3 = [0, 0, 1]): object => new oc.gp_Ax2(new oc.gp_Pnt(x, y, z), new oc.gp_Dir(...d));
export const kes = (a: Sekil, ...b: Sekil[]): Sekil => b.reduce((s, x) => new oc.BRepAlgoAPI_Cut(s, x, new oc.Message_ProgressRange()).Shape(), a);
export const silindir = (x: number, y: number, z: number, r: number, h: number, d?: V3): Sekil => new oc.BRepPrimAPI_MakeCylinder(ax(x, y, z, d), r, h).Shape();
export function dondur(s: Sekil, derece: number, kayma: V3): Sekil {
  const t = new oc.gp_Trsf(), k = new oc.gp_Trsf();
  t.SetRotation(new oc.gp_Ax1(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(1, 2, 3)), (derece * Math.PI) / 180);
  k.SetTranslation(new oc.gp_Vec(...kayma));
  return new oc.BRepBuilderAPI_Transform(new oc.BRepBuilderAPI_Transform(s, t, true).Shape(), k, true).Shape();
}
export function agOku(s: Sekil, birim: 'MM' | 'INCH' = 'MM'): OlcumAgi {
  const y = new oc.STEPControl_Writer();
  oc.Interface_Static.SetCVal('write.step.unit', birim);
  y.Transfer(s, oc.STEPControl_StepModelType.STEPControl_AsIs, true, new oc.Message_ProgressRange());
  y.Write('/olcum.stp');
  const m = occt.ReadStepFile(oc.FS.readFile('/olcum.stp'), MODEL_AYARI).meshes[0]!;
  oc.FS.unlink('/olcum.stp');
  return {
    konum: new Float32Array(m.attributes.position.array), normal: new Float32Array(m.attributes.normal!.array), dizin: new Uint32Array(m.index.array),
    yuzler: new Uint32Array(m.brep_faces!.flatMap((f) => [f.first, f.last])),
  };
}
