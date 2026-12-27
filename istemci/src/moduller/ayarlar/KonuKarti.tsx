import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Rozet, Simge } from '../../ortak/arayuz/index.ts';
import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { KonuPaneli } from './AyarPanelleri.tsx';
import { AyarSatiri } from './AyarSatiri.tsx';
import { degistirilmisMi } from './ayar-yazisi.ts';
import { KarsilamaOnizleSatiri } from './KarsilamaOnizleSatiri.tsx';
import { useKirliKapsam } from './kaydedilmemis.tsx';
import type { AyarKaydi } from './useAyarKaydi.tsx';
import { YANINDA, ayarlariGorur, panelGorunur, type Konu } from './yerlesim.ts';

// Adresle gelinen yer: `ayar` satırı ya da konunun kendisi; `gidis` her gidişte değişir ki aynı yere ikinci gidiş de göstersin.
export interface Vurgu { gidis: string; ayar: string | null }

function Gelismis({ sayi, ilkAcik, gidis, children }: { sayi: number; ilkAcik: boolean; gidis: string | null; children: ReactNode }) {
  const [acik, acikYaz] = useState(ilkAcik);
  const [gorulen, gorulenYaz] = useState(gidis);
  const kapsam = useKirliKapsam();
  if (gorulen !== gidis) { gorulenYaz(gidis); if (ilkAcik) acikYaz(true); }
  return (
    <div className="tc-ayd-gelismis">
      <button type="button" className="tc-ayd-gelismis-dugme" aria-expanded={acik} onClick={() => { if (acik) kapsam.ayril(() => { acikYaz(false); }); else acikYaz(true); }}>
        <Simge ad={acik ? 'down' : 'chev-right'} boyut="k" />Gelişmiş <small>{sayi} ayar</small>
      </button>
      {acik && kapsam.kapsa(children)}
    </div>
  );
}

interface OrtakOzellikler {
  bolum: string;
  konu: Konu;
  kayit: AyarKaydi;
  // Konunun sunucudan gelen ayarları; kendi ekranında değişenler dahil.
  ayarlari: readonly string[];
  islemler: readonly string[];
  ekranlar: readonly AyarEkrani[];
  vurgu: Vurgu | null;
}

function konuAyarlari({ konu, kayit, ayarlari, islemler, ekranlar }: Omit<OrtakOzellikler, 'bolum' | 'vurgu'>) {
  const gorur = ayarlariGorur(konu, islemler);
  const varOlan = (l: readonly string[] | undefined): string[] => (gorur ? (l ?? []).filter((a) => kayit.ayarlar.has(a)) : []);
  const panel = panelGorunur(konu, islemler, ekranlar);
  const yazili = new Set([...(konu.ana === undefined ? [] : [konu.ana]), ...(konu.ayarlar ?? []), ...(konu.ileri ?? [])].flatMap((a) => [a, YANINDA[a] ?? a]));
  return {
    panel,
    ana: varOlan(konu.ana === undefined ? [] : [konu.ana])[0],
    // Modülün ekranını göremeyen ayar yazarı, orada değişen ayarları burada satır olarak bulur.
    satirlar: [...varOlan(konu.ayarlar), ...(panel ? [] : varOlan(ayarlari.filter((a) => !yazili.has(a))))],
    ileri: varOlan(konu.ileri),
    hepsi: varOlan(ayarlari),
  };
}
const vurgulu = (vurgu: Vurgu | null, a: string): boolean => vurgu !== null && vurgu.ayar !== null && (vurgu.ayar === a || vurgu.ayar === YANINDA[a]);

