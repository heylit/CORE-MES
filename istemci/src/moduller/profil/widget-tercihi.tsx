import { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { useTelefon } from '../../ortak/arayuz/telefon.ts';
import { panelYeri, tekIsEkraniMi, type PanelYeri } from '../../ortak/arayuz/widget/dizilim.ts';
import { MasaustuIcerigi } from '../../ortak/arayuz/widget/MasaustuIcerigi.tsx';
import { yaziAlani } from '../../ortak/arayuz/KisayolYardimi.tsx';
import { buyukBoy } from '../../ortak/arayuz/widget/masaustu-boyu.ts';
import { ayarDegisince, useMasaustuPenceresi } from '../../ortak/arayuz/widget/masaustu.ts';
import { usePanelAyari } from '../../ortak/arayuz/widget/panel-ayari.ts';
import { WidgetPaneli, gorunurMu, menudenSonra, seritVarMi } from '../../ortak/arayuz/widget/WidgetPaneli.tsx';
import { WidgetYenileyici } from '../../ortak/arayuz/widget/yenileme.ts';
import { useHesapMaddesiDurumu, type UstEylemOzellikleri } from '../../ortak/rota/ust-eylemler.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { WIDGET_AYARI_ADRESI } from './WidgetAyariKarti.tsx';
import { useWidgetAyari, widgetVerilirMi } from './widget-ayari.ts';

export const WIDGET_EYLEMI = 'widget-paneli';

// Okut penceresi, tam ekran ve televizyon tek işe ayrılmıştır: masaüstü penceresi oradaki basışla geri açılmaz.
const TEK_IS = '.tc-kod-okuyucu, .tc-kabuk[data-tam-ekran]';

function Panel({ kullanici, yol, acmaIstegi }: { kullanici: Kullanici; yol: string; acmaIstegi: number }) {
  const istemci = useQueryClient();
  const git = useNavigate();
  const { bildir } = useBildirim();
  const yer: PanelYeri = panelYeri(yol);
  const { masaustunde, yok, widgetlar, komutlar, bilinen, dizilim, tercih, acik, secimYaz, tazele, kayitHatasi } = useWidgetAyari(kullanici);
  const [ayar, ayarla] = usePanelAyari(kullanici.id);
  const seritVar = seritVarMi(yer, useTelefon());
  const oturumuYenile = useCallback(() => istemci.refetchQueries({ queryKey: anahtarlar.oturum }), [istemci]);
  // Pencere sayfadan bağımsızdır: panelin çizilmediği Ana sayfada ve terminalde de açık kalır.
  const masa = useMasaustuPenceresi(kullanici.id, {
    kendiliginden: tercih === undefined ? null : acik && masaustunde,
    gelebilirMi: () => !tekIsEkraniMi(yol) && !document.fullscreenElement && document.querySelector(TEK_IS) === null,
    boy: () => {
      const { masa: onceki } = ayar;
      if (dizilim === undefined) return null;
      const yeni = onceki?.elle === true ? onceki : buyukBoy(dizilim);
      // Boy değişmediyse tarayıcının hatırladığı yer kullanılır: kişi pencereyi nereye koyduysa orada açılır.
      return { en: yeni.en, boy: yeni.boy, bastan: onceki === null || onceki.kucuk || onceki.en !== yeni.en || onceki.boy !== yeni.boy };
    },
  });
  const { pencere, ac, kapat, kisiKapatti } = masa;
  // Yetki listesi değişince yenileyici baştan kurulur: reddedilen kaynak yeni yetkiyle yeniden denenir.
  const yetkiIzi = widgetlar.map((w) => w.anahtar).join();
  useEffect(
    () => (acik ? new WidgetYenileyici(istemci, { oturumuYenile, masaustu: pencere, terkEdildi: kapat }).basla() : undefined),
    [istemci, oturumuYenile, acik, yetkiIzi, pencere, kapat],
  );
  // Ayarı kapanan ya da yetkileri alınan kişinin penceresi açık kalmasın.
  useEffect(() => { if (!acik && pencere !== null) kapat(); }, [acik, pencere, kapat]);
  useEffect(() => ayarDegisince(tazele), [tazele]);
  // Ayar bu arada başka cihazda kapatılmış olabilir.
  useEffect(() => { if (pencere !== null) tazele(); }, [pencere, tazele]);
  const masaustuDegistir = useCallback(() => {
    if (pencere !== null) { kisiKapatti(); return; }
    void ac().then((oldu) => { if (!oldu) bildir('hata', 'Masaüstü penceresi açılamadı; yeniden basın.'); });
  }, [pencere, kisiKapatti, ac, bildir]);
  useKisayol(acik && masaustunde, pencere, masaustuDegistir);

  const maddeAdi = !acik ? 'Widget ayarı'
    : masaustunde ? (pencere !== null ? 'Masaüstü widget’ını kapat' : 'Masaüstü widget’ını aç')
      : gorunurMu(ayar.durum, seritVar) ? 'Widget panelini gizle' : 'Widget panelini göster';
  useHesapMaddesiDurumu(WIDGET_EYLEMI, yok || tercih === undefined || (acik && !masaustunde && yer === 'yok'), maddeAdi);
  // Yeniden çizilen düğme eski isteği yeniden işlemez.
  const gorulen = useRef(acmaIstegi);
  useEffect(() => {
    if (acmaIstegi === gorulen.current) return;
    gorulen.current = acmaIstegi;
    if (!acik) void git(WIDGET_AYARI_ADRESI);
    else if (masaustunde) masaustuDegistir();
    else ayarla({ durum: menudenSonra(ayar.durum, seritVar) });
  }, [acmaIstegi, acik, git, ayarla, ayar.durum, seritVar, masaustunde, masaustuDegistir]);

  if (!acik || tercih === undefined || dizilim === undefined) return null;
  const girdi = { dizilim, widgetlar, komutlar, bilinen, secim: tercih, secimYaz };
  if (masaustunde) return pencere !== null && createPortal(<MasaustuIcerigi pencere={pencere} masa={ayar.masa} masaYaz={(m) => { ayarla({ masa: m }); }} kayitHatasi={kayitHatasi} {...girdi} />, pencere.document.body);
  // Hesap menüsünün eylemi kabukta gizli durur; panel bütün sayfaların üstündedir, bu yüzden gövdeye çizilir.
  return yer !== 'yok' && createPortal(<WidgetPaneli kisiId={kullanici.id} yer={yer} {...girdi} />, document.body);
}

// Alt+W: sayfa içi panelin kısayoluyla aynı tuş, aynı koşullar. Masaüstü penceresi ayrı belgedir, oradaki tuş ana sayfaya ulaşmaz.
function useKisayol(etkin: boolean, pencere: Window | null, yap: () => void): void {
  useEffect(() => {
    if (!etkin) return undefined;
    const bas = (o: KeyboardEvent) => {
      if (!o.altKey || o.ctrlKey || o.metaKey || o.shiftKey || o.code !== 'KeyW' || o.repeat || yaziAlani(o.target)) return;
      if (o.currentTarget !== pencere && document.querySelector('[aria-modal="true"]') !== null) return;
      o.preventDefault();
      yap();
    };
    const dinlenen = pencere === null ? [window] : [window, pencere];
    dinlenen.forEach((p) => { p.addEventListener('keydown', bas); });
    return () => { dinlenen.forEach((p) => { p.removeEventListener('keydown', bas); }); };
  }, [etkin, pencere, yap]);
}

export function WidgetEylemi({ acmaIstegi = 0 }: UstEylemOzellikleri) {
  const kullanici = useOturum().data;
  const { pathname } = useLocation();
  return widgetVerilirMi(kullanici) ? <Panel key={kullanici.id} kullanici={kullanici} yol={pathname} acmaIstegi={acmaIstegi} /> : <MaddeYok />;
}

function MaddeYok() {
  useHesapMaddesiDurumu(WIDGET_EYLEMI, true);
  return null;
}
