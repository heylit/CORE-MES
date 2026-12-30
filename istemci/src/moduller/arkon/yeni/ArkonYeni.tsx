import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { maddeGorunurMu } from '#paylasilan/sayfalar.ts';
import type { ArkonBenCevabi, ArkonRolu, CalismaDevralGovdesi, KuralGecisiOnayGovdesi, MakineDevralGovdesi } from '#paylasilan/sozlesme/arkon.ts';
import { bekleyenKayitIletisi } from '../../../../../arkon/web/src/data/bekleyen-kayit.ts';
import { Dugme, DurumKutusu, Pencere, Simge, useBildirim } from '../../../ortak/arayuz/index.ts';
import { useEkranGorunur } from '../../../ortak/rota/kalici.tsx';
import { ApiHatasi, api, hataIletisi } from '../../../ortak/veri/api.ts';
import { useCikis, useOturum } from '../../../ortak/veri/oturum.ts';
import { useTema } from '../../../ortak/veri/tema.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { EMIR_PARAMETRESI, IS_PARAMETRESI, KART_PARAMETRESI, TMI_HEDEFLERI, emirParametresiOku, emirSeciminiGonder, reddiBildirimi, tmiRetMetni, devralEngelleri, type BitisNotu, type KuralGecisiRedi, type MakineDoluRedi } from '../baglanti.ts';
import { MakineDevralPenceresi, devralMetni, smartesIsiMi } from '../MakineDevralPenceresi.tsx';
import { KuralGecisiPenceresi } from '../KuralGecisiPenceresi.tsx';
import { CagriBandi } from './ayarlar/index.tsx';
import { adreseTasi } from './adresler.ts';
import { GONDER_PARAMETRESI, TOPLU_PARAMETRESI } from './hazirlik/toplu.ts';
import { MalKabulPaneli } from './hazirlik/MalKabulPaneli.tsx';
import { ArkonCizimOrtami } from './cizim/ortam.tsx';
import { ayarlariOku, ILK_AYARLAR, type ArkonAyarlari } from './cekirdek/ayarlar.ts';
import { mobilMi, TASARIM_GENISLIGI, TASARIM_YUKSEKLIGI } from './cekirdek/olcek.ts';
import type { Perm } from './cekirdek/tipler.ts';
import { yerel } from './cekirdek/yerel.ts';
import { IS_TURLERI } from './hazirlik/kurallar.ts';
import { ONIZLEME_SEKME_OLAYI } from './operator/onizleme-olay.ts';
import { sayfaGorunur, yetkiVar } from './cekirdek/yetki.ts';
import { ArkonAyarParcasiKaynagi, ArkonBaglamiKaynagi, ArkonDarAlanKaynagi, useCakismaUyarisi, type ArkonBaglami, type TmiHedefi } from './veri/baglam.ts';
import { depoyuBaslat, type ArkonDeposu, type ArkonDurumu } from './veri/depo.ts';
import { tasiyiciYap } from './veri/tasiyici.ts';
import { SAYFALAR, SEKMELI_SAYFALAR, arkonGirisSayfasi, arkonIslemleri, sayfaAdresi, sayfaMi, sekmeAcikMi, sekmeMaddeleri, type ArkonSayfasi, type SayfaTanimi, type SekmeMaddesi } from './sayfalar.ts';
import './arkon-yeni.css';

// TS geçişinin Arkon ekranı (Soru 271 c): Üretim Terminali ve Üretim Hazırlık kabuğun içinde, çerçevesiz. Eski adresine geçti (541, 527 1 a):
// sayfayı gören herkes açar. Gezinme kabuğun ikinci menü şeridindedir; ekran kendi sekmesini çizmez (553 1 a).
export function ArkonYeni() {
  return <ArkonYeniEkrani />;
}

// Ayrı sayfa (Üretim Terminali, Kuyruk): eski sayfa gibi TMI sayfa işlemi ve Arkon sayfa yetkisiyle açılır.
export type TasinanSayfa = 'kuyruk' | 'operator';
export function ArkonAyriSayfa({ sayfa }: { sayfa: TasinanSayfa }) {
  const islemler = useOturum().data?.islemler;
  if (sayfa === 'operator' && islemler === undefined) return <DurumKutusu durum="yukleniyor" />;
  if (sayfa === 'operator' && islemler !== undefined && yalnizMalKabul(islemler)) {
    return <section className="tc-ay-icerik" aria-label="Mal kabul" data-sayfa="mal-kabul"><MalKabulPaneli /></section>;
  }
  if (sayfa === 'operator' && islemler !== undefined && yalnizYukle(islemler)) {
    return <YuklemeSayfasi />;
  }
  return <ArkonYeniEkrani sabitSayfa={sayfa} />;
}

// Terminalin düzeni sayfanın görünür boyuna oturur; ölçüyü Arkon'un öteki sayfaları gibi kök verir.
const YuklePaneli = lazy(async () => ({ default: (await import('./operator/index.tsx')).YuklePaneli }));
function YuklemeSayfasi() {
  const [kok, kokYaz] = useState<HTMLDivElement | null>(null);
  useEkranAlani(kok, false);
  return <div className="tc-ay" ref={kokYaz}><section className="tc-ay-icerik" aria-label="Yükleme" data-sayfa="yukle">
    <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><YuklePaneli /></Suspense>
  </section></div>;
}

