// Modülün sunucu çağrıları. Yazma komutu dönen gün planını önbelleğe koyar; ekran yeniden sormaz.
import { createElement, Fragment, useMemo } from 'react';
import { keepPreviousData, useIsMutating, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AracCevabi, AracGovdesi, AracSecimiCevabi, ElleKalemGovdesi, YerGovdesi, AracGuncelleGovdesi, AraclarCevabi, AramaCevabi, KonumOnerisiCevabi, BekleyenBolCevabi, BekleyenBolGovdesi, BekleyenlerCevabi, DagitGovdesi, FirmaAramaCevabi, GunPlaniCevabi, Is, IsCevabi, IsDurumuGovdesi, IsGovdesi, IsGuncelleGovdesi, IseCevirGovdesi,
  KaydetGovdesi, KalemCevabi, NoktaCevabi, NoktaGovdesi, NoktaGuncelleGovdesi, NoktalarCevabi, SerbestBirakCevabi, SerbestBirakGovdesi, Tasima, TekRotaCevabi,
  SoforKimligiDurumu, TrafikCevabi, SevkiyatIsi, SevkiyatIsleriCevabi, AracaVerGovdesi, SeferGovdesi, SoforlerCevabi, TumIslerCevabi, HaftaCevabi, PlanaAlCevabi, PlanaAlGovdesi, BelgeNolariCevabi, BelgeNolariGovdesi, DurakPaletiGovdesi,
} from '#paylasilan/sozlesme/sevkiyat.ts';
import type { IrsaliyeGonderimDurumuCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { DepoCikisCevabi } from '#paylasilan/sozlesme/stok.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useFazlaSevkOnayi } from './FazlaSevkOnayi.tsx';
import { korumaliPost } from './korumali-post.ts';
import { useCikisListesi } from './KontrolListesi.tsx';
import { tasimaGovdesi } from './hafta-gorunumu.ts';
import { aracaVerGovdesi } from './arac-paneli.ts';
import { aractanAlinmis } from './rota-duzeni.ts';

export const useGunPlani = (tarih: string) =>
  useQuery({ queryKey: anahtarlar.gunPlani(tarih), queryFn: () => api.get<GunPlaniCevabi>(`/sevkiyat/planlar/${tarih}`) });
const noktalariGetir = () => api.get<NoktalarCevabi>('/sevkiyat/noktalar');
export const useNoktalar = () =>
  useQuery({ queryKey: anahtarlar.noktalar, queryFn: noktalariGetir, select: (c) => c.noktalar });
// Fabrikanın konumu Sistem Ayarları'ndan mı geliyor (aynı istek, ayrı seçim).
export const useFabrikaAyardan = () =>
  useQuery({ queryKey: anahtarlar.noktalar, queryFn: noktalariGetir, select: (c) => c.fabrikaAyardan }).data ?? false;
// 2133-2 a: noktası açılamayan (koordinatı olmayan) aktif firmalar; aynı istek, ayrı seçim.
export const useKonumsuzFirmalar = () =>
  useQuery({ queryKey: anahtarlar.noktalar, queryFn: noktalariGetir, select: (c) => c.konumsuzFirmalar ?? [] }).data ?? [];
// 2133-3 a: konumsuz firmanın adresinden çevrimdışı dizinde aranacak metin; yalnız okur.
export const useKonumOnerisi = (firmaId: number | null) =>
  useQuery({
    queryKey: ['sevkiyat', 'konum-onerisi', firmaId], enabled: firmaId !== null, staleTime: 60_000,
    queryFn: () => api.get<KonumOnerisiCevabi>(`/sevkiyat/noktalar/konum-onerisi?firmaId=${firmaId}`),
  });
export const useAraclar = () =>
  useQuery({ queryKey: anahtarlar.araclar, queryFn: () => api.get<AraclarCevabi>('/sevkiyat/araclar') });
export const useTrafik = (tarih: string, dakika: number, etkin: boolean) =>
  useQuery({
    queryKey: anahtarlar.trafik(tarih, dakika), enabled: etkin, staleTime: Infinity,
    queryFn: () => api.get<TrafikCevabi>(`/sevkiyat/trafik?tarih=${tarih}&dakika=${dakika}`),
  });
export const useTekRota = (sorgu: string | null) =>
  useQuery({
    queryKey: anahtarlar.tekRota(sorgu ?? ''), enabled: sorgu !== null, placeholderData: (onceki) => onceki,
    queryFn: () => api.get<TekRotaCevabi>(`/sevkiyat/tek-rota?${sorgu}`),
  });
export const useAdresArama = (metin: string) =>
  useQuery({
    queryKey: anahtarlar.arama(metin), enabled: metin.trim().length > 0, staleTime: 60_000,
    queryFn: () => api.get<AramaCevabi>(`/sevkiyat/arama?metin=${encodeURIComponent(metin.trim())}`),
  });

// Bağlanacak firma: müşteri ve tedarikçiler finanstan gelir; boş metin ilk firmaları getirir.
export const useFirmaArama = (metin: string, etkin: boolean) =>
  useQuery({
    queryKey: anahtarlar.firmalar(metin.trim()), enabled: etkin, staleTime: 30_000, placeholderData: (onceki) => onceki,
    queryFn: () => api.get<FirmaAramaCevabi>(`/sevkiyat/firmalar?metin=${encodeURIComponent(metin.trim())}`),
  });

export type PlanKomutu =
  | { tur: 'dagit' | 'yerlestir'; govde: DagitGovdesi }
  | { tur: 'kaydet'; govde: KaydetGovdesi }
  | { tur: 'onayla' | 'onayi-kaldir'; govde: { surum: number } };

// Plan değişince onu gösteren öteki ekranlar da yenilenir.
function usePlanYazildi(tarih: string) {
  const istemci = useQueryClient();
  return (plan: GunPlaniCevabi) => {
    istemci.setQueryData(anahtarlar.gunPlani(tarih), plan);
    void istemci.invalidateQueries({ queryKey: ['sevkiyat', 'hafta'] });
    // G7: onay (ve kaldırılması) işlerin kalemlerini depoya düşürür ya da geri alır, dağıtım ve kayıt işin aracını değiştirir; Yükle adımı
    // eski "Hazır değil"i, Sevkiyat işleri eski aracı göstermesin.
    void istemci.invalidateQueries({ queryKey: ['sevkiyat', 'tum-isler'] });
  };
}
// Yalnız kimlik, ad ve o gün izinli ya da raporlu olup olmadığı gelir.
export const useSoforler = (tarih: string, etkin: boolean) =>
  useQuery({ queryKey: anahtarlar.soforler(tarih), enabled: etkin, staleTime: 60_000, queryFn: () => api.get<SoforlerCevabi>(`/sevkiyat/soforler?tarih=${tarih}`) });
// 5416: depodan araçla gönderim; araçların o günkü durumu, araçtaki işler ve şoförler. Gün değişirken eski liste yerinde kalır, gönderim beklenir.
export const useAracSecimi = (tarih: string, etkin: boolean) =>
  useQuery({ queryKey: anahtarlar.aracSecimi(tarih), enabled: etkin, staleTime: 0, gcTime: 0, placeholderData: keepPreviousData, queryFn: () => api.get<AracSecimiCevabi>(`/sevkiyat/planlar/${tarih}/arac-secimi`) });
export type SeferKomutu = { tur: 'sofor'; govde: SeferGovdesi } | { tur: 'yola-cikti' | 'yola-cikisi-geri-al' | 'onayla' | 'onayi-kaldir' | 'yeni-sefer' | 'yeni-seferi-kaldir'; govde: { surum: number } };
export function useSeferKomutu(tarih: string, aracId: number) {
  const yazildi = usePlanYazildi(tarih);
  return useMutation({
    mutationFn: (komut: SeferKomutu) => korumaliPost<GunPlaniCevabi>(`/sevkiyat/planlar/${tarih}/araclar/${String(aracId)}/${komut.tur}`, komut.govde),
    onSuccess: yazildi,
  });
}
// Araca ver penceresi: dönen araca basılınca seferi açılır, iş ikinci basışta verilir ki yarım kalan iki adım olmasın.
export function useYeniSefer(tarih: string) {
  const yazildi = usePlanYazildi(tarih);
  return useMutation({
    mutationFn: ({ aracId, surum }: { aracId: number; surum: number }) => korumaliPost<GunPlaniCevabi>(`/sevkiyat/planlar/${tarih}/araclar/${String(aracId)}/yeni-sefer`, { surum }),
    onSuccess: yazildi,
  });
}

export function usePlanKomutu(tarih: string) {
  const yazildi = usePlanYazildi(tarih);
  return useMutation({
    mutationFn: (komut: PlanKomutu) => (komut.tur === 'onayla' || komut.tur === 'onayi-kaldir' ? korumaliPost<GunPlaniCevabi> : api.post<GunPlaniCevabi>)(`/sevkiyat/planlar/${tarih}/${komut.tur}`, komut.govde),
    onSuccess: yazildi,
  });
}

// 5104: seçilen işler tek istekte araca girer (aracId null: dağıtılır). Siparişi aşan kalem önce sorulur; vazgeçilirse null döner, hiçbir
// şey yazılmamıştır. Çağıran `pencere`yi çizer.
export function useAracaVer() {
  const istemci = useQueryClient();
  const { sor, pencere } = useFazlaSevkOnayi();
  const komut = useMutation({
    mutationFn: ({ tarih, govde }: { tarih: string; govde: AracaVerGovdesi }) =>
      sor((fazlaOnayi) => korumaliPost<GunPlaniCevabi>(`/sevkiyat/planlar/${tarih}/araca-ver`, { ...govde, ...(fazlaOnayi ? { fazlaOnayi } : {}) })),
    onSuccess: (plan, { tarih }) => {
      if (plan === null) return;
      // İş başka günün taslağından gelmiş olabilir: bütün günler yenilenir, bu gün cevaptan yazılır.
      void istemci.invalidateQueries({ queryKey: ['sevkiyat', 'plan'], predicate: (q) => q.queryKey.at(-1) !== tarih });
      istemci.setQueryData(anahtarlar.gunPlani(tarih), plan);
      for (const anahtar of [['sevkiyat', 'hafta'], ['sevkiyat', 'tum-isler'], anahtarlar.bekleyenler]) void istemci.invalidateQueries({ queryKey: anahtar });
    },
  });
  const gonder = (tarih: string, satirlar: readonly SevkiyatIsi[], aracId: number | null, plan: Pick<GunPlaniCevabi, 'amac' | 'surum'>) => komut.mutateAsync({ tarih, govde: aracaVerGovdesi(satirlar, aracId, plan) });
  return { gonder, calisiyor: komut.isPending, pencere };
}
// Araçtan al: planın son hâli okunur ki arada yapılan değişiklik ezilmesin; iş günün havuzuna döner.
export function useAractanAl() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: async ({ isId, tarih }: { isId: number; tarih: string }) => {
      const plan = await api.get<GunPlaniCevabi>(`/sevkiyat/planlar/${tarih}`);
      return api.post<GunPlaniCevabi>(`/sevkiyat/planlar/${tarih}/kaydet`, { amac: plan.amac, surum: plan.surum, rotalar: aractanAlinmis(plan, isId) });
    },
    onSuccess: (plan, { tarih }) => {
      istemci.setQueryData(anahtarlar.gunPlani(tarih), plan);
      for (const anahtar of [['sevkiyat', 'hafta'], ['sevkiyat', 'tum-isler']]) void istemci.invalidateQueries({ queryKey: anahtar });
    },
  });
}

