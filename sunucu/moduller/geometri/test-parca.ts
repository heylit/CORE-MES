// Yalnız testler için: ölçüsü bilinen delikli, cepli ve dönel sentetik parçalar, libcascade ile üretilir. Gerçek parça
// dosyası depoya girmez. Üretici bir kez açılır; her çağrı bir STEP metnidir.
type Nokta = readonly [number, number, number];
interface Arac {
  Shape(): unknown;
}
interface Uretici {
  BRepPrimAPI_MakeBox: new (x: number, y: number, z: number) => Arac;
  BRepPrimAPI_MakeCylinder: new (eksen: unknown, r: number, h: number) => Arac;
  BRepPrimAPI_MakeWedge: new (x: number, y: number, z: number, ltx: number) => Arac;
  BRepPrimAPI_MakeSphere: new (merkez: unknown, r: number) => Arac;
  BRepPrimAPI_MakeCone: new (eksen: unknown, r1: number, r2: number, h: number) => Arac;
  BRepAlgoAPI_Cut: new (a: unknown, b: unknown, ilerleme: unknown) => Arac;
  BRepAlgoAPI_Fuse: new (a: unknown, b: unknown, ilerleme: unknown) => Arac;
  BRepFilletAPI_MakeFillet: new (s: unknown) => Arac & { Add(r: number, e: unknown): void };
  BRepFilletAPI_MakeChamfer: new (s: unknown) => Arac & { Add(d: number, e: unknown): void };
  BRepBuilderAPI_Transform: new (s: unknown, t: unknown, kopya: boolean) => Arac;
  BRepBuilderAPI_NurbsConvert: new (s: unknown, kopya: boolean) => Arac;
  gp_Trsf: new () => { SetTranslation(v: unknown): void; SetRotation(eksen: unknown, aci: number): void };
  gp_Vec: new (x: number, y: number, z: number) => unknown;
  gp_Ax1: new (p: unknown, d: unknown) => unknown;
  gp_Ax2: new (p: unknown, d: unknown) => unknown;
  gp_Pnt: new (x: number, y: number, z: number) => unknown;
  gp_Dir: new (x: number, y: number, z: number) => unknown;
  Message_ProgressRange: new () => unknown;
  STEPControl_Writer: new () => { Transfer(s: unknown, tur: unknown, uyum: boolean, ilerleme: unknown): unknown; Write(ad: string): unknown };
  STEPControl_StepModelType: { STEPControl_AsIs: unknown };
  TopExp_Explorer: new (s: unknown, bul: string, kacin: string) => { More(): boolean; Next(): void; Current(): unknown };
  TopAbs_ShapeEnum: { TopAbs_EDGE: string; TopAbs_SHAPE: string };
  TopoDS: { Edge(s: unknown): unknown };
  Bnd_Box: new () => { GetXMin(): number; GetXMax(): number; GetYMin(): number; GetYMax(): number; GetZMin(): number; GetZMax(): number };
  BRepBndLib: { Add(s: unknown, k: unknown, ucgen: boolean): void };
  FS: { readFile(ad: string, s: { encoding: 'utf8' }): string; unlink(ad: string): void };
}
type KenarKutusu = { x: [number, number]; y: [number, number]; z: [number, number] };
export interface ParcaUretici {
  kutu(konum: Nokta, boy: Nokta): unknown;
  silindir(konum: Nokta, r: number, h: number, yon?: Nokta): unknown;
  kure(merkez: Nokta, r: number): unknown;
  koni(konum: Nokta, r1: number, r2: number, h: number): unknown;
  // Dikey kenarları r ile yuvarlatılmış kutu (cep takımı); uclar: yalnız kısa kenarları yarım silindir olan uzun delik gövdesi.
  yuvarlakKutu(konum: Nokta, boy: Nokta, r: number): unknown;
  uzunDelik(konum: Nokta, boy: Nokta): unknown;
  kama(konum: Nokta, boy: Nokta, ustBoyX: number): unknown;
  kes(a: unknown, ...b: unknown[]): unknown;
  birles(a: unknown, ...b: unknown[]): unknown;
  radyus(s: unknown, r: number, sec: (k: KenarKutusu) => boolean): unknown;
  pah(s: unknown, d: number, sec: (k: KenarKutusu) => boolean): unknown;
  dondur(s: unknown, derece: number, eksen: Nokta): unknown;
  // Bütün yüzeyleri bspline yazılmış kopya (bazı programlar düz yüzü de böyle yazar).
  bspline(s: unknown): unknown;
  step(s: unknown): string;
}