function KonuIcerigi(o: OrtakOzellikler) {
  const { bolum, konu, kayit, islemler, ekranlar, vurgu } = o;
  const [gizliyiGoster, gizliyiGosterYaz] = useState(false);
  const bagli = useKirliKapsam();
  const { panel, ana, satirlar, ileri, hepsi } = konuAyarlari(o);
  const satirVurgusu = (a: string): string | null => (vurgu !== null && vurgulu(vurgu, a) ? vurgu.gidis : null);
  const gizli = ana !== undefined && kayit.ayarlar.get(ana)?.deger !== true && !gizliyiGoster && ![...satirlar, ...ileri].some((a) => vurgulu(vurgu, a));
  // Kapanınca bağlı ayarlar gizlenir: orada yazılan önce sorulur.
  const anaYaz: AyarKaydi['yaz'] = (a, d) => { if (d === false) bagli.ayril(() => { kayit.yaz(a, d); }); else kayit.yaz(a, d); };
  return (
    <div className="tc-ayd-konu-ic">
      {konu.not !== undefined && <p className="tc-ayd-not">{konu.not}</p>}
      {konu.baglanti !== undefined && islemler.includes(konu.baglanti.islem) && <p className="tc-ayd-not"><Link to={konu.baglanti.yol}>{konu.baglanti.ad}</Link></p>}
      {ana !== undefined && <ul className="tc-ayd-liste" aria-label={`${konu.ad}, ana anahtar`}><AyarSatiri anahtar={ana} kayit={kayit} vurgu={satirVurgusu(ana)} ana={{ yaz: anaYaz }} /></ul>}
      {gizli && (
        <p className="tc-ayd-not">
          Kapalı olduğu için {satirlar.length + ileri.length} ayar gizlendi. <button type="button" className="tc-ayd-baglanti" onClick={() => { gizliyiGosterYaz(true); }}>Yine de göster</button>
        </p>
      )}
      {!gizli && bagli.kapsa(
        <>
          {satirlar.length > 0 && <ul className="tc-ayd-liste" aria-label={konu.ad}>{satirlar.map((a) => <AyarSatiri key={a} anahtar={a} kayit={kayit} vurgu={satirVurgusu(a)} />)}</ul>}
          {ileri.length > 0 && (
            <Gelismis sayi={ileri.length} ilkAcik={ileri.some((a) => vurgulu(vurgu, a))} gidis={vurgu?.gidis ?? null}>
              <ul className="tc-ayd-liste" aria-label={`${konu.ad}, gelişmiş`}>{ileri.map((a) => <AyarSatiri key={a} anahtar={a} kayit={kayit} vurgu={satirVurgusu(a)} />)}</ul>
            </Gelismis>
          )}
        </>,
      )}
      {konu.anahtar === 'karsilama' && <ul className="tc-ayd-liste" aria-label="Karşılama önizlemesi"><KarsilamaOnizleSatiri /></ul>}
      {panel && <KonuPaneli bolum={bolum} konu={konu} kayit={kayit} ekranlar={ekranlar} />}
      {/* Numara tablosu geçmişini kendi başlığında verir. */}
      {hepsi.length > 0 && konu.panel !== 'numaralar' && <div className="tc-ayd-gecmis"><GecmisDugmesi kayitlar={hepsi.map((a) => ({ tablo: 'ayar', anahtar: { anahtar: a } }))} /></div>}
    </div>
  );
}

export function KonuKarti({ acik, degistir, ...o }: OrtakOzellikler & { acik: boolean; degistir: (acik: boolean) => void }) {
  const { konu, kayit, vurgu } = o;
  const kimlik = useId();
  const kart = useRef<HTMLElement>(null);
  const kapsam = useKirliKapsam();
  const { ana, satirlar, ileri, hepsi } = konuAyarlari(o);
  const degisen = hepsi.filter((a) => { const x = kayit.ayarlar.get(a); return x !== undefined && degistirilmisMi(x); }).length;
  const anaAcik = ana !== undefined && kayit.ayarlar.get(ana)?.deger === true;
  // Satırı olmayan ayar kendi ekranının içindedir: konunun başı gösterilir.
  const kendisi = vurgu !== null && ![ana, ...satirlar, ...ileri].some((a) => a !== undefined && vurgulu(vurgu, a));
  const gidis = kendisi ? vurgu.gidis : null;
  useEffect(() => { if (gidis !== null) kart.current?.scrollIntoView?.({ block: 'start' }); }, [gidis]);
  return (
    <section ref={kart} role="group" className="tc-ayd-konu" data-konu={konu.anahtar} data-acik={acik || undefined} data-vurgu={(kendisi && vurgu.ayar !== null) || undefined} aria-labelledby={kimlik}>
      <h3 className="tc-ayd-konu-baslik">
        <button type="button" aria-expanded={acik} onClick={() => { if (acik) kapsam.ayril(() => { degistir(false); }); else degistir(true); }}>
          <Simge ad="chev-right" boyut="k" /><span id={kimlik}>{konu.ad}</span>
          {hepsi.length > 0 && <small>{hepsi.length} ayar</small>}
          {ana !== undefined && <Rozet ton={anaAcik ? 'tamam' : 'pasif'}>{anaAcik ? 'Açık' : 'Kapalı'}</Rozet>}
          {degisen > 0 && <Rozet ton="bilgi" gorunum="cizgi">{degisen} değiştirilmiş</Rozet>}
        </button>
      </h3>
      {acik && kapsam.kapsa(<KonuIcerigi {...o} />)}
    </section>
  );
}