export type IsKomutu =
  | { tur: 'ekle'; govde: IsGovdesi; formKimligi?: string } | { tur: 'guncelle'; id: number; govde: IsGuncelleGovdesi } | { tur: 'iptal-et'; id: number }
  | { tur: 'durum'; id: number; govde: IsDurumuGovdesi }
  // Bekleme listesindeki kayıt işe çevrilir (kart #1310).
  | { tur: 'ise-cevir'; bekleyenId: number; govde: IseCevirGovdesi };

// İş günler arasında yer değiştirebilir (havuz, yapılamayıp dönen iş): bütün gün planları yenilenir.
export function useIsKomutu() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (komut: IsKomutu) =>
      komut.tur === 'ekle' ? korumaliPost<IsCevabi>('/sevkiyat/isler/ekle', komut.govde, komut.formKimligi)
        : komut.tur === 'ise-cevir' ? korumaliPost<IsCevabi>(`/sevkiyat/bekleyenler/${komut.bekleyenId}/ise-cevir`, komut.govde)
          : komut.tur === 'iptal-et' ? korumaliPost<IsCevabi>(`/sevkiyat/isler/${komut.id}/iptal-et`)
            : komut.tur === 'durum' ? korumaliPost<IsCevabi>(`/sevkiyat/isler/${komut.id}/durum`, komut.govde)
              : api.post<IsCevabi>(`/sevkiyat/isler/${komut.id}/guncelle`, komut.govde),
    onSuccess: (_c, komut) => {
      void istemci.invalidateQueries({ queryKey: ['sevkiyat', 'plan'] });
      void istemci.invalidateQueries({ queryKey: ['sevkiyat', 'hafta'] });
      void istemci.invalidateQueries({ queryKey: ['sevkiyat', 'tum-isler'] });
      if (komut.tur === 'durum') void istemci.invalidateQueries({ queryKey: ['sevkiyat', 'urun-sevkleri'] });
      if (komut.tur === 'ise-cevir') void istemci.invalidateQueries({ queryKey: anahtarlar.bekleyenler });
    },
  });
}

