import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LISTE_DEGISTI_NEDENI, listeIsteyenler, type DurakIsi, type SevkDuragi } from '#paylasilan/sevk-duragi.ts';
import type { EksikListelerCevabi, KontrolDoldurma, KontrolKaydi, KontrolListesiCevabi, KontrolMaddeleriCevabi, KontrolMaddeleriGovdesi, KontrolMaddesi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { korumaliPost } from './korumali-post.ts';

// 4935 (SVK-6 a): sevkiyat kontrol listesi. Maddeleri şirket tanımlar; madde yokken hiçbir ekranda görünmez. Teslimi durdurmaz.
export const useGunKontrolu = (gun: string, etkin = true) =>
  useQuery({ queryKey: anahtarlar.kontrolListesi(gun), enabled: etkin, queryFn: () => api.get<KontrolListesiCevabi>(`/sevkiyat/kontrol-listesi?baslangic=${gun}&bitis=${gun}`) });
export const useKontrolMaddeleri = () =>
  useQuery({ queryKey: anahtarlar.kontrolMaddeleri, queryFn: () => api.get<KontrolMaddeleriCevabi>('/sevkiyat/kontrol-maddeleri') });
export const useEksikListeler = (etkin = true) =>
  useQuery({ queryKey: anahtarlar.eksikListeler, enabled: etkin, queryFn: () => api.get<EksikListelerCevabi>('/sevkiyat/kontrol-listesi/eksikler') });

export function useKontrolMaddeleriKomutu() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (govde: KontrolMaddeleriGovdesi) => korumaliPost<KontrolMaddeleriCevabi>('/sevkiyat/kontrol-maddeleri', govde),
    onSettled: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.kontrol }); },
  });
}
export interface KontrolHedefi { isIdleri: readonly number[]; kalemIdleri: readonly number[] }
export function useKontrolKaydi() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: ({ hedef, doldurma }: { hedef: KontrolHedefi; doldurma: KontrolDoldurma }) => korumaliPost<{ kaydedildi: true }>('/sevkiyat/kontrol-listesi', { ...hedef, ...doldurma }),
    // Maddeler ya da durak değiştiği için reddedilen kayıtta da güncel liste okunur.
    onSettled: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.kontrol }); },
  });
}
export const listeDegistiMi = (h: unknown): boolean => h instanceof ApiHatasi && (h.govde.ayrinti as { neden?: string } | null | undefined)?.neden === LISTE_DEGISTI_NEDENI;

// bekliyor: doldurulmamış, mal henüz teslim edilmemiş. listesiz: doldurulmadan teslim edilmiş. null: durakta liste sorulmaz.
export interface DurakListesi { isIdleri: number[]; durum: 'bekliyor' | 'listesiz' | 'eksik' | 'tam'; eksik: number; kayit: KontrolKaydi | null }
export function durakListesi<I extends DurakIsi>(durak: Pick<SevkDuragi<I>, 'alis' | 'isler'>, c: KontrolListesiCevabi | undefined): DurakListesi | null {
  const isIdleri = listeIsteyenler(durak).map((i) => i.id);
  if (c === undefined || isIdleri.length === 0) return null;
  const durumlar = isIdleri.map((id) => c.durumlar.find((d) => d.isId === id));
  const kayitlar = durumlar.flatMap((d) => (d?.kayit ? [d.kayit] : [])).sort((a, b) => (a.zaman < b.zaman ? 1 : -1));
  const eksik = Math.max(0, ...durumlar.map((d) => d?.eksik ?? 0));
  const sonuc = (durum: DurakListesi['durum']): DurakListesi => ({ isIdleri, durum, eksik, kayit: kayitlar[0] ?? null });
  if (durumlar.some((d) => d?.durum === 'listesiz')) return sonuc('listesiz');
  // Bütün maddeler kaldırıldıysa doldurulacak liste yoktur: kaydı olmayan durak beklemez.
  if (durumlar.some((d) => d === undefined)) return c.maddeler.length > 0 ? sonuc('bekliyor') : null;
  return sonuc(eksik > 0 ? 'eksik' : 'tam');
}
export function listeRozeti(l: { durum: DurakListesi['durum']; eksik: number }): { ton: RozetTonu; metin: string } {
  if (l.durum === 'tam') return { ton: 'tamam', metin: 'Kontrol listesi tamam' };
  if (l.durum === 'eksik') return { ton: 'uyari', metin: `Kontrol listesinde ${String(l.eksik)} eksik` };
  return l.durum === 'bekliyor' ? { ton: 'uyari', metin: 'Kontrol listesi bekliyor' } : { ton: 'hata', metin: 'Kontrol listesi yok' };
}

// Kayıtta işaretlenmiş maddelerin bugünkü listedeki karşılığı; metni değişen madde işaretsiz gelir.
export const kayittanIsaretler = (maddeler: readonly KontrolMaddesi[], kayit: KontrolKaydi | null): number[] => {
  const isaretli = new Set((kayit?.maddeler ?? []).filter((m) => m.isaretli).map((m) => m.metin));
  return maddeler.filter((m) => isaretli.has(m.metin)).map((m) => m.id);
};
