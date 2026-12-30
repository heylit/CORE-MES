import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../bicim.ts';
import { adimAdi, adimCarpani, adimDali, adimSuresi, disKontrolAdi, fasonMu, islemSuresiBos, istasyonBos, kucuk, operasyonKodu, sayiGirisi, sirali, sureSayisi, type Adim, type Dugum } from './kurallar.ts';
import type { RotaEkrani } from './ortak.tsx';
import { ANA_HAT, disarida, gorunenKolonlar, kolondanOran, orandanKolon, seritAgirliklari, zamanCizelgesi, type HatYerlesimi, type SureGirdisi, type ZamanCizelgesi } from './yatayHat.ts';

// Hatta açılan yarı mamul akışı; tükettiği adımın başlangıcından sonra hazır oluyorsa onu bekletir.
export interface YmSatiri { kod: string; hedef: Adim; dugum: Dugum }

// Adımın süre girdisi: adım kutusundaki hesapla aynı (istasyon verimi, dal çarpanı). İstasyonu olmayan adımın süresi yoktur (null).
export function sureGirdisi(r: RotaEkrani, d: Dugum): (a: Adim) => SureGirdisi {
  const { h } = r.duzen;
  return (a) => {
    const ist = a.stationId ? h.istasyon.get(a.stationId) : undefined;
    const adet = (d.adimlar.find((x) => x.a.id === a.id)?.miktar ?? d.miktar) * adimCarpani(a);
    const hazirlikDk = sureSayisi(a.setup) ?? 0;
    const t = adimSuresi(a, adet, ist, r.gunSaati(ist?.wcId ?? null));
    if (!t) return { dk: null, hazirlikDk, parcaDk: 0 };
    return { dk: t.dk, hazirlikDk, parcaDk: adet > 0 ? (t.dk - hazirlikDk) / adet : 0 };
  };
}

const saat = (dk: number) => sayi(Math.round((dk / 60) * 10) / 10);
// Bir saatin altı dakika, üstü saat.
export const sureMetni = (dk: number) => (dk < 1 ? '1 dk altı' : dk < 60 ? `${sayi(Math.round(dk))} dk` : `${saat(dk)} sa`);
export type AdimTuru = 'ic' | 'fason' | 'kontrol';
export const adimTuru = (a: Adim): AdimTuru => (fasonMu(a) ? 'fason' : disarida(a) ? 'kontrol' : 'ic');
// Dış adımda gün boşsa plan Motor ayarlarındaki fason süresini sayar; "beklemesiz" değildir.
export const gunBos = (a: Adim): boolean => disarida(a) && !((a.terminGun ?? 0) > 0);
export const gunMetni = (a: Adim, fasonGunu: number | null): string => (!gunBos(a) ? `${String(a.terminGun)} gün` : fasonGunu === null ? 'gün ayardan' : `${String(fasonGunu)} gün (ayar)`);
export const gunIpucu = (fasonGunu: number | null): string => `Gün yazılmadı; plan ${fasonGunu === null ? 'Motor ayarlarındaki fason süresini' : `Motor ayarlarındaki fason süresini (${String(fasonGunu)} gün)`} sayar`;

function AdetKutusu({ adet, yaz }: { adet: number; yaz: (n: number) => void }) {
  const [yerel, setYerel] = useState<string | null>(null);
  return (
    <label className="tc-rr1-ss-adet">
      <span>Adet</span>
      <input className="tc-rr1-sayi" inputMode="decimal" aria-label="Sipariş miktarı" title="Süreler ve miktarlar bu adede göre gösterilir; 1, ürünün baz miktarıdır"
        value={yerel ?? String(adet).replace('.', ',')} onBlur={() => { setYerel(null); }}
        onChange={(e) => { setYerel(e.target.value); const n = sayiGirisi(e.target.value); if (n !== null && n > 0) yaz(n); }} />
    </label>
  );
}