// 5104 D5: aracın dönüş sonuçları. İşler sırayla yazılır; biri reddedilirse ötekiler yine yazılır, reddedilen nedeniyle döner. Plan bittikten
// sonra bir kez yenilenir ki yazılmış iş yeniden gönderilmesin.
export function useDonusSonucu(tarih: string) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: async (sonuclar: readonly { is: Is; govde: IsDurumuGovdesi }[]) => {
      const yazilan: { is: Is; durum: IsDurumuGovdesi['durum'] }[] = [], hatali: { isId: number; hata: unknown }[] = [], uyarilar: string[] = [];
      for (const { is, govde } of sonuclar) {
        try {
          const c = await korumaliPost<IsCevabi>(`/sevkiyat/isler/${String(is.id)}/durum`, govde);
          yazilan.push({ is, durum: govde.durum }); uyarilar.push(...(c.uyarilar ?? []));
        } catch (hata) { hatali.push({ isId: is.id, hata }); }
      }
      return { yazilan, hatali, uyarilar: [...new Set(uyarilar)] };
    },
    onSettled: async () => {
      for (const anahtar of [['sevkiyat', 'tum-isler'], ['sevkiyat', 'hafta'], ['sevkiyat', 'urun-sevkleri'], anahtarlar.kontrol]) void istemci.invalidateQueries({ queryKey: anahtar });
      // Yapılamayan iş ertesi güne geçebilir: öteki günler de yenilenir, bu gün beklenir.
      void istemci.invalidateQueries({ queryKey: ['sevkiyat', 'plan'], predicate: (q) => q.queryKey.at(-1) !== tarih });
      await istemci.invalidateQueries({ queryKey: anahtarlar.gunPlani(tarih) });
    },
  });
}

