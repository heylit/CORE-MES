import { createContext, useContext } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MotorYerlesimiCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { Kayit, KayitlarCevabi, StatulerCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { HamOnerisiCevabi, PatlatmaOnizlemeCevabi, SurelerCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { SahipsizStatuluCevabi } from '#paylasilan/sozlesme/stok.ts';
import { api, ApiHatasi } from '../../../ortak/veri/api.ts';
import { URETIM_EMIRLERI_ONBELLEGI } from '../../uretim-emirleri/disari.ts';
import { IZINLI_KOMUTLAR, kopruHatasi, type KaynakEki, type KopruIsleyici, type PlanMotoru, type StokOkumasi } from '../kopru.ts';

// Yeni Reçete ve Rota ekranının veri katmanı. Okuma ve yazma bugünkü köprünün TS tarafıdır (kopru.ts): aynı uçlar, aynı sürüm sırası,
// aynı yetki sınırı. Çerçeve ve kayıt belgesi (`recete_rota_kayit`) yeni ekranda yazılmaz; belgedeki eski kalemler yalnız okunur (204 a).
// Köprü örneği ekran başına tektir (sürümler onun içinde tutulur); ReceteRotaYeni.tsx kurar, parçalar bu kancalarla kullanır.

// Girdi başına motorun bitişi (468/2 a) köprüde eklenir; motor cevabında yoksa alan da yoktur.
export type EkranYerlesimi = Record<string, Array<MotorYerlesimiCevabi['ekranYerlesimi'][string][number] & { bitis?: string }>>;
// planYerlesim: plan motorunun yerleşimi (215 a: emir tarihleri buradan). Okunamazsa null ve `motorOkunamadi` true; tarih boş gösterilir.
// planYerlesmeyen: motorun yerleştiremediği adımlar (`emirNo|opNo` -> neden); hepsi yerleştiyse alan yoktur.
// planMotoru: motorun emir başına bolluğu, rota ve bölme durumu ve parça adetleri (481 a, 493); motor okunamazsa null.
export type RrDurumu = DurumCevabi & { planYerlesim: EkranYerlesimi | null; planYerlesmeyen?: Record<string, string>; planMotoru: PlanMotoru | null };
export interface RrVerisi { durum: RrDurumu; ek: KaynakEki }

export const RR_ANAHTARI = ['recete-rota', 'yeni'] as const;
export const anahtarlar = {
  veri: [...RR_ANAHTARI, 'veri'] as const,
  eskiKayit: [...RR_ANAHTARI, 'eski-kayit'] as const,
  stok: (idler: readonly number[]) => [...RR_ANAHTARI, 'stok', idler.join(',')] as const,
  sureler: (revizyonId: number, makineId: number | null) => [...RR_ANAHTARI, 'sureler', revizyonId, makineId] as const,
  patlatma: (revizyonId: number, miktar: number | null = null) => [...RR_ANAHTARI, 'patlatma-onizleme', revizyonId, miktar] as const,
  hamOnerisi: (urunId: string) => [...RR_ANAHTARI, 'ham-onerisi', urunId] as const,
  sahipsizStatulu: [...RR_ANAHTARI, 'sahipsiz-statulu'] as const,
  stokStatuleri: [...RR_ANAHTARI, 'stok-statuleri'] as const,
};

// Köprü komutunun adı: tablo kopru.ts IZINLI_KOMUTLAR'dır (rota, emir, kaynak, statü, stok, maliyet). Tabloda olmayan ad gönderilmez.
export type KomutAdi = string;
export const komutVarMi = (ad: KomutAdi): boolean => Object.hasOwn(IZINLI_KOMUTLAR, ad);
export type KomutGovdesi = Record<string, unknown>;

// Komut ve okuma hatası: sunucu iletisi, durum kodu, eski sürüm (başkası değiştirdi) ve reddedilen alan (ör. adimlar.2.islemSuresiDk).
export class RrHatasi extends Error {
  readonly durum: number;
  readonly eskiSurum: boolean;
  readonly alan: string | null;
  // Sunucunun hata cevabı; ayrıntısını yalnız sorusu olan ekran okur.
  readonly cevap: { kod: string; ayrinti?: unknown } | null;
  constructor(hata: unknown) {
    const k = kopruHatasi(hata);
    super(k.hata);
    this.name = 'RrHatasi';
    this.durum = k.durum;
    this.eskiSurum = k.eskiSurum === true;
    this.alan = k.alan ?? null;
    this.cevap = hata instanceof ApiHatasi ? hata.govde : null;
  }
}

// Ekranın köprüsü ve köprünün bildirdiği iki durum. ReceteRotaYeni.tsx sağlar.
export interface RrBaglami {
  // Kart onayından rota taslağı sunucunun dakikalık işinde açılır (#688); ekran açılışı yazma yapmaz (1395 a).
  kopru: KopruIsleyici;
}
export const RrBaglamKaynagi = createContext<RrBaglami | null>(null);
export function useRrBaglami(): RrBaglami {
  const b = useContext(RrBaglamKaynagi);
  if (b === null) throw new Error('Reçete ve Rota veri bağlamı yok: bileşen ReceteRotaYeni içinde kullanılmalı.');
  return b;
}

const cagir = async <T,>(kopru: KopruIsleyici, tip: string, veri: unknown = {}): Promise<T> => {
  try { return await kopru(tip, veri) as T; } catch (h) { throw new RrHatasi(h); }
};

// Bütün bölümlerin okuması tek uçtan (GET /plan/planlama-kaynagi; Reçete ve Rota dilimleri ve planın alanları, 658 b) ve sahiplerin kaynak okumalarından gelir; sürümler köprüde kalır.
export function useRrVerisi(etkin = true) {
  const { kopru } = useRrBaglami();
  return useQuery({
    queryKey: anahtarlar.veri,
    enabled: etkin,
    queryFn: () => cagir<RrVerisi>(kopru, 'kaynak-oku'),
  });
}

export interface KomutSonucu { sonuc: unknown; durum: RrDurumu | null }

// Komut köprünün sırasıyla gider; sonrasında köprünün okuduğu durum önbelleğe yazılır. Durum okunamadıysa veri yeniden istenir.
// Eski sürümde (başkası değiştirdi) veri yeniden okunur; hata çağırana döner, ileti ekranın işidir.
export function useRrKomutu() {
  const { kopru } = useRrBaglami();
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: async ({ ad, govde }: { ad: KomutAdi; govde: KomutGovdesi }): Promise<KomutSonucu> => {
      if (!komutVarMi(ad)) throw new RrHatasi(new Error(`Bilinmeyen komut: ${ad}`));
      const c = await cagir<{ sonuc: unknown; durum: RrDurumu | null; ek: KaynakEki | null }>(kopru, 'komut', { ad, govde });
      if (c.durum === null) {
        await istemci.invalidateQueries({ queryKey: anahtarlar.veri });
      } else {
        // Hafif komutlarda (rota, statü) kaynaklar yeniden okunmaz: ek eskisi kalır.
        istemci.setQueryData<RrVerisi>(anahtarlar.veri, (eski) => (eski ? { durum: c.durum as RrDurumu, ek: c.ek ?? eski.ek } : eski));
      }
      // Emrin ana yeri Üretim Emirleri'dir (3003 a); listesi ve ayrıntısı kendi uçlarından okunur. Geçersiz kılınmazsa iptal edilen emir
      // tazelik süresince listede kalır.
      void istemci.invalidateQueries({ queryKey: URETIM_EMIRLERI_ONBELLEGI });
      return { sonuc: c.sonuc, durum: c.durum };
    },
    onError: (h) => {
      if (h instanceof RrHatasi && h.eskiSurum) void istemci.invalidateQueries({ queryKey: anahtarlar.veri });
    },
  });
}