// 2039 a: Arkon rolü olmayan depo kullanıcısı terminalde yalnız mal kabulü görür; Arkon'un kişi kaydı (/arkon/ben) istenmez, çünkü
// Arkon rolü yoktur ve sunucu reddeder. Liste sunucunun rol sırasıdır (sunucu/moduller/arkon/kurallar.ts ROL_SIRASI).
const ARKON_ROL_ISLEMLERI: readonly string[] = ['arkon.yonetici', 'arkon.planlama', 'arkon.hazirlik', 'arkon.kalite', 'arkon.bakim', 'arkon.amir', 'arkon.operator'];
export const yalnizMalKabul = (islemler: readonly string[]): boolean =>
  islemler.includes('stok.giris') && !islemler.some((i) => ARKON_ROL_ISLEMLERI.includes(i));
// Sevkiyat çalışanı (22.11.2026): Arkon rolü ve mal kabul yetkisi yok, stok çıkışı var; terminalde yalnız Yükle bölümünü görür.
export const yalnizYukle = (islemler: readonly string[]): boolean =>
  islemler.includes('stok.cikis') && !islemler.includes('stok.giris') && !islemler.some((i) => ARKON_ROL_ISLEMLERI.includes(i));

// Sistem Ayarları'ndaki Arkon bölümü: Üretim Hazırlık > Ayarlar'ın kendisi, aynı görünürlük ve aynı kayıt. Adres Sistem Ayarları'nındır;
// sayfa açık değilse giriş sayfasına götürülmez, yerinde "açık değil" yazar.
export function ArkonAyarBolumu() {
  return <ArkonAyarParcasiKaynagi.Provider value><ArkonYeniEkrani sabitSayfa="ayarlar" /></ArkonAyarParcasiKaynagi.Provider>;
}

type SabitSayfa = TasinanSayfa | 'ayarlar';
const RET_BILDIRIMI_SINIRI = 20;

// Sunucunun "bu kişiye açık değil" ya da "oturum bitti" cevabı; kopukluk, yoğunluk (429) ve sunucu hatası (5xx) kişi hakkında bir şey söylemez.
const sunucuReddetti = (hata: unknown): boolean => hata instanceof ApiHatasi && hata.durum < 500 && hata.durum !== 429;

function ArkonYeniEkrani({ sabitSayfa }: { sabitSayfa?: SabitSayfa }) {
  const oturum = useOturum();
  const islemler = useMemo(() => oturum.data?.islemler ?? [], [oturum.data]);
  const sorguIstemcisi = useQueryClient();
  const ben = useQuery({
    queryKey: anahtarlar.ben,
    // Ret, sonraki kopuklukla silinmez: kapanan ekranı yalnız yeni bir kayıt açar.
    queryFn: () => api.get<ArkonBenCevabi>('/arkon/ben').catch((hata: unknown) => {
      const onceki = sorguIstemcisi.getQueryState(anahtarlar.ben)?.error;
      throw sunucuReddetti(onceki) && !sunucuReddetti(hata) ? onceki : hata;
    }),
  });
  const { tema } = useTema();
  const { bildir, kaldir } = useBildirim();
  const cikis = useCikis();
  const { sayfa: adresSayfasi } = useParams();
  const saltOkunur = (sabitSayfa ?? adresSayfasi) === 'onizle';
  // "Operatör gözüyle" penceresi açıkken de yazma TMI'ye gitmez (eskide önizleme ayrı çerçevede, kendi salt okunur açılışındaydı).
  const [onizleme, onizlemeYaz] = useState<string | null>(null);

  // Taşıyıcının çağırdıkları her açılışta yeniden kurulmasın diye son değerler ref'te tutulur.
  const bildirRef = useRef(bildir);
  bildirRef.current = bildir;
  const cikisRef = useRef(cikis.mutate);
  cikisRef.current = cikis.mutate;
  const saltOkunurRef = useRef(saltOkunur);
  saltOkunurRef.current = saltOkunur || onizleme !== null;
  const temaRef = useRef(tema);
  temaRef.current = tema;
  const benRef = useRef({ cevap: ben.data, zaman: ben.dataUpdatedAt });
  benRef.current = { cevap: ben.data, zaman: ben.dataUpdatedAt };
  // Köprünün ret bildirimleri metnine göre: ekran aynı reddi kendi iletisiyle söyleyince köprününki kaldırılır.
  const retBildirimleri = useRef(new Map<string, number>());
  const tmiRetiniUstlen = useCallback((ileti: string) => {
    // Kayıttan önce gelen reddi köprü kendi önekiyle söyler ("Kayıt kaydedilmedi (events): ...").
    const onekli = ['events', 'counts'].map((tur) => reddiBildirimi('POST', `/log/${tur}`, { durum: 409, govde: { error: ileti } }));
    onekli.push(reddiBildirimi('POST', '/log/calls', { durum: 409, govde: { error: ileti } }, '{"phase":"ack"}'));
    for (const metin of [tmiRetMetni(ileti), ...onekli]) {
      const no = metin === null ? undefined : retBildirimleri.current.get(metin);
      if (metin === null || no === undefined) continue;
      retBildirimleri.current.delete(metin);
      kaldir(no);
    }
  }, [kaldir]);

  const bitisDinleyici = useRef<((not: BitisNotu) => boolean) | null>(null);
  const bitisNotuDinle = useCallback((f: ((not: BitisNotu) => boolean) | null) => { bitisDinleyici.current = f; }, []);

  // Makine başka işte doluyken reddedilen başlatmalar sırayla sorulur (çerçevedeki gibi).
  const [devralmalar, devralmalarYaz] = useState<MakineDoluRedi[]>([]);
  // 4213-2: "Sorarak geç" engeline takılan başlatmalar sırayla gerekçe penceresinde sorulur.
  const [gecisler, gecislerYaz] = useState<KuralGecisiRedi[]>([]);

  const kisi = ben.data?.kisi;
  const kisiAnahtari = kisi === undefined ? null : JSON.stringify(kisi);
  const [depo, depoYaz] = useState<ArkonDeposu | null>(null);
  const [depoHatasi, depoHatasiYaz] = useState<unknown>(null);
  useEffect(() => {
    if (kisi === undefined) return undefined;
    let iptal = false;
    const benVerisi = benRef.current;
    const tasiyici = tasiyiciYap({
      koken: window.location.origin,
      ...(benVerisi.cevap === undefined ? {} : { ben: { cevap: benVerisi.cevap, zaman: benVerisi.zaman } }),
      cikis: () => cikisRef.current(),
      reddedildi: (ileti) => {
        const no = bildirRef.current('hata', `CORE: ${ileti}`);
        const retler = retBildirimleri.current;
        retler.delete(ileti);
        retler.set(ileti, no);
        // Üstlenilmeyen retler birikmesin: en eskisi düşer (bildirim yerinde kalır, yalnız kaldırılamaz).
        const eski = retler.keys().next().value;
        if (retler.size > RET_BILDIRIMI_SINIRI && eski !== undefined) retler.delete(eski);
      },
      uyari: (ileti) => bildirRef.current('bilgi', `CORE: ${ileti}`),
      bitisNotu: (not) => { if (bitisDinleyici.current?.(not) !== true) bildirRef.current('bilgi', `CORE: ${not.ileti}`); },
      makineDolu: (red) => devralmalarYaz((l) => [...l, red]),
      kuralGecisi: (red) => gecislerYaz((l) => [...l, red]),
      saltOkunur: () => saltOkunurRef.current,
    });
    depoyuBaslat({ kisi, tema: temaRef.current, tasiyici }).then(
      (d) => { if (!iptal) { depoHatasiYaz(null); depoYaz(d); } },
      (h: unknown) => { if (!iptal) depoHatasiYaz(h); },
    );
    return () => { iptal = true; tasiyici.kapat(); };
    // Kişi değişmedikçe veri katmanı yeniden bağlanmaz; ben cevabının yenilenmesi aynı kişiyi verir.
  }, [kisiAnahtari]);

  // Oturumu açık kişinin kaydı eldeyken yenilemenin kopuklukla düşmesi ekranı kapatmaz (App'teki oturum kuralı): operatör çalışmayı sürdürür,
  // kopukluğu kabuktaki şerit yazar. Bağlantı dönünce kayıt yeniden okunur; ret gelirse ekran kapanır.
  const kayitGecerli = kisi !== undefined && kisi.kimlik === String(oturum.data?.id) && !sunucuReddetti(ben.error);
  if (ben.isError && !kayitGecerli) return <DurumKutusu durum="hata" mesaj={hataIletisi(ben.error, 'Üretim açılamadı.')} yenile={() => { void ben.refetch(); }} />;
  if (depoHatasi !== null) return <DurumKutusu durum="hata" mesaj={hataIletisi(depoHatasi, 'Üretim verisi açılamadı.')} />;
  if (kisi === undefined || depo === null) return <DurumKutusu durum="yukleniyor" />;
  return (
    <AcikEkran
      depo={depo}
      sabitSayfa={sabitSayfa}
      islemler={islemler}
      arkonRolu={kisi.rol}
      saltOkunur={saltOkunur}
      onizleme={onizleme}
      onizlemeYaz={onizlemeYaz}
      devralmalar={devralmalar}
      siradakiniKapat={() => devralmalarYaz((l) => l.slice(1))}
      gecisler={gecisler}
      siradakiGecisiKapat={() => gecislerYaz((l) => l.slice(1))}
      tmiRetiniUstlen={tmiRetiniUstlen}
      bitisNotuDinle={bitisNotuDinle}
    />
  );
}

