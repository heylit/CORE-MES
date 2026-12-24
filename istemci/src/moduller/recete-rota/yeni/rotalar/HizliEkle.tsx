import { useId, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Simge, useAcilirKonum } from '../../../../ortak/arayuz/index.ts';
import { hizliAdim, hizliCozumle, hizliOneriler, type Adim, type Operasyon } from './kurallar.ts';
import { sayi } from '../bicim.ts';
import { sayiAlaniHatasi, SURE_EN_COK, TERMIN_EN_COK_GUN } from './ortak.tsx';
import { yeniKimlik } from './useRotaDuzeni.ts';

// Adımın süresiyle birlikte tek satırda yazılması: "FRZ 30 5" + Enter. Kutu açık ve odakta kalır, adımlar art arda yazılır. Süre
// yazılmazsa katalogdaki gelir. Yazılanın ne olacağı eklemeden önce altta okunur.
export function HizliEkle({ operasyonlar, hedef, ekle }: {
  operasyonlar: readonly Operasyon[]; hedef: string; ekle: (yeni: Adim, op: Operasyon) => boolean;
}) {
  const kimlik = useId();
  const [metin, setMetin] = useState('');
  const [etkin, setEtkin] = useState(0);
  const [odakta, setOdakta] = useState(false);
  const c = hizliCozumle(metin);
  const oneriler = c.aranan === '' ? [] : hizliOneriler(operasyonlar, c.aranan);
  const acik = odakta && oneriler.length > 0;
  // Çapa kutu değil bütün alandır: liste, eklenecek adımı söyleyen satırı örtmez.
  const { capa, katman } = useAcilirKonum<HTMLDivElement, HTMLUListElement>(acik);
  const hata = c.aranan === '' ? (metin.trim() === '' ? null : 'Önce operasyonu yaz: FRZ 30 5.')
    : oneriler.length === 0 ? 'Katalogda uyan operasyon yok.'
      : c.sayilar.length > (c.fason ? 1 : 2) ? (c.fason ? 'Fasonda tek sayı yazılır: termin gün.' : 'En çok iki sayı yazılır: hazırlık dk ve işlem dk.')
        : c.sayilar.map((x, i) => {
          // İşlem süresi sıfır olan adımı sunucu almaz; hazırlık sıfır olabilir.
          const h = sayiAlaniHatasi(x, c.fason ? TERMIN_EN_COK_GUN : SURE_EN_COK, !c.fason && i === 1, c.fason);
          return h === null ? null : `${c.fason ? 'Termin gün' : i === 0 ? 'Hazırlık dk' : 'İşlem dk'}: ${h}`;
        }).find((x) => x !== null) ?? null;
  const ozet = (op: Operasyon): string => {
    const a = hizliAdim(op, c, '');
    if (c.fason) return `${op.name}, dış üretim, termin ${a.terminGun === null ? 'boş' : `${sayi(a.terminGun)} gün`}`;
    const sure = (ad: string, v: number | null, yazildi: boolean) => `${ad} ${v === null ? 'boş' : `${sayi(v)} dk${yazildi ? '' : ' (katalog)'}`}`;
    return `${op.name}, ${sure('hazırlık', a.setup, c.sayilar.length > 0)}, ${sure('işlem', a.proc, c.sayilar.length > 1)}`;
  };
  const secili = oneriler[etkin] ?? oneriler[0];
  const yap = (op: Operasyon | undefined) => {
    if (!op || hata !== null || !ekle(hizliAdim(op, c, yeniKimlik()), op)) return;
    setMetin(''); setEtkin(0);
    // Eklenen adım kutuyu aşağı iter: sıradaki adım yazılırken kutu ekranda kalır.
    requestAnimationFrame(() => { capa.current?.scrollIntoView?.({ block: 'nearest' }); });
  };
  const tus = (e: KeyboardEvent<HTMLInputElement>) => {
    // Sayfanın kısayolları (F, Delete, Esc) yazarken çalışmaz.
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); yap(secili); }
    if (e.key === 'ArrowDown') { e.preventDefault(); setEtkin(Math.min(etkin + 1, Math.max(0, oneriler.length - 1))); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setEtkin(Math.max(etkin - 1, 0)); }
    if (e.key === 'Escape' && metin !== '') { e.preventDefault(); setMetin(''); setEtkin(0); }
  };
  return (
    <div ref={capa} className="tc-rr1-hizli">
      <span className="tc-rr1-hizli-kutu">
        <Simge ad="plus" boyut="k" />
        <input className="tc-rr1-metin" role="combobox" autoComplete="off" enterKeyHint="done" aria-label="Hızlı adım ekle" aria-expanded={acik} aria-controls={kimlik}
          aria-activedescendant={acik && secili ? `${kimlik}-${secili.id}` : undefined} aria-describedby={`${kimlik}-ipucu`} aria-invalid={hata !== null || undefined}
          placeholder="FRZ 30 5 yaz, Enter" value={metin} onChange={(e) => { setMetin(e.target.value); setEtkin(0); }} onKeyDown={tus}
          onFocus={() => { setOdakta(true); }} onBlur={() => { setOdakta(false); }} />
      </span>
      <small id={`${kimlik}-ipucu`} aria-live="polite" className={hata === null ? 'tc-rr1-ipucu' : 'tc-rr1-hata'}>
        {hata ?? (secili ? `${hedef}: ${ozet(secili)}. Enter ya da öneriye dokun.` : `${hedef} eklenir: operasyon, hazırlık dk, işlem dk. Fason için: ISI fason 5`)}
      </small>
      {acik && createPortal(
        <ul ref={katman} id={kimlik} role="listbox" aria-label="Operasyon önerileri" className="tc-acilir-katman tc-rr1-hizli-liste">
          {oneriler.map((o, i) => (
            <li key={o.id} id={`${kimlik}-${o.id}`} role="option" aria-selected={o === secili} className="tc-ksecici-secenek" data-etkin={o === secili}
              onMouseDown={(e) => { e.preventDefault(); }} onMouseEnter={() => { setEtkin(i); }} onClick={() => { yap(o); }}>
              <span><b>{o.abbr ?? o.code}</b> {o.name}</span><small className="tc-ksecici-ipucu">{o.code}</small>
            </li>
          ))}
        </ul>, document.body)}
    </div>
  );
}