// Statülü stok ve bakiye satırları (Stok bölümü): yalnız gösterilen kartlar, en çok 200. Okuma yetkisi olmayan dilim null.
export function useStokOkumasi(malzemeIdler: readonly number[], etkin = true) {
  const { kopru } = useRrBaglami();
  return useQuery({
    queryKey: anahtarlar.stok(malzemeIdler),
    enabled: etkin && malzemeIdler.length > 0,
    queryFn: () => cagir<StokOkumasi>(kopru, 'stok-oku', { malzemeIdler }),
  });
}

// Süreler bölümü: revizyonun teorik, etkin ve bekleyen ölçüm süreleri (sahibi rota); makine verilirse o makinenin görünümü.
export function useSureler(revizyonId: number | null, makineId: number | null = null) {
  const { kopru } = useRrBaglami();
  return useQuery({
    queryKey: anahtarlar.sureler(revizyonId ?? 0, makineId),
    enabled: revizyonId !== null,
    queryFn: () => cagir<SurelerCevabi>(kopru, 'sure-oku', { revizyonId, makineId }),
  });
}

// Süreler sayfası (4097): sayfadaki ürünlerin yürürlükteki revizyonlarının süreleri tek listede; anahtar useSureler'inkidir, süre komutu
// ikisini birlikte yeniler.
export function useSurelerListesi(revizyonIdler: readonly number[]) {
  const { kopru } = useRrBaglami();
  return useQueries({
    queries: revizyonIdler.map((revizyonId) => ({
      queryKey: anahtarlar.sureler(revizyonId, null),
      queryFn: () => cagir<SurelerCevabi>(kopru, 'sure-oku', { revizyonId, makineId: null }),
    })),
  });
}

