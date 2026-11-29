import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MalzemeBelgeleriCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { GeometriModelListeCevabi, GeometriModelSatiri } from '#paylasilan/sozlesme/geometri.ts';
import type { TalimatSahneleriCevabi, TalimatSahnesiKaydetGovdesi, UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import { api, ApiHatasi, hataIletisi, OTURUM_BITTI } from '../../../../ortak/veri/api.ts';
import { DosyaHatasi } from '../../../belge-merkezi/disari.ts';
import { StudyoHatasi } from './kurallar.ts';
import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { revizyonEki } from '../sartnameler/veri.ts';

// Talimat sahnesinin okuma ve yazması (3209 a): rota uçları; model listesi ve dosyası geometri uçlarıdır (geometri.oku ister).

const KOK = ['recete-rota', 'yeni', 'talimat-sahnesi'] as const;
export const anahtarlar = {
  sahneler: (urunId: number, opNo: number, revizyonId: number | null) => [...KOK, 'sahneler', urunId, opNo, revizyonId] as const,
  modeller: (urunId: number) => [...KOK, 'modeller', urunId] as const,
  dosya: (revizyonId: number) => [...KOK, 'dosya', revizyonId] as const,
  teknikResimler: (urunId: number) => [...KOK, 'teknik-resimler', urunId] as const,
};

export const useSahneler = (urunId: number, opNo: number, revizyonId: number | null) => useQuery({
  queryKey: anahtarlar.sahneler(urunId, opNo, revizyonId),
  queryFn: () => api.get<TalimatSahneleriCevabi>(`/rota/urunler/${String(urunId)}/talimatlar/${String(opNo)}/sahneler${revizyonEki(revizyonId)}`),
});

export function useSahneKaydet(urunId: number, revizyonId: number | null) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (g: TalimatSahnesiKaydetGovdesi) =>
      api.post<TalimatSahneleriCevabi>(`/rota/urunler/${String(urunId)}/talimat-sahnesi-kaydet`, revizyonId === null ? g : { ...g, revizyonId },
        { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (c, g) => { istemci.setQueryData(anahtarlar.sahneler(urunId, g.opNo, revizyonId), c); },
  });
}

// Ürünün yayındaki 3B modelleri: geometri listesi ürünün koduyla aranır, yalnız bu ürünün satırları alınır.
export const useUrunModelleri = (urunId: number) => useQuery({
  queryKey: anahtarlar.modeller(urunId),
  queryFn: async (): Promise<GeometriModelSatiri[]> => {
    const urun = await api.get<UrunRevizyonlariCevabi>(`/rota/urunler/${String(urunId)}`);
    const kod = urun.urun.stokKodu;
    if (kod === null) return [];
    const q = new URLSearchParams({ ara: kod, sayfaBoyu: '100' });
    const c = await api.get<GeometriModelListeCevabi>(`/geometri/modeller?${q.toString()}`);
    return c.satirlar.filter((s) => s.malzemeNo === urunId && s.yayinda);
  },
});

async function ikiliOku(yol: string, sinyal: AbortSignal): Promise<Uint8Array> {
  const c = await fetch(`/api${yol}`, { credentials: 'include', signal: sinyal });
  if (!c.ok) {
    if (c.status === 401) window.dispatchEvent(new CustomEvent(OTURUM_BITTI));
    throw new ApiHatasi(c.status, null);
  }
  return new Uint8Array(await c.arrayBuffer());
}

export const useModelDosyasi = (revizyonId: number | null) => useQuery({
  queryKey: anahtarlar.dosya(revizyonId ?? 0),
  enabled: revizyonId !== null,
  queryFn: ({ signal }) => ikiliOku(`/geometri/modeller/${String(revizyonId)}/dosya`, signal),
  staleTime: Infinity,
  retry: false,
});

// 3846 Teknik resim sekmesi: ürünün (malzeme kartının) Belge Merkezi belgeleri ve seçilen revizyonun dosyası. Belge Merkezi okuma
// yetkisi (sayfa.cizimler, belge-merkezi.oku ya da malzemeler.yaz) yoksa sunucu reddeder; sekme nedenini yazar.
export const useTeknikResimler = (urunId: number, acik: boolean) => useQuery({
  queryKey: anahtarlar.teknikResimler(urunId),
  enabled: acik,
  queryFn: () => api.get<MalzemeBelgeleriCevabi>(`/cizimler/malzemeler/${String(urunId)}/belgeler`),
  retry: false,
});

export const teknikResimDosyasi = (belgeId: number, revizyonId: number, sinyal?: AbortSignal): Promise<Uint8Array> =>
  ikiliOku(`/cizimler/${String(belgeId)}/revizyonlar/${String(revizyonId)}/dosya`, sinyal ?? new AbortController().signal);

// Stüdyo ve dosya yükleme hatalarının iletisi olduğu gibi; sunucu ve ağ hataları ortak iletiyle (hataIletisi düz Error iletisini göstermez).
export const studyoHataIletisi = (h: unknown, yedek: string): string =>
  (h instanceof StudyoHatasi || h instanceof DosyaHatasi ? h.message : hataIletisi(h, yedek));