// 3348 a: irsaliye no yükleme anında yazılır (yoldaki işe de). 4935: durağın numaraları tek istektedir; hepsi yazılır ya da hiçbiri.
export function useIrsaliyeNolari() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (isler: BelgeNolariGovdesi['isler']) => korumaliPost<BelgeNolariCevabi>('/sevkiyat/isler/belge-no', { isler }),
    onSuccess: () => { for (const anahtar of [['sevkiyat', 'plan'], ['sevkiyat', 'hafta']]) void istemci.invalidateQueries({ queryKey: anahtar }); },
  });
}

const DURAK_PALETI = ['sevkiyat', 'durak-paleti'] as const;
// Durağın palet sayısı. Plan yeniden okunana kadar komut sürüyor sayılır: eski plan sürümüyle onay ya da sıralama gönderilmesin.
export function useDurakPaleti() {
  const istemci = useQueryClient();
  return useMutation({
    mutationKey: DURAK_PALETI,
    mutationFn: (govde: DurakPaletiGovdesi) => korumaliPost<BelgeNolariCevabi>('/sevkiyat/isler/durak-paleti', govde),
    onSettled: () => Promise.all([['sevkiyat', 'plan'], ['sevkiyat', 'hafta']].map((queryKey) => istemci.invalidateQueries({ queryKey }))),
  });
}
export const useDurakPaletiYaziliyor = () => useIsMutating({ mutationKey: DURAK_PALETI }) > 0;

