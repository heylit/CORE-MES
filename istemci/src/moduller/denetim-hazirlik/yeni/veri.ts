import { useCallback, useEffect, useRef, useState } from 'react';
import type { BelgeCevabi, BenCevabi, KisilerCevabi, OlcuAletleriCevabi } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import { api, ApiHatasi, hataIletisi } from '../../../ortak/veri/api.ts';
import { birlestirDepo, cakismaKapandiMi, cakismayiYaz, esit, yolaYaz, yoldanOku, type Cakisma, type Yol } from './kurallar/birlestir.ts';
import { depoMetni, depoOku } from './normalize.ts';
import type { Depo } from './tipler.ts';

// Veri katmanı (204 a): yeni ekran bugünkü çerçevenin kaydını aynı uçlarla okur ve yazar. Kayıt tek belgedir
// (`yerel/kalite-denetim-v4`, `veri.deger` JSON metni); iki ekran aynı anda açık olabilir, bu yüzden her yazma sürüm denetimlidir. Başkası
// araya girdiyse son hâl okunur, alan alan birleştirilir ve yeni sürümle yazılır; aynı yere yazılan değer çakışma olarak kişiye gösterilir.
// Ekran durumu kayda yazılmaz (ekran-durumu.ts); yazma yalnız veri değişince olur.

export const BELGE_YOLU = 'yerel/kalite-denetim-v4';
export const KOK = '/denetim-hazirlik';
// 329 a: ölçü aletleri Kalibrasyon modülünde yönetilir; bu ekran listeyi yalnız okur, ekleme ve düzenleme oraya götürür.
export const OLCU_ALETI_YOLU = '/kalibrasyon';
// Çerçeve köprüsüyle aynı gecikme: art arda değişiklik tek yazmada toplanır.
export const YAZMA_GECIKMESI_MS = 800;
// Başkasının değişikliği bu sıklıkla aranır (çerçevede 10 sn).
export const YOKLAMA_MS = 10_000;
const EN_UZUN_BEKLEME_MS = 60_000;
// Art arda birleştirme sınırı: her denemede başkası araya girerse bağlantı hatası gibi bekleyip yeniden denenir.
export const BIRLESTIRME_SINIRI = 5;
// Kişi yazı kutusunda bu süre içinde yazdıysa yoklama metni değiştirmez; fark sonraki yazmada birleşir.
const YAZIYOR_MS = 60_000;

export const cakismaIletisi = (n: number): string => `Aynı yere başka biri önce yazdı: ${String(n)} cevabınız yazılmadı. Sayfanın üstündeki listeden seçin.`;
export const KAPANAN_ILETISI = (n: number): string => `${String(n)} cevabınız yazılmadı: aynı yere başka biri önce yazmıştı. Kayıtta onun değeri var.`;
export const YOGUN_ILETISI = 'Kaydı şu an başkaları da değiştiriyor; değişikliğiniz ekranda duruyor ve kendiliğinden yeniden denenir. Sayfayı kapatmayın.';
export const YETKI_ILETISI = 'Bu değişikliği kaydetme yetkiniz yok; değişiklik kaydedilmedi.';
export const BAGLANTI_ILETISI = 'Değişiklik sunucuya kaydedilemedi; bağlantı dönünce kendiliğinden yeniden denenir. Sayfayı kapatmayın.';
export const BUYUK_ILETISI = 'Kayıt sunucunun kabul ettiği boyutu aştı; son değişiklik kaydedilmedi ve ekran son kaydedilen hâle döndü. Yöneticiye haber verin.';
export const REDDEDILDI_ILETISI = 'Sunucu bu değişikliği kabul etmedi; ekran son kaydedilen hâle döndü.';

// Yeniden denemekle geçmeyen redler (yetki, doğrulama, boyut): değişiklik bırakılır. 401 oturum dönünce geçer, 409
// birleştirilir; ikisi burada değildir.
const KALICI_RET = new Set([400, 403, 404, 413, 422]);
const retIletisi = (e: ApiHatasi): string =>
  e.durum === 413 ? BUYUK_ILETISI : e.durum === 403 ? (e.sunucuIletisi ?? YETKI_ILETISI) : (e.sunucuIletisi ?? REDDEDILDI_ILETISI);

