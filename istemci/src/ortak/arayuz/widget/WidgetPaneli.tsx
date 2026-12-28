import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import type { RolGorunumu } from '#paylasilan/rol-gorunumleri.ts';
import type { Komut } from '../../rota/komutlar.ts';
import type { SimgeAdi } from '../../tasarim/simgeler.ts';
import { yaziAlani } from '../KisayolYardimi.tsx';
import { Simge } from '../Simge.tsx';
import { useTelefon } from '../telefon.ts';
import { EN_COK_TUS, TUS_SINIRI, WIDGET_SINIRI, cizilecekler, hazirWidgetlar, kaydedilecek, kaydir, tusSecenekleri, yerineBirak, type PanelYeri, type WidgetTanimi } from './dizilim.ts';
import { KaynakYeri, useKaynakDurumlari, useKaynakVerileri, type KaynakDurumu } from './kaynak-verisi.tsx';
import { EN_COK_SAYDAM, usePanelAyari, type PanelDurumu } from './panel-ayari.ts';
import { useYer } from './yer.ts';
import { SeritOgesi, Tuslar, Widget, saatMetni, type TusEylemleri, type WidgetEylemleri } from './WidgetIcerik.tsx';
import { WidgetYenileyici } from './yenileme.ts';
import './widget.css';

// null: kişi hiç seçmedi, rolünün hazır dizilimi çizilir; o durumda genis okunmaz, genişliği kaynağın bildirimi verir.
export interface WidgetSecimi { secim: readonly string[] | null; tuslar: readonly string[] | null; genis: readonly string[] }

interface Ozellikler {
  kisiId: number;
  roller: readonly RolGorunumu[];
  widgetlar: readonly WidgetTanimi[];
  komutlar: readonly Komut[];
  // Programda duran bütün anahtarlar (yetkiden bağımsız): kayıttan yalnız kalkmış olan atılır.
  bilinen: { widgetlar: ReadonlySet<string>; tuslar: ReadonlySet<string> };
  secim: WidgetSecimi;
  secimYaz: (secim: WidgetSecimi) => void;
  yer: Exclude<PanelYeri, 'yok'>;
  oturumuYenile: () => Promise<unknown>;
}

const SERIT_SAYISI = 3;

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

const enYeni = (durumlar: ReadonlyMap<string, KaynakDurumu>): number => Math.max(0, ...[...durumlar.values()].map((d) => d.saat));
function widgetDurumu(tanim: WidgetTanimi, durumlar: ReadonlyMap<string, KaynakDurumu>): KaynakDurumu | undefined {
  const l = (tanim.mini === undefined ? tanim.kaynaklar.map((k) => k.anahtar) : [tanim.anahtar]).flatMap((a) => durumlar.get(a) ?? []);
  const hatali = l.filter((d) => d.hata);
  return hatali.length === 0 ? undefined : { hata: true, saat: Math.min(...hatali.map((d) => d.saat)) };
}