// Süre ve gezinme şeridi: her adım hattaki sütununda, süresiyle orantılı genişlikte durur. Çerçeve hattın görünen bölümüdür; şeridi
// sürüklemek hattı kaydırır, adıma dokunmak onu seçer, ok tuşları adımlar arasında gezer.
export function SureSeridi({ r, d, z, y, adet, adetYaz, hat, ymler = [] }: {
  r: RotaEkrani; d: Dugum; z: ZamanCizelgesi; y: HatYerlesimi; adet: number; adetYaz: (n: number) => void; hat: RefObject<HTMLDivElement | null>; ymler?: readonly YmSatiri[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const tut = useRef<{ x: number; surukler: boolean } | null>(null);
  const liste = sirali(r.duzen.adimlar(d.id));
  const sure = sureGirdisi(r, d);
  const bekleyen = r.duzen.bekleyen(d.id).hucreler;
  const agirlik = seritAgirliklari(liste, y, (a) => sure(a).dk);
  const secili = r.secim && 'adimId' in r.secim && r.secim.urunId === d.id ? r.secim.adimId : null;

  // Hattın bir sütununun boyu: kaydırılan içeriğin eni sütun sayısına bölünür.
  const olcu = () => {
    const h = hat.current;
    const ic = h?.firstElementChild;
    if (!h || !(ic instanceof HTMLElement) || y.kolonSayisi === 0) return null;
    return { h, bas: ic.offsetLeft, kolon: Math.max(1, ic.offsetWidth / y.kolonSayisi) };
  };
  const cerceve = useRef<() => void>(() => undefined);
  cerceve.current = () => {
    const o = olcu(); const s = ref.current;
    if (!o || !s) return;
    const [solda, sagda] = [(o.h.scrollLeft - o.bas) / o.kolon, (o.h.scrollLeft + o.h.clientWidth - o.bas) / o.kolon];
    const [bas, son] = gorunenKolonlar(solda, sagda, y.kolonSayisi).map((x) => kolondanOran(agirlik, x)) as [number, number];
    s.style.setProperty('--tc-rr1-ss-cbas', `${String(bas * 100)}%`);
    s.style.setProperty('--tc-rr1-ss-cen', `${String((son - bas) * 100)}%`);
    // Hattın sonundaki boş artı sütunu taşsa da bütün adımlar görünüyorsa çerçeve çizilmez.
    s.toggleAttribute('data-sigiyor', solda < 0.05 && sagda > y.kolonSayisi - 0.05);
  };
  useLayoutEffect(() => {
    const s = ref.current;
    if (!s) return;
    s.style.setProperty('--tc-rr1-ss-kolon', String(Math.max(1, y.kolonSayisi)));
    s.style.setProperty('--tc-rr1-ss-agirlik', String(agirlik.reduce((t, n) => t + n, 0)));
    s.style.setProperty('--tc-rr1-ss-satir', String(y.seritler.length));
    s.querySelectorAll<HTMLElement>('[data-bas]').forEach((el) => {
      el.style.setProperty('--tc-rr1-ss-bas', `${el.dataset.bas ?? '0'}%`);
      el.style.setProperty('--tc-rr1-ss-en', `${el.dataset.en ?? '0'}%`);
      el.style.setProperty('--tc-rr1-ss-alt', el.dataset.alt ?? '0');
    });
    cerceve.current();
  });
  useEffect(() => {
    const h = hat.current;
    if (!h) return undefined;
    const f = () => { cerceve.current(); };
    h.addEventListener('scroll', f, { passive: true });
    const g = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(f);
    g?.observe(h);
    return () => { h.removeEventListener('scroll', f); g?.disconnect(); };
  }, [hat]);
  useEffect(() => {
    if (secili !== null) ref.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [secili]);

  const kaydir = (x: number) => {
    const o = olcu(); const s = ref.current?.getBoundingClientRect();
    if (!o || !s || s.width <= 0) return;
    o.h.scrollLeft = o.bas + orandanKolon(agirlik, (x - s.left) / s.width) * o.kolon - o.h.clientWidth / 2;
  };
  const adimSec = (a: Adim | undefined) => {
    if (a) r.sec({ tur: 'adim', urunId: d.id, adimId: a.id, seq: a.seq, miktar: d.adimlar.find((x) => x.a.id === a.id)?.miktar ?? d.miktar });
  };
  const tus = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const i = liste.findIndex((a) => a.id === secili);
    const hedef = { ArrowRight: i + 1, ArrowLeft: Math.max(0, i - 1), Home: 0, End: liste.length - 1 }[e.key];
    if (hedef === undefined) return;
    e.preventDefault();
    adimSec(liste[hedef]);
  };
  // Dokunmatikte şerit kendi yana kayar; sürükleyerek gezme fare ve kalem içindir.
  const surukle = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => { if (e.pointerType !== 'touch' && e.button === 0) tut.current = { x: e.clientX, surukler: false }; },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const t = tut.current;
      if (!t) return;
      if ((e.buttons & 1) === 0) { tut.current = null; return; }
      if (!t.surukler && Math.abs(e.clientX - t.x) < 5) return;
      if (!t.surukler) e.currentTarget.setPointerCapture?.(e.pointerId);
      t.surukler = true;
      kaydir(e.clientX);
    },
    onClickCapture: (e: { stopPropagation: () => void }) => { if (tut.current?.surukler) e.stopPropagation(); tut.current = null; },
  };

  const dalli = y.seritler.length > 1;
  const gun = liste.filter((a) => disarida(a) && (!dalli || z.zaman.get(a.id)?.kritik === true)).reduce((t, a) => t + (gunBos(a) ? r.fasonGunu ?? 0 : a.terminGun ?? 0), 0);
  const suresiz = (a: Adim) => islemSuresiBos(a) || z.zaman.get(a.id)?.sureYok === true;
  // Süresi yazılı ama istasyonu boş adımın eksiği istasyondur; "süre yok" denirse kişi yazdığı süreyi yeniden arar.
  const yersiz = (a: Adim) => istasyonBos(a) && !islemSuresiBos(a);
  const yerYok = liste.filter(yersiz).length;
  const sureYok = liste.filter((a) => suresiz(a) && !yersiz(a)).length;
  const toplamDk = liste.reduce((t, a) => t + (disarida(a) ? 0 : sure(a).dk ?? 0), 0);
  const kritikDal = y.seritler.find((s) => s !== ANA_HAT && liste.some((a) => adimDali(a) === s && z.zaman.get(a.id)?.kritik === true));
  const bekletenler = ymler.flatMap((ym) => {
    const c = zamanCizelgesi(sirali(r.duzen.adimlar(ym.dugum.id)), sureGirdisi(r, ym.dugum));
    const fark = c.bitis - (z.zaman.get(ym.hedef.id)?.bas ?? 0);
    return fark > 0 ? [`${ym.kod} (yarı mamul) ${adimAdi(ym.hedef)} adımını ${saat(fark)} sa bekletiyor`] : [];
  });
  const yuzde = (n: number) => String(Math.round(n * 10_000) / 100);
  return (
    <section className="tc-rr1-ss" aria-label="Süre şeridi">
      <div className="tc-rr1-ss-ust">
        <span className="tc-rr1-ss-ozet">
          <Simge ad="clock" boyut="k" />
          <span>Toplam {toplamDk > 0 ? <b>{sureMetni(toplamDk)}</b> : gun === 0 && <b>süre yok</b>}{toplamDk > 0 && gun > 0 && ' + '}{gun > 0 && <><b>{String(gun)} gün</b> dışarıda</>}</span>
          <span>{String(liste.length)} adım</span>
          {dalli && z.kritikDk > 0 && <span>en uzun yol <b>{sureMetni(z.kritikDk)}</b>, {kritikDal === undefined ? 'dallar ana hattı bekletmiyor' : `Dal ${kritikDal} birleşmeyi bekletiyor`}</span>}
          {sureYok > 0 && <span className="tc-rr1-hata">{String(sureYok)} adımın süresi yok</span>}
          {yerYok > 0 && <span className="tc-rr1-hata">{String(yerYok)} adımın istasyonu yok</span>}
          {bekletenler.map((x) => <span key={x}>{x}</span>)}
        </span>
        <AdetKutusu adet={adet} yaz={adetYaz} />
      </div>
      <div className="tc-rr1-ss-kay">
        <div ref={ref} className="tc-rr1-ss-ic" role="listbox" tabIndex={0} aria-label="Adımlar; ok tuşlarıyla gezilir" aria-orientation="horizontal"
          aria-activedescendant={secili === null ? undefined : `tc-rr1-ss-${secili}`} onKeyDown={tus} {...surukle}>
          {liste.map((a) => {
            const t = z.zaman.get(a.id);
            const c = y.kolon.get(a.id) ?? 0;
            const g = sure(a);
            const op = r.duzen.h.op.get(a.opId);
            const bas = kolondanOran(agirlik, c);
            const ad = `${adimAdi(a)} ${op?.name ?? ''}`.trim();
            const metin = disarida(a) ? gunMetni(a, r.fasonGunu) : yersiz(a) ? 'istasyon yok' : g.dk === null || suresiz(a) ? 'süre yok' : sureMetni(g.dk);
            const ayrinti = disarida(a) ? `${fasonMu(a) ? 'fason' : kucuk(disKontrolAdi(a))}, ${gunBos(a) ? gunIpucu(r.fasonGunu) : gunMetni(a, r.fasonGunu)}` : g.dk === null ? 'süre hesaplanmadı: istasyon ya da süre yok' : islemSuresiBos(a) ? 'işlem süresi yok'
              : `hazırlık ${sayi(Math.round(g.hazirlikDk))} dk + işlem ${sayi(Math.round(g.dk - g.hazirlikDk))} dk`;
            const uzun = dalli && t?.kritik === true;
            const yazilmayan = Object.keys(bekleyen).some((x) => x.startsWith(`${a.id}|`));
            // Dar dilimde önce süre, sonra kodun sıra numarası düşer; yarım yazı kalmaz.
            const [, kod, sira] = /^(.*?)(\d*)$/.exec(operasyonKodu(liste, a, op) ?? '?') ?? [];
            return (
              // Klavye odağı listededir (aria-activedescendant); seçenekler ayrıca sekme durağı değildir.
              <div key={a.id} id={`tc-rr1-ss-${a.id}`} role="option" aria-selected={secili === a.id} className="tc-rr1-ss-dilim" data-tur={adimTuru(a)} {...(uzun ? { 'data-uzun': '' } : {})}
                {...(yazilmayan || islemSuresiBos(a) || istasyonBos(a) ? { 'data-eksik': '' } : {})}
                data-bas={yuzde(bas)} data-en={yuzde(kolondanOran(agirlik, c + 1) - bas)} data-alt={String(Math.max(0, y.seritler.indexOf(adimDali(a) ?? ANA_HAT)))}
                aria-label={`${ad}: ${ayrinti}${yazilmayan ? ', tabloda yazılmayan hücre var' : ''}`} title={`${ad}: ${ayrinti}${uzun ? ' (en uzun yol)' : ''}`} onClick={() => { adimSec(a); }}>
                <b><span>{kod}</span><span>{sira}</span></b><small>{metin}</small>
              </div>
            );
          })}
          <i className="tc-rr1-ss-cer" aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}