// Bekleme listesi (kart #1310): biten ürün, noktası olmayan fason gönderimi ve alınacak malzeme; işe çevrilene kadar burada durur.
export const useBekleyenler = () =>
  useQuery({ queryKey: anahtarlar.bekleyenler, queryFn: () => api.get<BekleyenlerCevabi>('/sevkiyat/bekleyenler'), select: (c) => c.bekleyenler });
export function useBekleyenKaldir() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => korumaliPost<{ id: number }>(`/sevkiyat/bekleyenler/${id}/kaldir`),
    onSuccess: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.bekleyenler }); },
  });
}

// Kısmi sevk (261 a): ürün kaydından verilen adet ayrı kayda bölünür.
export function useBekleyenBol() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: ({ id, govde }: { id: number; govde: BekleyenBolGovdesi }) => korumaliPost<BekleyenBolCevabi>(`/sevkiyat/bekleyenler/${id}/bol`, govde),
    onSuccess: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.bekleyenler }); },
  });
}

// Tüm işler (960): aday ve kalemler; açık kalem aralıktan bağımsız gelir, aralık bitenleri ve adayları süzer.
// 4316: haftanın yedi günü; baslangic haftanın pazartesisidir (sunucu da öyle hesaplar).
export const useHafta = (baslangic: string) =>
  useQuery({
    queryKey: anahtarlar.hafta(baslangic), placeholderData: (onceki) => onceki,
    queryFn: () => api.get<HaftaCevabi>(`/sevkiyat/hafta?baslangic=${baslangic}`),
  });
export const useTumIsler = (baslangic: string, bitis: string) =>
  useQuery({
    queryKey: anahtarlar.tumIsler(baslangic, bitis), placeholderData: (onceki) => onceki,
    queryFn: () => api.get<TumIslerCevabi>(`/sevkiyat/tum-isler?baslangic=${baslangic}&bitis=${bitis}`), select: (c) => c.satirlar,
  });

// 5104: aynı okuma, kalemsiz işler ve işin araç, yük, saat, ölçü ve yeriyle.
export const useSevkiyatIsleri = (baslangic: string, bitis: string) =>
  useQuery({
    queryKey: anahtarlar.isler(baslangic, bitis), placeholderData: (onceki) => onceki,
    queryFn: () => api.get<SevkiyatIsleriCevabi>(`/sevkiyat/isler-tablosu?baslangic=${baslangic}&bitis=${bitis}`), select: (c) => c.satirlar,
  });

