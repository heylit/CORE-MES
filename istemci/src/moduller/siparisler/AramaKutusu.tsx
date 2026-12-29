import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Girdi, useAcilirKonum } from '../../ortak/arayuz/index.ts';

export interface AramaSecenegi {
  anahtar: string;
  kod: string | null;
  ad: string;
  // Adın altında yazılan açıklama (geniş listede).
  aciklama?: string;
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
  // Geniş liste: dar kalem hücresinden bağımsız, ekran genişliğince açılır; altta yer yoksa kutunun üstünde. `yan` (Logo'da
  // bulunanlar) listenin yanında, telefonda altında durur.
  genis?: boolean;
  yan?: ReactNode;
  // Liste önceki aramanın sonucudur: soluk çizilir, klavyeyle seçilmez (yeni metnin sonucu beklenir).
  bayat?: boolean;
  // Kod kutusu: eşit aralıklı yazı.
  kodKutusu?: boolean;
  // Yapıştırılan metin (kutunun yeni değeri) ve kutudan çıkış; odak listeye ya da `yan`a geçince çıkılmış sayılmaz.
  yapistirildi?: (metin: string) => void;
  // Panodaki ham metin; true dönerse kutuya yazılmaz (birden çok satır kalem oldu).
  hamYapistir?: (metin: string) => boolean;
  // Enter'a basılıp listeden seçilecek seçenek yokken; verilmezse Enter yalnız listeyi kapatır.
  girildi?: () => void;
  cikildi?: () => void;
}

// 3400-1: yazınca altında sonuçlar açılan kutu (tek alan). Ok tuşları gezer, Enter seçer, Escape kapatır; liste fareyle de seçilir.
// 4606: Enter yalnız okla gelinen seçeneği ya da kodu yazılanla aynı olanı seçer. Kartlı kalemde tanım düzeltilip Enter'a basılınca
// listenin ilk kartı seçili kartın yerine geçiyordu. Tek seçenek de kendiliğinden seçilmez: liste bir önceki aramanın sonucu olabilir.
// Kod karşılaştırması büyük-küçük harfe ve i/ı ayrımına bakmaz: Türkçe büyütme "i"yi "İ" yapar, "mi-1" yazılınca "MI-1" bulunmazdı.
export const kodBicimi = (kod: string): string => kod.trim().replace(/[iıİ]/g, 'I').toUpperCase();
export const enterSecenegi = (metin: string, secenekler: readonly AramaSecenegi[], etkin: number, oklaGelindi: boolean): AramaSecenegi | undefined => {
  if (oklaGelindi) return secenekler[etkin];
  const m = kodBicimi(metin);
  const uyan = m === '' ? [] : secenekler.filter((s) => s.kod !== null && kodBicimi(s.kod) === m);
  return uyan.length === 1 ? uyan[0] : undefined;
};

