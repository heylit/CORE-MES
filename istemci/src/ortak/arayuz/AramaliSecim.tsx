import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AlanBaglantisi } from './Alan.tsx';
import { Simge } from './Simge.tsx';
import { useAcilirKonum } from './acilir-konum.ts';
import { useEtkinSecenek } from './etkin-secenek.ts';
import './kayit-secici.css';

export interface AramaliSecenek {
  deger: string;
  baslik: string;
  // Aramada da bakılan ikinci satır (istasyon gibi).
  alt?: string;
}

// Yüzlerce seçenekte liste uzar; arama daraltana kadar ilk kısmı çizilir.
const EN_COK_SATIR = 150;

// Kodlar ASCII büyük harfle yazılır ("EKIP"); Türkçe küçültme onu "ekıp" yapar ve "ekip" araması bulamaz. Bu yüzden ı ile i eş sayılır.
export const kucuk = (m: string) => m.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i');

// Seçenekleri ekranda hazır olan, yazdıkça süzen seçici: düz açılır liste uzunken kaydırarak aranıyordu. Seçenekler sunucuda
// aranacaksa `KayitSecici` kullanılır. Görünüm onunla aynıdır. Ok tuşları gezer, Enter seçer, Escape kapatır; seçim değişmezse `sec` çağrılmaz.
export function AramaliSecim({ etiket, secenekler, deger, sec, bos, disabled, yerTutucu = 'Seçiniz', araYerTutucu = 'Kod ya da ad yazın', araDegisti, ek, uyar, genis, baglanti }: {
  etiket: string;
  secenekler: readonly AramaliSecenek[];
  deger: string;
  sec: (deger: string) => void;
  // Verilirse değeri boş olan ilk seçenektir.
  bos?: string;
  disabled?: boolean;
  yerTutucu?: string;
  araYerTutucu?: string;
  // Seçenekleri arama metniyle başka yerden de getiren kullanan için (firma seçicisinin Logo satırları, 4508): metin her değişince, kapanınca boş.
  araDegisti?: (metin: string) => void;
  // Listenin altında durum satırı ("Logo'da aranıyor" gibi).
  ek?: ReactNode;
  // Seçeneğin görünmeyen sözcükleriyle de aranması için (4674): verilirse eşleşmeye bu karar verir. `aranan` yazılan metindir, boşken çağrılmaz.
  uyar?: (deger: string, aranan: string) => boolean;
  // Uzun satırlar için: liste kutudan geniş açılır, ikinci satır başlığın altına yazılır ve hiçbiri kesilmez (5441).
  genis?: boolean;
  // Alan içindeyken etiketin, ipucunun ve hatanın bağı (AramaliAlan).
  baglanti?: AlanBaglantisi;
}) {
  const [acik, acikYaz] = useState(false);
  const [ara, araYaz] = useState('');
  const kok = useRef<HTMLDivElement>(null);
  const { capa, katman } = useAcilirKonum<HTMLButtonElement, HTMLDivElement>(acik);
  const kimlik = useId();

  useEffect(() => {
    if (!acik) return undefined;
    // Liste body'dedir: içine basmak dışarı sayılmaz.
    const disari = (o: MouseEvent) => {
      const hedef = o.target as Node;
      if (!kok.current?.contains(hedef) && !katman.current?.contains(hedef)) acikYaz(false);
    };
    document.addEventListener('mousedown', disari);
    return () => document.removeEventListener('mousedown', disari);
  }, [acik, katman]);

  const aranan = kucuk(ara.trim());
  const secili = secenekler.find((s) => s.deger === deger);
  const uyanlar = secenekler.filter((s) => aranan === '' || (uyar ? uyar(s.deger, ara) : kucuk(`${s.baslik} ${s.alt ?? ''}`).includes(aranan)));
  const tum = [...(bos !== undefined && aranan === '' ? [{ deger: '', baslik: bos }] : []), ...uyanlar];
  const liste = tum.slice(0, EN_COK_SATIR);
  // Aranmıyorken seçili satır işaretli başlar: Enter seçimi değiştirmeden kapatır.
  const etkin = useEtkinSecenek(liste.map((s) => s.deger), acik, aranan === '' ? deger : null);

  const kapat = () => { acikYaz(false); araYaz(''); etkin.sifirla(); araDegisti?.(''); };
  // Klavyeyle kapanınca odak açan düğmeye döner; yoksa sayfanın başına düşer.
  const kapatOdakla = () => { kapat(); capa.current?.focus(); };
  const sonuc = (d: string) => {
    kapatOdakla();
    if (d !== deger) sec(d);
  };
  // Ok tuşuyla gezilen satır listenin görünen yerinde kalır.
  useEffect(() => {
    if (acik) document.getElementById(`${kimlik}-${etkin.sira}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [acik, etkin.sira, kimlik]);
  const ac = () => { etkin.sifirla(); acikYaz(true); };

  return (
    <div className="tc-ksecici" ref={kok}>
      <button
        ref={capa} {...baglanti} type="button" className="tc-alan-kutu tc-ksecici-dugme" aria-label={etiket} aria-haspopup="listbox" aria-expanded={acik}
        disabled={disabled} onClick={() => (acik ? kapat() : ac())}
      >
        <span className="tc-ksecici-metin">{secili?.baslik ?? (deger === '' && bos !== undefined ? bos : yerTutucu)}</span>
        <Simge ad="down" boyut="k" />
      </button>
      {acik && createPortal(
        <div ref={katman} className="tc-ksecici-acilir tc-acilir-katman" data-genis={genis}>
          <input
            className="tc-alan-kutu" type="search" role="combobox" aria-label={`${etiket} ara`} aria-controls={kimlik} aria-expanded="true"
            aria-activedescendant={etkin.sira >= 0 ? `${kimlik}-${etkin.sira}` : undefined} placeholder={araYerTutucu} value={ara} autoFocus
            onChange={(o) => { araYaz(o.target.value); etkin.sifirla(); araDegisti?.(o.target.value); }}
            onKeyDown={(o) => {
              if (o.key === 'ArrowDown') { o.preventDefault(); etkin.gez(1); }
              if (o.key === 'ArrowUp') { o.preventDefault(); etkin.gez(-1); }
              if (o.key === 'Enter') { o.preventDefault(); const s = liste[etkin.sira]; if (s) sonuc(s.deger); }
              if (o.key === 'Escape') { o.stopPropagation(); kapatOdakla(); }
              // Liste sayfanın sonundadır; Tab odağı düğmeden sıradaki alana taşısın.
              if (o.key === 'Tab') { capa.current?.focus(); kapat(); }
            }}
          />
          <ul id={kimlik} role="listbox" aria-label={etiket} className="tc-ksecici-liste">
            {liste.map((s, sira) => (
              <li
                key={s.deger} id={`${kimlik}-${sira}`} role="option" aria-selected={s.deger === deger}
                className="tc-ksecici-secenek" data-etkin={sira === etkin.sira}
                onMouseDown={(o) => o.preventDefault()} onClick={() => sonuc(s.deger)} onMouseMove={() => etkin.isaretle(s.deger)}
              >
                <span>{s.baslik}</span>{s.alt && <small className="tc-ksecici-ipucu">{s.alt}</small>}
              </li>
            ))}
          </ul>
          {liste.length === 0 && <p className="tc-ksecici-ipucu">Aramaya uyan yok.</p>}
          {tum.length > liste.length && <p className="tc-ksecici-ipucu">İlk {EN_COK_SATIR} gösteriliyor; aramayı daraltın.</p>}
          {ek}
        </div>,
        document.body,
      )}
    </div>
  );
}