interface AcikEkranOzellikleri {
  depo: ArkonDeposu;
  sabitSayfa: SabitSayfa | undefined;
  islemler: readonly string[];
  arkonRolu: ArkonRolu;
  saltOkunur: boolean;
  onizleme: string | null;
  onizlemeYaz: (paketId: string | null) => void;
  devralmalar: readonly MakineDoluRedi[];
  siradakiniKapat: () => void;
  gecisler: readonly KuralGecisiRedi[];
  siradakiGecisiKapat: () => void;
  tmiRetiniUstlen: (ileti: string) => void;
  bitisNotuDinle: ArkonBaglami['bitisNotuDinle'];
}

function AcikEkran({
  depo, sabitSayfa, islemler, arkonRolu, saltOkunur, onizleme, onizlemeYaz, devralmalar, siradakiniKapat, gecisler, siradakiGecisiKapat, tmiRetiniUstlen, bitisNotuDinle,
}: AcikEkranOzellikleri) {
  const parametreler = useParams();
  const adres = sabitSayfa ?? parametreler.sayfa;
  const kimlik = sabitSayfa === undefined ? parametreler.kimlik : undefined;
  const gezin = useNavigate();
  const { bildir } = useBildirim();
  const [arama, aramaYaz] = useSearchParams();
  const { hash } = useLocation();

  const [durum, durumYaz] = useState<ArkonDurumu>(() => depo.status());
  useEffect(() => depo.onStatus(durumYaz), [depo]);
  const kisi = durum.user;

  // Ayarlar açılışta, kişi değişince ve başka cihazda değişince ('cfg' iletisi) yeniden okunur; ekran yeniden kurulmaz.
  const [ayarlar, ayarlarYaz] = useState<ArkonAyarlari | null>(null);
  const ayarlarRef = useRef<ArkonAyarlari | null>(null);
  const ayarlariYenile = useCallback(() => {
    void ayarlariOku(depo, ayarlarRef.current ?? ILK_AYARLAR).then((a) => { ayarlarRef.current = a; ayarlarYaz(a); });
  }, [depo]);
  useEffect(() => {
    ayarlariYenile();
    return depo.Bus.on((m) => { if (m.type === 'cfg') ayarlariYenile(); });
  }, [depo, ayarlariYenile, kisi?.id]);

  useCakismaUyarisi(useCallback((ileti: string) => bildir('bilgi', ileti), [bildir]));

  // Yönetici ve amir, tablette başkasının gönderilmemiş kaydı varsa bir kez bilgi alır (karar 103 a).
  const bildirilen = useRef(new Set<string>());
  useEffect(() => {
    if (!kisi || saltOkunur || bildirilen.current.has(kisi.id)) return;
    const ileti = bekleyenKayitIletisi(kisi.role, durum.baskasi);
    if (!ileti) return;
    bildirilen.current.add(kisi.id);
    bildir('bilgi', ileti);
  }, [kisi, durum.baskasi, saltOkunur, bildir]);

  // 4693 D2: devralma da gerekçe isteyen kurala takılabilir; aynı devralma pencerede yazılan gerekçeyle yeniden gönderilir.
  const [devralGecisi, devralGecisiYaz] = useState<{ red: MakineDoluRedi; gecis: KuralGecisiRedi } | null>(null);
  const [gecisHatasi, gecisHatasiYaz] = useState<string | null>(null);
  const devral = useMutation({
    mutationFn: ({ red, kuralGecisi }: { red: MakineDoluRedi; kuralGecisi?: MakineDevralGovdesi['kuralGecisi'] }) => (red.tur === 'calisma'
      ? api.post<{ tamam: true }>('/arkon/calisma-devral', {
        emirId: red.emirId, ...(red.isEmriId === null ? {} : { isEmriId: red.isEmriId }), cid: red.cid,
      } satisfies CalismaDevralGovdesi)
      : api.post<{ tamam: true }>('/arkon/makine-devral', {
        emirId: red.devralEmirId, kullanimId: red.doluOlan.kullanimId, cid: red.cid, durdurulanEmirId: red.doluOlan.emir.id,
        ...(red.devralIsEmriId == null ? {} : { isEmriId: red.devralIsEmriId }), ...(red.doluOlan.isEmriId == null ? {} : { durdurulanIsEmriId: red.doluOlan.isEmriId }), ...(kuralGecisi ? { kuralGecisi } : {}),
      } satisfies MakineDevralGovdesi)),
    onSuccess: (_c, { red }) => {
      bildir('tamam', red.tur === 'calisma' ? 'İş devralındı; çalışma sizin adınıza sürüyor.' : smartesIsiMi(red) ? `${red.doluOlan.emir.emirNo} tezgâhtan ayrıldı; işiniz başlatıldı.`
        : `${red.doluOlan.emir.emirNo} durduruldu; işiniz başlatıldı.`);
      devralKapat();
    },
    onError: (hata, { red, kuralGecisi }) => {
      if (kuralGecisi) { gecisHatasiYaz(hataIletisi(hata, 'Geçilemedi.')); return; }
      const engeller = red.tur === 'calisma' ? null : devralEngelleri(hata);
      if (engeller !== null && red.tur !== 'calisma') {
        devralGecisiYaz({ red, gecis: { emirId: red.devralEmirId, eylem: 'baslat', engeller, cid: red.cid, ileti: hataIletisi(hata, 'Devralınamadı.') } });
        return;
      }
      bildir('hata', `CORE: ${hataIletisi(hata, 'Devralınamadı.')}`);
      devralKapat();
    },
  });
  const siradaki = devralmalar[0] ?? null;
  const siradakiGecis = devralGecisi?.gecis ?? gecisler[0] ?? null;
  const devralKapat = () => { gecisHatasiYaz(null); devralGecisiYaz(null); siradakiniKapat(); };
  const gecisKapat = () => { if (devralGecisi !== null) { devralKapat(); return; } gecisHatasiYaz(null); siradakiGecisiKapat(); };
  const gecisOnayi = useMutation({
    mutationFn: ({ red, gerekce }: { red: KuralGecisiRedi; gerekce: string }) => api.post<{ tamam: true }>('/arkon/kural-gecisi', {
      emirId: red.emirId, cid: red.cid, kuralGecisi: { kurallar: red.engeller.map((e) => e.kural), gerekce },
    } satisfies KuralGecisiOnayGovdesi),
    onSuccess: (_c, { red }) => {
      bildir('tamam', red.eylem === 'devam' ? 'Gerekçe yazıldı; iş sürüyor.' : 'Gerekçe yazıldı; iş başlatıldı.');
      gecisKapat();
    },
    onError: (hata) => { gecisHatasiYaz(hataIletisi(hata, 'Geçilemedi.')); },
  });

  const maddeler = useMemo(() => sekmeMaddeleri(), []);
  const baglam = useMemo((): ArkonBaglami | null => {
    if (ayarlar === null) return null;
    return {
      depo, kisi, ayarlar, ayarlariYenile, saltOkunur,
      yetkiVar: (k: Perm) => yetkiVar(kisi, ayarlar.yetkiler, k),
      sayfaGorunur: (s: string) => sayfaGorunur(s, kisi, ayarlar.yetkiler),
      acilabilir: (s: string) => sayfaAcilabilir(s, maddeler, islemler, (x) => sayfaGorunur(x, kisi, ayarlar.yetkiler)),
      git: (s: string, k?: string) => { void gezin(sayfaAdresi(s, k)); },
      tmiyeGit: (h: TmiHedefi) => { const yol = TMI_HEDEFLERI[h]; if (yol !== undefined) void gezin(yol); },
      onizle: (paketId: string) => onizlemeYaz(paketId),
      tmiRetiniUstlen, bitisNotuDinle,
    };
  }, [depo, kisi, ayarlar, ayarlariYenile, saltOkunur, gezin, onizlemeYaz, maddeler, islemler, tmiRetiniUstlen, bitisNotuDinle]);
  const [kok, kokYaz] = useState<HTMLDivElement | null>(null);
  // Terminal dokunmatiktir: küçültülürse dokunma hedefi 44 pikselin altına iner; yalnız yüksekliği alana oturur. Dar düzeni de
  // pencere genişliğine bakar (705 b): 1024 tablette menü açıkken alan 900'ün altına düşse de geniş düzen kalır.
  const darAlan = useEkranAlani(kok, adres !== 'operator');
  // Ctrl K'nin ve Malzeme Teslim'in "İş emrini aç"ı Üretim Terminali'ne `?emir=&is=&kart=` ile gelir (çerçevedeki gibi): istek operatör
  // ekranının okuduğu pencereye bırakılır ve adresten silinir, yenilemede yeniden seçmez. Terminal kalıcı rotadır: başka sayfadayken
  // gizli kurulu kalır ve o sayfanın adresini görür; Adım Durumu da `?emir=` taşır. Gizliyken okursa o sayfanın seçimini silerdi.
  const ekranGorunur = useEkranGorunur();
  const secimOku = (ad: string): number | null => (adres === 'operator' && ekranGorunur ? emirParametresiOku(arama.get(ad)) : null);
  const secilecekEmir = secimOku(EMIR_PARAMETRESI), secilecekIs = secimOku(IS_PARAMETRESI);
  useEffect(() => {
    if (secilecekEmir === null && secilecekIs === null) return;
    emirSeciminiGonder(window, secilecekEmir, emirParametresiOku(arama.get(KART_PARAMETRESI)), secilecekIs);
    aramaYaz((a) => { const y = new URLSearchParams(a); for (const p of [EMIR_PARAMETRESI, IS_PARAMETRESI, KART_PARAMETRESI]) y.delete(p); return y; }, { replace: true });
  }, [secilecekEmir, secilecekIs, arama, aramaYaz]);

  if (baglam === null) return <DurumKutusu durum="yukleniyor" />;

  // Madde hem TMI menüsünde (işlemle) hem Arkon'un sayfa yetkisinde görünür olmalı.
  // Sıra'yı Kuyruk yetkisiyle gören Arkon sayfa yetkisi olmadan da açar, iş panosunu görür (4082, 4705).
  const gecerli = arkonIslemleri(islemler);
  const gorunur = (m: SekmeMaddesi): boolean => maddeGorunurMu(m, gecerli) && sekmeliGorunur(m.anahtar, islemler, baglam.sayfaGorunur);
  const sekmeler = maddeler.filter(gorunur);

  // Ayrı sayfa (Üretim Terminali, Kuyruk) sekmede değil; kuralı sayfaAcilabilir'dedir.
  const ayriAcik = (s: ArkonSayfasi): boolean => (SAYFALAR[s] as SayfaTanimi).ayri === true && baglam.acilabilir(s);

  // Rolün giriş sayfası: yalın adres ve göremediği sayfa buraya gider (eskisi göremediği sayfadan ilk açık sayfaya geçerdi: baslat.ts firstPage).
  const girisHedefi = (): string | null => {
    const giris = arkonGirisSayfasi(arkonRolu, islemler);
    if (sayfaMi(giris) && ayriAcik(giris)) return sayfaAdresi(giris);
    const hedef = sekmeler.find((m) => m.anahtar === giris) ?? sekmeler[0];
    if (hedef === undefined) return null;
    // Hazırlık rolü tabloyu Hazırlık sütunlarıyla açar.
    return sayfaAdresi(hedef.anahtar === 'uretim' && arkonRolu === 'prep' && baglam.acilabilir('hazirlik') ? 'hazirlik' : hedef.anahtar);
  };

  if (adres === undefined) {
    const hedef = girisHedefi();
    if (hedef === null) return <DurumKutusu durum="bos" mesaj="Üretim'de size açık sayfa yok." />;
    return <Navigate replace to={hedef} />;
  }

  const sayfa: ArkonSayfasi | null = sayfaMi(adres) ? adres : null;
  const tanim: SayfaTanimi | null = sayfa === null ? null : SAYFALAR[sayfa];
  const secili: string | null = sayfa === null ? null : (tanim?.ust ?? sayfa);
  const ayri = sayfa !== null && tanim?.ayri === true;
  const acik = sayfa !== null && (ayri || tanim?.kapi !== undefined
    ? baglam.acilabilir(sayfa)
    : secili !== null && sekmeler.some((m) => m.anahtar === secili) && (sayfa === secili || baglam.sayfaGorunur(sayfa)));
  const etiket = tanim?.baslik ?? maddeler.find((m) => m.anahtar === secili)?.baslik;
  if (!acik && !ayri && sayfa !== null && sabitSayfa === undefined) {
    const hedef = girisHedefi();
    if (hedef !== null && hedef !== sayfaAdresi(sayfa)) return <Navigate replace to={hedef} />;
  }

  // Hazırlık listesi Tablo'dadır (4714): iş ya da gönderme penceresi istemeyen adres oraya gider.
  if (sayfa === 'hazirlik' && kimlik === undefined && !arama.has(GONDER_PARAMETRESI) && !arama.has(TOPLU_PARAMETRESI)) {
    return <Navigate replace to={{ ...adreseTasi(sayfaAdresi('hazirlik'), arama.toString()), hash }} />;
  }

  const Ekran = tanim?.ekran;
  return (
    <ArkonBaglamiKaynagi.Provider value={baglam}>
      <ArkonCizimOrtami>
      <ArkonDarAlanKaynagi.Provider value={darAlan}>
      <div className="tc-ay" ref={kokYaz}>
        {!acik || Ekran === undefined || sayfa === null
          ? <DurumKutusu durum="bos" mesaj="Bu sayfa bulunamadı ya da size açık değil." />
          : (
            <section className="tc-ay-icerik" aria-label={etiket} data-sayfa={sayfa}>
              <Suspense fallback={<DurumKutusu durum="yukleniyor" />}>
                <Ekran sayfa={sayfa} kimlik={kimlik ?? null} />
              </Suspense>
            </section>
          )}
        {acik && !saltOkunur && sayfa !== null && <CagriBandi sayfa={sayfa} />}
      </div>
      </ArkonDarAlanKaynagi.Provider>
      {onizleme !== null && <OnizlemePenceresi paketId={onizleme} baglam={baglam} kapat={() => onizlemeYaz(null)} />}
      <KuralGecisiPenceresi
        red={siradakiGecis}
        yukleniyor={gecisOnayi.isPending || (devralGecisi !== null && devral.isPending)}
        hata={gecisHatasi}
        onayla={(gerekce) => {
          if (devralGecisi !== null) devral.mutate({ red: devralGecisi.red, kuralGecisi: { kurallar: devralGecisi.gecis.engeller.map((e) => e.kural), gerekce } });
          else if (siradakiGecis !== null) gecisOnayi.mutate({ red: siradakiGecis, gerekce });
        }}
        vazgec={() => {
          if (siradakiGecis !== null && gecisHatasi === null) bildir('uyari', `CORE: ${siradakiGecis.ileti} İşiniz başlatılmadı.`);
          gecisKapat();
        }}
      />
      <MakineDevralPenceresi
        red={devralGecisi === null ? siradaki : null}
        benim={kisi?.id ?? null}
        yukleniyor={devral.isPending}
        onayla={() => { if (siradaki !== null) devral.mutate({ red: siradaki }); }}
        vazgec={() => {
          if (siradaki !== null) bildir('uyari', `CORE: ${devralMetni(siradaki, kisi?.id ?? null)} İşiniz başlatılmadı.`);
          siradakiniKapat();
        }}
      />
      </ArkonCizimOrtami>
    </ArkonBaglamiKaynagi.Provider>
  );
}