// kayitli: sunucudakiyle aynı; bekliyor: yazılacak değişiklik var; hata: bağlantı sorunu, yeniden denenir;
// yetkisiz: son değişiklik reddedildi (yetki, doğrulama ya da boyut), ekran son kaydedilen hâle döndü, sonrakiler denenir.
export type KayitDurumu = 'kayitli' | 'bekliyor' | 'hata' | 'yetkisiz';

export interface Yukleme {
  ben: BenCevabi;
  depo: Depo;
  surum: number | null;
  aletler: OlcuAletleriCevabi['aletler'];
  kisiler: KisilerCevabi['kisiler'];
}

const belgeMetni = (c: BelgeCevabi): string | null => {
  const d = c.belge?.veri['deger'];
  return typeof d === 'string' ? d : null;
};

// Açılış sırası çerçeveyle aynı: kimlik, boş depoda yöneticinin başlangıç kurulumu, kayıt, ölçü aletleri. Kişiler yalnız öneri içindir;
// alınamazsa ekran açılır.
export async function yukle(): Promise<Yukleme> {
  let ben = await api.get<BenCevabi>('/denetim-hazirlik/ben');
  if (ben.kurulumGerekli && ben.yonetici) {
    await api.post('/denetim-hazirlik/kurulum');
    ben = await api.get<BenCevabi>('/denetim-hazirlik/ben');
  }
  const [belge, olcu, kisiler] = await Promise.all([
    api.get<BelgeCevabi>(`/denetim-hazirlik/belge?yol=${encodeURIComponent(BELGE_YOLU)}`),
    api.get<OlcuAletleriCevabi>('/denetim-hazirlik/olcu-aletleri'),
    api.get<KisilerCevabi>('/denetim-hazirlik/kisiler').catch((): KisilerCevabi => ({ kisiler: [] })),
  ]);
  return { ben, depo: depoOku(belgeMetni(belge)), surum: belge.belge?.surum ?? null, aletler: olcu.aletler, kisiler: kisiler.kisiler };
}

export interface DepoYazici {
  depo: Depo | null;
  kayit: KayitDurumu;
  // Yeni depo hemen gösterilir, yazma gecikmeyle yapılır.
  // `ek`: form açıkken başkasının da değiştirdiği, bu yüzden yazılmayan alanlar.
  yaz: (yeni: Depo, ek?: readonly Cakisma[]) => void;
  // Ekrandaki güncel depo; birleştirme ile çizim arasında gelen değişiklik eski hâlin üstüne kurulmasın diye buradan okunur.
  simdiki: () => Depo | null;
  // Yazılamayan değerler; `kayittaki` o yerin kayıttaki güncel hâlini verir (odaktaki kutu kişinin metnini gösterirken de).
  cakismalar: readonly Cakisma[];
  kayittaki: () => Depo | null;
  coz: (anahtar: string, secim: 'benim' | 'kayit') => void;
}

interface Secenek {
  ilk: Yukleme | null;
  // goster: bildirim, kişiyi yazılamayan cevapların listesine götürür.
  uyar: (ileti: string, goster?: boolean) => void;
}

// Çakışan alan kişinin yazmakta olduğu kutuysa, kutudan çıkana dek ekranda kendi metni kalır; kayıtta öteki değer durur.
interface Tutulan { anahtar: string; parca: number; ek: string | null; yol: Yol; deger: unknown; kutu: Element }

const YAZI_TURLERI = new Set(['text', 'search', '']);
const odaktakiKutu = (): HTMLInputElement | HTMLTextAreaElement | null => {
  const e = document.activeElement;
  if (e instanceof HTMLTextAreaElement) return e;
  return e instanceof HTMLInputElement && YAZI_TURLERI.has(e.type) ? e : null;
};
const nesneMi = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

function tutulacak(cakismalar: readonly Cakisma[]): Tutulan | null {
  const kutu = odaktakiKutu();
  if (!kutu || kutu.value === '') return null;
  for (const c of cakismalar) {
    if (c.tur !== 'alan') continue;
    for (const [parca, p] of c.parcalar.entries()) {
      if (p.benim === kutu.value) return { anahtar: c.anahtar, parca, ek: null, yol: p.yol, deger: p.benim, kutu };
      const benim = p.benim;
      const ek = nesneMi(benim) ? Object.keys(benim).find((k) => benim[k] === kutu.value) : undefined;
      if (ek !== undefined) return { anahtar: c.anahtar, parca, ek, yol: [...p.yol, ek], deger: kutu.value, kutu };
    }
  }
  return null;
}

