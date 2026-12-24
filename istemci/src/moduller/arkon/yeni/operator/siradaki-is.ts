import { useQuery } from '@tanstack/react-query';
import type { IsTakibiCevabi, TakipAdimi } from '#paylasilan/sozlesme/is-takibi.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { tmiIsEmriId } from './kurallar.ts';
import type { Is } from './tipler.ts';

// Terminalin iş listesi yalnız bu istasyonun paketlerini taşır; emrin başka istasyondaki ve fasondaki adımları listede yoktur. Bir işin
// sırasının gelip gelmediğini bu yüzden sunucunun iş panosu söyler, liste sırası söylemez.
export type TakipOzeti = Pick<IsTakibiCevabi, 'isler' | 'emirler'>;
// adim null: iş bekliyor ama kendi rotasında açık adım görünmüyor (birleşen kol).
export interface BekleyenIs { no: string; adim: Pick<TakipAdimi, 'opNo' | 'ad' | 'fason'> | null }

const bitenIsler = (isler: readonly Is[]): ReadonlySet<number> =>
  new Set(isler.flatMap((x) => (x.state === 'done' ? [tmiIsEmriId(x.pkg)] : [])).filter((x) => x !== null));

function bekleyenIs(x: Is, takip: TakipOzeti, bitenler: ReadonlySet<number>): BekleyenIs | null {
  const id = tmiIsEmriId(x.pkg);
  const satir = id === null ? undefined : takip.isler.find((s) => s.isEmriId === id);
  if (satir === undefined || satir.sutun !== 'onceki') return null;
  const adimlar = takip.emirler.find((e) => e.emirId === satir.emirId)?.adimlar ?? [];
  const acik = adimlar.slice(0, Math.max(0, adimlar.findIndex((a) => a.isEmriId === id))).filter((a) => a.durum !== 'tamam');
  const beklenen = acik.find((a) => !bitenler.has(a.isEmriId));
  // Bu terminalde biten adım panoya sonraki okumada yansır; ardındaki iş o arada bekliyor sayılmaz.
  if (beklenen === undefined && acik.length > 0) return null;
  return { no: x.no, adim: beklenen ?? null };
}

// sira: geçilecek işin listedeki yeri, yoksa -1. bekleyen: önceki adımı bittiğinde sırası gelecek ilk iş.
// takip null (yetki ya da ağ yok) ya da iş panoda yok: sırası bilinmiyor, liste sırası geçerlidir.
export function siradakiIs(isler: readonly Is[], aktif: number, takip: TakipOzeti | null): { sira: number; bekleyen: BekleyenIs | null } {
  const bitenler = bitenIsler(isler);
  let bekleyen: BekleyenIs | null = null;
  for (const [i, x] of isler.entries()) {
    if (i === aktif || x.state !== 'queued') continue;
    const b = takip === null ? null : bekleyenIs(x, takip, bitenler);
    if (b === null) return { sira: i, bekleyen };
    bekleyen ??= b;
  }
  return { sira: -1, bekleyen };
}

// Ekrandaki başlamamış işin beklediği adım: iş listeden, kartla ya da açılışta kendiliğinden gelmiş olabilir.
export const ekrandakiBekleyen = (isler: readonly Is[], aktif: number, takip: TakipOzeti | null): BekleyenIs | null => {
  const x = isler[aktif];
  return takip === null || (x?.state !== 'queued' && x?.state !== 'setup') ? null : bekleyenIs(x, takip, bitenIsler(isler));
};

// Beklenen adım başta yazılır: dar satırda sondaki emir numarası kesilir, adım kesilmez.
export const beklenenAdimMetni = (b: BekleyenIs): string =>
  (b.adim === null ? 'Önceki adım' : `Op ${String(b.adim.opNo)} ${b.adim.ad}${b.adim.fason ? ' (fason)' : ''}`);
export const bekleyenIsMetni = (b: BekleyenIs): string => `${beklenenAdimMetni(b)} bekleniyor · ${b.no}`;

// Pano okuması pahalıdır: sayım iletileriyle değil dakikada bir ve ekrandaki işin durumu değişince okunur.
export function useSiraTakibi(istasyon: string | null, isDurumu: string): { takip: TakipOzeti | null; guncel: boolean } {
  const { data, isPlaceholderData } = useQuery({
    queryKey: ['arkon', 'terminal-sirasi', istasyon, isDurumu],
    queryFn: () => api.get<IsTakibiCevabi>(`/arkon/is-takibi?istasyon=${encodeURIComponent(istasyon!)}`),
    enabled: istasyon !== null,
    refetchInterval: 60_000,
    placeholderData: (onceki) => onceki,
    retry: false,
  });
  // guncel: ekrandaki işin bu durumu için okundu; yeni okuma gelene dek önceki pano gösterilir.
  return { takip: data ?? null, guncel: data !== undefined && !isPlaceholderData };
}
