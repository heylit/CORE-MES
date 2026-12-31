import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { AcKapa, Dugme, DurumKutusu, IsaretKutusu, Kart, useBildirim } from '../../ortak/arayuz/index.ts';
import { masaustuResmiHazirla, useCamAyari } from '../../ortak/arayuz/widget/cam.ts';
import type { Dizilim } from '../../ortak/arayuz/widget/dizilim.ts';
import { usePanelAyari } from '../../ortak/arayuz/widget/panel-ayari.ts';
import { useDuzenleme } from '../../ortak/arayuz/widget/duzenleme.tsx';
import { baslangiciAc } from '../../ortak/rota/program-penceresi.tsx';
import { FOTO_KABUL } from '../../ortak/veri/foto-hazirla.ts';
import { DosyaHatasi } from '../../ortak/veri/dosya-aktarimi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { useWidgetAyari, widgetVerilirMi } from './widget-ayari.ts';

const KART_KIMLIGI = 'widget-ayari';
export const WIDGET_AYARI_ADRESI = `/profil#${KART_KIMLIGI}`;

type Ayar = ReturnType<typeof useWidgetAyari>;
function Secim({ ayar, dizilim }: { ayar: Ayar; dizilim: Dizilim }) {
  const { tercih, widgetlar, gorunebilen, komutlar, bilinen, secimYaz } = ayar;
  const { widget, ekle } = useDuzenleme({ dizilim, widgetlar, komutlar, bilinen, secim: tercih!, secimYaz });
  const secili = new Set(dizilim.cizilen.map((w) => w.anahtar));
  return (
    <fieldset className="tc-profil-widgetlar">
      <legend className="tc-profil-soluk">Gösterilecekler</legend>
      {gorunebilen.map((w) => (
        <IsaretKutusu key={w.anahtar} etiket={w.ad} checked={secili.has(w.anahtar)} onChange={(o) => { if (o.target.checked) ekle(w); else widget.cikar(w.anahtar); }} />
      ))}
    </fieldset>
  );
}

// Cam görünümü yalnız bu bilgisayarda ve bu kişide geçerlidir; resim sunucuya gitmez.
function Gorunum({ kisiId }: { kisiId: number }) {
  const [cam, degistir] = useCamAyari(kisiId);
  const [hata, hataYaz] = useState<string | null>(null);
  const [suruyor, suruyorYaz] = useState(false);
  const dosya = useRef<HTMLInputElement>(null);
  const sec = async (d: File) => {
    suruyorYaz(true);
    hataYaz(null);
    try {
      const resim = await masaustuResmiHazirla(d);
      if (!degistir({ resim })) hataYaz('Resim saklanamadı: tarayıcının bu adres için ayırdığı yer dolu ya da kapalı.');
    } catch (h) { hataYaz(h instanceof DosyaHatasi ? h.message : 'Resim açılamadı; dosya bozuk olabilir.'); } finally { suruyorYaz(false); }
  };
  return (
    <fieldset className="tc-profil-widgetlar tc-profil-cam">
      <legend className="tc-profil-soluk">Cam görünümü</legend>
      <label className="tc-profil-cam-saydam">
        <span>Saydamlık</span>
        <input type="range" min={0} max={100} step={10} value={cam.saydam} onChange={(o) => { degistir({ saydam: Number(o.target.value) }); }} />
        <b className="mono">%{cam.saydam}</b>
      </label>
      <p className="tc-profil-soluk">Masaüstünüzün resmini seçerseniz pencere masaüstünün üstünde saydam görünür. Resim yalnız bu bilgisayarda kalır.</p>
      <div className="tc-profil-widget-satir">
        {cam.resim !== null && <img src={cam.resim.adres} alt="Seçili masaüstü resmi" />}
        <span className="tc-profil-widget-dugmeler">
          <Dugme disabled={suruyor} onClick={() => { dosya.current?.click(); }}>{cam.resim === null ? 'Masaüstü resmini seç' : 'Resmi değiştir'}</Dugme>
          {cam.resim !== null && <Dugme onClick={() => { hataYaz(null); degistir({ resim: null }); }}>Resmi kaldır</Dugme>}
        </span>
        <input ref={dosya} type="file" hidden accept={FOTO_KABUL} aria-label="Masaüstü resmi" onChange={(o) => { const [d] = o.target.files ?? []; o.target.value = ''; if (d !== undefined) void sec(d); }} />
      </div>
      {hata !== null && <p role="alert">{hata}</p>}
    </fieldset>
  );
}

