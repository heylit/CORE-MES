import { useCallback, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { etkinGorunum, gorunumRolKodlari, widgetGorunumleri } from '#paylasilan/rol-gorunumleri.ts';
import { SAYFALAR, yolKapaliMi } from '#paylasilan/sayfalar.ts';
import type { WidgetSecGovdesi, WidgetTercihiCevabi } from '#paylasilan/sozlesme/profil.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { useTelefon } from '../../ortak/arayuz/telefon.ts';
import { acikWidgetlar, bilinenWidgetlar, dizilimKur, masaustuWidgetlari, panelKapaliMi, panelYeri, tekIsEkraniMi, type PanelYeri, type WidgetSecimi } from '../../ortak/arayuz/widget/dizilim.ts';
import { MasaustuIcerigi } from '../../ortak/arayuz/widget/MasaustuIcerigi.tsx';
import { masaustuDestekli, useMasaustuPenceresi } from '../../ortak/arayuz/widget/masaustu.ts';
import { usePanelAyari } from '../../ortak/arayuz/widget/panel-ayari.ts';
import { WidgetPaneli, gorunurMu, menudenSonra, seritVarMi } from '../../ortak/arayuz/widget/WidgetPaneli.tsx';
import { WidgetYenileyici } from '../../ortak/arayuz/widget/yenileme.ts';
import { anaSayfaKaynaklari, rolKaynaklari } from '../../ortak/rota/ana-sayfa.ts';
import { IKINCI_MENU_TANIMLARI, kapaliMaddeleriSuz } from '../../ortak/rota/ikinci-menu.ts';
import { gorunenKomutlar, komutlar } from '../../ortak/rota/komutlar.ts';
import { miniPanolar } from '../../ortak/rota/mini-pano.ts';
import { useHesapMaddesiDurumu, type UstEylemOzellikleri } from '../../ortak/rota/ust-eylemler.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useKapaliSayfalar } from '../../ortak/veri/kapali-sayfalar.ts';
import { gorunurSayfalar, useOturum } from '../../ortak/veri/oturum.ts';

export const WIDGET_EYLEMI = 'widget-paneli';
export const widgetAnahtari = (kisiId: number) => ['profil', 'widgetlar', kisiId] as const;

// Seçim okunamadıysa panel rolün hazır dizilimiyle çizilir; kişi yazarsa sunucu eski sürümü reddeder ve güncel seçim gelir.
const SECILMEMIS: WidgetSecimi = { secim: null, tuslar: null, genis: [] };

// Kişinin seçimi profilindedir (PRF-17). Ekran basışı beklemez, hemen değişir; kayıtlar sırayla gider: art arda basınca ikincisi
// birincinin sürümünü bilmeden giderse sunucu onu çakışma sayardı.
function useWidgetTercihi(kisiId: number, etkin: boolean) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const anahtar = useMemo(() => widgetAnahtari(kisiId), [kisiId]);
  const sorgu = useQuery({ queryKey: anahtar, queryFn: () => api.get<WidgetTercihiCevabi>('/profil/widgetlar'), enabled: etkin, staleTime: Infinity });
  const sirada = useRef<WidgetSecimi | null>(null);
  const suruyor = useRef(false);
  const kaydet = useCallback(async () => {
    if (suruyor.current) return;
    suruyor.current = true;
    try {
      while (sirada.current !== null) {
        const { secim, tuslar, genis } = sirada.current;
        const surum = istemci.getQueryData<WidgetTercihiCevabi>(anahtar)?.surum ?? 0;
        sirada.current = null;
        const govde: WidgetSecGovdesi = { secim: secim && [...secim], tuslar: tuslar && [...tuslar], genis: [...genis], surum };
        const cevap = await api.post<WidgetTercihiCevabi>('/profil/widget-sec', govde, { istekKimligi: yeniIstekKimligi() });
        // Bu arada yeni basış geldiyse ekran onu gösterir; cevaptan yalnız sürüm alınır.
        istemci.setQueryData<WidgetTercihiCevabi>(anahtar, (o) => (sirada.current === null || o === undefined ? cevap : { ...o, surum: cevap.surum }));
      }
    } catch (hata) {
      sirada.current = null;
      bildir('hata', hata instanceof ApiHatasi && hata.durum === 409 ? 'Widget seçiminiz başka bir cihazda değişti; güncel hâli getirildi.' : hataIletisi(hata, 'Widget seçimi kaydedilemedi'));
      await istemci.invalidateQueries({ queryKey: anahtar });
    } finally {
      suruyor.current = false;
    }
  }, [istemci, anahtar, bildir]);
  const secimYaz = useCallback((secim: WidgetSecimi) => {
    sirada.current = secim;
    istemci.setQueryData<WidgetTercihiCevabi>(anahtar, (o) => o && { ...o, secim: secim.secim && [...secim.secim], tuslar: secim.tuslar && [...secim.tuslar], genis: [...secim.genis] });
    void kaydet();
  }, [istemci, anahtar, kaydet]);
  return { tercih: sorgu.data ?? (sorgu.isError ? SECILMEMIS : undefined), secimYaz };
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
      widgetlar: acikWidgetlar({ kaynaklar: anaSayfaKaynaklari.filter((k) => k.kisisel !== true), isler: rolKaynaklari(anaSayfaKaynaklari, isIzinli), panolar: miniPanolar, islemler }),
      komutlar: gorunenKomutlar(komutlar, {
        sayfalar: gorunurSayfalar(kullanici).filter((s) => !yolKapaliMi(s.yol, kapali)), menuler: kapaliMaddeleriSuz(IKINCI_MENU_TANIMLARI, kapali), islemler: kullanici.islemler,
      }),
    };
  }, [kullanici, kapali]);
}

