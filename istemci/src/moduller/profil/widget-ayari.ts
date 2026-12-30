import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { etkinGorunum, gorunumRolKodlari, widgetGorunumleri } from '#paylasilan/rol-gorunumleri.ts';
import { SAYFALAR, yolKapaliMi } from '#paylasilan/sayfalar.ts';
import type { WidgetSecGovdesi, WidgetTercihiCevabi } from '#paylasilan/sozlesme/profil.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { acikWidgetlar, bilinenWidgetlar, dizilimKur, masaustuWidgetlari, panelKapaliMi, rolunAkislari, rolunWidgetlari, type WidgetSecimi } from '../../ortak/arayuz/widget/dizilim.ts';
import { ayarDegistiDuyur, masaustuDestekli } from '../../ortak/arayuz/widget/masaustu.ts';
import { kapatmaSil } from '../../ortak/arayuz/widget/masaustu-kapatma.ts';
import { anaSayfaKaynaklari, rolKaynaklari } from '../../ortak/rota/ana-sayfa.ts';
import { IKINCI_MENU_TANIMLARI, kapaliMaddeleriSuz } from '../../ortak/rota/ikinci-menu.ts';
import { gorunenKomutlar, komutlar } from '../../ortak/rota/komutlar.ts';
import { akislar as butunAkislar, miniPanolar } from '../../ortak/rota/mini-pano.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useKapaliSayfalar } from '../../ortak/veri/kapali-sayfalar.ts';
import { gorunurSayfalar } from '../../ortak/veri/oturum.ts';

export const widgetAnahtari = (kisiId: number) => ['profil', 'widgetlar', kisiId] as const;

type Tercih = WidgetSecimi & { acik: boolean };
// Ayar okunamadıysa kapalı sayılır: kişinin açtığı bilinmeyen pencere açılmaz.
const OKUNAMADI: Tercih = { secim: null, tuslar: null, genis: [], acik: false };

// Profilim'deki kart ve pencere aynı kaydı yazar: yazımlar tek sıradan gider, yoksa ikisi aynı sürümle gidip biri reddedilirdi.
interface Sira { bekleyen: Tercih | null; suruyor: boolean }
const siralar = new WeakMap<QueryClient, Map<number, Sira>>();
function siraBul(istemci: QueryClient, kisiId: number): Sira {
  let kisiler = siralar.get(istemci);
  if (kisiler === undefined) { kisiler = new Map(); siralar.set(istemci, kisiler); }
  let sira = kisiler.get(kisiId);
  if (sira === undefined) { sira = { bekleyen: null, suruyor: false }; kisiler.set(kisiId, sira); }
  return sira;
}

// Kişinin ayarı profilindedir (PRF-17). Ekran basışı beklemez, hemen değişir; kayıtlar sırayla gider: art arda basınca ikincisi
// birincinin sürümünü bilmeden giderse sunucu onu çakışma sayardı.
function useWidgetTercihi(kisiId: number, etkin: boolean) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const anahtar = useMemo(() => widgetAnahtari(kisiId), [kisiId]);
  const sorgu = useQuery({ queryKey: anahtar, queryFn: () => api.get<WidgetTercihiCevabi>('/profil/widgetlar'), enabled: etkin, staleTime: Infinity });
  // Bildirim ana sayfada çıkar; masaüstündeki kişi onu görmez, pencere aynı iletiyi kendi içinde gösterir.
  const [kayitHatasi, kayitHatasiYaz] = useState<string | null>(null);
  const kaydet = useCallback(async () => {
    const sira = siraBul(istemci, kisiId);
    if (sira.suruyor) return;
    sira.suruyor = true;
    try {
      while (sira.bekleyen !== null) {
        const { secim, tuslar, genis, acik } = sira.bekleyen;
        const surum = istemci.getQueryData<WidgetTercihiCevabi>(anahtar)?.surum ?? 0;
        sira.bekleyen = null;
        const govde: WidgetSecGovdesi = { secim: secim && [...secim], tuslar: tuslar && [...tuslar], genis: [...genis], acik, surum };
        const cevap = await api.post<WidgetTercihiCevabi>('/profil/widget-sec', govde, { istekKimligi: yeniIstekKimligi() });
        // Bu arada yeni basış geldiyse ekran onu gösterir; cevaptan yalnız sürüm alınır.
        istemci.setQueryData<WidgetTercihiCevabi>(anahtar, (o) => (siraBul(istemci, kisiId).bekleyen === null || o === undefined ? cevap : { ...o, surum: cevap.surum }));
      }
      ayarDegistiDuyur();
    } catch (hata) {
      sira.bekleyen = null;
      const ileti = hata instanceof ApiHatasi && hata.durum === 409 ? 'Widget ayarınız başka bir cihazda değişti; güncel hâli getirildi.' : hataIletisi(hata, 'Widget ayarı kaydedilemedi');
      bildir('hata', ileti);
      kayitHatasiYaz(ileti);
      await istemci.invalidateQueries({ queryKey: anahtar });
    } finally {
      sira.suruyor = false;
    }
  }, [istemci, kisiId, anahtar, bildir]);
  const yaz = useCallback((degisen: Partial<Tercih>) => {
    const once = istemci.getQueryData<WidgetTercihiCevabi>(anahtar);
    if (once === undefined) return;
    // Süren okuma kişinin şimdi bastığını geri almasın.
    void istemci.cancelQueries({ queryKey: anahtar });
    const { secim, tuslar, genis, acik } = { ...once, ...degisen };
    siraBul(istemci, kisiId).bekleyen = { secim, tuslar, genis, acik };
    kayitHatasiYaz(null);
    istemci.setQueryData<WidgetTercihiCevabi>(anahtar, { ...once, secim: secim && [...secim], tuslar: tuslar && [...tuslar], genis: [...genis], acik });
    void kaydet();
  }, [istemci, kisiId, anahtar, kaydet]);
  const secimYaz = useCallback((secim: WidgetSecimi) => { yaz({ secim: secim.secim, tuslar: secim.tuslar, genis: secim.genis }); }, [yaz]);
  const acikYaz = useCallback((acik: boolean) => { if (acik) kapatmaSil(); yaz({ acik }); }, [yaz]);
  // Başka sekmede ya da cihazda değişmiş olabilir; süren kayıt varsa onun cevabı zaten güncel hâli getirir.
  const tazele = useCallback(() => {
    if (!siraBul(istemci, kisiId).suruyor) void istemci.invalidateQueries({ queryKey: anahtar });
  }, [istemci, kisiId, anahtar]);
  const { refetch } = sorgu;
  return { tercih: sorgu.data ?? (sorgu.isError ? OKUNAMADI : undefined), okunamadi: sorgu.data === undefined && sorgu.isError, yenidenOku: refetch, secimYaz, acikYaz, tazele, kayitHatasi };
}

