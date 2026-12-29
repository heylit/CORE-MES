import { useEffect, useRef } from 'react';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import * as K from '../kurallar/index.ts';
import { KartKesiti } from '../olcu-modeli/OlcuModeli.tsx';
import type { SihirbazAdimi } from './AdimCubugu.tsx';
import { AdimGovdesi } from './adimlar/AdimGovdesi.tsx';
import { KategoriUyarisi } from './adimlar/KategoriUyarisi.tsx';
import { MukerrerKutusu } from './adimlar/OzetAdimi.tsx';
import { useSihirbaz } from './baglam.ts';
import { bolumDegeri, type Eksik } from './bolum-degeri.ts';
import { CizimRafi } from './CizimRafi.tsx';
import { EksenAdimi } from './eksenler.tsx';
import { BagDugmesi, Uyari } from './parcalar.tsx';

const FORM = 2;

export interface TekSayfaOzellikleri {
  adimlar: readonly SihirbazAdimi[];
  acik: number | null;
  ac: (i: number) => void;
  basliga: (i: number) => void;
  sonraki: () => void;
  eksikler: readonly Eksik[];
  // Ayarda zorunlu işaretlenen boş alanlar: kaydı durdurmaz, onayı durdurur.
  onayEksikleri: readonly Eksik[];
  taslakKalir: boolean;
  baslik: string | null;
  kaydet: () => void;
  kaydetMetni: string;
  suruyor: boolean;
}

// 4715: kartın bütün bölümleri tek sayfada, adları ve sıraları adımlı ekrandakiyle aynı. Aynı anda bir bölüm açıktır, kapalı bölüm değerini
// başlığında yazar; kart özeti, eksikler ve Kaydet her bölümde görünür.
export function TekSayfa(o: TekSayfaOzellikleri) {
  const { taslak: d, b } = useSihirbaz();
  const { adimlar, acik, eksikler, onayEksikleri } = o;
  const son = adimlar.length - 1;
  const basladi = K.stepOk(0, d, b) || (acik ?? 0) > 0 || !!d.id;
  const kok = useRef<HTMLDivElement>(null);
  const onceki = useRef(acik);
  // Üstteki açık bölüm kapanınca sayfa kısalır; yeni açılan bölümün başlığı görünür kalsın diye ona kaydırılır.
  useEffect(() => {
    if (onceki.current === acik) return;
    onceki.current = acik;
    if (acik === null) return;
    const bas = kok.current?.querySelector<HTMLElement>(`[data-bolum="${String(acik)}"]`);
    bas?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    // "Sonraki" düğmesi bölümüyle birlikte kalkar; odak yeni bölümün başlığına geçer.
    if (document.activeElement === document.body || document.activeElement === null) bas?.querySelector('button')?.focus({ preventScroll: true });
  }, [acik]);
  const gorunen = basladi ? adimlar : adimlar.slice(0, 1);
  return (
    <>
      <div className="tc-my-tek-sol" ref={kok} role="group" aria-label="Kart bölümleri">
        <KategoriUyarisi />
        {gorunen.map((a) => (
          <Bolum
            key={a.ad} adim={a} acik={a.no === acik} deger={bolumDegeri(d, b, a, son)} eksik={[...eksikler, ...onayEksikleri].find((e) => e.no === a.no)?.metin}
            bas={() => { o.basliga(a.no); }}
            sonraki={basladi && a.no < son ? o.sonraki : undefined}
          />
        ))}
        <CizimRafi serit />
      </div>
      {basladi && (
        <div className="tc-my-tek-yan">
          <aside className="tc-my-tek-ozet" aria-label="Kart özeti">
            <KartOzeti baslik={o.baslik} cizim={acik !== FORM && acik !== son} />
            <MukerrerKutusu />
            <UyumNotu ac={o.ac} />
            <EksikListesi ad="Eksikler" baslik="Kaydetmek için gerekenler" eksikler={eksikler} adimlar={adimlar} ac={o.ac} />
            <EksikListesi
              ad="Boş zorunlu alanlar" eksikler={onayEksikleri} adimlar={adimlar} ac={o.ac}
              baslik={!o.taslakKalir ? 'Boş zorunlu alanlar' : b.genel.onayAkisi ? 'Onaya göndermek için gerekenler' : 'Aktifleştirmek için gerekenler'}
            />
          </aside>
          <div className="tc-my-tek-kaydet" role="group" aria-label="Kayıt">
            <span className="tc-my-tek-durum" aria-live="polite">{eksikler[0]?.metin ?? (o.taslakKalir ? 'Boş zorunlu alan var; kart taslak kalır.' : onayEksikleri.length > 0 ? 'Boş zorunlu alan var; kaydı durdurmaz.' : 'Zorunlu bölümler tamam.')}</span>
            <Dugme tur="birincil" simge="check" onClick={o.kaydet} yukleniyor={o.suruyor}>{o.kaydetMetni}</Dugme>
          </div>
        </div>
      )}
    </>
  );
}

