import type { SahneAdimi, SahneHareketi, SahneYonu } from '#paylasilan/sozlesme/rota.ts';

// Montaj sahnesinin oynatma kuralları (3209 a): oynatma zamanı ve parçanın konumu. Stüdyo (recete-rota) ve terminal (arkon) aynı oynatıcıyı
// buradan alır; sıra ve yön önerisi, kayıt kuralları stüdyodadır.

export type Uc = readonly [number, number, number];
export interface ParcaKutusu { en: Uc; ust: Uc }

export const YON_VEKTORU: Record<SahneYonu, Uc> = {
  '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1],
};

// Adım sonunda kısa bekleme: parça yerine oturduktan sonra döngü hemen başa sarmaz.
export const ADIM_BEKLEMESI_SN = 0.8;

const kisit = (x: number, alt: number, ust: number): number => Math.min(ust, Math.max(alt, x));
// Yumuşak başlayıp yumuşak duran geçiş: parça yuvaya yavaşlayarak oturur.
const yumusak = (x: number): number => x * x * (3 - 2 * x);

// Parçanın adım içindeki ilerleyişi (0: girişte uzakta, 1: yerinde). Sıralı adımda parçalar sırayla, eşit dilimlerle girer.
export function parcaIlerleyisi(h: SahneHareketi, parca: number, tSn: number): number {
  const i = h.parcalar.indexOf(parca);
  if (i < 0) return 1;
  const oran = kisit(tSn / h.sureSn, 0, 1);
  if (!h.sirali || h.parcalar.length < 2) return yumusak(oran);
  const n = h.parcalar.length;
  return yumusak(kisit(oran * n - i, 0, 1));
}

export interface ParcaHali { gorunur: boolean; hayalet: boolean; kayma: Uc }

// Etkin adımda parçanın hâli: önceki adımlarda girenler yerinde, sonrakiler gizli (ya da soluk), adımda hiç anılmayan parça gövdedir.
export function parcaHali(adimlar: readonly SahneAdimi[], aktifSira: number, parca: number, tSn: number, hayaletGoster: boolean): ParcaHali {
  const yerinde: ParcaHali = { gorunur: true, hayalet: false, kayma: [0, 0, 0] };
  const giren = adimlar.find((a) => a.hareket.parcalar.includes(parca));
  if (giren === undefined || giren.sira < aktifSira) return yerinde;
  if (giren.sira > aktifSira) return { gorunur: hayaletGoster, hayalet: true, kayma: [0, 0, 0] };
  const kalan = 1 - parcaIlerleyisi(giren.hareket, parca, tSn);
  const [x, y, z] = girisVektoru(giren.hareket, parca);
  return { gorunur: true, hayalet: false, kayma: [x * kalan, y * kalan, z * kalan] };
}

// Parçanın girişte durduğu yer (mm, CAD ekseni): kendi kayması varsa o (3846), yoksa adımın yönü ve mesafesi.
export function girisVektoru(h: SahneHareketi, parca: number): Uc {
  const k = h.kaymalar?.find((x) => x.parca === parca);
  if (k !== undefined) return [k.x, k.y, k.z];
  const [x, y, z] = YON_VEKTORU[h.yon];
  return [x * h.mesafeMm, y * h.mesafeMm, z * h.mesafeMm];
}

// Patlatma (3846): yalnız görünümdür, kayda girmez. Parça montajın merkezinden kendi merkezine doğru, montaj boyunun oranı kadar açılır;
// merkezdeki parça yerinde kalır. Oran 0 ile 1 arasıdır.
export function patlatmaKaymasi(parca: ParcaKutusu, montaj: ParcaKutusu, oran: number): Uc {
  const o = kisit(oran, 0, 1);
  if (o === 0) return [0, 0, 0];
  const orta = (k: ParcaKutusu, i: 0 | 1 | 2) => (k.en[i] + k.ust[i]) / 2;
  const boy = Math.hypot(montaj.ust[0] - montaj.en[0], montaj.ust[1] - montaj.en[1], montaj.ust[2] - montaj.en[2]);
  const f = [0, 1, 2].map((i) => orta(parca, i as 0 | 1 | 2) - orta(montaj, i as 0 | 1 | 2));
  const u = Math.hypot(f[0] ?? 0, f[1] ?? 0, f[2] ?? 0);
  if (u < boy * 1e-3) return [0, 0, 0];
  const m = (boy * o) / u;
  return [(f[0] ?? 0) * m, (f[1] ?? 0) * m, (f[2] ?? 0) * m];
}

// Parça kutularını saran montaj kutusu; kutu yoksa null.
export function montajKutusu(kutular: readonly ParcaKutusu[]): ParcaKutusu | null {
  if (kutular.length === 0) return null;
  const en = [0, 1, 2].map((i) => Math.min(...kutular.map((k) => k.en[i] ?? 0)));
  const ust = [0, 1, 2].map((i) => Math.max(...kutular.map((k) => k.ust[i] ?? 0)));
  return { en: [en[0] ?? 0, en[1] ?? 0, en[2] ?? 0], ust: [ust[0] ?? 0, ust[1] ?? 0, ust[2] ?? 0] };
}

export const donguSuresi = (h: SahneHareketi): number => h.sureSn + ADIM_BEKLEMESI_SN;

// Terminal modeli adıyla değil içeriğiyle tanır: geometri STEP ve IGES alır (STEP "ISO-10303-21" ile başlar); ikili glTF "glTF" ile başlar.
export function modelBicimiBul(veri: Uint8Array): 'step' | 'iges' | 'glb' {
  const bas = String.fromCharCode(...veri.subarray(0, 32));
  if (bas.startsWith('glTF')) return 'glb';
  return bas.trimStart().startsWith('ISO-10303-21') ? 'step' : 'iges';
}