// Ekran alanı: sayfa ölçeklenmez (3934 b). Görünür yükseklik ve alttaki kabuk payı kökte değişken olarak durur (tam yükseklikli
// düzenler --tc-ay-vh kullanır); mobil kararı alanın genişliğine göre. Kabuk alanı değişince yeniden hesaplanır.
function useEkranAlani(kok: HTMLDivElement | null, alanaGore: boolean): boolean | null {
  const [darMi, mobilYaz] = useState<boolean | null>(null);
  useEffect(() => {
    const alan = kutuluAta(kok);
    if (!kok || !alan) return undefined;
    const uygula = () => {
      const kutu = alan.getBoundingClientRect();
      const yukseklik = Math.max(0, window.innerHeight - Math.max(0, kutu.top));
      const genislik = scrollbarsizGenislik(alan);
      const mobil = alanaGore ? mobilMi(genislik, yukseklik) : mobilMi(window.innerWidth, window.innerHeight);
      kok.style.setProperty('--tc-ay-vh', `${String(Math.round(yukseklik))}px`);
      // Alanın altında kalan kabuk parçası (telefonda alt menü): tam ekran düzen onu da düşer, yoksa sayfa o kadar kayar.
      const alt = kutu.height > 0 ? Math.max(0, window.innerHeight - kutu.bottom) : 0;
      kok.style.setProperty('--tc-ay-alt', `${String(Math.round(alt))}px`);
      kok.toggleAttribute('data-mobil', mobil);
      // Ölçülemeyen alan (genişlik 0) ve terminal null verir; dar düzen kararı pencere genişliğine düşer (useDarEkran).
      mobilYaz(alanaGore && genislik > 0 ? mobil : null);
    };
    uygula();
    const izleyici = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(uygula);
    izleyici?.observe(alan);
    window.addEventListener('resize', uygula);
    window.addEventListener('orientationchange', uygula);
    return () => { izleyici?.disconnect(); window.removeEventListener('resize', uygula); window.removeEventListener('orientationchange', uygula); };
  }, [kok, alanaGore]);
  return darMi;
}