// Günün planındaki işin taşıdığı kalemler. Açık kalem aralıktan bağımsız gelir.
const KALEM_YOK: readonly SevkiyatIsi[] = [];
export function useIsinKalemleri(tarih: string) {
  const sorgu = useSevkiyatIsleri(tarih, tarih);
  const harita = useMemo(() => {
    const m = new Map<number, SevkiyatIsi[]>();
    for (const r of sorgu.data ?? []) if (r.is !== null && r.kalemId !== null) m.set(r.is.id, [...(m.get(r.is.id) ?? []), r]);
    return m;
  }, [sorgu.data]);
  return { sorgu, harita, kalemleri: (isId: number): readonly SevkiyatIsi[] => harita.get(isId) ?? KALEM_YOK };
}

export type KalemKomutu =
  | { tur: 'serbest-birak'; govde: SerbestBirakGovdesi }
  | { tur: 'elle'; govde: ElleKalemGovdesi; formKimligi: string }
  | { tur: 'yer'; kalemId: number; govde: YerGovdesi }
  | { tur: 'tasima'; kalemId: number; tasima: Tasima }
  | { tur: 'tetikle' | 'tetigi-geri-al'; isId: number };

// 4316 Plana al: kalem serbest bırakılır ve güne iş olur; hafta, tüm işler, bekleme listesi ve gün planı yenilenir.
export function usePlanaAl() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (govde: PlanaAlGovdesi) => korumaliPost<PlanaAlCevabi>('/sevkiyat/tum-isler/plana-al', govde),
    onSuccess: () => {
      for (const anahtar of [['sevkiyat', 'hafta'], ['sevkiyat', 'tum-isler'], anahtarlar.bekleyenler, ['sevkiyat', 'plan']]) void istemci.invalidateQueries({ queryKey: anahtar });
    },
  });
}

// 4316 K4: havuzdaki iş başka güne taşınır. İşin son hali kaynak günün planından okunur (sürüm dahil), var olan güncelleme ucuna gider.
export function useIsTasi() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: async ({ isId, kaynak, hedef }: { isId: number; kaynak: string; hedef: string }) => {
      const plan = await istemci.fetchQuery({ queryKey: anahtarlar.gunPlani(kaynak), queryFn: () => api.get<GunPlaniCevabi>(`/sevkiyat/planlar/${kaynak}`), staleTime: 0 });
      const is = plan.isler.find((i) => i.id === isId);
      if (!is) throw new IsBulunamadi();
      return (await api.post<IsCevabi>(`/sevkiyat/isler/${String(isId)}/guncelle`, tasimaGovdesi(is, hedef))).is;
    },
    onSuccess: () => {
      for (const anahtar of [['sevkiyat', 'hafta'], ['sevkiyat', 'tum-isler'], ['sevkiyat', 'plan']]) void istemci.invalidateQueries({ queryKey: anahtar });
    },
  });
}
export class IsBulunamadi extends Error {
  constructor() { super('İş kaynak günün planında bulunamadı; liste yenilendi, yeniden deneyin.'); }
}

// Kalem bekleme listesine, işe ve depoya dokunur: tüm işler, bekleme listesi ve gün planları yenilenir.
export function useKalemKomutu() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (komut: KalemKomutu): Promise<SerbestBirakCevabi | KalemCevabi | TumIslerCevabi> =>
      komut.tur === 'serbest-birak' ? korumaliPost<SerbestBirakCevabi>('/sevkiyat/tum-isler/serbest-birak', komut.govde)
        : komut.tur === 'elle' ? korumaliPost<SerbestBirakCevabi>('/sevkiyat/tum-isler/elle', komut.govde, komut.formKimligi)
        : komut.tur === 'yer' ? korumaliPost<KalemCevabi>(`/sevkiyat/kalemler/${String(komut.kalemId)}/yer`, komut.govde)
        : komut.tur === 'tasima' ? api.post<KalemCevabi>(`/sevkiyat/kalemler/${komut.kalemId}/tasima`, { tasima: komut.tasima })
          : korumaliPost<TumIslerCevabi>(`/sevkiyat/isler/${komut.isId}/${komut.tur}`),
    onSuccess: (_c, komut) => {
      if (komut.tur === 'yer') tanimDegisti(istemci);
      for (const anahtar of [['sevkiyat', 'tum-isler'], anahtarlar.bekleyenler, ['sevkiyat', 'plan'], ['sevkiyat', 'hafta']]) void istemci.invalidateQueries({ queryKey: anahtar });
    },
  });
}

