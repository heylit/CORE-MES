import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Simge } from '../arayuz/Simge.tsx';
import { useKatman } from '../arayuz/katman.ts';
import { KENAR, ayniMi, balonYeri, kutuOku, type Kutu } from './balon.ts';
import { useGercekUyari } from './gercek-uyari.ts';
import { tuslariAl } from './klavye.ts';
import { useOynatma } from './oynatma.ts';
import { sesAdresi, useSes } from './ses.ts';
import { hedefiBul } from './surucu.ts';
import { adimSuresi, bolumSuresi, type GosterimTanimi } from './tanim.ts';
import './gosterim.css';

const EL = 'M9 11V4.6a1.6 1.6 0 0 1 3.2 0V10l5.4 1.1c1.2.3 2 1.3 2 2.5 0 3-.6 4.7-1.7 6.4-.5.8-1.3 1.2-2.2 1.2h-4.2c-.9 0-1.7-.4-2.2-1.1L5 14.6c-.5-.7-.3-1.7.5-2.1.6-.3 1.3-.2 1.8.3L9 14.3z';
const listeAyni = (a: readonly Kutu[], b: readonly Kutu[]): boolean => a.length === b.length && a.every((k, i) => ayniMi(k, b[i] ?? null));

// Ölçülen yer sınıfın okuduğu değişkene yazılır. Ref olarak verilir: çizimle aynı anda, boyamadan önce koşar.
const px = (n: number): string => `${String(n)}px`;
const olculu = (olculer: Readonly<Record<string, string>>) => (e: HTMLElement | null) => {
  if (e !== null) for (const [ad, deger] of Object.entries(olculer)) e.style.setProperty(`--tc-gst-${ad}`, deger);
};

export interface OynaticiOzellikleri {
  tanim: GosterimTanimi;
  bolum: number;
  cihazProfili: string;
  // Sayfanın yazılı tarifi: gösterim yürümezse kişi elinde bununla kalır.
  tarif: readonly string[];
  // Rehbere döner.
  kapat: () => void;
  // Kişinin kendi ekranına döner.
  iseDon: () => void;
}

