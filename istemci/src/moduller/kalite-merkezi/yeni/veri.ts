import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type {
  KmDegisiklikCevabi, KmDosyaCevabi, KmEmirKaynaklariCevabi, KmKimlikCevabi, KmOlcuAletleriCevabi, KmDofKapatGovdesi, KmOnayGeriAlGovdesi,
  KmOnaylaCevabi, KmOnaylaGovdesi, KmOnayReddiAlani, KmSilGovdesi, KmSurumCevabi, KmYazGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { api, ApiHatasi, eskiSurumHatasiMi } from '../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../ortak/veri/istek-kimligi.ts';
import { emirSatirlari } from './emirler/kaynak.ts';
import { onayAlaniDegisiyor } from './kurallar.ts';
import type { Emir, KmAyarlari, KmKayit, KmKoleksiyonTipleri, KmKoleksiyonu } from './tipler.ts';

// Uygulamanın `S`i: koleksiyon başına kayıtlar (kimlik `_id`'de), ayarlar ve oturumdaki kişinin adı. Kayıt sunucuda yorumlanmaz.
// `emir` sahiplerinden gelen iş emri ve siparişlerdir (592 B1 c); Kalite Merkezi'nin eşleşmeyen eski kendi kayıtları `eskiEmir`dedir.
// Kaynak okunamadıysa `emirKaynagiHatasi` doludur ve `emir` boştur: öteki görünümler çalışmaya devam eder.
export type KmVerisi = { readonly [K in KmKoleksiyonu]: readonly KmKoleksiyonTipleri[K][] } & {
  ayarlar: KmAyarlari; kisi: string; eskiEmir?: readonly Emir[]; emirKaynagiHatasi?: unknown;
};

const KOLEKSIYONLAR: readonly KmKoleksiyonu[] = ['ncr', 'capa', 'insp', 'dev', 'sup', 'frm', 'lot', 'tpl', 'spc', 'cizim', 'parca', 'belge', 'emir', 'bayrak', 'vir'];
// Ölçü aletlerinin kaynağı Kalibrasyondur (329 a): akıştan değil kendi ucundan gelir, ekrandan yazılmaz.
const CIHAZ = 'dev';
const AYAR = 'settings';
const GENEL = 'genel';
export const YOKLAMA_ARALIGI_MS = 15_000;
export const KM_SORGU_ANAHTARI = ['kalite-merkezi', 'yeni', 'veri'] as const;
export const KM_KIMLIK_ANAHTARI = ['kalite-merkezi', 'kimlik'] as const;
export const KM_EMIR_KAYNAGI_ANAHTARI = ['kalite-merkezi', 'emir-kaynaklari'] as const;
// Sahiplerin listesi akıştan seyrek değişir; Kalite Merkezi'nin kendi kayıtlarından daha az yoklanır.
const EMIR_KAYNAGI_ARALIGI_MS = 60_000;

type Govde = Record<string, unknown>;
interface Hal { govde: Govde | null; surum: number; degisti?: string; iz?: KayitIzi | undefined }

const nesneMi = (x: unknown): x is Govde => typeof x === 'object' && x !== null;
// Sunucu iç nesnelerin alan sırasını değiştirebilir; karşılaştırma sıraya bakmaz. Tanımsız alan gövdede gitmez, yok sayılır.
export function degerAyni(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!nesneMi(a) || !nesneMi(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => degerAyni(a[k], b[k]));
}
const damgasiz = ({ guncelleme: _g, ...govde }: Govde): Govde => govde;

// Artımlı akışın istemci tarafı: son akış sürümü ve kayıt başına son hâl. Akış ve yazma cevapları sırasız gelebilir; eski sürüm yenisinin
// yerine geçmez. Sürüm eşitse akıştan gelen geçerlidir: sunucu yazılana alan ekler (onaylayan, sayılan kırmızı).
export class KmDeposu {
  surum = 0;
  private readonly haller = new Map<string, Map<string, Hal>>();
  // Cevabı gelmeyen yazmalar: kaydolup kaydolmadıkları bilinmez, sonraki kayıtta akıştan anlaşılır.
  private readonly cevapsiz = new Map<string, Govde[]>();
  // Bu ekranın yazdığı sürümler: görülen sürüm -> yazınca oluşan sürüm.
  private readonly yazilan = new Map<string, Map<number | null, number>>();
  private cihazlar: { kimlik: string; govde: Govde }[] = [];
  // Kayıt başına süren tek dokunuşluk değişiklik (`degistir`).
  readonly siralar = new Map<string, Promise<void>>();

  private kol(k: string): Map<string, Hal> {
    let m = this.haller.get(k);
    if (!m) {
      m = new Map();
      this.haller.set(k, m);
    }
    return m;
  }

  hatirla(kol: string, kimlik: string, hal: Hal, akistan = false): void {
    const m = this.kol(kol);
    const eski = m.get(kimlik);
    if (eski === undefined || eski.surum < hal.surum || (akistan && eski.surum === hal.surum)) m.set(kimlik, { iz: eski?.iz, ...hal });
  }

  uygula(c: KmDegisiklikCevabi): void {
    for (const d of c.degisiklikler) if (d.koleksiyon !== CIHAZ) this.hatirla(d.koleksiyon, d.kimlik, { govde: d.govde, surum: d.surum, degisti: d.degisti, iz: d.iz }, true);
    this.surum = Math.max(this.surum, c.surum);
  }

  cihazlariKoy(c: KmOlcuAletleriCevabi): void {
    this.cihazlar = c.cihazlar;
  }

  // Yazmada beklenen sürüm, kişinin gördüğü kaydın sürümüdür. Ekranın hiç görmediği kimlik yeni kayıttır: kayıttan kopyayla açılan
  // formda kopyanın sürümü gitmez.
  gorulen(kol: string, kimlik: string, kayittaki: unknown): number | null {
    return typeof kayittaki === 'number' && this.haller.get(kol)?.has(kimlik) === true ? kayittaki : null;
  }

  // Görülen sürümden sonra yalnız bu ekran yazdıysa son yazılanı döner; araya başkası girdiyse zincir orada kesilir.
  kendiSonrasi(kol: string, kimlik: string, surum: number | null): number | null {
    const m = this.yazilan.get(`${kol}/${kimlik}`);
    let s = surum;
    for (let y = m?.get(s); y !== undefined; y = m?.get(s)) s = y;
    return s;
  }

  gonderildi(kol: string, kimlik: string, govde: Govde): void {
    const k = `${kol}/${kimlik}`;
    this.cevapsiz.set(k, [...(this.cevapsiz.get(k) ?? []), govde]);
  }

  // Sunucu kesin cevap verdi: yazdıysa öncekiler de sonuçlanmıştır, reddettiyse yalnız o yazma düşer.
  sonuclandi(kol: string, kimlik: string, govde: Govde, yazildi: { eski: number | null; yeni: number } | null): void {
    const k = `${kol}/${kimlik}`;
    if (yazildi === null) { this.cevapsiz.set(k, (this.cevapsiz.get(k) ?? []).filter((g) => g !== govde)); return; }
    this.cevapsiz.delete(k);
    const m = this.yazilan.get(k) ?? new Map<number | null, number>();
    m.set(yazildi.eski, yazildi.yeni);
    this.yazilan.set(k, m);
    this.hatirla(kol, kimlik, { govde, surum: yazildi.yeni });
  }

  cevapsizMi(kol: string, kimlik: string): boolean {
    return (this.cevapsiz.get(`${kol}/${kimlik}`) ?? []).length > 0;
  }

  // Akıştaki kayıt cevabı gelmeyen bir yazmamızsa (damgası ve yazdığımız bütün alanlar duruyorsa) sürümünü ve sunucunun eklediği alanları
  // döner. Başkası değiştirdiyse damga tutmaz, null.
  kendiYazdigimiz(kol: string, kimlik: string): { gonderilen: Govde; surum: number; eklenen: Govde } | null {
    const h = this.haller.get(kol)?.get(kimlik);
    const govde = h?.govde;
    if (!h || !govde) return null;
    const g = (this.cevapsiz.get(`${kol}/${kimlik}`) ?? []).find((x) => Object.keys(x).every((a) => degerAyni(x[a], govde[a])));
    return g ? { gonderilen: g, surum: h.surum, eklenen: Object.fromEntries(Object.entries(govde).filter(([a]) => g[a] === undefined)) } : null;
  }

  hal(kol: string, kimlik: string): Hal | undefined {
    return this.haller.get(kol)?.get(kimlik);
  }

  govde(kol: string, kimlik: string): Govde | null {
    return this.haller.get(kol)?.get(kimlik)?.govde ?? null;
  }

  goruntu(kisi: string): KmVerisi {
    const liste = (k: string): KmKayit[] => {
      const out: KmKayit[] = [];
      for (const [kimlik, h] of this.haller.get(k) ?? []) if (h.govde) out.push({ ...h.govde, _id: kimlik, _surum: h.surum, _degisti: h.degisti, _iz: h.iz });
      return out;
    };
    const ayar = this.hal(AYAR, GENEL);
    const v: Record<string, unknown> = { kisi, ayarlar: (ayar?.govde ? { ...ayar.govde, _surum: ayar.surum } : {}) as KmAyarlari };
    for (const k of KOLEKSIYONLAR) v[k] = k === CIHAZ ? this.cihazlar.map((c) => ({ ...c.govde, _id: c.kimlik })) : liste(k);
    return v as KmVerisi;
  }
}

// Depo istemci önbelleğiyle yaşar: aynı QueryClient'ta ekran kapanıp açılınca akış baştan okunmaz.
const depolar = new WeakMap<QueryClient, KmDeposu>();
function deposu(qc: QueryClient): KmDeposu {
  let d = depolar.get(qc);
  if (!d) {
    d = new KmDeposu();
    depolar.set(qc, d);
  }
  return d;
}

export function useKmKimligi() {
  return useQuery({ queryKey: KM_KIMLIK_ANAHTARI, queryFn: () => api.get<KmKimlikCevabi>('/kalite-merkezi/kimlik'), staleTime: 60_000 });
}

async function cek(d: KmDeposu): Promise<void> {
  // İlk okumada cihaz listesi alınamazsa hata verir: boş liste gerçekmiş gibi görünmesin.
  const [akis, cihazlar] = await Promise.all([
    api.get<KmDegisiklikCevabi>(`/kalite-merkezi/degisiklikler?sonra=${d.surum}`),
    api.get<KmOlcuAletleriCevabi>('/kalite-merkezi/olcu-aletleri'),
  ]);
  d.uygula(akis);
  d.cihazlariKoy(cihazlar);
}

export function useKmVerisi(): { veri: KmVerisi | undefined; hata: unknown; yukleniyor: boolean } {
  const qc = useQueryClient();
  const kimlik = useKmKimligi();
  const kisi = kimlik.data?.kisi.ad ?? '';
  const q = useQuery({
    queryKey: KM_SORGU_ANAHTARI,
    queryFn: async () => {
      const d = deposu(qc);
      await cek(d);
      return d.goruntu('');
    },
    refetchInterval: YOKLAMA_ARALIGI_MS,
  });
  const kaynak = useQuery({
    queryKey: KM_EMIR_KAYNAGI_ANAHTARI,
    queryFn: () => api.get<KmEmirKaynaklariCevabi>('/kalite-merkezi/emir-kaynaklari'),
    refetchInterval: EMIR_KAYNAGI_ARALIGI_MS,
  });
  const veri = useMemo(() => {
    if (!q.data) return undefined;
    if (!kaynak.data) return { ...q.data, kisi, emir: [], eskiEmir: q.data.emir, emirKaynagiHatasi: kaynak.error ?? undefined };
    return { ...q.data, kisi, ...emirSatirlari(kaynak.data.emirler, q.data.emir, q.data.sup) };
  }, [q.data, kisi, kaynak.data, kaynak.error]);
  return { veri, hata: q.error, yukleniyor: q.isPending || kaynak.isPending };
}

export const yeniKimlik = (onek: string): string => `${onek}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
// Dosya kimliği uygulamanın biçimindedir (yalnız harf ve rakam).
export const yeniDosyaKimligi = (): string => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.replace(/[^a-z0-9]/gi, '');

// Uygulamadaki numara: önek-yıl-sıra, yılın en büyüğüne bir eklenir. 206 a (sunucu sayacı) UYUM-BORCU'dadır.
export function siradakiNo(liste: readonly { no?: unknown }[], onek: string, yil: number = new Date().getFullYear()): string {
  const on = `${onek}-${yil}-`;
  let enBuyuk = 0;
  for (const r of liste) {
    if (typeof r.no === 'string' && r.no.startsWith(on)) {
      const n = parseInt(r.no.slice(on.length), 10);
      if (n > enBuyuk) enBuyuk = n;
    }
  }
  return on + String(enBuyuk + 1).padStart(4, '0');
}

const ONAY_REDDI: KmOnayReddiAlani = 'onay';
const onayReddiMi = (e: unknown): boolean => e instanceof ApiHatasi && e.durum === 403 && e.govde.alan === ONAY_REDDI;
const parca = (p: string): string => encodeURIComponent(p);

export interface KaydetSecenegi {
  karantinaHedefKonumId?: number;
  serbestMiktarlar?: KmOnaylaGovdesi['serbestMiktarlar'];
  etkilenenParcalar?: KmYazGovdesi['etkilenenParcalar'];
}


export interface KmKomutu {
  // Kayıt, taşıdığı sürümle (`_surum`: kişinin gördüğü hâl) yazılır; bu arada değiştiyse sunucu reddeder ve akış hemen yenilenir.
  kaydet: <K extends KmKoleksiyonu>(kol: K, kayit: Partial<KmKoleksiyonTipleri[K]>, secenek?: KaydetSecenegi) => Promise<{ kimlik: string; surum: number } & Pick<KmOnaylaCevabi, 'uyari' | 'bilgi' | 'etiketler'>>;
  // Listeden tek dokunuşluk değişiklik. Aynı kaydın değişiklikleri sırayla gider; `degisen` sırası gelince kişinin gördüğü kayda ve kendi
  // önceki dokunuşlarına göre hesaplanır, null ise yazılmaz. Önceki reddedildiyse sıradaki de eski sürümle gider ve reddedilir.
  degistir: <K extends KmKoleksiyonu>(kol: K, kayit: KmKoleksiyonTipleri[K], degisen: (guncel: KmKoleksiyonTipleri[K]) => Partial<KmKoleksiyonTipleri[K]> | null) => Promise<void>;
  sil: (kol: KmKoleksiyonu, kayit: KmKayit) => Promise<void>;
  onayGeriAl: (kayit: KmKayit) => Promise<void>;
  denetimDofuKapat: (kayit: KmKayit, not: string | null) => Promise<void>;
  ayarKaydet: (ayarlar: KmAyarlari) => Promise<void>;
  dosyaYukle: (kimlik: string, veri: Blob) => Promise<void>;
  dosyaAdresi: (kimlik: string) => string;
  dosyaSil: (kimlik: string) => Promise<void>;
  // Paket kayda yazılmaz; izini yalnız ekran söyleyebilir. Kayıtların izini sunucu yazar.
  faiPaketiIzi: (kimlik: string, no: string | undefined) => Promise<void>;
}

// Ortak dosya deposunun parça boyu (paylasilan/sozlesme/dosya.ts DOSYA_PARCASI).
export const DOSYA_PARCASI = 512 * 1024;

async function ozetHesapla(veri: Uint8Array<ArrayBuffer>): Promise<string> {
  const ozet = new Uint8Array(await crypto.subtle.digest('SHA-256', veri));
  return Array.from(ozet, (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64Yaz(veri: Uint8Array): string {
  let ikili = '';
  for (let i = 0; i < veri.length; i += 0x8000) ikili += String.fromCharCode(...veri.subarray(i, i + 0x8000));
  return btoa(ikili);
}

// Yazma komutları. Kural sunucudadır: onay ve kapanış alanını değiştiren yazma genel uçtan 403 (`alan: onay`) alır ve aynı gövde onay
// ucuna gider; onay işlemi olmayan kişi oradan da reddedilir. Değişiklik izini sunucu yazar (5364).
export function useKmKomutu(): KmKomutu {
  const qc = useQueryClient();
  return useMemo(() => {
    const d = deposu(qc);
    const yenile = () => qc.invalidateQueries({ queryKey: KM_SORGU_ANAHTARI });
    const goster = () => { if (qc.getQueryData(KM_SORGU_ANAHTARI) !== undefined) qc.setQueryData(KM_SORGU_ANAHTARI, d.goruntu('')); };
    // Reddedilen yazmadan sonra ekran beklemeden güncel kaydı görür; "Kaydı yenile" ancak o zaman çıkabilir.
    async function reddedilince<T>(yaz: () => Promise<T>): Promise<T> {
      try {
        return await yaz();
      } catch (e) {
        // Eski sürümde başka bir kural da önce ret verebilir (409); ekran onda da yenilenir.
        if (e instanceof ApiHatasi && e.durum === 409) await cek(d).then(goster, () => undefined);
        throw e;
      }
    }

    async function govdeGonder(kol: string, id: string, govde: Govde, surum: number | null, secenek: KaydetSecenegi): Promise<KmOnaylaCevabi> {
      const yol = `/kalite-merkezi/kayitlar/${parca(kol)}/${parca(id)}`;
      const istek: KmYazGovdesi = {
        govde, surum, ...(secenek.etkilenenParcalar === undefined ? {} : { etkilenenParcalar: secenek.etkilenenParcalar }),
      };
      const onayla = (): Promise<KmOnaylaCevabi> => {
        const onay: KmOnaylaGovdesi = {
          ...istek,
          ...(secenek.karantinaHedefKonumId === undefined ? {} : { karantinaHedefKonumId: secenek.karantinaHedefKonumId }),
          ...(secenek.serbestMiktarlar === undefined ? {} : { serbestMiktarlar: secenek.serbestMiktarlar }),
        };
        return api.post<KmOnaylaCevabi>(`${yol}/onayla`, onay);
      };
      if (onayAlaniDegisiyor(kol, d.govde(kol, id), govde)) return onayla();
      // Önbellek eskiyse kural sunucunun gördüğü kayda göre karar verir: genel uçtan onay reddi gelirse onay ucu denenir.
      try {
        return await api.post<KmOnaylaCevabi>(`${yol}/yaz`, istek);
      } catch (e) {
        if (!onayReddiMi(e)) throw e;
        return onayla();
      }
    }

    async function govdeYaz(kol: string, id: string, kayit: Govde, secenek: KaydetSecenegi = {}): Promise<KmOnaylaCevabi> {
      const { _id, _surum, _degisti, _iz, ...yazilan } = kayit;
      let govde: Govde = yazilan;
      let surum = d.gorulen(kol, id, _surum);
      if (d.cevapsizMi(kol, id)) await cek(d);
      for (let deneme = 0; ; deneme++) {
        // Önceki denemenin cevabı kaybolduysa kayıt yazılmış olabilir: kişinin kendi yazdığı "başkası değiştirdi" sayılmaz.
        const bizim = d.kendiYazdigimiz(kol, id);
        if (bizim !== null) {
          if (degerAyni(damgasiz(bizim.gonderilen), damgasiz(yazilan))) {
            d.sonuclandi(kol, id, d.govde(kol, id) ?? govde, { eski: surum, yeni: bizim.surum });
            goster();
            return { surum: bizim.surum };
          }
          govde = { ...bizim.eklenen, ...yazilan };
          surum = bizim.surum;
        }
        d.gonderildi(kol, id, govde);
        try {
          const cevap = await reddedilince(() => govdeGonder(kol, id, govde, surum, secenek));
          d.sonuclandi(kol, id, govde, { eski: surum, yeni: cevap.surum });
          goster();
          return cevap;
        } catch (e) {
          if (e instanceof ApiHatasi && e.durum < 500) d.sonuclandi(kol, id, govde, null);
          // Cevabı kaybolan yazma bu istekle yarışıp önce kaydolmuş olabilir; ret kendi yazdığımızdansa bir kez onun üstüne gidilir.
          if (deneme > 0 || !eskiSurumHatasiMi(e) || d.kendiYazdigimiz(kol, id) === null) throw e;
        }
      }
    }

    async function faiPaketiIzi(kimlik: string, no: string | undefined): Promise<void> {
      // İz yazılamasa da paket iner.
      await govdeYaz('iz', yeniKimlik('iz'), { islem: 'FAI paketi oluşturma', col: 'insp', id: kimlik, no }).catch(() => undefined);
    }

    const kaydet: KmKomutu['kaydet'] = async (kol, kayit, secenek = {}) => {
      const id = typeof kayit._id === 'string' && kayit._id !== '' ? kayit._id : yeniKimlik(kol);
      const govde: Govde = { ...kayit, guncelleme: new Date().toISOString() };
      const { surum, uyari, bilgi, etiketler } = await govdeYaz(kol, id, govde, secenek);
      void yenile();
      return { kimlik: id, surum, ...(uyari === undefined ? {} : { uyari }), ...(bilgi === undefined ? {} : { bilgi }), ...(etiketler === undefined ? {} : { etiketler }) };
    };

    return {
      kaydet,
      async degistir(kol, kayit, degisen) {
        const id = kayit._id;
        const anahtar = `${kol}/${id}`;
        const is = (d.siralar.get(anahtar) ?? Promise.resolve()).then(async () => {
          const surum = d.kendiSonrasi(kol, id, kayit._surum ?? null);
          const h = d.hal(kol, id);
          const guncel = (h?.govde && h.surum === surum ? { ...h.govde, _id: id, _surum: surum } : kayit) as typeof kayit;
          const yeni = degisen(guncel);
          if (yeni !== null) await kaydet(kol, { ...guncel, ...yeni });
        });
        // Reddedilen değişiklik sıradakini durdurmaz; o da kendi sürümüyle sınanır.
        const sira = is.then(() => undefined, () => undefined);
        d.siralar.set(anahtar, sira);
        void sira.then(() => { if (d.siralar.get(anahtar) === sira) d.siralar.delete(anahtar); });
        return is;
      },
      async sil(kol, kayit) {
        const id = kayit._id;
        const istek: KmSilGovdesi = { surum: d.gorulen(kol, id, kayit._surum) };
        const { surum } = await reddedilince(() => api.post<KmSurumCevabi>(`/kalite-merkezi/kayitlar/${parca(kol)}/${parca(id)}/sil`, istek));
        d.hatirla(kol, id, { govde: null, surum });
        goster();
        void yenile();
      },
      async onayGeriAl(kayit) {
        const surum = d.gorulen('frm', kayit._id, kayit._surum);
        if (surum === null) throw new Error('Form bulunamadı.');
        const istek: KmOnayGeriAlGovdesi = { surum };
        await reddedilince(() => api.post<KmSurumCevabi>(`/kalite-merkezi/formlar/${parca(kayit._id)}/onay-geri-al`, istek));
        // Taslağa dönen gövdeyi sunucu yazar; ekran onu akıştan alır.
        await yenile();
      },
      async denetimDofuKapat(kayit, not) {
        const surum = d.gorulen('capa', kayit._id, kayit._surum);
        if (surum === null) throw new Error('DÖF bulunamadı.');
        const istek: KmDofKapatGovdesi = { surum, not };
        try {
          await tekrarKorumaliGonder((deneme) => api.post<KmSurumCevabi>(`/kalite-merkezi/dof/${parca(kayit._id)}/kapat`, istek, deneme));
        } finally {
          // Kapanış alanlarını sunucu yazar; reddedilen kapatmada da pencere kaydın son hâlini gösterir.
          await yenile();
        }
      },
      async ayarKaydet(ayarlar) {
        await govdeYaz(AYAR, GENEL, { ...(d.govde(AYAR, GENEL) ?? {}), ...ayarlar });
        void yenile();
      },
      async dosyaYukle(id, blob) {
        const veri = new Uint8Array(await blob.arrayBuffer());
        const ozet = await ozetHesapla(veri);
        const toplam = Math.max(1, Math.ceil(veri.length / DOSYA_PARCASI));
        for (let sira = 0; sira < toplam; sira++) {
          const p = veri.subarray(sira * DOSYA_PARCASI, (sira + 1) * DOSYA_PARCASI);
          const { tamam } = await api.post<{ tamam: boolean }>(`/dosyalar/${ozet}/parca`, { sira, toplam, veri: base64Yaz(p) }, { kayitDegil: true });
          if (tamam) break;
        }
        await api.post<KmDosyaCevabi>(`/kalite-merkezi/dosyalar/${parca(id)}/bagla`, { ozet, ad: id });
      },
      dosyaAdresi: (id) => `/api/kalite-merkezi/dosyalar/${parca(id)}`,
      async dosyaSil(id) {
        await api.post(`/kalite-merkezi/dosyalar/${parca(id)}/sil`);
      },
      faiPaketiIzi,
    };
  }, [qc]);
}

// Uygulamanın `kym-me` tercihi (dolduran, muayeneci, bölüm, atölye modu): kişiye özel kolaylık, tarayıcıda kalır; okunamazsa boş.
export interface KmTercihi { dolduran?: string; muayeneci?: string; bolum?: string; shop?: boolean; [alan: string]: unknown }
const TERCIH_ANAHTARI = 'kym-me';

export function kmTercihi(): KmTercihi {
  try {
    const o: unknown = JSON.parse(localStorage.getItem(TERCIH_ANAHTARI) ?? '{}');
    return o !== null && typeof o === 'object' ? (o as KmTercihi) : {};
  } catch {
    return {};
  }
}

export function tercihYaz(degisen: Partial<KmTercihi>): void {
  try {
    localStorage.setItem(TERCIH_ANAHTARI, JSON.stringify({ ...kmTercihi(), ...degisen }));
  } catch {
    /* tarayıcı depolaması kapalıysa tercih yalnız bu oturumda kalır */
  }
}

// Kaydedilen formdaki kişi alanları sonraki formun ön değeri olur (uygulamadaki remember).
export function kisileriHatirla(o: Record<string, unknown>): void {
  const degisen: Partial<KmTercihi> = {};
  for (const k of ['dolduran', 'muayeneci', 'bolum'] as const) if (typeof o[k] === 'string' && o[k] !== '') degisen[k] = o[k];
  if (Object.keys(degisen).length) tercihYaz(degisen);
}
