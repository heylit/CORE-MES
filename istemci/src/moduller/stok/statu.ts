import { useQuery } from '@tanstack/react-query';
import type { Hareket } from '#paylasilan/sozlesme/stok.ts';
import type { Statu, StatulerCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import { api } from '../../ortak/veri/api.ts';

// 4660 (kart 2, b): ara stok ham malzemesiyle okunur; başlık bugünkü gibi malzemenin adıdır. Yanında hangi adımın bittiğini söyleyen
// rozet ("OP 10 ✓ Torna (CNC) bitti", dar ekranda "OP 10 ✓"), altında sönük hangi ürün için olduğu ("ORN Flanş A için"), emir no
// ve rota harfi. Rota harfi yalnız aynı malzeme ve ürünün birden çok rotası varken yazılır. Aynı HM farklı mamüllerde ve aynı
// mamülün farklı revizyonlarında yine ayrı statüdür.
export interface AraStok { urun: string | null; rozet: string; rota: string | null }
type StatuParcasi = Pick<Statu, 'ad' | 'malzemeNo' | 'urunKodu' | 'urunAd' | 'revizyon'>;
export function araStok(s: StatuParcasi, rotaCok = false): AraStok {
  const op = /^(OP\s*\d+)\s*(.*)$/.exec(s.ad);
  const no = op?.[1] ?? null;
  const ad = (op?.[2] ?? s.ad).trim();
  return {
    urun: s.urunAd ?? s.urunKodu,
    rozet: no === null ? `✓ ${ad} bitti` : ad === '' ? `${no} ✓ bitti` : `${no} ✓ ${ad} bitti`,
    rota: rotaCok && s.revizyon !== null ? `Rota ${s.revizyon}` : null,
  };
}
// Sönük alt satır: "<ürün> için · Rota B"; satır kendi ürün adını ve emrini verebilir (sepet satırı).
export const urunSatiri = (a: AraStok, urun: string | null = a.urun, ...ekler: (string | null | undefined)[]): string | null => {
  const s = [urun === null ? null : `${urun} için`, ...ekler, a.rota].filter((x): x is string => typeof x === 'string' && x !== '').join(' · ');
  return s === '' ? null : s;
};
// Tek satırlık yerler (seçim listesi, not, CSV) malzemenin yanında durur: adım başta, çünkü uzun adın sonuna yazılan gözden kaçar
// (kullanıcı 21.12 10:46); ardından hangi ürün için.
export const statuEtiketi = (s: StatuParcasi, rotaCok = false): string => {
  const a = araStok(s, rotaCok);
  return [a.rozet, urunSatiri(a)].filter((x): x is string => x !== null).join(' · ');
};
// Birden çok rotası olan malzeme ve ürün çiftleri: yalnız onlarda rota harfi yazılır.
export function cokRotalilar(statuler: readonly StatuParcasi[]): (s: StatuParcasi) => boolean {
  const harfler = new Map<string, Set<string | null>>();
  for (const s of statuler) {
    const k = `${s.malzemeNo}\u0000${s.urunKodu ?? ''}`;
    harfler.set(k, (harfler.get(k) ?? new Set()).add(s.revizyon));
  }
  return (s) => (harfler.get(`${s.malzemeNo}\u0000${s.urunKodu ?? ''}`)?.size ?? 0) > 1;
}

function useStatuler(): Statu[] {
  const q = useQuery({ queryKey: ['stok', 'statuler'], queryFn: () => api.get<StatulerCevabi>('/stok/statuler'), staleTime: 60_000, retry: false });
  return q.data?.statuler ?? [];
}

// Statü tanımı Reçete ve Rota'nındır (#1108); stok yalnız kimliği tutar ve adları kendi ucundan verir (depocunun reçete-rota yetkisi yok). İstek düşerse kimlikle gösterilir.
export function useStatuAdi(): (id: number | null) => string {
  const statuler = useStatuler();
  const cok = cokRotalilar(statuler);
  const adlar = new Map(statuler.map((s) => [s.id, statuEtiketi(s, cok(s))]));
  return (id) => (id === null ? 'Serbest' : adlar.get(id) ?? `Statü #${id}`);
}

// Ekranda ürün başlığı, rozet ve sönük ham satırı için parçalar; serbest stokta ve okunamayan statüde null.
export function useAraStok(): (id: number | null) => AraStok | null {
  const statuler = useStatuler();
  const cok = cokRotalilar(statuler);
  const parcalar = new Map(statuler.map((s) => [s.id, araStok(s, cok(s))]));
  return (id) => (id === null ? null : parcalar.get(id) ?? null);
}

// Malzemenin kendi sayfasında statü satırları hangi mamül ve OP için olduklarıyla ayrılır: üstte biten adım · ürün için, altta rota.
// Malzeme no yazılmaz; sayfanın malzemesidir.
export function useStatuParcalari(): (id: number) => { ana: string; alt: string | null } {
  const statuler = useStatuler();
  const harita = new Map(statuler.map((s) => [s.id, s]));
  return (id) => {
    const s = harita.get(id);
    if (!s) return { ana: `Statü #${id}`, alt: null };
    const a = araStok(s);
    return { ana: [a.rozet, urunSatiri(a)].filter((x): x is string => x !== null).join(' · '), alt: s.revizyon === null ? null : `Rota ${s.revizyon}` };
  };
}

// Hareketin statü değişimi: ikisi de serbestse boş; aynıysa tek ad; değiştiyse "kaynak → hedef".
export function hareketStatusu(h: Pick<Hareket, 'kaynakStatuId' | 'hedefStatuId'>, ad: (id: number | null) => string): string | null {
  if (h.kaynakStatuId === null && h.hedefStatuId === null) return null;
  if (h.kaynakStatuId === h.hedefStatuId) return ad(h.kaynakStatuId);
  return `${ad(h.kaynakStatuId)} → ${ad(h.hedefStatuId)}`;
}
