import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Girdi } from '../../ortak/arayuz/index.ts';

export interface AramaSecenegi {
  anahtar: string;
  kod: string | null;
  ad: string;
  // Sağda soluk yazılan bilgi (tür, birim, oran).
  ek?: string;
  // Ek bilgiden sonra gelen durum (rozet).
  durum?: ReactNode;
}

interface Ozellikler {
  etiket: string;
  metin: string;
  yaz: (metin: string) => void;
  secenekler: readonly AramaSecenegi[];
  sec: (s: AramaSecenegi) => void;
  // Kutu ile açılan liste arasında duran süzgeç: liste üstünü örtmez, işaretlemek listeyi kapatmaz.
  suzgec?: ReactNode;
  // Listenin altında kalan not (sonuç yok, yükleniyor, seçilmezse ne olur).
  not?: ReactNode;
  hata?: string;
  ipucu?: string;
  zorunlu?: boolean;
  placeholder?: string;
}

// 3400-1: yazınca altında sonuçlar açılan kutu (tek alan). Ok tuşları gezer, Enter seçer, Escape kapatır; liste fareyle de seçilir.
// 4606: Enter yalnız okla gelinen seçeneği ya da kodu yazılanla aynı olanı seçer. Kartlı kalemde tanım düzeltilip Enter'a basılınca
// listenin ilk kartı seçili kartın yerine geçiyordu. Tek seçenek de kendiliğinden seçilmez: liste bir önceki aramanın sonucu olabilir.
export const enterSecenegi = (metin: string, secenekler: readonly AramaSecenegi[], etkin: number, oklaGelindi: boolean): AramaSecenegi | undefined => {
  if (oklaGelindi) return secenekler[etkin];
  const m = metin.trim().toLocaleUpperCase('tr');
  return m === '' ? undefined : secenekler.find((s) => s.kod !== null && s.kod.toLocaleUpperCase('tr') === m);
};

export function AramaKutusu({ etiket, metin, yaz, secenekler, sec, suzgec, not, hata, ipucu, zorunlu = false, placeholder }: Ozellikler) {
  const [acik, acikYaz] = useState(false);
  const [etkin, etkinYaz] = useState(0);
  // Vurgu: okla gelinen ya da farenin üstündeki seçenek. Enter yalnız okla geleni seçer; fare yalnız tıklamayla seçer.
  const [vurgu, vurguYaz] = useState<'yok' | 'ok' | 'fare'>('yok');
  const oklaGelindi = vurgu === 'ok';
  const oklaGelindiYaz = (e: boolean) => { vurguYaz(e ? 'ok' : 'yok'); };
  // Liste yeni aramanın sonucuyla değişince eski vurgu yeni listede başka bir kartı göstermesin.
  const listeImzasi = secenekler.map((x) => x.anahtar).join('\n');
  const [gorulenImza, gorulenImzaYaz] = useState(listeImzasi);
  if (gorulenImza !== listeImzasi) { gorulenImzaYaz(listeImzasi); etkinYaz(0); vurguYaz('yok'); }
  const liste = useId();
  const secenekKimligi = (i: number) => `${liste}-${String(i)}`;
  const gorunur = acik && (secenekler.length > 0 || not !== undefined);
  const secildi = (s: AramaSecenegi) => { sec(s); acikYaz(false); oklaGelindiYaz(false); };
  // Kutu sağ sütundaysa liste ekranın sağından taşmasın: sığmazsa kutunun sağ kenarına hizalanır.
  const listeOgesi = useRef<HTMLUListElement>(null);
  const [sagdan, sagdanYaz] = useState(false);
  useLayoutEffect(() => {
    if (!gorunur) { sagdanYaz(false); return; }
    const o = listeOgesi.current;
    const kutu = o?.parentElement?.getBoundingClientRect();
    if (o === null || kutu === undefined || sagdan) return;
    const r = o.getBoundingClientRect();
    if (r.right > document.documentElement.clientWidth && kutu.right - r.width >= 0) sagdanYaz(true);
  }, [gorunur, sagdan, secenekler.length]);

  return (
    <div className="tc-sp-arama">
      <Girdi
        etiket={etiket}
        type="search"
        role="combobox"
        aria-expanded={gorunur}
        aria-controls={liste}
        aria-autocomplete="list"
        {...(gorunur && vurgu !== 'yok' && secenekler[etkin] ? { 'aria-activedescendant': secenekKimligi(etkin) } : {})}
        autoComplete="off"
        required={zorunlu}
        placeholder={placeholder}
        value={metin}
        onChange={(o) => { yaz(o.target.value); etkinYaz(0); oklaGelindiYaz(false); acikYaz(true); }}
        onFocus={() => acikYaz(true)}
        onBlur={() => acikYaz(false)}
        onKeyDown={(o) => {
          // İlk ok ilk seçeneği vurgular; sonrakiler gezer.
          if (o.key === 'ArrowDown') { o.preventDefault(); acikYaz(true); if (oklaGelindi) etkinYaz((e) => Math.min(e + 1, Math.max(secenekler.length - 1, 0))); oklaGelindiYaz(true); }
          else if (o.key === 'ArrowUp') { o.preventDefault(); oklaGelindiYaz(true); etkinYaz((e) => Math.max(e - 1, 0)); }
          // Arama kutusunda Escape metni de siler; liste açıkken yalnız listeyi kapatsın.
          else if (o.key === 'Escape') { if (gorunur) o.preventDefault(); acikYaz(false); }
          // Liste açıkken Enter formu göndermez; seçecek seçenek yoksa yalnız listeyi kapatır.
          else if (o.key === 'Enter' && gorunur) {
            o.preventDefault();
            const s = enterSecenegi(metin, secenekler, etkin, oklaGelindi);
            if (s === undefined) acikYaz(false); else secildi(s);
          }
        }}
        {...(hata === undefined ? {} : { hata })}
        {...(ipucu === undefined ? {} : { ipucu })}
      />
      {/* Odak kutuda kalsın: işaret tıklamayla yine değişir. */}
      {suzgec !== undefined && <div onMouseDown={(o) => o.preventDefault()}>{suzgec}</div>}
      {gorunur && (
        <ul ref={listeOgesi} id={liste} role="listbox" aria-label={`${etiket} sonuçları`} className={sagdan ? 'tc-sp-arama-liste tc-sp-arama-sagdan' : 'tc-sp-arama-liste'}>
          {secenekler.map((s, i) => (
            <li
              key={s.anahtar}
              id={secenekKimligi(i)}
              role="option"
              aria-selected={vurgu !== 'yok' && i === etkin}
              className="tc-sp-arama-secenek"
              // Odak kutuda kalsın: tıklama blur'dan önce gelmezse liste kapanır.
              onMouseDown={(o) => o.preventDefault()}
              onMouseEnter={() => { etkinYaz(i); vurguYaz('fare'); }}
              onClick={() => secildi(s)}
            >
              {s.kod !== null && <span className="tc-sp-arama-kod">{s.kod}</span>}
              <span className="tc-sp-arama-ad">{s.ad}</span>
              {s.ek !== undefined && <span className="tc-sp-arama-ek">{s.ek}</span>}
              {s.durum}
            </li>
          ))}
          {not !== undefined && <li role="presentation" className="tc-sp-arama-not">{not}</li>}
        </ul>
      )}
    </div>
  );
}