const LIBCASCADE = 'libcascade/single/init';
export async function parcaUreticiKur(): Promise<ParcaUretici> {
  const { createInstance } = (await import(LIBCASCADE)) as { createInstance: () => Promise<unknown> };
  const oc = (await createInstance()) as Uretici;
  const ilerleme = (): unknown => new oc.Message_ProgressRange();
  const nokta = (p: Nokta): unknown => new oc.gp_Pnt(...p);
  const tasi = (s: unknown, v: Nokta): unknown => {
    const t = new oc.gp_Trsf();
    t.SetTranslation(new oc.gp_Vec(...v));
    return new oc.BRepBuilderAPI_Transform(s, t, true).Shape();
  };
  const kenarlar = (s: unknown, sec: (k: KenarKutusu) => boolean): unknown[] => {
    const sonuc: unknown[] = [];
    // Kenar iki yüzde birer kez gezilir; kutusu aynı olan bir kez alınır.
    const gorulen = new Set<string>();
    for (const g = new oc.TopExp_Explorer(s, oc.TopAbs_ShapeEnum.TopAbs_EDGE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE); g.More(); g.Next()) {
      const b = new oc.Bnd_Box();
      oc.BRepBndLib.Add(g.Current(), b, false);
      const y = (x: number): number => Math.round(x * 100) / 100 + 0;
      const k: KenarKutusu = { x: [y(b.GetXMin()), y(b.GetXMax())], y: [y(b.GetYMin()), y(b.GetYMax())], z: [y(b.GetZMin()), y(b.GetZMax())] };
      const ad = JSON.stringify(k);
      if (gorulen.has(ad) || !sec(k)) continue;
      gorulen.add(ad);
      sonuc.push(oc.TopoDS.Edge(g.Current()));
    }
    if (sonuc.length === 0) throw new Error('kenar bulunamadı');
    return sonuc;
  };
  const u: ParcaUretici = {
    kutu: (k, b) => tasi(new oc.BRepPrimAPI_MakeBox(...b).Shape(), k),
    silindir: (k, r, h, yon = [0, 0, 1]) => new oc.BRepPrimAPI_MakeCylinder(new oc.gp_Ax2(nokta(k), new oc.gp_Dir(...yon)), r, h).Shape(),
    kure: (m, r) => new oc.BRepPrimAPI_MakeSphere(nokta(m), r).Shape(),
    koni: (k, r1, r2, h) => new oc.BRepPrimAPI_MakeCone(new oc.gp_Ax2(nokta(k), new oc.gp_Dir(0, 0, 1)), r1, r2, h).Shape(),
    yuvarlakKutu: (k, b, r) => u.radyus(u.kutu(k, b), r, (e) => e.z[1] - e.z[0] > b[2] - 0.1),
    uzunDelik: (k, b) => u.birles(
      u.kutu([k[0] + b[1] / 2, k[1], k[2]], [b[0] - b[1], b[1], b[2]]),
      u.silindir([k[0] + b[1] / 2, k[1] + b[1] / 2, k[2]], b[1] / 2, b[2]), u.silindir([k[0] + b[0] - b[1] / 2, k[1] + b[1] / 2, k[2]], b[1] / 2, b[2]),
    ),
    kama: (k, b, ustBoyX) => tasi(new oc.BRepPrimAPI_MakeWedge(b[0], b[1], b[2], ustBoyX).Shape(), k),
    kes: (a, ...b) => b.reduce((t, x) => new oc.BRepAlgoAPI_Cut(t, x, ilerleme()).Shape(), a),
    birles: (a, ...b) => b.reduce((t, x) => new oc.BRepAlgoAPI_Fuse(t, x, ilerleme()).Shape(), a),
    radyus: (s, r, sec) => { const f = new oc.BRepFilletAPI_MakeFillet(s); for (const e of kenarlar(s, sec)) f.Add(r, e); return f.Shape(); },
    pah: (s, d, sec) => { const f = new oc.BRepFilletAPI_MakeChamfer(s); for (const e of kenarlar(s, sec)) f.Add(d, e); return f.Shape(); },
    dondur: (s, derece, eksen) => {
      const t = new oc.gp_Trsf();
      t.SetRotation(new oc.gp_Ax1(nokta([0, 0, 0]), new oc.gp_Dir(...eksen)), (derece * Math.PI) / 180);
      return new oc.BRepBuilderAPI_Transform(s, t, true).Shape();
    },
    bspline: (s) => new oc.BRepBuilderAPI_NurbsConvert(s, true).Shape(),
    step: (s) => {
      const y = new oc.STEPControl_Writer();
      y.Transfer(s, oc.STEPControl_StepModelType.STEPControl_AsIs, true, ilerleme());
      y.Write('/parca.stp');
      const metin = oc.FS.readFile('/parca.stp', { encoding: 'utf8' });
      oc.FS.unlink('/parca.stp');
      return metin;
    },
  };
  return u;
}
