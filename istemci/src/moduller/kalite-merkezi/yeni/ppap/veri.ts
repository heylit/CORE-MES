import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PpapAcGovdesi, PpapAdayCevabi, PpapDosyaCevabi, PpapIcerikCevabi, PpapListeCevabi, PpapOgeGovdesi, PpapPswDurumu, PpapSecimGovdesi,
  PpapEkGovdesi, PpapMusteriCevabi, PpapPaketCevabi, PpapPaketGovdesi, PpapPaketListesiCevabi, PpapPaketPdfGovdesi, PpapPswAlanlariGovdesi,
  PpapMusteriKarariGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';

// PPAP dosyası (3975-1): liste, açılacak resimler ve tek dosya Kalite Merkezi uçlarından okunur; her komut dosyanın güncel hâlini döner.
export const ppapAnahtari = {
  kok: ['kalite-merkezi', 'ppap'] as const,
  liste: ['kalite-merkezi', 'ppap', 'liste'] as const,
  adaylar: ['kalite-merkezi', 'ppap', 'adaylar'] as const,
  dosya: (id: number) => ['kalite-merkezi', 'ppap', 'dosya', id] as const,
  icerik: (id: number, oge: number, surum: number) => ['kalite-merkezi', 'ppap', 'icerik', id, oge, surum] as const,
  paketler: (id: number) => ['kalite-merkezi', 'ppap', 'paketler', id] as const,
  musteriler: (ara: string) => ['kalite-merkezi', 'ppap', 'musteriler', ara] as const,
};

export const usePpapListesi = () => useQuery({ queryKey: ppapAnahtari.liste, queryFn: () => api.get<PpapListeCevabi>('/kalite-merkezi/ppap') });
export const usePpapAdaylari = (etkin: boolean) =>
  useQuery({ queryKey: ppapAnahtari.adaylar, queryFn: () => api.get<PpapAdayCevabi>('/kalite-merkezi/ppap/adaylar'), enabled: etkin });
export const usePpapDosyasi = (id: number | null) => useQuery({
  queryKey: ppapAnahtari.dosya(id ?? 0), queryFn: () => api.get<PpapDosyaCevabi>(`/kalite-merkezi/ppap/${String(id)}`), enabled: id !== null,
});

// 4206 D1a: öğe ayrıntısında o adımın gerçek verisi; yalnız içeriği olan öğede istenir.
// İçerik, istendiği andaki dosya sürümüyle birlikte durur: dosya ile içerik ayrı okunur, yeni sürüm eski içerikle eşleşse başkasının seçimi uyarısız silinirdi.
export const usePpapOgeIcerigi = (id: number, oge: number, surum: number, etkin: boolean) => useQuery({
  queryKey: ppapAnahtari.icerik(id, oge, surum),
  queryFn: async () => ({ ...await api.get<PpapIcerikCevabi>(`/kalite-merkezi/ppap/${String(id)}/ogeler/${String(oge)}/icerik`), surum }),
  enabled: etkin,
  // Dosya yenilenirken seçim ve yükleme yarıda kalmasın.
  placeholderData: keepPreviousData,
});

export type PpapKomutu =
  | { tur: 'ac'; govde: PpapAcGovdesi }
  | { tur: 'seviye'; id: number; seviye: number; surum: number }
  | { tur: 'psw'; id: number; durum: PpapPswDurumu; surum: number }
  | { tur: 'psw-alanlari'; id: number; govde: PpapPswAlanlariGovdesi }
  | { tur: 'gonder'; id: number; surum: number }
  | { tur: 'musteri-karari'; id: number; govde: PpapMusteriKarariGovdesi }
  | { tur: 'oge'; id: number; oge: number; govde: PpapOgeGovdesi };

const yolVeGovde = (k: PpapKomutu): [string, unknown] => {
  if (k.tur === 'ac') return ['/kalite-merkezi/ppap', k.govde];
  if (k.tur === 'seviye') return [`/kalite-merkezi/ppap/${String(k.id)}/seviye`, { seviye: k.seviye, surum: k.surum }];
  if (k.tur === 'psw') return [`/kalite-merkezi/ppap/${String(k.id)}/psw`, { durum: k.durum, surum: k.surum }];
  if (k.tur === 'psw-alanlari') return [`/kalite-merkezi/ppap/${String(k.id)}/psw-alanlari`, k.govde];
  if (k.tur === 'gonder') return [`/kalite-merkezi/ppap/${String(k.id)}/gonder`, { surum: k.surum }];
  if (k.tur === 'musteri-karari') return [`/kalite-merkezi/ppap/${String(k.id)}/musteri-karari`, k.govde];
  return [`/kalite-merkezi/ppap/${String(k.id)}/ogeler/${String(k.oge)}`, k.govde];
};

export function usePpapKomutu() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (k: PpapKomutu) => {
      const [yol, govde] = yolVeGovde(k);
      return tekrarKorumaliGonder((d) => api.post<PpapDosyaCevabi>(yol, govde,
        { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }));
    },
    onSuccess: (c) => { istemci.setQueryData(ppapAnahtari.dosya(c.dosya.id), c); },
    onSettled: () => { void istemci.invalidateQueries({ queryKey: ppapAnahtari.kok }); },
  });
}

