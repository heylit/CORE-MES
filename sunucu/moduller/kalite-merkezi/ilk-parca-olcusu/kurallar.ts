import type { KmIlkParcaOlcuDurumu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { olcumSonucu } from '../kurallar.ts';

export type OlcusuzOnayKipi = 'durdur' | 'sor' | 'gec';

export interface IlkParcaBalonu { id: number; no: number; nominal: string; kritik: boolean; alt: string | null; ust: string | null }
export interface IlkParcaResmi { balonlar: readonly IlkParcaBalonu[]; gruplar: readonly { balonlar: readonly number[]; operasyonlar: readonly number[] }[] }
export interface IlkParcaOlcumu { balonId: number; id: number; deger: string | null; nitel: 'gecer' | 'gecmez' | null; numuneOpNo: number | null; kisiId: number; zaman: string; kaynak: 'operator' | 'kalite' | 'cmm'; dustu: boolean }
export interface IlkParcaOlcuGirdisi {
  // Numune emrin kendi OP numarasını taşır; balon grubu ve plan operasyonun kimliğine bağlıdır. Kimliği bilinmeyen adımda operasyon boştur.
  opNo: number | null;
  operasyon: number | null;
  kurallar: readonly { ne: string; kapi?: boolean | undefined; balonlar: 'hepsi' | 'kritik' | readonly number[] }[];
  resimler: readonly IlkParcaResmi[];
  // Parçanın yürürlükteki rotasının operasyonları (kimlik).
  operasyonlar: readonly number[];
  olcumler: readonly IlkParcaOlcumu[];
  numuneBalonlari: readonly number[];
}
export interface IlkParcaOlcusu { durum: KmIlkParcaOlcuDurumu; beklenen: number; girilen: number; sinirDisi: number; olcenler: number[]; sonOlcumId: number | null }

const PLANSIZ: IlkParcaOlcusu = { durum: 'plansiz', beklenen: 0, girilen: 0, sinirDisi: 0, olcenler: [], sonOlcumId: null };

// Opa grup atanmışsa yalnız o grubun balonları, atanmamışsa resmin bütün balonları (terminalin planı da böyle kurulur, 3693).
export function opunBalonlari(resim: IlkParcaResmi, operasyon: number | null): IlkParcaBalonu[] {
  const atanan = operasyon === null ? [] : resim.gruplar.filter((g) => g.operasyonlar.includes(operasyon));
  if (atanan.length === 0) return [...resim.balonlar];
  const nolar = new Set(atanan.flatMap((g) => g.balonlar));
  return resim.balonlar.filter((b) => nolar.has(b.no));
}

function beklenenBalonlar(g: IlkParcaOlcuGirdisi): IlkParcaBalonu[] {
  const kapili = g.kurallar.filter((k) => k.ne === 'ilk' && k.kapi === true);
  const planli = g.resimler.flatMap((r) => opunBalonlari(r, g.operasyon)).filter((b) => kapili.some((k) =>
    k.balonlar === 'hepsi' || (k.balonlar === 'kritik' ? b.kritik : k.balonlar.includes(b.no))));
  if (planli.length > 0) return planli;
  // Numune, planın kümesini daraltmaz; yalnız planı ilk parçayı söylemeyen işte neyin ölçüleceğini o söyler.
  const numunede = new Set(g.numuneBalonlari);
  return g.resimler.flatMap((r) => r.balonlar).filter((b) => numunede.has(b.id));
}

// Ölçülecek balonlar ve sayılan son ölçümleri. `olcumler` emrin bu dönemdeki ölçümleridir (dönem sorguda kesilir). Uygunluk balonun bugünkü
// sınırından yeniden hesaplanır: sınır değiştiyse eski sonuç taşınmaz. Numunesiz ölçümün hangi opta yapıldığı yazılı değildir; balon birden çok
// opa düşüyorsa sayılmaz. Son ölçümü "yanlış yazım" diye düşürülen balon ölçülmemiştir: eski değer önceki parçanın olabilir.
export interface IlkParcaSatiri { balon: IlkParcaBalonu; son: (IlkParcaOlcumu & { uygun: boolean }) | null }
export function ilkParcaSatirlari(g: IlkParcaOlcuGirdisi): IlkParcaSatiri[] {
  const { opNo } = g;
  if (opNo === null) return [];
  const beklenen = beklenenBalonlar(g);
  const oplar = new Set([...g.operasyonlar, g.operasyon]);
  const tekOpta = new Set(g.resimler.flatMap((r) => {
    const sayac = new Map<number, number>();
    for (const op of oplar) for (const b of opunBalonlari(r, op)) sayac.set(b.id, (sayac.get(b.id) ?? 0) + 1);
    return [...sayac].filter(([, n]) => n === 1).map(([id]) => id);
  }));
  const son = new Map<number, IlkParcaOlcumu>();
  for (const o of g.olcumler) {
    if (o.numuneOpNo === null ? !tekOpta.has(o.balonId) : o.numuneOpNo !== opNo) continue;
    if (o.id > (son.get(o.balonId)?.id ?? 0)) son.set(o.balonId, o);
  }
  return beklenen.map((balon) => {
    const o = son.get(balon.id);
    if (o === undefined || o.dustu) return { balon, son: null };
    const sonuc = olcumSonucu(balon, { deger: o.deger ?? undefined, nitel: o.nitel ?? undefined });
    return { balon, son: 'ret' in sonuc ? null : { ...o, uygun: sonuc.uygun } };
  });
}

export function ilkParcaOlcuDurumu(g: IlkParcaOlcuGirdisi): IlkParcaOlcusu {
  const satirlar = ilkParcaSatirlari(g);
  if (satirlar.length === 0) return PLANSIZ;
  const sonlar = satirlar.flatMap((s) => (s.son === null ? [] : [s.son]));
  const sinirDisi = sonlar.filter((o) => !o.uygun).length;
  return {
    durum: sinirDisi > 0 ? 'sinirDisi' : sonlar.length < satirlar.length ? 'eksik' : 'tam',
    beklenen: satirlar.length, girilen: sonlar.length, sinirDisi, olcenler: [...new Set(sonlar.map((o) => o.kisiId))], sonOlcumId: enYeni(sonlar),
  };
}
export const enYeni = (olcumler: readonly { id: number }[]): number | null => (olcumler.length === 0 ? null : Math.max(...olcumler.map((o) => o.id)));

const AGIRLIK: Record<KmIlkParcaOlcuDurumu, number> = { sinirDisi: 3, eksik: 2, plansiz: 1, tam: 0 };
// Adımı verilmeyen karar emrin bütün bekleyenini kapatır: en ağır durum geçerlidir.
export function ilkParcaOlculeriBirlesik(olculer: readonly IlkParcaOlcusu[]): IlkParcaOlcusu {
  const ilk = olculer[0];
  if (ilk === undefined) return PLANSIZ;
  return olculer.slice(1).reduce((a, b) => ({
    durum: AGIRLIK[b.durum] > AGIRLIK[a.durum] ? b.durum : a.durum, beklenen: a.beklenen + b.beklenen, girilen: a.girilen + b.girilen,
    sinirDisi: a.sinirDisi + b.sinirDisi, olcenler: [...new Set([...a.olcenler, ...b.olcenler])],
    sonOlcumId: enYeni([a, b].flatMap((o) => (o.sonOlcumId === null ? [] : [{ id: o.sonOlcumId }]))),
  }), ilk);
}

export function olcuMetni(o: Pick<IlkParcaOlcusu, 'durum' | 'beklenen' | 'girilen' | 'sinirDisi'>): string {
  if (o.durum === 'plansiz') return 'Kontrol planında ilk parça ölçüsü yok';
  return [`${String(o.girilen)}/${String(o.beklenen)} ölçü girildi`, ...(o.sinirDisi > 0 ? [`${String(o.sinirDisi)} ölçü sınır dışı`] : [])].join(', ');
}

// Plansız iş durdurulmaz, yoksa sonsuza dek beklerdi: gerekçeyle geçer.
export const gerekceGerekliMi = (o: Pick<IlkParcaOlcusu, 'durum'>, kip: OlcusuzOnayKipi): boolean =>
  o.durum !== 'tam' && (kip === 'sor' || (kip === 'durdur' && o.durum === 'plansiz'));

export function onayEngeli(o: IlkParcaOlcusu, kip: OlcusuzOnayKipi, gerekce: string | null): { tur: 'gerekce' | 'durdur'; ileti: string } | null {
  if (o.durum === 'tam') return null;
  if (kip === 'durdur' && o.durum !== 'plansiz') {
    return { tur: 'durdur', ileti: `${olcuMetni(o)}: ilk parça onaylanamaz. Ölçüleri bu operasyonun ilk parça numunesine girin ya da ret verin.` };
  }
  return gerekceGerekliMi(o, kip) && gerekce === null ? { tur: 'gerekce', ileti: `${olcuMetni(o)}: onay için gerekçe yazın.` } : null;
}

export const RET_GEREKCESI = 'İlk parça reddi için gerekçe yazın.';
export const PERIYODIK_BEKLIYOR = 'Bekleyen parçalar periyodik numune kararını bekliyor; ilk parça kararıyla kapanmaz. Periyodik numuneyi karara bağlayın.';
export const PERIYODIK_SONRA = 'İlk parça onaylandı; parçalar periyodik numune kararına kadar bekler.';