function Icerik({ kullanici }: { kullanici: Kullanici }) {
  const ayar = useWidgetAyari(kullanici);
  const [, panelAyarla] = usePanelAyari(kullanici.id);
  const { bildir } = useBildirim();
  const kutu = useRef<HTMLDivElement>(null);
  const { hash, key } = useLocation();
  // Hesap menüsündeki madde buraya getirir: sayfanın altındaki kart görünür, anahtar odaktadır.
  const hazir = !ayar.yok && ayar.tercih !== undefined;
  useEffect(() => {
    if (!hazir || hash !== `#${KART_KIMLIGI}`) return;
    // Kart ekrandan uzundur: kart ortalanırsa anahtar üst çubuğun altında kalır.
    const anahtar = kutu.current?.querySelector<HTMLElement>('[role="switch"]');
    anahtar?.scrollIntoView({ block: 'center' });
    anahtar?.focus({ preventScroll: true });
  }, [hazir, hash, key]);
  if (ayar.yok) return null;
  const { masaustunde, acik, acikYaz, okunamadi, yenidenOku, dizilim } = ayar;
  // Pencerenin olmadığı tarayıcıda (telefonda şerit de yoktur) açan basış paneli gösterir.
  const degistir = (yeni: boolean) => { acikYaz(yeni); if (yeni && !masaustunde) panelAyarla({ durum: 'acik' }); };
  return (
    <Kart baslik="Widget" simge="grid" baslikEki={<span className="tc-profil-soluk">Yalnız size</span>}>
      <div ref={kutu} id={KART_KIMLIGI}>
        {okunamadi ? <DurumKutusu durum="hata" yenile={() => { void yenidenOku(); }} /> : !hazir ? <DurumKutusu durum="yukleniyor" /> : (
          <>
            <p className="tc-profil-soluk">
              {masaustunde
                ? 'İşlerinizin sayıları küçük bir pencerede, öteki programların üstünde durur. CORE MES sayfasına ilk basışınızda gelir. Kapatırsanız hesap menüsünden ya da Alt+W ile açın.'
                : 'Bu tarayıcı masaüstü penceresini desteklemiyor; işlerinizin sayıları sayfanın içinde durur.'}
            </p>
            <div className="tc-profil-widget-satir">
              <strong>{masaustunde ? 'Masaüstü widget’ı' : 'Widget paneli'}</strong>
              <AcKapa etiket={masaustunde ? 'Masaüstü widget’ı' : 'Widget paneli'} acik={acik} degistir={degistir} />
            </div>
            {acik && masaustunde && (
              <div className="tc-profil-widget-satir">
                <span className="tc-profil-soluk">CORE MES kapanınca da kalsın isterseniz başlangıç penceresinden açın.</span>
                <Dugme onClick={() => { if (!baslangiciAc()) bildir('hata', 'Tarayıcı pencereyi engelledi; bu adrese izin verip yeniden basın.'); }}>Başlangıç penceresi</Dugme>
              </div>
            )}
            {acik && masaustunde && <Gorunum kisiId={kullanici.id} />}
            {acik && dizilim !== undefined && <Secim ayar={ayar} dizilim={dizilim} />}
          </>
        )}
      </div>
    </Kart>
  );
}

export function WidgetAyariKarti() {
  const kullanici = useOturum().data;
  return widgetVerilirMi(kullanici) ? <Icerik kullanici={kullanici} /> : null;
}