// Alanın dikey kaydırma çubuğu dahil genişliği. clientWidth çubuk çıkınca daralır; ölçek ve mobil kararı genişliğe bağlı,
// içerik yüksekliği ölçeğe bağlı olduğundan çubuğun çıkıp kaybolması sayfayı durmadan titretiyordu (çubuk genişliği ölçülmez).
function scrollbarsizGenislik(alan: HTMLElement): number {
  const stil = getComputedStyle(alan);
  const cubuk = alan.offsetWidth - alan.clientWidth - (parseFloat(stil.borderLeftWidth) || 0) - (parseFloat(stil.borderRightWidth) || 0);
  return alan.clientWidth + Math.max(0, cubuk);
}

// Ölçü, kutusu olan ilk atadan alınır: kalıcı rota sarmalayıcısı (Üretim Terminali) `display: contents` ya da gizliyken `none` olur;
// kutusuz atanın genişliği ve üstü 0 okunur; alan dar ve pencere boyunda sayılır, kök şeridin altından taşar.
function kutuluAta(kok: HTMLElement | null): HTMLElement | null {
  let e = kok?.parentElement ?? null;
  while (e !== null && e.parentElement !== null && /^(contents|none)$/.test(getComputedStyle(e).display)) e = e.parentElement;
  return e;
}