const yerineKoy = (d: Depo, yol: Yol, deger: unknown): Depo => {
  const k = JSON.parse(JSON.stringify(d)) as Depo;
  yolaYaz(k, yol, deger);
  return k;
};

const belgeOku = (): Promise<BelgeCevabi> => api.get<BelgeCevabi>(`/denetim-hazirlik/belge?yol=${encodeURIComponent(BELGE_YOLU)}`);
const BOS_DEPO: Depo = { active: '', order: [], data: {}, lastBackup: 0 };

export function useDepoYazici({ ilk, uyar }: Secenek): DepoYazici {
  const [depo, depoYazDurum] = useState<Depo | null>(ilk?.depo ?? null);
  const [kayit, kayitYaz] = useState<KayitDurumu>('kayitli');
  const [cakismalar, cakismalarYaz] = useState<readonly Cakisma[]>([]);
  // Kayda gidecek hâl. Ekrandaki (`gorunen`) yalnız tutulan kutuda bundan farklıdır.
  const son = useRef<Depo | null>(ilk?.depo ?? null);
  const gorunen = useRef<Depo | null>(ilk?.depo ?? null);
  // Sunucudaki son hâl: birleştirmenin temeli; reddedilen değişiklik ekranda kalmasın diye de buna dönülür.
  const kaydedilen = useRef<Depo | null>(ilk?.depo ?? null);
  const surum = useRef<number | null>(ilk?.surum ?? null);
  const yazilan = useRef<string | null>(ilk ? depoMetni(ilk.depo) : null);
  // Cevabı gelmeyen yazma sunucuya varmış olabilir.
  const belirsiz = useRef<Depo | null>(null);
  const acikCakismalar = useRef<readonly Cakisma[]>([]);
  const tutulan = useRef<Tutulan | null>(null);
  const zamanlayici = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bekleme = useRef(2500);
  const yaziyor = useRef(false);
  const sonYazis = useRef(0);
  const kapandi = useRef(false);
  const uyarildi = useRef({ baglanti: false });
  const uyarRef = useRef(uyar);
  uyarRef.current = uyar;

  // Kaydın yeni hâlini ekrana verir; kayda kendiliğinden giren çakışma satırları düşer.
  const goster = useCallback((yeni: Depo) => {
    son.current = yeni;
    const kalan = acikCakismalar.current.filter((c) => !cakismaKapandiMi(yeni, c));
    if (kalan.length !== acikCakismalar.current.length) { acikCakismalar.current = kalan; cakismalarYaz(kalan); }
    let t = tutulan.current;
    if (t && (t.kutu !== document.activeElement || !kalan.some((c) => c.anahtar === t?.anahtar))) t = tutulan.current = null;
    gorunen.current = t ? yerineKoy(yeni, t.yol, t.deger) : yeni;
    depoYazDurum(gorunen.current);
  }, []);

  useEffect(() => {
    if (!ilk) return;
    kaydedilen.current = ilk.depo;
    surum.current = ilk.surum;
    yazilan.current = depoMetni(ilk.depo);
    belirsiz.current = null;
    acikCakismalar.current = [];
    cakismalarYaz([]);
    goster(ilk.depo);
    kayitYaz('kayitli');
  }, [ilk, goster]);

  // Aynı yer için tek satır durur; satır yeniyse kişiye söylenir.
  const cakismaEkle = useCallback((gelenler: readonly Cakisma[]) => {
    if (gelenler.length === 0) return;
    const gelen = new Map(gelenler.map((x) => [x.anahtar, x]));
    const eski = new Set(acikCakismalar.current.map((x) => x.anahtar));
    const yeniler = gelenler.filter((x) => !eski.has(x.anahtar));
    acikCakismalar.current = [...acikCakismalar.current.map((x) => gelen.get(x.anahtar) ?? x), ...yeniler];
    cakismalarYaz(acikCakismalar.current);
    const n = yeniler.filter((x) => x.tur !== 'kaldi').length;
    if (n > 0) uyarRef.current(kapandi.current ? KAPANAN_ILETISI(n) : cakismaIletisi(n), !kapandi.current);
  }, []);

  // Başkası araya girdi: sunucudaki son hâl okunur, ekrandaki değişiklik onun üstüne kurulur.
  const birlestir = useCallback(async (): Promise<void> => {
    const c = await belgeOku();
    const onlarin = depoOku(belgeMetni(c));
    const benim = son.current;
    if (!benim) return;
    const metin = depoMetni(onlarin);
    const giden = belirsiz.current;
    // Sunucudaki tam olarak cevabı gelmeyen yazmaysa araya giren yoktur; kayıt ilk kez açılıyorsa ortak geçmiş yoktur.
    const temel = giden && depoMetni(giden) === metin ? giden : surum.current === null ? BOS_DEPO : kaydedilen.current ?? BOS_DEPO;
    const r = birlestirDepo(temel, benim, onlarin, giden ?? undefined);
    belirsiz.current = null;
    kaydedilen.current = onlarin;
    surum.current = c.belge?.surum ?? null;
    yazilan.current = metin;
    cakismaEkle(r.cakismalar);
    tutulan.current ??= tutulacak(r.cakismalar);
    goster(r.sonuc);
  }, [goster, cakismaEkle]);

  const gonder = useCallback(async (): Promise<void> => {
    zamanlayici.current = null;
    if (!son.current || yaziyor.current) return;
    if (depoMetni(son.current) === yazilan.current) { kayitYaz('kayitli'); return; }
    yaziyor.current = true;
    let gonderilen = son.current;
    try {
      for (let deneme = 1; ; deneme++) {
        gonderilen = son.current;
        const metin = depoMetni(gonderilen);
        if (metin === yazilan.current) break;
        try {
          const c = await api.post<BelgeCevabi>('/denetim-hazirlik/belge/yaz', { yol: BELGE_YOLU, kip: 'tam', veri: { deger: metin }, beklenenSurum: surum.current });
          surum.current = c.belge?.surum ?? surum.current;
          yazilan.current = metin;
          kaydedilen.current = gonderilen;
          belirsiz.current = null;
          break;
        } catch (e) {
          if (!(e instanceof ApiHatasi)) belirsiz.current = gonderilen;
          if (!(e instanceof ApiHatasi) || e.durum !== 409 || deneme >= BIRLESTIRME_SINIRI) throw e;
        }
        await birlestir();
      }
      bekleme.current = 2500;
      uyarildi.current.baglanti = false;
      kayitYaz(depoMetni(son.current) === yazilan.current ? 'kayitli' : 'bekliyor');
    } catch (e) {
      if (e instanceof ApiHatasi && KALICI_RET.has(e.durum)) {
        // Kalıcı ret çakışma değildir: yazma durmaz, yalnız bu değişiklik bırakılır. Ekran son kaydedilen hâle döner; reddedilen hâl
        // ekranda kalsaydı sonraki her tam yazma onu da taşır ve yine reddedilirdi. Her ret söylenir: her biri kaybolan bir değişikliktir.
        const geri = kaydedilen.current ?? gonderilen;
        yazilan.current = depoMetni(geri);
        tutulan.current = null;
        goster(geri);
        kayitYaz('yetkisiz');
        uyarRef.current(retIletisi(e));
      } else {
        kayitYaz('hata');
        if (!uyarildi.current.baglanti) {
          uyarildi.current.baglanti = true;
          uyarRef.current(e instanceof ApiHatasi && e.durum === 409 ? YOGUN_ILETISI : hataIletisi(e, BAGLANTI_ILETISI));
        }
        bekleme.current = Math.min(bekleme.current * 2, EN_UZUN_BEKLEME_MS);
        zamanlayici.current ??= setTimeout(() => { void gonder(); }, bekleme.current);
      }
    } finally {
      yaziyor.current = false;
    }
    // Yazma sürerken gelen değişiklik bekletilmez.
    if (depoMetni(son.current) !== yazilan.current && zamanlayici.current === null) {
      zamanlayici.current = setTimeout(() => { void gonder(); }, YAZMA_GECIKMESI_MS);
    }
  }, [birlestir, goster]);

  const kaydaGonder = useCallback((yeni: Depo) => {
    goster(yeni);
    kayitYaz('bekliyor');
    if (zamanlayici.current) clearTimeout(zamanlayici.current);
    zamanlayici.current = setTimeout(() => { void gonder(); }, YAZMA_GECIKMESI_MS);
  }, [goster, gonder]);

  const yaz = useCallback((yeni: Depo, ek: readonly Cakisma[] = []) => {
    const onceki = gorunen.current;
    const kayittaki = son.current;
    sonYazis.current = Date.now();
    let yazilacak = yeni;
    const t = tutulan.current;
    if (t && kayittaki) {
      // Tutulan kutuya yazılan çakışma satırına gider, kayda değil.
      t.deger = yoldanOku(yeni, t.yol);
      yazilacak = yerineKoy(yeni, t.yol, yoldanOku(kayittaki, t.yol));
    }
    acikCakismalar.current = acikCakismalar.current.flatMap((c) => {
      if (t && c.anahtar === t.anahtar) {
        return [{ ...c, parcalar: c.parcalar.map((p, i) => (i !== t.parca ? p : { ...p, benim: t.ek === null ? t.deger : { ...(p.benim as object), [t.ek]: t.deger } })) }];
      }
      // Kişi aynı yeri yeniden doldurduysa eski değerini sormanın anlamı kalmaz.
      return c.parcalar.some((p) => !esit(yoldanOku(onceki, p.yol), yoldanOku(yeni, p.yol))) ? [] : [c];
    });
    cakismaEkle(ek);
    cakismalarYaz(acikCakismalar.current);
    kaydaGonder(yazilacak);
  }, [kaydaGonder, cakismaEkle]);

  const coz = useCallback((anahtar: string, secim: 'benim' | 'kayit') => {
    const c = acikCakismalar.current.find((x) => x.anahtar === anahtar);
    if (!c || !son.current) return;
    acikCakismalar.current = acikCakismalar.current.filter((x) => x !== c);
    cakismalarYaz(acikCakismalar.current);
    if (secim === 'benim') kaydaGonder(cakismayiYaz(son.current, c));
    else goster(son.current);
  }, [kaydaGonder, goster]);

  // Kutudan çıkılınca kayıttaki değer görünür. Pencere değişimi de olay üretir ama odak kutuda kalır; o zaman dokunulmaz.
  useEffect(() => {
    const cik = () => {
      if (tutulan.current && son.current && tutulan.current.kutu !== document.activeElement) goster(son.current);
    };
    document.addEventListener('focusout', cik);
    return () => { document.removeEventListener('focusout', cik); };
  }, [goster]);

  // Başkasının yazdığı: bekleyen değişiklik yoksa sunucudaki son hâl alınır; varsa yazma farkı zaten bulur.
  useEffect(() => {
    if (!ilk) return undefined;
    const mesgul = () => zamanlayici.current !== null || yaziyor.current || (odaktakiKutu() !== null && Date.now() - sonYazis.current < YAZIYOR_MS);
    const z = setInterval(() => {
      if (document.hidden || mesgul()) return;
      const baslangic = surum.current;
      void belgeOku().then((c) => {
        const yeniSurum = c.belge?.surum ?? null;
        if (yeniSurum === surum.current || surum.current !== baslangic || mesgul()) return;
        const d = depoOku(belgeMetni(c));
        kaydedilen.current = d;
        surum.current = yeniSurum;
        yazilan.current = depoMetni(d);
        goster(d);
      }, () => { /* yoklama hatası sessizdir; yazma hatası ayrıca bildirilir */ });
    }, YOKLAMA_MS);
    return () => { clearInterval(z); };
  }, [ilk, goster]);

  // Sayfa kapanırken bekleyen yazma hemen gönderilir.
  useEffect(() => {
    kapandi.current = false;
    const kapan = () => {
      if (zamanlayici.current) { clearTimeout(zamanlayici.current); void gonder(); }
    };
    window.addEventListener('pagehide', kapan);
    return () => {
      window.removeEventListener('pagehide', kapan);
      kapandi.current = true;
      const n = acikCakismalar.current.filter((c) => c.tur !== 'kaldi').length;
      if (n > 0) uyarRef.current(KAPANAN_ILETISI(n));
      kapan();
    };
  }, [gonder]);

  // Yazılmamış cevap varken sekme kapatılırsa tarayıcı sorar.
  const yazilmamis = kayit === 'bekliyor' || kayit === 'hata' || cakismalar.some((c) => c.tur !== 'kaldi');
  useEffect(() => {
    if (!yazilmamis) return undefined;
    const sor = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', sor);
    return () => { window.removeEventListener('beforeunload', sor); };
  }, [yazilmamis]);

  const simdiki = useCallback(() => gorunen.current, []);
  const kayittaki = useCallback(() => son.current, []);
  return { depo, kayit, yaz, simdiki, cakismalar, kayittaki, coz };
}