export function WidgetPaneli({ kisiId, roller, widgetlar, komutlar, bilinen, secim, secimYaz, yer, oturumuYenile }: Ozellikler) {
  const ana = useQueryClient();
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

  const cizilen = cizilecekler(secim.secim, hazirWidgetlar(roller, widgetlar), widgetlar);
  const secenekler = tusSecenekleri(roller, komutlar);
  const tuslar = cizilecekler(secim.tuslar, secenekler.slice(0, EN_COK_TUS).map((k) => k.anahtar), komutlar.filter((k) => k.kisa !== undefined)).slice(0, TUS_SINIRI);
  const genisler = new Set(secim.secim === null ? widgetlar.filter((w) => w.genis).map((w) => w.anahtar) : secim.genis);
  const seritte = cizilen.filter((w) => w.mini === undefined).slice(0, SERIT_SAYISI);
  const gorunen = acik ? cizilen : serit ? seritte : [];

  // Yetki listesi değişince yenileyici baştan kurulur: reddedilen kaynak yeni yetkiyle yeniden denenir.
  const yetkiIzi = widgetlar.map((w) => w.anahtar).join();
  const etkin = gorunen.length > 0;
  useEffect(() => (etkin ? new WidgetYenileyici(ana, { oturumuYenile }).basla() : undefined), [ana, oturumuYenile, etkin, yetkiIzi]);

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
  const kaynaklar = [...new Map(gorunen.flatMap((w) => w.kaynaklar).filter((k) => k.tur !== 'grafik').map((k) => [k.anahtar, k])).values()];
  const gizliKaynaklar = <div hidden>{kaynaklar.map((k) => <KaynakYeri key={k.anahtar} kaynak={k} kip="widget" bildir={veri.bildir} />)}</div>;

  if (serit) {
    const kapat = (o: KeyboardEvent) => { if (o.key === 'Escape' && tusAcik) { o.stopPropagation(); tusAcikYaz(false); kutu.current?.querySelector<HTMLElement>('.tc-wg-tus-ac')?.focus(); } };
    return (
      <div ref={kutu} className="tc-wg-cam tc-wg-serit" role="region" aria-label="Widget şeridi" onKeyDown={kapat} {...tutamak}>
        {gizliKaynaklar}
        <button type="button" className="tc-wg-tutamak" data-tutamak="" aria-label="Şeridi taşı: ok tuşları" title="Sürükleyerek taşıyın" onKeyDown={tus} />
        <button type="button" className="tc-wg-serit-ac" aria-expanded={false} title="Widget panelini aç (Alt W)" onClick={() => { gec('acik'); }}>
          {seritte.map((w) => <SeritOgesi key={w.anahtar} tanim={w} veri={veri} />)}
          {seritte.length === 0 && <span>Widget’lar</span>}
          <span className="tc-wg-okunur">Widget panelini aç</span><Simge ad="up" boyut="k" />
        </button>
        {tuslar.length > 0 && <button type="button" className="tc-wg-arac tc-wg-tus-ac" aria-label="Pratik tuşlar" title="Pratik tuşlar" aria-expanded={tusAcik} onClick={() => { tusAcikYaz(!tusAcik); }}><Simge ad="plus" boyut="k" /></button>}
        {tusAcik && <div className="tc-wg-cam tc-wg-tus-kutusu"><Tuslar tuslar={tuslar} veriler={veri.veriler} gidince={() => { tusAcikYaz(false); }} /></div>}
      </div>
    );
  }

  const cizilenler = cizilen.map((w) => w.anahtar);
  const tusAnahtarlari = tuslar.map((k) => k.anahtar);
  const dizilimYaz = (sira: readonly string[], genis: ReadonlySet<string> = genisler) => {
    secimYaz({
      ...secim, genis: [...genis].filter((a) => bilinen.widgetlar.has(a)).slice(0, WIDGET_SINIRI),
      secim: kaydedilecek(secim.secim, widgetlar.map((w) => w.anahtar), sira, bilinen.widgetlar, WIDGET_SINIRI),
    });
  };
  const tuslariYaz = (sira: readonly string[]) => {
    secimYaz({ ...secim, tuslar: kaydedilecek(secim.tuslar, komutlar.map((k) => k.anahtar), sira, bilinen.tuslar, TUS_SINIRI) });
  };
  const ekle = (w: WidgetTanimi) => {
    const genis = new Set(genisler);
    if (w.genis) genis.add(w.anahtar);
    dizilimYaz([...cizilenler, w.anahtar], genis);
  };
  const widgetEylemleri: WidgetEylemleri = {
    tasi: (a, yon) => { dizilimYaz(kaydir(cizilenler, a, yon)); },
    birak: (a, hedef) => { dizilimYaz(yerineBirak(cizilenler, a, hedef)); },
    boy: (a) => { dizilimYaz(cizilenler, new Set(genisler.has(a) ? [...genisler].filter((x) => x !== a) : [...genisler, a])); },
    cikar: (a) => { dizilimYaz(cizilenler.filter((x) => x !== a)); },
  };
  const tusEylemleri: TusEylemleri = {
    cikar: (a) => { tuslariYaz(tusAnahtarlari.filter((x) => x !== a)); },
    ekle: (a) => { tuslariYaz([...tusAnahtarlari, a]); },
  };
  const eklenebilir = widgetlar.filter((w) => !cizilenler.includes(w.anahtar));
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
        <Tuslar tuslar={tuslar} veriler={veri.veriler} eklenebilir={secenekler.filter((k) => !tusAnahtarlari.includes(k.anahtar))} eylem={duzenle ? tusEylemleri : undefined} />
        {cizilen.length === 0 && !duzenle && (
          <p className="tc-wg-bos">Panelde widget yok. <button type="button" onClick={() => { duzenleYaz(true); }}>Widget ekleyin</button></p>
        )}
        <div className="tc-wg-izgara">
          {cizilen.map((w) => (
            <Widget key={w.anahtar} tanim={w} genis={genisler.has(w.anahtar)} veri={veri} durum={widgetDurumu(w, durumlar)} eylem={duzenle ? widgetEylemleri : undefined} />
          ))}
        </div>
        {duzenle && (
          <>
            <div className="tc-wg-galeri" role="group" aria-label="Eklenebilir widget’lar">
              <h3>Eklenebilir</h3>
              {eklenebilir.length === 0 ? <small>Yetkinizdeki bütün widget’lar panelde.</small> : eklenebilir.map((w) => (
                <button key={w.anahtar} type="button" aria-label={`${w.ad}: ekle`} onClick={() => { ekle(w); }}><Simge ad="plus" boyut="k" />{w.ad}</button>
              ))}
            </div>
            <label className="tc-wg-saydam">
              <span>Saydamlık</span>
              <input type="range" min={0} max={EN_COK_SAYDAM} step={5} value={ayar.saydam} onChange={(o) => { ayarla({ saydam: Number(o.target.value) }); }} />
              <b className="mono">%{ayar.saydam}</b>
            </label>
            {(secim.secim !== null || secim.tuslar !== null || ayar.yer !== null) && (
              <button type="button" className="tc-wg-sifirla" onClick={() => { ayarla({ yer: null }); secimYaz({ secim: null, tuslar: null, genis: [] }); }}><Simge ad="rotate" boyut="k" />Hazır dizilime dön</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
