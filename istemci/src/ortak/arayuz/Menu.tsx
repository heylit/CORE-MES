import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { Dugme } from './Dugme.tsx';
import { Simge } from './Simge.tsx';
import { useKatman } from './katman.ts';
import './menu.css';

export interface MenuOgesi {
  anahtar: string;
  baslik: string;
  simge?: SimgeAdi;
  sec: () => void;
  // Geri alınamayan ya da kayıt kapatan işlem.
  ton?: 'tehlike';
  // Pasif öğe listede kalır ve odaklanır (nedeni okunabilsin diye), seçilemez.
  pasif?: boolean;
  pasifNedeni?: string;
}

interface Ozellikler {
  // Düğmenin ve menünün erişilebilir adı ("Ayşe için işlemler").
  etiket: string;
  ogeler: readonly MenuOgesi[];
  // Verilirse düğmede simgenin yanında yazılır; verilmezse düğme yalnız simgedir.
  metin?: ReactNode;
  // null: düğmede simge yoktur (metin kendi görselini taşır, ör. baş harfli yuvarlak).
  simge?: SimgeAdi | null;
  // Fareyle üstüne gelince görünen açıklama; verilmezse etiket kullanılmaz (çoğu menünün metni zaten görünür).
  ipucu?: string;
  pasif?: boolean;
  // Öğelerin üstünde çizilen alan (ör. sütun süzgeci girdisi); verilirse ilk odak oradadır. Kapatma işlevini alır.
  ust?: (kapat: () => void) => ReactNode;
  // Öğelerin üstünde duran, seçilmeyen yazı (ör. Hesap menüsünde kişinin adı); ekran okuyucu menünün açıklaması olarak okur.
  bilgi?: ReactNode;
}