// Depo son çıkışı stok ucudur (960, 965 a); stok modülü sevkiyatı ithal ettiği için çağrı burada, döngü olmasın diye.
// Kabul stoktaki mal kabul ekranında kalemle açılır. 4819: çıkan adet siparişi aşıyorsa önce sorulur; çağıran `pencere`yi çizer, vazgeçilen
// çıkışın sonucu null'dır.
export const kabulYolu = (kalemId: number): string => `/stok/mal-kabul?sevkKalemi=${kalemId}`;
// 4935: kalemdekinden az çıkacaksa miktar da verilir; verilmezse kalemin hepsi çıkar.
export type CikisIstegi = number | { kalemId: number; adet?: number };
export function useDepoCikisi() {
  const istemci = useQueryClient();
  const { sor, pencere } = useFazlaSevkOnayi('Vazgeçerseniz çıkış yapılmaz.');
  // 4935: firmanın aldığı kalemde kontrol listesi çıkıştan önce sorulur, çıkışla birlikte yazılır.
  const liste = useCikisListesi();
  const komut = useMutation({
    mutationFn: (istek: CikisIstegi) => {
      const { kalemId, ...govde } = typeof istek === 'number' ? { kalemId: istek } : istek;
      return liste.sor(kalemId, (kontrol) => sor((fazlaOnayi) => korumaliPost<DepoCikisCevabi>(`/stok/depo-sevk/${kalemId}/cikis`, { ...govde, ...(kontrol ? { kontrol } : {}), ...(fazlaOnayi ? { fazlaOnayi } : {}) })));
    },
    onSuccess: () => {
      for (const anahtar of [['sevkiyat', 'tum-isler'], anahtarlar.kontrol, ['stok']]) void istemci.invalidateQueries({ queryKey: anahtar });
    },
  });
  return { ...komut, pencere: createElement(Fragment, null, liste.pencere, pencere) };
}

export function useNoktaKomutu() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (komut: { tur: 'ekle'; govde: NoktaGovdesi } | { tur: 'guncelle'; id: number; govde: NoktaGuncelleGovdesi } | { tur: 'pasiflestir'; id: number }) =>
      komut.tur === 'ekle' ? korumaliPost<NoktaCevabi>('/sevkiyat/noktalar/ekle', komut.govde)
        : komut.tur === 'guncelle' ? api.post<NoktaCevabi>(`/sevkiyat/noktalar/${komut.id}/guncelle`, komut.govde)
          : api.post<NoktaCevabi>(`/sevkiyat/noktalar/${komut.id}/pasiflestir`),
    onSuccess: () => { tanimDegisti(istemci); },
  });
}

export function useAracKomutu() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (komut: { tur: 'ekle'; govde: AracGovdesi; formKimligi?: string } | { tur: 'guncelle'; id: number; govde: AracGuncelleGovdesi } | { tur: 'pasiflestir'; id: number }) =>
      komut.tur === 'ekle' ? korumaliPost<AracCevabi>('/sevkiyat/araclar/ekle', komut.govde, komut.formKimligi)
        : komut.tur === 'guncelle' ? api.post<AracCevabi>(`/sevkiyat/araclar/${komut.id}/guncelle`, komut.govde)
          : api.post<AracCevabi>(`/sevkiyat/araclar/${komut.id}/pasiflestir`),
    onSuccess: () => { tanimDegisti(istemci); },
  });
}