// Kişinin görebildikleri: kapalı sayfanın kaynağı ve komutu da düşer (Ana sayfa ve Ctrl K ile aynı süzgeç).
function useAcikOlanlar(kullanici: Kullanici) {
  const kapali = useKapaliSayfalar(false);
  return useMemo(() => {
    const kodlar = gorunumRolKodlari(kullanici);
    const roller = widgetGorunumleri(kodlar);
    const kapaliIslemler = new Set<string>(SAYFALAR.filter((s) => yolKapaliMi(s.yol, kapali)).map((s) => s.islem));
    const islemler = kullanici.islemler.filter((i) => !kapaliIslemler.has(i));
    // Yönetici panelde müdürün diziliminden başlar; dikkat listesi de bütün modülleri değil o rolün işlerini okur.
    const isIzinli = roller.length === 0 ? etkinGorunum(kodlar).kaynaklar : new Set(roller.flatMap((r) => r.kaynaklar ?? []));
    return {
      roller,
      widgetlar: rolunWidgetlari(roller, acikWidgetlar({ kaynaklar: anaSayfaKaynaklari.filter((k) => k.kisisel !== true), isler: rolKaynaklari(anaSayfaKaynaklari, isIzinli), panolar: miniPanolar, islemler })),
      akislar: rolunAkislari(roller, butunAkislar, islemler),
      komutlar: gorunenKomutlar(komutlar, {
        sayfalar: gorunurSayfalar(kullanici).filter((s) => !yolKapaliMi(s.yol, kapali)), menuler: kapaliMaddeleriSuz(IKINCI_MENU_TANIMLARI, kapali), islemler: kullanici.islemler,
      }),
    };
  }, [kullanici, kapali]);
}

// Sınırlı (dış) hesapta ve kayıtlı telefonda widget yoktur: her yenileme oturumu canlı sayar. Çerçevede açılan program gösterimdir.
export const widgetVerilirMi = (kullanici: Kullanici | null | undefined): kullanici is Kullanici =>
  !!kullanici && kullanici.sinirli === undefined && kullanici.disIzleyici !== true && kullanici.cihazProfili !== 'telefon' && window.self === window.top;

// Pencerenin, sayfa içi panelin ve Profilim'deki kartın ortak bilgisi: neye yetkisi var, ne seçti, ayarı açık mı.
export function useWidgetAyari(kullanici: Kullanici) {
  const { roller, widgetlar, akislar, komutlar: acikKomutlar } = useAcikOlanlar(kullanici);
  // Pencere açılabilen tarayıcıda widget yalnız masaüstündedir; sayfa içi panel ötekiler içindir.
  const masaustunde = masaustuDestekli();
  const gorunebilen = useMemo(() => (masaustunde ? masaustuWidgetlari(widgetlar) : widgetlar), [masaustunde, widgetlar]);
  const yok = gorunebilen.length === 0 || panelKapaliMi(roller);
  const { tercih, ...geri } = useWidgetTercihi(kullanici.id, !yok);
  const dizilim = useMemo(() => tercih && dizilimKur({ roller, widgetlar, akislar, komutlar: acikKomutlar, secim: tercih }), [tercih, roller, widgetlar, akislar, acikKomutlar]);
  // Modül yüklenirken hesaplanmaz: komut ve kaynak listeleri bu dosyadan sonra da toplanıyor olabilir.
  const bilinen = useMemo(() => ({
    widgetlar: bilinenWidgetlar(anaSayfaKaynaklari, miniPanolar), tuslar: new Set(komutlar.filter((k) => k.kisa !== undefined).map((k) => k.anahtar)),
  }), []);
  return { masaustunde, yok, gorunebilen, widgetlar, komutlar: acikKomutlar, bilinen, dizilim, tercih, acik: !yok && tercih?.acik === true, ...geri };
}
