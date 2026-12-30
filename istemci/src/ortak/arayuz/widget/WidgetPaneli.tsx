import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation } from 'react-router-dom';
import type { SimgeAdi } from '../../tasarim/simgeler.ts';
import { yaziAlani } from '../KisayolYardimi.tsx';
import { Simge } from '../Simge.tsx';
import { useTelefon } from '../telefon.ts';
import { seritWidgetlari, type PanelYeri } from './dizilim.ts';
import { Galeri, HazirDizilim, useDuzenleme, type DuzenlemeGirdisi } from './duzenleme.tsx';
import { GizliKaynaklar, enYeni, useKaynakDurumlari, useKaynakVerileri, widgetDurumu } from './kaynak-verisi.tsx';
import { EN_COK_SAYDAM, usePanelAyari, type PanelDurumu } from './panel-ayari.ts';
import { useYer } from './yer.ts';
import { SeritOgesi, Tuslar, Widget, saatMetni } from './WidgetIcerik.tsx';
import './widget.css';

interface Ozellikler extends DuzenlemeGirdisi {
  kisiId: number;
  yer: Exclude<PanelYeri, 'yok'>;
}

export const seritVarMi = (yer: PanelYeri, telefon: boolean): boolean => yer === 'tam' && !telefon;
export const gorunurMu = (durum: PanelDurumu, seritVar: boolean): boolean => durum === 'acik' || (durum === 'serit' && seritVar);
// Menüdeki madde: görünen panel kalkar, görünmeyen gelir. Şeridin olmadığı yerde kapatmak öteki sayfaların şeridini kaldırmaz.
export function menudenSonra(durum: PanelDurumu, seritVar: boolean): PanelDurumu {
  if (gorunurMu(durum, seritVar)) return seritVar ? 'gizli' : 'serit';
  return seritVar ? 'serit' : 'acik';
}

function Arac({ simge, ad, basili, yap }: { simge: SimgeAdi; ad: string; basili?: boolean; yap: () => void }) {
  return <button type="button" className="tc-wg-arac" aria-label={ad} title={ad} aria-pressed={basili} onClick={yap}><Simge ad={simge} boyut="k" /></button>;
}