export function AramaKutusu({ etiket, metin, yaz, secenekler, sec, suzgec, not, hata, ipucu, zorunlu = false, placeholder, genis = false, bayat = false, yan, kodKutusu = false, yapistirildi, hamYapistir, girildi, cikildi }: Ozellikler) {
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
  const yanVar = yan !== undefined && yan !== null;
  const gorunur = acik && (secenekler.length > 0 || not !== undefined || yanVar);
  const secildi = (s: AramaSecenegi) => { sec(s); acikYaz(false); oklaGelindiYaz(false); };
  const { capa, katman } = useAcilirKonum<HTMLDivElement, HTMLDivElement>(genis && gorunur);
  // Kutu sağ sütundaysa liste ekranın sağından taşmasın: sığmazsa kutunun sağ kenarına hizalanır.
  const listeOgesi = useRef<HTMLUListElement>(null);
  const [sagdan, sagdanYaz] = useState(false);
  useLayoutEffect(() => {
    if (!gorunur || genis) { sagdanYaz(false); return; }
    const o = listeOgesi.current;
    const kutu = o?.parentElement?.getBoundingClientRect();
    if (o === null || kutu === undefined || sagdan) return;
    const r = o.getBoundingClientRect();
    if (r.right > document.documentElement.clientWidth && kutu.right - r.width >= 0) sagdanYaz(true);
  }, [gorunur, genis, sagdan, secenekler.length]);
  const yandakiDugme = () => katman.current?.querySelector<HTMLElement>('.tc-sp-arama-yan button:not(:disabled), .tc-sp-arama-yan a[href]') ?? null;
  const kutuyaDon = (o: KeyboardEvent) => {
    if (o.key !== 'Escape') return;
    o.preventDefault();
    capa.current?.querySelector('input')?.focus();
    acikYaz(false);
  };
  const listeIci = (
    <>
      {secenekler.map((s, i) => (
        <li
          key={s.anahtar}
          id={secenekKimligi(i)}
          role="option"
          aria-selected={vurgu !== 'yok' && i === etkin}
          className={genis ? 'tc-sp-arama-secenek tc-sp-arama-satir' : 'tc-sp-arama-secenek'}
          // Odak kutuda kalsın: tıklama blur'dan önce gelmezse liste kapanır.
          onMouseDown={(o) => o.preventDefault()}
          onMouseEnter={() => { etkinYaz(i); vurguYaz('fare'); }}
          onClick={() => secildi(s)}
        >
          {s.kod !== null && <span className="tc-sp-arama-kod">{s.kod}</span>}
          <span className="tc-sp-arama-ad">{s.ad}{s.aciklama !== undefined && <span className="tc-sp-arama-aciklama">{s.aciklama}</span>}</span>
          {s.ek !== undefined && <span className="tc-sp-arama-ek">{s.ek}</span>}
          {s.durum}
        </li>
      ))}
      {!genis && not !== undefined && <li role="presentation" className="tc-sp-arama-not">{not}</li>}
    </>
  );

  return (
    <div
      ref={capa}
      className={kodKutusu ? 'tc-sp-arama tc-sp-arama-kodu' : 'tc-sp-arama'}
      onBlur={(o) => {
        // Geniş liste body'dedir ama olay React ağacından kabarır: Logo düğmesine geçen odak kutudan çıkış değildir.
        const hedef = o.relatedTarget;
        if (hedef instanceof Node && (o.currentTarget.contains(hedef) || katman.current?.contains(hedef) === true)) return;
        acikYaz(false);
        cikildi?.();
      }}
    >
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
        title={metin === '' ? undefined : metin}
        onChange={(o) => {
          const yapistirma = (o.nativeEvent as InputEvent).inputType === 'insertFromPaste';
          if (yapistirma && yapistirildi !== undefined) yapistirildi(o.target.value); else yaz(o.target.value);
          etkinYaz(0); oklaGelindiYaz(false); acikYaz(true);
        }}
        onPaste={(o) => { if (hamYapistir?.(o.clipboardData.getData('text/plain')) === true) o.preventDefault(); }}
        onFocus={() => acikYaz(true)}
        onKeyDown={(o) => {
          // İlk ok ilk seçeneği vurgular; sonrakiler gezer.
          if (o.key === 'ArrowDown' && gorunur && yanVar && (secenekler.length === 0 || (oklaGelindi && etkin >= secenekler.length - 1)) && yandakiDugme() !== null) { o.preventDefault(); yandakiDugme()?.focus(); }
          else if (bayat && (o.key === 'ArrowDown' || o.key === 'ArrowUp')) o.preventDefault();
          else if (o.key === 'ArrowDown') { o.preventDefault(); acikYaz(true); if (oklaGelindi) etkinYaz((e) => Math.min(e + 1, Math.max(secenekler.length - 1, 0))); oklaGelindiYaz(true); }
          else if (o.key === 'ArrowUp') { o.preventDefault(); oklaGelindiYaz(true); etkinYaz((e) => Math.max(e - 1, 0)); }
          // Arama kutusunda Escape metni de siler; liste açıkken yalnız listeyi kapatsın.
          else if (o.key === 'Escape') { if (gorunur) o.preventDefault(); acikYaz(false); }
          // Tab sonraki alana gider, açık listedeki düğmelere uğramaz.
          else if (o.key === 'Tab') acikYaz(false);
          // Shift+Enter geri gider: seçmez, ilerletmez; önceki alana formun tuşları götürür.
          else if (o.key === 'Enter' && o.shiftKey && girildi !== undefined) { o.preventDefault(); acikYaz(false); }
          // Liste açıkken Enter formu göndermez; seçecek seçenek yoksa yalnız listeyi kapatır.
          else if (o.key === 'Enter' && gorunur) {
            o.preventDefault();
            const s = bayat ? undefined : enterSecenegi(metin, secenekler, etkin, oklaGelindi);
            if (s !== undefined) { secildi(s); return; }
            acikYaz(false);
            girildi?.();
          } else if (o.key === 'Enter' && girildi !== undefined) { o.preventDefault(); girildi(); }
        }}
        {...(hata === undefined ? {} : { hata })}
        {...(ipucu === undefined ? {} : { ipucu })}
      />
      {/* Odak kutuda kalsın: işaret tıklamayla yine değişir. */}
      {suzgec !== undefined && <div onMouseDown={(o) => o.preventDefault()}>{suzgec}</div>}
      {gorunur && !genis && (
        <ul ref={listeOgesi} id={liste} role="listbox" aria-label={`${etiket} sonuçları`} className={sagdan ? 'tc-sp-arama-liste tc-sp-arama-sagdan' : 'tc-sp-arama-liste'}>{listeIci}</ul>
      )}
      {gorunur && genis && createPortal(
        <div ref={katman} className="tc-acilir-katman tc-sp-arama-genis" onKeyDown={kutuyaDon}>
          <div className={bayat ? 'tc-sp-arama-sonuclar tc-sp-arama-bayat' : 'tc-sp-arama-sonuclar'}>
            <ul id={liste} role="listbox" aria-label={`${etiket} sonuçları`} aria-busy={bayat}>{listeIci}</ul>
            {not !== undefined && <p role="status" className="tc-sp-arama-not">{not}</p>}
          </div>
          {yanVar && <div className="tc-sp-arama-yan">{yan}</div>}
        </div>,
        document.body,
      )}
    </div>
  );
}