export function Oynatici({ tanim, bolum: ilkBolum, cihazProfili, tarif, kapat, iseDon }: OynaticiOzellikleri) {
  const cerceve = useRef<HTMLIFrameElement>(null);
  const balon = useRef<HTMLParagraphElement | null>(null);
  const kok = useKatman<HTMLDivElement>(true, kapat);
  const ses = useSes();
  const o = useOynatma(tanim, ilkBolum, cerceve, ses.seslendirici);
  const [olcu, olcuYaz] = useState<{ hedef: Kutu | null; bak: readonly Kutu[]; balonBoy: number; en: number; boy: number }>({ hedef: null, bak: [], balonBoy: 0, en: 0, boy: 0 });
  const uyari = useGercekUyari(tanim.gercekUyari, '.tc-gst');
  const { duraklat, oynatDurdur, hedef } = o;
  useEffect(() => { if (uyari !== null) duraklat(); }, [uyari, duraklat]);

  const bolum = tanim.bolumler[o.yer.bolum] ?? tanim.bolumler[0];
  const adim = bolum.adimlar[o.yer.adim] ?? bolum.adimlar[0];
  const bitti = o.hal === 'bitti' || o.hal === 'hata';
  const calar = o.oynuyor && !bitti;
  const sesli = tanim.bolumler.some((b) => b.adimlar.some((a) => sesAdresi(a.metin) !== null));

  // Hedef açılan pencereyle birlikte kayar ve büyür: yeri her karede ölçülür.
  useEffect(() => {
    let kare = 0;
    const olc = () => {
      const c = cerceve.current, e = hedef.current;
      const belge = c?.contentDocument ?? null;
      const yeni = {
        hedef: e?.isConnected === true ? kutuOku(e) : null,
        bak: belge === null ? [] : (adim.bak ?? []).flatMap((h) => hedefiBul(belge, h).slice(-1)).map(kutuOku),
        balonBoy: balon.current?.offsetHeight ?? 0, en: c?.clientWidth ?? 0, boy: c?.clientHeight ?? 0,
      };
      olcuYaz((x) => (ayniMi(x.hedef, yeni.hedef) && listeAyni(x.bak, yeni.bak) && x.balonBoy === yeni.balonBoy && x.en === yeni.en && x.boy === yeni.boy ? x : yeni));
      kare = requestAnimationFrame(olc);
    };
    kare = requestAnimationFrame(olc);
    return () => { cancelAnimationFrame(kare); };
  }, [adim, hedef]);

  const { git, yer } = o;
  const geri = () => { if (yer.adim > 0) git(yer.bolum, yer.adim - 1); else if (yer.bolum > 0) git(yer.bolum - 1, (tanim.bolumler[yer.bolum - 1]?.adimlar.length ?? 1) - 1); else git(0, 0); };
  const ileri = () => { if (yer.adim < bolum.adimlar.length - 1) git(yer.bolum, yer.adim + 1); else if (yer.bolum < tanim.bolumler.length - 1) git(yer.bolum + 1, 0); };

  // Oynatıcının düğmelerinde Enter ve boşluk kendi işini yapar.
  const tuslar = useRef({ geri, ileri, oynatDurdur, kapat });
  tuslar.current = { geri, ileri, oynatDurdur, kapat };
  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      const t = tuslar.current;
      const dugmede = e.target instanceof HTMLButtonElement;
      if (e.type !== 'keydown' || (dugmede && (e.key === ' ' || e.key === 'Enter'))) return;
      const is = ({ ' ': t.oynatDurdur, ArrowLeft: t.geri, ArrowRight: t.ileri, Escape: t.kapat } as Partial<Record<string, () => void>>)[e.key];
      if (is === undefined) return;
      e.preventDefault();
      is();
    };
    return tuslariAl(tus);
  }, []);

  const etkin = o.hal === 'adim' && olcu.hedef !== null;
  const h = olcu.hedef;
  const yeri = etkin && h !== null ? balonYeri({
    ekran: { en: olcu.en, boy: olcu.boy }, balonBoy: olcu.balonBoy, hedef: h, bak: olcu.bak,
    capa: adim.eylem !== undefined && adim.eylem !== 'yaz' && adim.eylem !== 'sec' && adim.sonraki !== undefined ? olcu.bak[0] : undefined,
  }) : null;
  const gecen = adimSuresi(adim) * o.oran + bolum.adimlar.slice(0, yer.adim).reduce((t, a) => t + adimSuresi(a), 0);
  const okunan = o.hal === 'adim' ? adim.metin : o.hal === 'kart' ? `Bölüm ${String(yer.bolum + 1)}: ${bolum.baslik}` : o.hal === 'bitti' ? tanim.bitis : o.hal === 'hata' ? 'Gösterim burada durdu.' : '';

  return createPortal(
    <div ref={kok} tabIndex={-1} className="tc-gst" role="dialog" aria-modal="true" aria-label={`Gösterim: ${tanim.baslik}`} data-hal={o.hal} data-duruk={calar ? undefined : ''}>
      {uyari === null ? null : (
        <div className="tc-gst-uyari" role="alert"><Simge ad="alert" /><span>{uyari}</span><button type="button" onClick={iseDon}>İşe dön</button></div>
      )}
      <div className="tc-gst-sahne">
        {o.tur === 0 ? null : <iframe key={o.tur} ref={cerceve} src="/gosterim.html" title="Örnek ekran" aria-hidden="true" tabIndex={-1} data-gosterim={tanim.ad} data-bolum={yer.bolum} data-profil={cihazProfili} data-tur={o.tur} />}
        <div className="tc-gst-kalkan" data-koyu={etkin ? undefined : bitti ? 'tam' : 'yari'} onClick={bitti ? undefined : oynatDurdur} />
        {yeri === null || h === null ? null : (
          <>
            <div className="tc-gst-isik" ref={olculu({ x: px(h.x - KENAR), y: px(h.y - KENAR), en: px(h.en + 2 * KENAR), boy: px(h.boy + 2 * KENAR) })} />
            {adim.eylem === undefined ? null : (
              <div className="tc-gst-imlec" data-tut={o.imlec.tutuyor || undefined} ref={olculu({ x: px(h.x + h.en * 0.68), y: px(h.y + h.boy * 0.62) })}>
                <span key={o.imlec.dokunus} data-dalga={o.imlec.dokunus > 0 || undefined} />
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={EL} /></svg>
              </div>
            )}
            <p key={`${String(yer.bolum)}-${String(yer.adim)}`} ref={(e) => { balon.current = e; olculu({ x: px(yeri.x), y: px(yeri.y), en: px(yeri.en) })(e); }} className="tc-gst-balon" aria-hidden="true">{adim.metin}</p>
          </>
        )}
        <p className="tc-gst-okunan" role="status">{okunan}</p>
        {o.hal === 'hazirlik' ? <div className="tc-gst-kart"><span>Hazırlanıyor</span><b>{bolum.baslik}</b></div> : null}
        {o.hal === 'kart' ? <div className="tc-gst-kart"><span>Bölüm {yer.bolum + 1} / {tanim.bolumler.length}</span><b>{bolum.baslik}</b></div> : null}
        {o.hal === 'bitti' ? (
          <div className="tc-gst-kart"><b>Bu kadar</b><span>{tanim.bitis}</span>
            <div><button type="button" onClick={kapat}>Rehbere dön</button><button type="button" onClick={() => { git(0, 0); }}>Baştan izle</button></div></div>
        ) : null}
        {o.hal === 'hata' ? (
          <div className="tc-gst-kart"><b>Gösterim burada durdu</b><span>{yer.adim + 1}. adım: {adim.metin}</span>
            {tarif.length === 0 ? null : <div className="tc-gst-tarif"><h3>Yazılı tarif</h3><ol>{tarif.map((t) => <li key={t}>{t}</li>)}</ol></div>}
            <div><button type="button" onClick={kapat}>Rehbere dön</button><button type="button" onClick={() => { git(yer.bolum, 0); }}>Bölümü yeniden oynat</button></div></div>
        ) : null}
      </div>
      <div className="tc-gst-cubuk" role="group" aria-label="Oynatma">
        <div className="tc-gst-yol">
          {tanim.bolumler.map((b, i) => {
            const dolu = o.hal === 'bitti' || i < yer.bolum ? 1 : i > yer.bolum ? 0 : Math.min(1, gecen / Math.max(1, bolumSuresi(b)));
            return (
              <button key={b.baslik} type="button" ref={olculu({ pay: String(bolumSuresi(b)) })} aria-label={`Bölüm ${String(i + 1)}: ${b.baslik}`} aria-current={i === yer.bolum || undefined} onClick={() => { git(i, 0); }}>
                <i><s ref={olculu({ dolu: `${String(dolu * 100)}%` })} /></i>
              </button>
            );
          })}
        </div>
        <div className="tc-gst-tuslar">
          <button type="button" className="tc-gst-geri" aria-label="Önceki adım" onClick={geri}><Simge ad="next" /></button>
          <button type="button" className="tc-gst-oynat" aria-label={calar ? 'Duraklat' : 'Oynat'} onClick={oynatDurdur} data-ilk-odak><Simge ad={calar ? 'pause' : 'play'} /></button>
          <button type="button" aria-label="Sonraki adım" onClick={ileri}><Simge ad="next" /></button>
          <span className="tc-gst-ornek">Örnek<em>, kayıt yazılmaz</em></span>
          <div className="tc-gst-ad"><b>{bolum.baslik}</b><span><i>{yer.bolum + 1}. bölüm</i> <i><em>adım </em>{yer.adim + 1}/{bolum.adimlar.length}</i>{sesli && ses.acik ? <> · <i>Yapay ses</i></> : null}</span></div>
          {sesli ? <button type="button" aria-label="Sesli anlatım (yapay ses)" title="Sesli anlatım (yapay ses)" aria-pressed={ses.acik} onClick={ses.degistir}><Simge ad={ses.acik ? 'ses' : 'ses-kapali'} /></button> : null}
          <button type="button" className="tc-gst-hiz" onClick={o.hizDegistir} aria-label={`Hız ${String(o.hiz).replace('.', ',')}`}>{String(o.hiz).replace('.', ',')}×</button>
          <button type="button" aria-label="Kapat" onClick={kapat}><Simge ad="x" /></button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