// Sayfa içi panel yalnız masaüstü penceresi olmayan tarayıcılardadır (telefon, Firefox, Safari).
export function WidgetPaneli({ kisiId, yer, ...girdi }: Ozellikler) {
  const { dizilim } = girdi;
  const duzenleme = useDuzenleme(girdi);
  const telefon = useTelefon();
  const konum = useLocation();
  const [ayar, ayarla] = usePanelAyari(kisiId);
  const [duzenle, duzenleYaz] = useState(false);
  const [tusAcik, tusAcikYaz] = useState(false);
  const veri = useKaynakVerileri();
  const durumlar = useKaynakDurumlari();
  const kutu = useRef<HTMLDivElement>(null);
  const seritVar = seritVarMi(yer, telefon);
  const acik = ayar.durum === 'acik';
  const serit = ayar.durum === 'serit' && seritVar;

  const { cizilen, genisler, tuslar } = dizilim;
  const seritte = seritWidgetlari(cizilen);

  const { tutamak, tus } = useYer(kutu, {
    yer: ayar.yer, yerYaz: (y) => { ayarla({ yer: y }); }, sabit: telefon, altlik: serit && ayar.yer === null, iz: `${konum.pathname}|${ayar.durum}|${String(duzenle)}`,
  });

  // Açan ve kapatan basış odağı kaybetmesin: açılınca panele, küçülünce şeridin düğmesine geçer.
  const odakla = useRef(false);
  useLayoutEffect(() => {
    if (!odakla.current) return;
    odakla.current = false;
    (acik ? kutu.current : kutu.current?.querySelector<HTMLElement>('.tc-wg-serit-ac'))?.focus();
  }, [acik]);
  const gec = useCallback((durum: PanelDurumu) => {
    odakla.current = true;
    tusAcikYaz(false);
    duzenleYaz(false);
    ayarla({ durum });
  }, [ayarla]);

  useEffect(() => {
    const kisayol = (o: globalThis.KeyboardEvent) => {
      if (!o.altKey || o.ctrlKey || o.metaKey || o.shiftKey || o.code !== 'KeyW' || o.repeat || yaziAlani(o.target)) return;
      // Açık pencere işini bitirene kadar panel arkadadır.
      if (document.querySelector('[aria-modal="true"]') !== null) return;
      o.preventDefault();
      gec(acik ? 'serit' : 'acik');
    };
    window.addEventListener('keydown', kisayol);
    return () => { window.removeEventListener('keydown', kisayol); };
  }, [acik, gec]);

  // Telefonda panel sayfanın üstündedir: basılan sayfa açılınca yol verir.
  const sonAdres = useRef(konum.key);
  useEffect(() => {
    if (konum.key === sonAdres.current) return;
    sonAdres.current = konum.key;
    tusAcikYaz(false);
    if (telefon && acik) ayarla({ durum: 'serit' });
  }, [konum.key, telefon, acik, ayarla]);

  useLayoutEffect(() => { kutu.current?.style.setProperty('--tc-wg-dolu', `${String(100 - ayar.saydam)}%`); });

  if (!acik && !serit) return null;
  const gizliKaynaklar = <GizliKaynaklar widgetlar={acik ? cizilen : seritte} bildir={veri.bildir} />;

  if (serit) {
    const kapat = (o: KeyboardEvent) => { if (o.key === 'Escape' && tusAcik) { o.stopPropagation(); tusAcikYaz(false); kutu.current?.querySelector<HTMLElement>('.tc-wg-tus-ac')?.focus(); } };
    return (
      <div ref={kutu} className="tc-wg-cam tc-wg-serit" role="region" aria-label="Widget şeridi" onKeyDown={kapat} {...tutamak}>
        {gizliKaynaklar}
        <button type="button" className="tc-wg-tutamak" data-tutamak="" aria-label="Şeridi taşı: ok tuşları" title="Sürükleyerek taşıyın" onKeyDown={tus} />
        <button type="button" className="tc-wg-serit-ac" aria-expanded={false} title="Widget panelini aç (Alt W)" onClick={() => { gec('acik'); }}>
          {seritte.map((w) => <SeritOgesi key={w.anahtar} tanim={w} veri={veri} />)}
          {seritte.length === 0 && <span>Widget’lar</span>}
          <span className="tc-wg-okunur">Widget panelini aç</span><Simge ad="chev-down" boyut="k" />
        </button>
        {tuslar.length > 0 && <button type="button" className="tc-wg-arac tc-wg-tus-ac" aria-label="Pratik tuşlar" title="Pratik tuşlar" aria-expanded={tusAcik} onClick={() => { tusAcikYaz(!tusAcik); }}><Simge ad="plus" boyut="k" /></button>}
        {tusAcik && <div className="tc-wg-cam tc-wg-tus-kutusu"><Tuslar tuslar={tuslar} veriler={veri.veriler} gidince={() => { tusAcikYaz(false); }} /></div>}
      </div>
    );
  }

  const saat = enYeni(durumlar);
  const kapat = (o: KeyboardEvent) => {
    if (o.key !== 'Escape' || o.defaultPrevented) return;
    o.stopPropagation();
    if (duzenle) duzenleYaz(false); else gec('serit');
  };
  return (
    <div ref={kutu} className="tc-wg-cam tc-wg-panel" role="region" aria-label="Widget paneli" tabIndex={-1} onKeyDown={kapat}>
      {gizliKaynaklar}
      <div className="tc-wg-bas" {...tutamak}>
        <button type="button" className="tc-wg-tutamak" data-tutamak="" aria-label="Paneli taşı: ok tuşları" title="Sürükleyerek taşıyın" onKeyDown={tus} />
        <h2>Widget paneli</h2>
        <small className="mono" title="Son yenileme">{saat > 0 ? saatMetni(saat) : ''}</small>
        <Arac simge={duzenle ? 'check' : 'edit'} ad={duzenle ? 'Düzenlemeyi bitir' : 'Düzenle'} basili={duzenle} yap={() => { duzenleYaz(!duzenle); }} />
        <Arac simge="minus" ad="Küçült" yap={() => { gec('serit'); }} />
      </div>
      <div className="tc-wg-kayan">
        <Tuslar tuslar={tuslar} veriler={veri.veriler} eklenebilir={duzenleme.eklenebilirTuslar} eylem={duzenle ? duzenleme.tus : undefined} />
        {cizilen.length === 0 && !duzenle && (
          <p className="tc-wg-bos">Panelde widget yok. <button type="button" onClick={() => { duzenleYaz(true); }}>Widget ekleyin</button></p>
        )}
        <div className="tc-wg-izgara">
          {cizilen.map((w) => (
            <Widget key={w.anahtar} tanim={w} genis={genisler.has(w.anahtar)} veri={veri} durum={widgetDurumu(w, durumlar)} eylem={duzenle ? duzenleme.widget : undefined} />
          ))}
        </div>
        {duzenle && (
          <>
            <Galeri duzenleme={duzenleme} />
            <label className="tc-wg-saydam">
              <span>Saydamlık</span>
              <input type="range" min={0} max={EN_COK_SAYDAM} step={5} value={ayar.saydam} onChange={(o) => { ayarla({ saydam: Number(o.target.value) }); }} />
              <b className="mono">%{ayar.saydam}</b>
            </label>
            <small className="tc-wg-dolu-notu">Performans kipinde, yüksek kontrastta ve saydamlığı azaltılmış ekranda yüzey dolu kalır.</small>
            {(duzenleme.sifirla !== null || ayar.yer !== null) && <HazirDizilim sifirla={() => { ayarla({ yer: null }); duzenleme.sifirla?.(); }} />}
          </>
        )}
      </div>
    </div>
  );
}
