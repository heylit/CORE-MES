import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Rozet, Simge, useAcilirKonum, type RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { acikRevizyon, rotaSorunlari, turKisa, urunAra, yururlukteki, type Malzeme } from './kurallar.ts';
import { tercihOku, tercihYaz } from './ortak.tsx';
import type { RotaDuzeni } from './useRotaDuzeni.ts';

const EN_COK_SATIR = 150;
const SON_EN_COK = 5;
const SUZGECLER = [['hepsi', 'Hepsi'], ['eksik', 'Eksiği olan'], ['acik', 'Taslak ve onayda']] as const;
type Suzgec = (typeof SUZGECLER)[number][0];

export const sonUrunler = (): string[] => tercihOku('son-urunler', '').split(',').filter((x) => x !== '');
export function sonUruneYaz(id: string): void {
  tercihYaz('son-urunler', [id, ...sonUrunler().filter((x) => x !== id)].slice(0, SON_EN_COK + 1).join(','));
}

interface Satir { m: Malzeme; durum: string; ton: RozetTonu; acik: boolean; adim: number; eksik: number }

const satirKur = (m: Malzeme, duzen: RotaDuzeni): Satir => {
  const revs = duzen.revler(m.id);
  const A = yururlukteki(revs); const O = acikRevizyon(revs);
  const adimlar = duzen.adimlar(m.id);
  return {
    m, acik: O !== null, adim: adimlar.length, eksik: rotaSorunlari(adimlar, duzen.malzemeVar, duzen.opAdi).length,
    ...(O ? { durum: `Rev ${O.no} ${O.status === 'onay' ? 'onay bekliyor' : 'taslak'}`, ton: 'uyari' as const }
      : A ? { durum: `Rev ${A.no} yürürlükte`, ton: 'tamam' as const } : { durum: 'rota yok', ton: 'pasif' as const }),
  };
};