// Patlamış rota önizlemesi (1476-F): ürünün yürürlükteki revizyonundan çok katmanlı emrin açılış görüntüsü; yazma yoktur. Uç
// rota.emre-kopyala ister; ekran işlemi olmayana sormaz.
// miktar null ise sorgu parametresi hiç gönderilmez (sunucu 1 alır); boş ya da geçersiz miktar 400 aldığı için çağıran yalnız geçerli tam sayı verir.
export function usePatlatmaOnizlemesi(revizyonId: number | null, etkin = true, miktar: number | null = null, seviye: number | null = null) {
  return useQuery({
    queryKey: [...anahtarlar.patlatma(revizyonId ?? 0, miktar), seviye],
    enabled: etkin && revizyonId !== null,
    // Miktar değişince eski sayılar yenisi gelene dek kalır (tablo titremez); başka revizyonun verisi gösterilmez.
    placeholderData: (onceki, sorgu) => (sorgu?.queryKey[3] === (revizyonId ?? 0) ? onceki : undefined),
    queryFn: async () => {
      const parca = [...(miktar === null ? [] : [`miktar=${String(miktar)}`]), ...(seviye === null ? [] : [`seviye=${String(seviye)}`])];
      const sorgu = parca.length === 0 ? '' : `?${parca.join('&')}`;
      try { return await api.get<PatlatmaOnizlemeCevabi>(`/rota/revizyonlar/${String(revizyonId)}/patlatma-onizleme${sorgu}`); } catch (h) { throw new RrHatasi(h); }
    },
  });
}

// Hammadde önerisi (1709): ürünün 3B analizinden sığan en küçük stok kartları (sahibi rota, ölçü geometri'nin); yazma yoktur.
export function useHamOnerisi(urunId: string, etkin = true) {
  return useQuery({
    queryKey: anahtarlar.hamOnerisi(urunId),
    enabled: etkin,
    staleTime: 60_000,
    queryFn: async () => {
      try { return await api.get<HamOnerisiCevabi>(`/rota/urunler/${encodeURIComponent(urunId)}/ham-onerisi`); } catch (h) { throw new RrHatasi(h); }
    },
  });
}

// Kayıt belgesindeki eski kalemler (204 a, 208 a): yalnız okunur. Ana belge `recete-rota-motoru-v1` anahtarıdır; biçimi prototipin
// biçimidir ve TMI'de yorumlanmaz. Belge yoksa null (kayıt hiç yazılmamış).
export const ANA_BELGE = 'recete-rota-motoru-v1';
export const anaBelgeyiBul = (c: KayitlarCevabi): Kayit | null => c.kayitlar.find((k) => k.anahtar === ANA_BELGE) ?? null;
export function useEskiKayit(etkin = true) {
  return useQuery({
    queryKey: anahtarlar.eskiKayit,
    enabled: etkin,
    queryFn: async () => anaBelgeyiBul(await api.get<KayitlarCevabi>('/recete-rota/kayitlar')),
  });
}

// 2547 eki, 2561 a: açık emre ayrılmamış statülü stok (sahibi stok, GET /stok/sahipsiz-statulu, stok okuma yetkisiyle). Yalnız okunur.
export function useSahipsizStatulu(etkin: boolean) {
  return useQuery({
    queryKey: anahtarlar.sahipsizStatulu,
    enabled: etkin,
    queryFn: async () => {
      try { return await api.get<SahipsizStatuluCevabi>('/stok/sahipsiz-statulu'); } catch (h) { throw new RrHatasi(h); }
    },
  });
}

// 4309 D2b: statü adları (sahibi stok, GET /stok/statuler, stok okuma yetkisiyle); kesilen parçanın ara hal stoğunu adıyla yazmak için.
export function useStokStatuleri(etkin: boolean) {
  return useQuery({
    queryKey: anahtarlar.stokStatuleri,
    enabled: etkin,
    staleTime: 60_000,
    queryFn: async () => {
      try { return await api.get<StatulerCevabi>('/stok/statuler'); } catch (h) { throw new RrHatasi(h); }
    },
  });
}