// Okut penceresi, tam ekran ve televizyon tek işe ayrılmıştır: masaüstü penceresi oradaki basışla geri açılmaz.
const TEK_IS = '.tc-kod-okuyucu, .tc-kabuk[data-tam-ekran]';

function Panel({ kullanici, yol, acmaIstegi }: { kullanici: Kullanici; yol: string; acmaIstegi: number }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yer: PanelYeri = panelYeri(yol);
  const { roller, widgetlar, komutlar: acikKomutlar } = useAcikOlanlar(kullanici);
  const kapali = widgetlar.length === 0 || panelKapaliMi(roller);
  const { tercih, secimYaz } = useWidgetTercihi(kullanici.id, !kapali);
  const [ayar, ayarla] = usePanelAyari(kullanici.id);
  const seritVar = seritVarMi(yer, useTelefon());
  const cizilir = !kapali && yer !== 'yok';
  useHesapMaddesiDurumu(WIDGET_EYLEMI, !cizilir, gorunurMu(ayar.durum, seritVar) ? 'Widget panelini gizle' : 'Widget panelini göster');
  // Yeniden çizilen düğme eski isteği yeniden işlemez.
  const gorulen = useRef(acmaIstegi);
  useEffect(() => {
    if (acmaIstegi === gorulen.current) return;
    gorulen.current = acmaIstegi;
    ayarla({ durum: menudenSonra(ayar.durum, seritVar) });
  }, [acmaIstegi, ayarla, ayar.durum, seritVar]);
  // Modül yüklenirken hesaplanmaz: komut ve kaynak listeleri bu dosyadan sonra da toplanıyor olabilir.
  const bilinen = useMemo(() => ({
    widgetlar: bilinenWidgetlar(anaSayfaKaynaklari, miniPanolar), tuslar: new Set(komutlar.filter((k) => k.kisa !== undefined).map((k) => k.anahtar)),
  }), []);
  const oturumuYenile = useCallback(() => istemci.refetchQueries({ queryKey: anahtarlar.oturum }), [istemci]);
  // Pencere sayfadan bağımsızdır: panelin çizilmediği Ana sayfada ve terminalde de açık kalır.
  const masa = useMasaustuPenceresi(kullanici.id, () => !kapali && !tekIsEkraniMi(yol) && !document.fullscreenElement && document.querySelector(TEK_IS) === null);
  // Yetki listesi değişince yenileyici baştan kurulur: reddedilen kaynak yeni yetkiyle yeniden denenir.
  const yetkiIzi = widgetlar.map((w) => w.anahtar).join();
  useEffect(
    () => (kapali ? undefined : new WidgetYenileyici(istemci, { oturumuYenile, masaustu: masa.pencere, terkEdildi: masa.kapat }).basla()),
    [istemci, oturumuYenile, kapali, yetkiIzi, masa.pencere, masa.kapat],
  );
  // Yetkileri alınan kişinin penceresi boş açık kalmasın.
  const { pencere, kapat } = masa;
  useEffect(() => { if (kapali && pencere !== null) kapat(); }, [kapali, pencere, kapat]);
  if (kapali || tercih === undefined) return null;
  const dizilim = dizilimKur({ roller, widgetlar, komutlar: acikKomutlar, secim: tercih });
  const masaustuneAl = () => {
    if (masa.pencere !== null) { masa.kapat(); return; }
    void masa.ac().then((oldu) => {
      if (oldu) ayarla({ durum: 'serit' });
      else bildir('hata', 'Masaüstü penceresi açılamadı; yeniden basın.');
    });
  };
  const masaustu = masaustuDestekli() && (masaustuWidgetlari(dizilim.cizilen).length > 0 || dizilim.tuslar.length > 0) ? { acik: masa.pencere !== null, degistir: masaustuneAl } : undefined;
  // Hesap menüsünün eylemi kabukta gizli durur; panel bütün sayfaların üstündedir, bu yüzden gövdeye çizilir.
  return (
    <>
      {yer !== 'yok' && createPortal(
        <WidgetPaneli kisiId={kullanici.id} dizilim={dizilim} widgetlar={widgetlar} komutlar={acikKomutlar} bilinen={bilinen} secim={tercih} secimYaz={secimYaz} yer={yer} masaustu={masaustu} />,
        document.body,
      )}
      {masa.pencere !== null && createPortal(<MasaustuIcerigi pencere={masa.pencere} dizilim={dizilim} />, masa.pencere.document.body)}
    </>
  );
}

// Sınırlı (dış) hesapta ve kayıtlı telefonda panel yoktur: her yenileme oturumu canlı sayar. Çerçevede açılan program gösterimdir.
export function WidgetEylemi({ acmaIstegi = 0 }: UstEylemOzellikleri) {
  const kullanici = useOturum().data;
  const { pathname } = useLocation();
  const kapali = !kullanici || kullanici.sinirli !== undefined || kullanici.disIzleyici === true || kullanici.cihazProfili === 'telefon' || window.self !== window.top;
  return kapali ? <MaddeYok /> : <Panel key={kullanici.id} kullanici={kullanici} yol={pathname} acmaIstegi={acmaIstegi} />;
}

function MaddeYok() {
  useHesapMaddesiDurumu(WIDGET_EYLEMI, true);
  return null;
}