// İkincil işlemleri tek düğme altında toplar. Menü gövdeye çizilir: tablonun kaydırma kabı ve kartın kenarı kesmez.
// Pencere içindeyse pencerenin içine çizilir: kipli pencerenin dışındaki içerik ekran okuyucuya kapalıdır.
// Yeri tarayıcı belirler (düğmeye çapalı; sığmazsa yukarı ya da öbür yana döner), bileşen ölçüm yapmaz.
export function Menu({ etiket, ogeler, metin, simge = 'more', ipucu, pasif = false, ust, bilgi }: Ozellikler) {
  const [acik, acikYaz] = useState(false);
  // Yukarı okla açılan menüde odak son öğeye düşer.
  const [ilkOdak, ilkOdakYaz] = useState<'bas' | 'son'>('bas');
  const [hedef, hedefYaz] = useState<Element | null>(null);
  const kapat = () => { acikYaz(false); };
  const kutu = useKatman<HTMLDivElement>(acik, kapat);
  const kimlik = useId();
  const dugmeKimlik = `${kimlik}-dugme`;
  const menuKimlik = `${kimlik}-menu`;

  useEffect(() => {
    if (!acik) return undefined;
    // Basış ya da odak menünün ve düğmesinin dışına çıkınca kapanır. Odak da izlenir: basış olayı gelmeden
    // (klavye, yardımcı teknoloji) başka bir menü açılırsa iki menü aynı çapayı paylaşmasın.
    const disari = (o: Event) => {
      const yer = o.target as Node | null;
      if (kutu.current?.contains(yer) || document.getElementById(dugmeKimlik)?.contains(yer)) return;
      acikYaz(false);
    };
    document.addEventListener('pointerdown', disari);
    document.addEventListener('focusin', disari);
    return () => {
      document.removeEventListener('pointerdown', disari);
      document.removeEventListener('focusin', disari);
    };
  }, [acik, kutu, dugmeKimlik]);

  if (ogeler.length === 0 && !ust) return null;

  const ac = (odak: 'bas' | 'son') => {
    // Kapanınca odak, açılırken odakta olan öğeye döner; tıklama düğmeye her ortamda odak vermez.
    const dugme = document.getElementById(dugmeKimlik);
    dugme?.focus();
    hedefYaz(dugme?.closest('[role="dialog"]') ?? document.body);
    ilkOdakYaz(odak);
    acikYaz(true);
  };
  const dugmeTusu = (o: KeyboardEvent) => {
    if (o.key !== 'ArrowDown' && o.key !== 'ArrowUp') return;
    o.preventDefault();
    ac(o.key === 'ArrowDown' ? 'bas' : 'son');
  };
  const menuTusu = (o: KeyboardEvent) => {
    // Düğmede basılı tutulan Enter menüyü açar; tuş tekrarı odağın düştüğü ilk öğeyi seçmesin.
    if (o.repeat && (o.key === 'Enter' || o.key === ' ')) {
      o.preventDefault();
      return;
    }
    // 4284: üst alanlı menüde Tab girdiler arasında gezer (sınırda `sinirTabi`); üst alansız menü Tab'da bugünkü gibi kapanır.
    if (o.key === 'Tab' && !ust) {
      o.preventDefault();
      kapat();
      return;
    }
    // Değer listesindeki işaret kutusunda Enter kutuyu değiştirir, menüyü kapatmaz.
    if (o.target instanceof HTMLInputElement && o.target.type === 'checkbox' && o.key === 'Enter') {
      o.preventDefault();
      o.target.click();
      return;
    }
    // Girdide Home, End ve oklar yazının içinde gezer; aşağı ok öğelere geçer.
    const girdide = o.target instanceof HTMLInputElement;
    if (girdide && o.key === 'Enter') {
      o.preventDefault();
      kapat();
      return;
    }
    if (girdide && o.key !== 'ArrowDown') return;
    const dugmeler = [...(kutu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const simdi = girdide ? -1 : dugmeler.indexOf(document.activeElement as HTMLElement);
    const son = dugmeler.length - 1;
    const hedef = o.key === 'ArrowDown' ? (simdi >= son ? 0 : simdi + 1)
      : o.key === 'ArrowUp' ? (simdi <= 0 ? son : simdi - 1)
        : o.key === 'Home' ? 0
          : o.key === 'End' ? son
            : null;
    if (hedef === null) return;
    o.preventDefault();
    dugmeler[hedef]?.focus();
  };
  // 4284: üst alanlı menüde son girdiden ileri (ilkten geri) Tab menüyü kapatır, odak düğmeye döner. Yakalama evresindedir:
  // katmanın odak tuzağı (useKatman) odağı öbür uca taşımadan önce karar verilir; menü açık asılı kalmaz.
  const sinirTabi = (o: KeyboardEvent) => {
    if (o.key !== 'Tab') return;
    const alanlar = [...(kutu.current?.querySelectorAll<HTMLElement>('input') ?? [])];
    const sinir = o.shiftKey ? alanlar[0] : alanlar[alanlar.length - 1];
    if (!sinir || document.activeElement !== sinir) return;
    o.preventDefault();
    kapat();
    document.getElementById(dugmeKimlik)?.focus();
  };
  const sec = (oge: MenuOgesi) => {
    if (oge.pasif) return;
    kapat();
    oge.sec();
  };
  const odakSirasi = ust ? -1 : ilkOdak === 'son' ? ogeler.length - 1 : 0;

  const ogeListesi = ogeler.map((oge, sira) => {
    const nedenKimlik = oge.pasif && oge.pasifNedeni ? `${menuKimlik}-${sira}` : undefined;
    return (
      <button
        key={oge.anahtar}
        type="button"
        role="menuitem"
        tabIndex={-1}
        className={`tc-menu-oge${oge.ton === 'tehlike' ? ' tc-menu-oge-tehlike' : ''}`}
        aria-label={nedenKimlik ? oge.baslik : undefined}
        aria-disabled={oge.pasif || undefined}
        aria-describedby={nedenKimlik}
        data-ilk-odak={sira === odakSirasi || undefined}
        onClick={() => { sec(oge); }}
      >
        {oge.simge && <Simge ad={oge.simge} />}
        <span className="tc-menu-metin">
          {oge.baslik}
          {nedenKimlik && <small id={nedenKimlik} className="tc-menu-neden">{oge.pasifNedeni}</small>}
        </span>
      </button>
    );
  });

  return (
    <>
      <Dugme
        id={dugmeKimlik}
        className={`tc-menu-dugme${metin ? '' : ' tc-menu-dugme-simge'}`}
        simge={simge ?? undefined}
        aria-label={etiket}
        title={ipucu}
        aria-haspopup={ust ? 'dialog' : 'menu'}
        aria-expanded={acik}
        aria-controls={acik ? menuKimlik : undefined}
        disabled={pasif}
        // Menü çoğu zaman tıklanabilir satırın içindedir: düğme ve öğeler satırın kendi seçimini tetiklemez.
        onClick={(o) => { o.stopPropagation(); if (acik) kapat(); else ac('bas'); }}
        onKeyDown={dugmeTusu}
      >
        {metin}
      </Dugme>
      {acik && hedef && createPortal(
        // Üst alanlı menüde (girdi taşır) kap pencere rolündedir; öğeler içteki menüde durur: menü rolü girdi barındırmaz.
        <div
          ref={kutu}
          id={menuKimlik}
          className="tc-menu"
          role={ust ? 'dialog' : 'menu'}
          aria-label={etiket}
          aria-describedby={bilgi ? `${menuKimlik}-bilgi` : undefined}
          tabIndex={-1}
          onKeyDown={menuTusu}
          onKeyDownCapture={ust ? sinirTabi : undefined}
          onClick={(o) => { o.stopPropagation(); }}
        >
          {bilgi ? <div id={`${menuKimlik}-bilgi`} className="tc-menu-bilgi">{bilgi}</div> : null}
          {ust ? (
            <>
              {ust(kapat)}
              {ogeler.length > 0 && <div className="tc-menu-ogeler" role="menu" aria-label={etiket}>{ogeListesi}</div>}
            </>
          ) : ogeListesi}
        </div>,
        hedef,
      )}
    </>
  );
}
