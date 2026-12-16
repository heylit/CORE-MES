import { merkezDosyasiniKoy } from '../../../../ortak/cizim/cekirdek/cizim-merkezi.ts';
import { kmBagi } from './km-cizim.ts';
import type { Pkg, PkgFile } from './tipler.ts';

// Karar 732 a: dosyasız CORE taslağına sunucu malzemenin yayında PDF ve 3B modelini önerir. Öneri pakete hem paket açılınca hem
// gönderimden hemen önce (tek ve toplu) bu dosyadaki tek yolla girer; toplu gönderim paketi açmadığı için öneri yalnız açılışta
// uygulanınca dosyasız gidiyordu (4526).

type CizimPaketi = Partial<Pick<Pkg, 'from' | 'files' | 'malzemeCizimleri'>>;
export const cizimBekliyor = (p: CizimPaketi): boolean => p.from === 'tmi' && (p.files?.length ?? 0) === 0 && (p.malzemeCizimleri?.length ?? 0) > 0;

// Alınan dosyalar sırayla konur (önce PDF; birincil dosya PDF olur). Kalite Merkezi'ne bağsız planın balonları dosyasız resme aitti,
// düşer; bağlı plan (3701) kalır, bağı Kalite Merkezi resmindedir.
export function cizimliPaket(p: Pkg, dosyalar: readonly PkgFile[]): Pkg {
  let k: { files: PkgFile[]; primary: string | null } = { files: p.files, primary: p.primary };
  for (const f of dosyalar) k = merkezDosyasiniKoy(k, f);
  const ilk = k.files[0];
  if (!ilk) return p;
  const { malzemeCizimleri: _oneri, ...oneriSiz } = p;
  return {
    ...oneriSiz, files: k.files, primary: k.primary, ...(kmBagi(p) === null ? { plan: [], kmResim: null } : {}),
    partNo: p.partNo || ilk.name.replace(/\.[^.]+$/, ''),
  };
}

// Toplu gönder penceresi paketi, gönderimde alınacak dosyalar konmuş gibi değerlendirir; gönderimdeki denetimle aynı sonucu görür.
export function cizimOnizlemesi(p: Pkg): Pkg {
  if (!cizimBekliyor(p)) return p;
  return cizimliPaket(p, (p.malzemeCizimleri ?? []).map((o) => ({ kind: o.tip, name: o.ad, merkez: o.belgeId })));
}

// Bir toplu iş boyunca aynı belge merkezden bir kez alınır: aynı malzemenin onlarca paketi tek indirme yapar. İstekler sırayla gider
// (aynı anda en çok bir); hata alan belge o iş içinde yeniden denenmez.
export type MerkezAlici = (belgeId: number) => Promise<PkgFile>;
export function tekSeferlikAlici(al: MerkezAlici): MerkezAlici {
  const alinan = new Map<number, Promise<PkgFile>>();
  let sira: Promise<unknown> = Promise.resolve();
  return (belgeId) => {
    const onceki = alinan.get(belgeId);
    if (onceki) return onceki;
    const is = sira.then(() => al(belgeId), () => al(belgeId));
    sira = is.catch(() => undefined);
    alinan.set(belgeId, is);
    return is;
  };
}

export interface CizimAlimi { dosyalar: PkgFile[]; alinamayan: string[] }
export async function malzemeCiziminiAl(p: CizimPaketi, al: MerkezAlici): Promise<CizimAlimi> {
  const dosyalar: PkgFile[] = [], alinamayan: string[] = [];
  for (const o of p.malzemeCizimleri ?? []) {
    try { dosyalar.push(await al(o.belgeId)); } catch { alinamayan.push(o.ad); }
  }
  return { dosyalar, alinamayan };
}

// Gönderim: önerinin hepsi alınmadan paket dosyasız ya da yarım gitmez (4526 madde 2); alınamayan paket atlanır.
export async function gonderimIcinCizimle(p: Pkg, al: MerkezAlici): Promise<{ paket: Pkg } | { alinamayan: string[] }> {
  if (!cizimBekliyor(p)) return { paket: p };
  // İlk alınamayan belgede durulur: paket zaten gitmeyecek, kalan belge için merkeze istek atılmaz.
  const dosyalar: PkgFile[] = [];
  for (const o of p.malzemeCizimleri ?? []) {
    try { dosyalar.push(await al(o.belgeId)); } catch { return { alinamayan: [o.ad] }; }
  }
  return { paket: cizimliPaket(p, dosyalar) };
}

// Toplu sonuç iletisi: atlanan paketler adıyla; uzun listede ilk beşi ve kalan sayısı.
export function cizimsizMetni(adlar: readonly string[]): string {
  if (adlar.length === 0) return '';
  const ilk = adlar.slice(0, 5).join(', '), kalan = adlar.length - 5;
  return `${String(adlar.length)} iş atlandı: çizim alınamadı (${ilk}${kalan > 0 ? ` ve ${String(kalan)} iş daha` : ''})`;
}