// Nokta ya da araç değişince bunlara dayanan sorgular yenilenir; harita verisi (büyük, değişmez) yenilenmez. Bekleyen ve Tüm işler
// satırı firmanın noktasını taşır: yeni nokta açılınca "İşe çevir" onu seçili getirsin (3925).
function tanimDegisti(istemci: ReturnType<typeof useQueryClient>) {
  for (const anahtar of [anahtarlar.noktalar, anahtarlar.araclar, anahtarlar.bekleyenler, ['sevkiyat', 'tum-isler'], ['sevkiyat', 'plan'], ['sevkiyat', 'tek-rota'], ['sevkiyat', 'arama'], ['sevkiyat', 'firmalar']]) {
    void istemci.invalidateQueries({ queryKey: anahtar });
  }
}

// Kullanıcının bu modüldeki işlemleri: düğme yetkisi yoksa gösterilmez (denetim sunucudadır).
export function useYetki() {
  const islemler: readonly string[] = useOturum().data?.islemler ?? [];
  const sahip = (islem: string) => islemler.includes(islem);
  return { tanimYaz: sahip('sevkiyat.tanim-yaz'), isYaz: sahip('sevkiyat.is-yaz'), planYaz: sahip('sevkiyat.plan-yaz'), onayla: sahip('sevkiyat.onayla'), sahip };
}

// 3694: Logo irsaliye durumu. Ayar ve ölçüm kapısı kapalıysa sunucu acik=false döner; ekran hiçbir şey çizmez. Hata ya da yetki yoksa da gizli kalır (retry yok).
export const useLogoIrsaliyeDurumu = (idler: readonly number[]) =>
  useQuery({
    queryKey: anahtarlar.logoIrsaliye(idler), enabled: idler.length > 0, staleTime: 30_000, retry: false,
    queryFn: () => api.get<IrsaliyeGonderimDurumuCevabi>(`/logo/irsaliye-gonderim-durumu?no=${idler.join(',')}`),
  });

// 3694: şoför kimlik no'su. Okuma maskelidir; tam değer yalnız ayrı komutla gelir, önbelleğe konmaz (mutation) ve cevap hiçbir yerde saklanmaz.
// Hepsi okunmadan null: bir işin eksiği yazılmış sanılmasın.
export const useSoforKimlikleri = (isIdleri: readonly number[]): SoforKimligiDurumu[] | null =>
  useQueries({
    queries: isIdleri.map((isId) => ({ queryKey: anahtarlar.soforKimligi(isId), retry: false, queryFn: () => api.get<SoforKimligiDurumu>(`/sevkiyat/isler/${isId}/sofor-kimligi`) })),
    combine: (c) => { const hepsi = c.flatMap((x) => (x.data ? [x.data] : [])); return hepsi.length === c.length ? hepsi : null; },
  });
export function useSoforKimligiKomutu(isIdleri: readonly number[]) {
  const istemci = useQueryClient();
  // Sırayla: yarıda kalırsa yazılan işler görünür, komut yeniden gönderilebilir.
  const hepsine = async (yaz: (isId: number) => Promise<SoforKimligiDurumu>) => { for (const isId of isIdleri) istemci.setQueryData(anahtarlar.soforKimligi(isId), await yaz(isId)); };
  // Kimlik değeri (gövde ve cevap) mutation önbelleğinde kalmasın: gcTime 0; ekran işlem bitince reset ile de boşaltır.
  const kaydet = useMutation({ gcTime: 0, mutationFn: (kimlik: string) => hepsine((isId) => api.post(`/sevkiyat/isler/${isId}/sofor-kimligi`, { kimlik })) });
  const sil = useMutation({ mutationFn: () => hepsine((isId) => korumaliPost(`/sevkiyat/isler/${isId}/sofor-kimligi/sil`)) });
  const oku = useMutation({ gcTime: 0, mutationFn: () => api.post<{ kimlik: string }>(`/sevkiyat/isler/${isIdleri[0]}/sofor-kimligi/oku`, undefined, { kayitDegil: true }) });
  return { kaydet, sil, oku };
}