// Ürün seçimi geniş bir listedir: kod ve ad kesilmeden okunur, son kullanılanlar üsttedir, durum, adım ve eksik sayısı satırdadır.
// "/" yazı alanı dışındayken açar; ok tuşları gezer, Enter seçer, Escape kapatır ve odağı düğmeye döndürür.
export function UrunSecici({ urunler, duzen, deger, sec }: {
  urunler: readonly Malzeme[]; duzen: RotaDuzeni; deger: string | null; sec: (id: string) => void;
}) {
  const [acik, acikYaz] = useState(false);
  const secili = urunler.find((m) => m.id === deger);
  const { capa, katman } = useAcilirKonum<HTMLButtonElement, HTMLDivElement>(acik);

  useEffect(() => {
    const tus = (e: globalThis.KeyboardEvent) => {
      const g = e.target instanceof HTMLElement ? e.target : null;
      if (e.key !== '/' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (g?.isContentEditable || g?.closest('input, textarea, select, [role="dialog"]')) return;
      e.preventDefault();
      acikYaz(true);
    };
    window.addEventListener('keydown', tus);
    return () => { window.removeEventListener('keydown', tus); };
  }, []);
  useEffect(() => {
    if (!acik) return undefined;
    // Liste body'dedir: içine basmak dışarı sayılmaz.
    const disari = (e: Event) => {
      const hedef = e.target as Node;
      if (!capa.current?.contains(hedef) && !katman.current?.contains(hedef)) acikYaz(false);
    };
    document.addEventListener('mousedown', disari);
    document.addEventListener('focusin', disari);
    return () => { document.removeEventListener('mousedown', disari); document.removeEventListener('focusin', disari); };
  }, [acik, capa, katman]);

  const kapatOdakla = () => { acikYaz(false); capa.current?.focus(); };
  return (
    <div className="tc-ksecici tc-rr1-kok">
      <button ref={capa} type="button" className="tc-alan-kutu tc-ksecici-dugme" aria-label="Şemadaki ürün" aria-haspopup="listbox" aria-expanded={acik}
        title={secili ? `${secili.code} ${secili.name} (değiştirmek için / tuşu)` : undefined} onClick={() => { acikYaz(!acik); }}>
        <span className="tc-ksecici-metin">{secili ? <><b>{secili.code}</b> {secili.name}</> : 'Seçiniz'}</span>
        <Simge ad="down" boyut="k" />
      </button>
      {acik && createPortal(
        // Tuşlar sayfanın kısayollarına (F, Delete, Esc) geçmez.
        <div ref={katman} className="tc-ksecici-acilir tc-acilir-katman tc-rr1-urunsec" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') kapatOdakla(); }}>
          <UrunSecimListesi urunler={urunler} duzen={duzen} deger={deger} sec={(id) => { kapatOdakla(); if (id !== deger) sec(id); }} />
        </div>,
        document.body,
      )}
    </div>
  );
}

function UrunSecimListesi({ urunler, duzen, deger, sec }: { urunler: readonly Malzeme[]; duzen: RotaDuzeni; deger: string | null; sec: (id: string) => void }) {
  const kimlik = useId();
  const [ara, araYaz] = useState('');
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  // Yalnız açıkken hesaplanır; açık kaldığı sürece rota değişmez.
  const duzenRef = useRef(duzen);
  const satirlar = useMemo(() => urunler.map((m) => satirKur(m, duzenRef.current)), [urunler]);
  const uyanlar = satirlar.filter((s) => urunAra(s.m, ara) && (suzgec === 'hepsi' || (suzgec === 'eksik' ? s.eksik > 0 : s.acik)));
  const sonlar = ara.trim() === '' && suzgec === 'hepsi'
    ? [...new Set([...(deger ? [deger] : []), ...sonUrunler()])].slice(0, SON_EN_COK + 1).flatMap((id) => satirlar.filter((s) => s.m.id === id)) : [];
  const gerisi = uyanlar.filter((s) => !sonlar.includes(s));
  const liste = [...sonlar, ...gerisi].slice(0, EN_COK_SATIR);
  const [etkin, etkinYaz] = useState(0);
  useEffect(() => { document.getElementById(`${kimlik}-${String(etkin)}`)?.scrollIntoView?.({ block: 'nearest' }); }, [etkin, kimlik]);
  const tus = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); etkinYaz(Math.min(etkin + 1, liste.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); etkinYaz(Math.max(etkin - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); const s = liste[etkin]; if (s) sec(s.m.id); }
  };
  return (
    <>
      <div className="tc-rr1-urunsec-ust">
        <input className="tc-alan-kutu" type="search" role="combobox" aria-label="Şemadaki ürün ara" aria-controls={kimlik} aria-expanded="true" autoFocus
          aria-activedescendant={liste[etkin] ? `${kimlik}-${String(etkin)}` : undefined} placeholder="Kod ya da ad yazın; birden çok sözcük olur" value={ara}
          onChange={(e) => { araYaz(e.target.value); etkinYaz(0); }} onKeyDown={tus} />
        <span className="tc-rr1-seg" role="group" aria-label="Rota durumu süzgeci">
          {SUZGECLER.map(([k, ad]) => (
            <button key={k} type="button" aria-pressed={suzgec === k} onClick={() => { suzgecYaz(k); etkinYaz(0); }}>{ad}</button>
          ))}
        </span>
      </div>
      <ul id={kimlik} role="listbox" aria-label="Şemadaki ürün" className="tc-ksecici-liste">
        {liste.map((s, i) => (
          <UrunSatiri key={s.m.id} s={s} kimlik={`${kimlik}-${String(i)}`} secili={s.m.id === deger} etkin={i === etkin}
            baslik={sonlar.length > 0 && i === 0 ? 'Son kullanılan' : sonlar.length > 0 && i === sonlar.length ? 'Bütün ürünler' : null}
            sec={() => { sec(s.m.id); }} uzerinde={() => { etkinYaz(i); }} />
        ))}
      </ul>
      {liste.length === 0 && <p className="tc-ksecici-ipucu">Aramaya uyan yok.</p>}
      {sonlar.length + gerisi.length > liste.length && <p className="tc-ksecici-ipucu">İlk {EN_COK_SATIR} gösteriliyor; aramayı daraltın.</p>}
      {satirlar.some((s) => s.eksik > 0) && <p className="tc-ksecici-ipucu tc-rr1-urunsec-not">Eksik sayısına talimat girmez; talimat ürün açılınca sayılır.</p>}
    </>
  );
}

function UrunSatiri({ s, kimlik, secili, etkin, baslik, sec, uzerinde }: {
  s: Satir; kimlik: string; secili: boolean; etkin: boolean; baslik: string | null; sec: () => void; uzerinde: () => void;
}) {
  return (
    <>
      {baslik && <li role="presentation" className="tc-ksecici-grup">{baslik}</li>}
      <li id={kimlik} role="option" aria-selected={secili} className="tc-ksecici-secenek tc-rr1-urunsec-satir" data-etkin={etkin}
        onMouseDown={(e) => { e.preventDefault(); }} onClick={sec} onMouseEnter={uzerinde}>
        <span className="tc-rr1-urunsec-ad"><b>{s.m.code}</b> {s.m.name}</span>
        <small className="tc-ksecici-ipucu">{turKisa(s.m.type)}</small>
        <Rozet ton={s.ton} gorunum="cizgi">{s.durum}</Rozet>
        <small className="tc-ksecici-ipucu">{s.adim > 0 ? `${String(s.adim)} adım` : ''}</small>
        <small className={s.eksik > 0 ? 'tc-rr1-urunsec-eksik' : 'tc-ksecici-ipucu'}>
          {s.eksik > 0 ? `${String(s.eksik)} eksik` : ''}
        </small>
      </li>
    </>
  );
}