function EksikListesi({ ad, baslik, eksikler, adimlar, ac }: {
  ad: string; baslik: string; eksikler: readonly Eksik[]; adimlar: readonly SihirbazAdimi[]; ac: (i: number) => void;
}) {
  if (eksikler.length === 0) return null;
  return (
    <section className="tc-my-tek-eksik" aria-label={ad}>
      <h3>{baslik}</h3>
      <ul>
        {eksikler.map((e) => (
          <li key={`${String(e.no)}|${e.metin}`}>
            {adimlar[e.no]?.gidilir ? <BagDugmesi tikla={() => { ac(e.no); }}>{adimlar[e.no]?.ad}</BagDugmesi> : <span className="tc-my-tek-sirada">{adimlar[e.no]?.ad}</span>}
            <span>{adimlar[e.no]?.gidilir ? e.metin : 'Üstteki bölüm tamamlanınca açılır.'}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Bolum({ adim, acik, deger, eksik, bas, sonraki }: {
  adim: SihirbazAdimi; acik: boolean; deger: string; eksik: string | undefined; bas: () => void; sonraki: (() => void) | undefined;
}) {
  const { taslak: d, b } = useSihirbaz();
  const Govde = K.isGen(d, b) ? AdimGovdesi : EksenAdimi;
  const durum = !adim.gidilir ? 'Önce üstteki zorunlu bölümü tamamla.' : eksik ?? (deger || 'İsteğe bağlı');
  const kimlik = `tc-my-bolum-${String(adim.no)}`;
  return (
    <section className="tc-my-tek-bolum" data-bolum={adim.no} data-acik={acik ? '' : undefined} data-eksik={eksik !== undefined && adim.gidilir ? '' : undefined}>
      <h2 id={`${kimlik}-ad`}>
        <button type="button" aria-expanded={acik} aria-controls={acik ? kimlik : undefined} disabled={!adim.gidilir} onClick={bas}>
          <span className="tc-my-tek-isaret" aria-hidden="true">
            {adim.sorunlu ? <Simge ad="alert" /> : adim.gidilir && eksik === undefined && deger !== '' ? <Simge ad="check" /> : adim.no + 1}
          </span>
          <span className="tc-my-tek-ad">{adim.ad}</span>
          {!acik && <span className="tc-my-tek-deger">{durum}</span>}
          {adim.sorunlu && <span className="tc-my-gizli">(uyumsuz seçim var)</span>}
          <Simge ad="chev-right" />
        </button>
      </h2>
      {acik && (
        <div id={kimlik} className="tc-my-tek-govde" role="region" aria-labelledby={`${kimlik}-ad`}>
          {adim.help && <p className="tc-my-yardim">{adim.help}</p>}
          <Govde />
          {sonraki && <div className="tc-my-tek-sonraki"><Dugme onClick={sonraki}>Sonraki bölüm</Dugme></div>}
        </div>
      )}
    </section>
  );
}

function KartOzeti({ baslik, cizim }: { baslik: string | null; cizim: boolean }) {
  const { taslak: d, b } = useSihirbaz();
  const varyant = K.variantList(d, b).length > 0;
  return (
    <div className="tc-my-tek-kimlik">
      {baslik !== null && <p className={varyant ? undefined : 'tc-my-kod'}>{baslik}</p>}
      <p className="tc-my-tek-kart-ad">{K.finalAd(d, b) || 'Ad, seçimlerinden oluşur'}</p>
      {cizim && <KartKesiti x={{ ...d, com: { ...d.com, kod: K.finalKod(d, b) } }} b={b} />}
    </div>
  );
}

function UyumNotu({ ac }: { ac: (i: number) => void }) {
  const { taslak: d, b } = useSihirbaz();
  const sorunlar = K.compatIssues(d, b);
  if (!sorunlar.length) return null;
  return (
    <Uyari ton={sorunlar.some((i) => i.s === 'no') ? 'uyumsuz' : 'dikkat'}>
      <ul>
        {sorunlar.map((i) => <li key={`${i.t}|${i.m}`}><b>{i.t}</b>: {i.m} <BagDugmesi tikla={() => { ac(i.step); }}>Düzelt</BagDugmesi></li>)}
      </ul>
    </Uyari>
  );
}