// "Operatör gözüyle" önizleme (operator-parcalar.ts PreviewOv): operatör ekranı 1600x900 cihaz alanında, pencereye sığacak
// ölçekte çizilir. Pencerenin içi salt okunurdur. 3614: aynı emrin öteki operasyonları şeritten seçilir; geniş pencerede
// en çok iki operasyon yan yana çizilir (her çerçeve kendi istasyonuyla), dar pencerede tek çerçeve ve tür seçici kalır.
const OnizlemeCercevesi = lazy(async () => ({ default: (await import('./operator/index.tsx')).OnizlemeCercevesi }));
// Pencere genişliği: ikiliden geniş yan yana ölçekli çerçeveler; altı tek çerçeve, ölçeksiz, pencere genişliğinde (telefon ve tablet düzeni).
const IKILI_EN = 1000;
const ORTAK_SEKMELER: readonly (readonly [string, string])[] = [['draw', 'Resim'], ['tl', 'Talimatlar'], ['steps', 'Adımlar']];
const IKILI_TASARIM = { en: 1100, boy: 800 };
interface OnizlemePaketi { id: string; no: string; op: string; machine: string; tur: string }
function OnizlemePenceresi({ paketId, baglam, kapat }: { paketId: string; baglam: ArkonBaglami; kapat: () => void }) {
  const [sahne, sahneYaz] = useState<HTMLDivElement | null>(null);
  const [cihaz, cihazYaz] = useState<HTMLDivElement | null>(null);
  const [adaylar, adaylarYaz] = useState<OnizlemePaketi[]>([]);
  const [secili, seciliYaz] = useState<string[]>([paketId]);
  const [kip, kipYaz] = useState<'iki' | 'dar'>('iki');
  const [buyuk, buyukYaz] = useState<string | null>(null);
  const dar = kip === 'dar';
  useEffect(() => {
    let canli = true;
    void baglam.depo.DB.all('pkgs').then((l) => {
      if (!canli) return;
      adaylarYaz((l as { id: string; no?: string; op?: string; machine?: string; opType?: string }[]).map((x) => ({
        id: x.id, no: x.no ?? '', op: x.op ?? '', machine: x.machine ?? '', tur: x.opType ?? 'cnc',
      })));
    }, () => undefined);
    return () => { canli = false; };
  }, [baglam.depo]);
  const kare = buyuk !== null && secili.includes(buyuk) ? [buyuk] : kip === 'iki' ? secili.slice(0, 2) : secili.slice(0, 1);
  useEffect(() => {
    if (!sahne || !cihaz) return undefined;
    const uygula = () => {
      const w = sahne.clientWidth;
      const yeniKip = w >= IKILI_EN ? 'iki' : 'dar';
      kipYaz(yeniKip);
      const n = yeniKip === 'iki' && buyuk === null ? Math.min(2, Math.max(1, secili.length)) : 1;
      // Dar pencerede ekran ölçeklenmez: pencere genişliğinde, operatör ekranının kendi dar düzeniyle çizilir.
      const tw = n === 2 ? IKILI_TASARIM.en : TASARIM_GENISLIGI;
      const th = n === 2 ? IKILI_TASARIM.boy : TASARIM_YUKSEKLIGI;
      const k = yeniKip !== 'dar' ? Math.max(0.1, Math.min((w - 40 - (n - 1) * 12) / (n * tw), (sahne.clientHeight - 80) / th)) : 1;
      const en = yeniKip !== 'dar' ? tw : Math.max(280, w - 8);
      const boy = yeniKip !== 'dar' ? th : Math.max(320, sahne.clientHeight - 8);
      cihaz.style.setProperty('--tc-ay-onizleme-olcek', String(k));
      cihaz.style.setProperty('--tc-ay-onizleme-en', `${en}px`);
      cihaz.style.setProperty('--tc-ay-onizleme-boy', `${boy}px`);
      cihaz.style.setProperty('--tc-ay-vh', `${boy}px`);
    };
    uygula();
    const izleyici = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(uygula);
    izleyici?.observe(sahne);
    window.addEventListener('resize', uygula);
    return () => { izleyici?.disconnect(); window.removeEventListener('resize', uygula); };
  }, [sahne, cihaz, secili.length, buyuk]);
  const salt = useMemo((): ArkonBaglami => ({ ...baglam, saltOkunur: true }), [baglam]);
  const bul = (id: string) => adaylar.find((x) => x.id === id) ?? null;
  const ilk = bul(paketId);
  const kardesler = adaylar.filter((x) => ilk !== null && x.no === ilk.no);
  const digerleri = adaylar.filter((x) => !kardesler.some((k) => k.id === x.id));
  const turAdi = (x: OnizlemePaketi) => (IS_TURLERI[x.tur as keyof typeof IS_TURLERI] ?? IS_TURLERI.cnc).l;
  const [ortakSekme, ortakSekmeYaz] = useState<string | null>(null);
  const sekmeGit = (id: string) => window.dispatchEvent(new CustomEvent(ONIZLEME_SEKME_OLAYI, { detail: id }));
  const degistir = (id: string) => seciliYaz((s) => {
    buyukYaz(null);
    if (kip !== 'iki') return [id];
    if (s.includes(id)) return s.length > 1 ? s.filter((x) => x !== id) : s;
    return s.length >= 2 ? [s[1] ?? id, id] : [...s, id];
  });
  const ust = (
    <header className="tc-ay-onizleme-ust">
      <span className="tc-ay-onizleme-baslik">Operatör gözüyle önizleme{kare.length > 1 ? ` · ${String(kare.length)} operasyon yan yana` : (bul(kare[0] ?? '')?.machine ?? yerel.oku<string>('pvStation') ?? '') ? ` · ${bul(kare[0] ?? '')?.machine ?? yerel.oku<string>('pvStation') ?? ''} ekranı` : ''} · kayıt yapılmaz</span>
      <Dugme simge="x" onClick={kapat}>Kapat</Dugme>
    </header>
  );
  const chip = (x: OnizlemePaketi) => (
    <button key={x.id} type="button" className="tc-ay-onizleme-sec" aria-pressed={kare.includes(x.id)} onClick={() => degistir(x.id)} title={`${x.no} · ${x.op}`}>
      <Simge ad={kare.includes(x.id) ? 'check' : (IS_TURLERI[x.tur as keyof typeof IS_TURLERI]?.simge ?? 'gauge')} boyut="k" /><span>{x.op || x.no}</span><small>{turAdi(x)}</small>
    </button>
  );
  return (
    <Pencere acik kapat={kapat} baslik="Operatör gözüyle önizleme" tur="tam" ust={ust}>
      <div className="tc-ay-onizleme-govde">
        <div className="tc-ay-onizleme-seritlar">
        {kardesler.length + digerleri.length > 1 ? (
          <div className="tc-ay-onizleme-serit" role="group" aria-label="Operasyonlar">
            <span className="tc-ay-onizleme-etiket">{kip === 'iki' ? 'Yan yana (en çok 2)' : 'Operasyon'}</span>
            <span className="tc-ay-onizleme-cipler">{kardesler.map(chip)}</span>
            {digerleri.length > 0 ? (
              <select className="tc-ay-onizleme-baska" aria-label="Başka paket ekle" value="" onChange={(e) => { if (e.target.value) degistir(e.target.value); }}>
                <option value="">Başka paket…</option>
                {digerleri.map((x) => <option key={x.id} value={x.id}>{x.no} · {x.op}</option>)}
              </select>
            ) : null}
          </div>
        ) : null}
        {kare.length > 1 ? <div className="tc-ay-onizleme-serit" role="group" aria-label="Ortak sekme">
          <span className="tc-ay-onizleme-etiket">Çerçevelerde sekme</span>
          {ORTAK_SEKMELER.map(([id, ad]) => <button key={id} type="button" className="tc-ay-onizleme-sec" aria-pressed={ortakSekme === id} onClick={() => { ortakSekmeYaz(id); sekmeGit(id); }}>{ad}</button>)}
        </div> : null}
        </div>
        <div ref={sahneYaz} className="tc-ay-onizleme-sahne">
          <div ref={cihazYaz} className="tc-ay-onizleme-cihaz" data-adet={kare.length} data-dar={dar ? '' : undefined}>
            <ArkonBaglamiKaynagi.Provider value={salt}>
              {kare.map((id) => {
                const x = bul(id);
                return (
                  <figure key={id} className="tc-ay-onizleme-kare" aria-label={x ? `${x.op} · ${turAdi(x)}` : 'Operasyon'}>
                    {kare.length > 1 || buyuk !== null ? (
                      <figcaption>
                        <b>{x?.op || x?.no}</b>{x ? <small>{turAdi(x)} · {x.machine}</small> : null}
                        {secili.length > 1 && kip === 'iki' ? <button type="button" className="tc-ay-onizleme-sec" onClick={() => buyukYaz(buyuk === null ? id : null)}><Simge ad={buyuk === null ? 'expand' : 'down'} boyut="k" />{buyuk === null ? 'Büyüt' : 'Yan yana dön'}</button> : null}
                      </figcaption>
                    ) : null}
                    <div className="tc-ay-onizleme-ekran">
                      <Suspense fallback={<DurumKutusu durum="yukleniyor" />}>
                        <OnizlemeCercevesi kimlik={id} istasyon={x?.machine ?? (yerel.oku<string>('pvStation') ?? '')} />
                      </Suspense>
                    </div>
                  </figure>
                );
              })}
            </ArkonBaglamiKaynagi.Provider>
          </div>
        </div>
      </div>
    </Pencere>
  );
}