// 4206 D1b: pakete girecek kaynak seçimi (7 yayın, 9 numuneler). Cevap öğenin yeni içeriğidir; dosyanın sürümü artar, dosya yeniden okunur.
export function usePpapSecimi(id: number, oge: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (govde: PpapSecimGovdesi) => tekrarKorumaliGonder((d) => api.post<PpapIcerikCevabi>(
      `/kalite-merkezi/ppap/${String(id)}/ogeler/${String(oge)}/secim`, govde,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSuccess: (c, g) => { istemci.setQueryData(ppapAnahtari.icerik(id, oge, g.surum), { ...c, surum: g.surum }); },
    onSettled: () => { void istemci.invalidateQueries({ queryKey: ppapAnahtari.dosya(id) }); void istemci.invalidateQueries({ queryKey: ppapAnahtari.liste }); },
  });
}

// 4206 D2c: ek öğesinin kanıt dosyaları. İçerik önce ortak dosya şeridiyle yüklenir, bağ bu komutla kurulur; cevap öğenin yeni içeriğidir.
export type PpapEkKomutu = { tur: 'ekle'; govde: PpapEkGovdesi } | { tur: 'kaldir'; ozet: string; surum: number };
export const ppapEkYolu = (id: number, oge: number, ozet?: string): string =>
  `/kalite-merkezi/ppap/${String(id)}/ogeler/${String(oge)}/ekler${ozet === undefined ? '' : `/${ozet}`}`;
export function usePpapEki(id: number, oge: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (k: PpapEkKomutu) => tekrarKorumaliGonder((d) => api.post<PpapIcerikCevabi>(
      k.tur === 'ekle' ? ppapEkYolu(id, oge) : `${ppapEkYolu(id, oge, k.ozet)}/kaldir`, k.tur === 'ekle' ? k.govde : { surum: k.surum },
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSuccess: (c, k) => {
      const surum = k.tur === 'ekle' ? k.govde.surum : k.surum;
      istemci.setQueryData(ppapAnahtari.icerik(id, oge, surum), { ...c, surum });
    },
    onSettled: () => { void istemci.invalidateQueries({ queryKey: ppapAnahtari.dosya(id) }); void istemci.invalidateQueries({ queryKey: ppapAnahtari.liste }); },
  });
}

// 4206 D3a: paket defteri (yeniden eskiye). Hazırlama dosyanın o anki içeriğini dondurur; cevap güncel listedir.
export const usePpapPaketleri = (id: number) => useQuery({
  queryKey: ppapAnahtari.paketler(id),
  queryFn: () => api.get<PpapPaketListesiCevabi>(`/kalite-merkezi/ppap/${String(id)}/paketler`),
});
export function usePaketHazirla(id: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (govde: PpapPaketGovdesi) => tekrarKorumaliGonder((d) => api.post<PpapPaketListesiCevabi>(
      `/kalite-merkezi/ppap/${String(id)}/paketler`, govde,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSuccess: (c) => { istemci.setQueryData(ppapAnahtari.paketler(id), c); },
    onSettled: () => { void istemci.invalidateQueries({ queryKey: ppapAnahtari.dosya(id) }); },
  });
}

// 4206 D3c: paketin PDF'i istemcide üretilir; içerik önce ortak dosya şeridiyle yüklenir, özet bu komutla pakete bir kez yazılır.
export const ppapPaketYolu = (id: number, no: number): string => `/kalite-merkezi/ppap/${String(id)}/paketler/${String(no)}`;
// 4206 D5: müşterinin imzalı PSW'si gönderilen paketin kaydından iner (okuma yetkisiyle).
export const musteriPswYolu = (id: number, no: number): string => `${ppapPaketYolu(id, no)}/musteri-psw`;
export const paketOku = (id: number, no: number): Promise<PpapPaketCevabi> => api.get<PpapPaketCevabi>(ppapPaketYolu(id, no));
export function usePaketPdfYaz(id: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: ({ no, govde }: { no: number; govde: PpapPaketPdfGovdesi }) => tekrarKorumaliGonder((d) => api.post<PpapPaketListesiCevabi>(
      `${ppapPaketYolu(id, no)}/pdf`, govde,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSuccess: (c) => { istemci.setQueryData(ppapAnahtari.paketler(id), c); },
    onError: () => { void istemci.invalidateQueries({ queryKey: ppapAnahtari.paketler(id) }); },
  });
}

// 4206 D4: PSW'nin müşterisi firma kartından aranır (yalnız aktif müşteriler, en çok 20); arama yazana açıktır.
export const usePpapMusterileri = (ara: string, etkin: boolean) => useQuery({
  queryKey: ppapAnahtari.musteriler(ara),
  queryFn: () => api.get<PpapMusteriCevabi>(`/kalite-merkezi/ppap/musteriler?${new URLSearchParams({ ara }).toString()}`),
  enabled: etkin,
});

// 4206 D4: son paketin elektronik onayı (ad, görev, zaman bir kez yazılır); PDF yalnız onaylı pakette üretilir.
export function usePaketOnayla(id: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (no: number) => tekrarKorumaliGonder((d) => api.post<PpapPaketListesiCevabi>(
      `${ppapPaketYolu(id, no)}/onayla`, {},
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSuccess: (c) => { istemci.setQueryData(ppapAnahtari.paketler(id), c); },
    onError: () => { void istemci.invalidateQueries({ queryKey: ppapAnahtari.paketler(id) }); },
  });
}
