import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FormAraCevabi, TasarimRolleriCevabi, FormAyariCevabi, KategorilerCevabi, KayitBaglami, KayitCevabi, KayitListesiCevabi, NumaraCevabi, SablonListesiCevabi, SablonTasarimCevabi, TemelSablonlarCevabi, YayinlanmisSablonCevabi } from '#paylasilan/sozlesme/formlar.ts';
import type { DisKaynakAyrintisi, DisKaynaklarCevabi } from '#paylasilan/sozlesme/dis-kaynak.ts';
import type { YonetimBelgeleriCevabi, YonetimBelgesiAyrintisi, YonetimSecenekleri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';

export const useSablonlar = (etkin = true) => useQuery({ queryKey: anahtarlar.sablonlar, queryFn: () => api.get<SablonListesiCevabi>('/formlar/sablonlar'), enabled: etkin });
export const useYayinlanmisSablon = (id: number) =>
  useQuery({ queryKey: anahtarlar.sablon(id), queryFn: () => api.get<YayinlanmisSablonCevabi>(`/formlar/sablonlar/${String(id)}`) });
export const useTasarimListesi = (etkin = true) => useQuery({ queryKey: anahtarlar.tasarimListesi, queryFn: () => api.get<SablonListesiCevabi>('/formlar/tasarim'), enabled: etkin });
// Formun içindeki yazıda arama sunucudadır: listede içerik yoktur. Tek harfte aranmaz.
export const useFormAra = (q: string, etkin = true) => useQuery({
  queryKey: anahtarlar.ara(q), queryFn: () => api.get<FormAraCevabi>(`/formlar/ara?q=${encodeURIComponent(q.slice(0, 60))}`), enabled: etkin && q.length >= 2,
  placeholderData: (onceki) => (q.length >= 2 ? keepPreviousData(onceki) : undefined),
});
// 4102-4: temel şablon aileleri sunucuda sabittir; oturum boyunca değişmez.
export const useTemelSablonlar = () => useQuery({
  queryKey: anahtarlar.temelSablonlar,
  queryFn: () => api.get<TemelSablonlarCevabi>('/formlar/tasarim/temel-sablonlar'),
  staleTime: Infinity,
});

// 4102-3: yayınlanmış revizyon değişmez; bir kez okunan önbellekte kalır.
export const useRevizyon = (id: number, revId: number | null) => useQuery({
  queryKey: anahtarlar.revizyon(id, revId ?? 0),
  queryFn: () => api.get<YayinlanmisSablonCevabi>(`/formlar/tasarim/${String(id)}/revizyonlar/${String(revId)}`),
  enabled: revId !== null,
  staleTime: Infinity,
});

export const useTasarim = (id: number | null) => useQuery({
  queryKey: anahtarlar.tasarim(id ?? 0),
  queryFn: () => api.get<SablonTasarimCevabi>(`/formlar/tasarim/${String(id)}`),
  enabled: id !== null,
});
// Şablonun dolduran ve onaylayan rolleri rol kimliğiyle tutulur; tasarlayıcı rol adlarını buradan okur.
export const useRoller = (etkin = true) => useQuery({ queryKey: anahtarlar.roller, queryFn: () => api.get<TasarimRolleriCevabi>('/formlar/tasarim/roller'), enabled: etkin });
export const useKayitlar = (sablonId: number | null, durum: string | null) => useQuery({
  queryKey: anahtarlar.kayitlar(sablonId, durum),
  queryFn: () => {
    const p = new URLSearchParams();
    if (sablonId !== null) p.set('sablonId', String(sablonId));
    if (durum !== null) p.set('durum', durum);
    const q = p.toString();
    return api.get<KayitListesiCevabi>(`/formlar/kayitlar${q === '' ? '' : `?${q}`}`);
  },
});
export const useKayit = (id: number) => useQuery({ queryKey: anahtarlar.kayit(id), queryFn: () => api.get<KayitCevabi>(`/formlar/kayitlar/${String(id)}`) });
// Kayda bağlı formlar: başka modülün kaydından açılmış formlar, en yeni önce.
export const useBaglamKayitlari = (b: KayitBaglami, etkin = true) => useQuery({
  queryKey: anahtarlar.baglamKayitlari(b.tur, b.tur === 'ncr' ? b.kimlik : b.id),
  enabled: etkin,
  queryFn: () => api.get<KayitListesiCevabi>(`/formlar/kayitlar?${new URLSearchParams({ baglamTur: b.tur, ...(b.tur === 'ncr' ? { baglamKimlik: b.kimlik } : { baglamId: String(b.id) }) }).toString()}`),
});
// 4102: bölümler (doldurma tarafı da okur), sıradaki numara ve şirket öneki (tasarımcı).
export const useKategoriler = (etkin = true) => useQuery({ queryKey: anahtarlar.kategoriler, queryFn: () => api.get<KategorilerCevabi>('/formlar/kategoriler'), enabled: etkin });
export const useSiradakiNo = (kategoriId: number | null) => useQuery({
  queryKey: anahtarlar.siradakiNo(kategoriId ?? 0),
  queryFn: () => api.get<NumaraCevabi>(`/formlar/tasarim/siradaki-no?kategoriId=${String(kategoriId)}`),
  enabled: kategoriId !== null,
});
// Telefon profilinde yalnız prosedür ve talimatların listesi ve bilgileri okunur (4886, ADR 0003); sunucunun kapattığı uç çağrılmaz.
export const useTelefonProfili = (): boolean => useOturum().data?.cihazProfili === 'telefon';
// 4886 D4a: prosedür, talimat ve öteki yönetim belgeleri. Kaydı Belge Merkezi tutar; ekranı formlarla aynı kütüphanededir.
export const useBelgeler = (etkin = true) => useQuery({ queryKey: anahtarlar.belgeler, queryFn: () => api.get<YonetimBelgeleriCevabi>('/yonetim-belgeleri'), enabled: etkin });
export const useBelge = (id: number) => useQuery({ queryKey: anahtarlar.belge(id), queryFn: () => api.get<YonetimBelgesiAyrintisi>(`/yonetim-belgeleri/${String(id)}`) });
export const useBelgeSecenekleri = (etkin = true) => useQuery({ queryKey: anahtarlar.belgeSecenekleri, queryFn: () => api.get<YonetimSecenekleri>('/yonetim-belgeleri/secenekler'), enabled: etkin });
// 4886 D4b: mevzuat ve standart; tam metin tutulmaz, resmî sayfanın adresi ve kontrolleri vardır.
export const useDisKaynaklar = (etkin = true) => useQuery({ queryKey: anahtarlar.disKaynaklar, queryFn: () => api.get<DisKaynaklarCevabi>('/dis-kaynaklar'), enabled: etkin });
export const useDisKaynak = (id: number) => useQuery({ queryKey: anahtarlar.disKaynak(id), queryFn: () => api.get<DisKaynakAyrintisi>(`/dis-kaynaklar/${String(id)}`) });

export const useFormAyari = () => useQuery({ queryKey: anahtarlar.ayar, queryFn: () => api.get<FormAyariCevabi>('/formlar/tasarim/ayar') });