// Sayfanın adresle açılıp açılmadığı, açılışın kuralıyla aynı: ayrı sayfa (Üretim Terminali, Kuyruk) kendi TMI işlemiyle, sekmedeki
// sayfa menü maddesinin işlemiyle; ikisi de Arkon sayfa yetkisi ister. Kuyruk salt okunurdur ve eskisi Arkon sayfa yetkisi istemiyordu
// (pano-planlama.ts KuyrukApp): Sıra yetkisi olmayan operatör de görür, TMI işlemi yeter.
export function sayfaAcilabilir(s: string, maddeler: readonly SekmeMaddesi[], islemler: readonly string[], arkonGorur: (s: string) => boolean): boolean {
  if (!sayfaMi(s)) return false;
  const t: SayfaTanimi = SAYFALAR[s];
  if (t.ayri === true) return t.islem !== undefined && islemler.includes(t.islem) && (s === 'kuyruk' || arkonGorur(s));
  const sekme = t.ust ?? s;
  const madde = maddeler.find((m) => m.anahtar === sekme);
  if (madde === undefined || !maddeGorunurMu(madde, arkonIslemleri(islemler))) return false;
  // Sekmeye dönen eski sayfa (Pano, Kuyruk, Anomali, Bakım) kendi sekmesinin kuralıyla açılır (4487).
  if (t.kapi !== undefined) return sekmeAcikMi(t.kapi, islemler, arkonGorur) && arkonGorur(s);
  if (t.ust !== undefined && Object.hasOwn(SEKMELI_SAYFALAR, t.ust)) return sekmeAcikMi(s, islemler, arkonGorur);
  return arkonGorur(sekme) && arkonGorur(s);
}

// Sekmeli sayfa (Üretim, Raporlar) bir sekmesi açıksa görünür; öteki sayfa kendi sayfa yetkisiyle.
export function sekmeliGorunur(anahtar: string, islemler: readonly string[], arkonGorur: (s: string) => boolean): boolean {
  const sekmeler = SEKMELI_SAYFALAR[anahtar];
  return sekmeler === undefined ? arkonGorur(anahtar) : sekmeler.some((x) => sekmeAcikMi(x, islemler, arkonGorur));
}
