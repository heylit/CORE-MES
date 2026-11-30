import { useId, useState } from 'react';
import type { BAGLI_KAYNAKLAR } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { Dugme, Simge } from '../../ortak/arayuz/index.ts';
import { useKayitAramasi, type KayitKaynagi } from '../../ortak/veri/kayit-aramasi.ts';
import { KAYNAK_ADI, bagliSecim, bagliSorgusu } from './gorunum.ts';

export interface BagliDeger { id: number; ad: string }

// Eski tür modül uçları sorulmaz; dizi sabit kalmalı, yoksa aramanın etkisi her çizimde yeniden koşar.
const ESKI_KAYNAK_YOK: readonly KayitKaynagi[] = [];

// Kâğıttaki kutu gibi satır içinde açılır (açılır katman değil): dar ekranda liste formun akışında kalır, kâğıt taşmaz.
// Arama genel aramanın türüyle yapılır; sonuç kişinin okuma yetkisiyle sınırlıdır, bu yüzden boş sonuç yetkisizlik de olabilir.
// `sikisik`: tablo hücresinde tek satır: seçili kutuya basmak arar, yanında yalnız kaldır simgesi.
export function BagliSecici({ kaynak, deger, sec, kapali, etiket, sikisik = false }: {
  kaynak: (typeof BAGLI_KAYNAKLAR)[number];
  deger: BagliDeger | null;
  sec: (d: BagliDeger | null) => void;
  kapali: boolean;
  etiket: string;
  sikisik?: boolean;
}) {
  const [aramada, aramadaYaz] = useState(false);
  const [metin, metinYaz] = useState('');
  const [etkin, etkinYaz] = useState(0);
  const kimlik = useId();
  const arama = useKayitAramasi(ESKI_KAYNAK_YOK, aramada && metin.trim() !== '' ? bagliSorgusu(kaynak, metin) : '');
  const secenekler = arama.sonuclar.flatMap((s) => {
    const b = bagliSecim(kaynak, s);
    return b === null ? [] : [{ ...b, baslik: s.baslik, aciklama: s.aciklama }];
  });

  if (kapali || !aramada) {
    const ac = () => { aramadaYaz(true); metinYaz(''); etkinYaz(0); };
    const metinYazisi = deger?.ad ?? (kapali ? '—' : `${KAYNAK_ADI[kaynak]} seçilmedi`);
    // Sıkışık hücrede seçili kutunun kendisi "değiştir" düğmesidir; yanında yalnız kaldır simgesi kalır.
    if (sikisik && !kapali) {
      return (
        <div className="tc-frm-bagli tc-frm-bagli-sikisik">
          <button type="button" className="tc-frm-kutu tc-frm-bagli-deger tc-frm-bagli-ac" aria-label={`${etiket}: ${deger === null ? 'seç' : `${deger.ad}, değiştir`}`} onClick={ac}>
            <Simge ad="search" boyut="k" />
            <span>{metinYazisi}</span>
          </button>
          {deger !== null && <Dugme simge="x" title="Kaldır" aria-label={`${etiket}: seçimi kaldır`} onClick={() => sec(null)} />}
        </div>
      );
    }
    return (
      <div className="tc-frm-bagli">
        <div className="tc-frm-kutu tc-frm-bagli-deger" aria-label={etiket} role="group">
          <Simge ad="route" boyut="k" />
          <span>{metinYazisi}</span>
        </div>
        {!kapali && (
          <span className="tc-frm-satir">
            <Dugme simge="search" aria-label={`${etiket}: ${deger === null ? 'seç' : 'değiştir'}`} onClick={ac}>{deger === null ? 'Seç' : 'Değiştir'}</Dugme>
            {deger !== null && <Dugme simge="x" aria-label={`${etiket}: seçimi kaldır`} onClick={() => sec(null)}>Kaldır</Dugme>}
          </span>
        )}
      </div>
    );
  }

  const kapat = () => { aramadaYaz(false); metinYaz(''); };
  const secVeKapat = (s: BagliDeger) => { kapat(); if (s.id !== deger?.id || s.ad !== deger.ad) sec({ id: s.id, ad: s.ad }); };
  const kisa = metin.trim().length < 2;
  return (
    <div className="tc-frm-bagli">
      <span className="tc-frm-satir tc-frm-bagli-ara">
        <input
          className="tc-alan-kutu" type="search" role="combobox" aria-label={`${etiket} ara`} aria-controls={kimlik} aria-expanded={secenekler.length > 0}
          aria-activedescendant={secenekler[etkin] ? `${kimlik}-${String(etkin)}` : undefined} placeholder="Kod ya da ad yazın" value={metin} autoFocus
          onChange={(o) => { metinYaz(o.target.value); etkinYaz(0); }}
          onKeyDown={(o) => {
            if (o.key === 'ArrowDown') { o.preventDefault(); etkinYaz((e) => Math.min(e + 1, secenekler.length - 1)); }
            if (o.key === 'ArrowUp') { o.preventDefault(); etkinYaz((e) => Math.max(e - 1, 0)); }
            if (o.key === 'Enter') { o.preventDefault(); const s = secenekler[etkin]; if (s) secVeKapat(s); }
            if (o.key === 'Escape') { o.stopPropagation(); kapat(); }
          }}
        />
        <Dugme onClick={kapat}>Vazgeç</Dugme>
      </span>
      <ul id={kimlik} role="listbox" aria-label={etiket} aria-busy={arama.suruyor} className="tc-frm-bagli-liste">
        {secenekler.map((s, sira) => (
          <li
            key={s.id} id={`${kimlik}-${String(sira)}`} role="option" aria-selected={s.id === deger?.id} data-etkin={sira === etkin}
            className="tc-frm-bagli-secenek" onMouseDown={(o) => o.preventDefault()} onClick={() => secVeKapat(s)} onMouseEnter={() => etkinYaz(sira)}
          >
            <span className="tc-frm-bagli-kod">{s.baslik}</span>
            {s.aciklama !== null && <small className="tc-frm-soluk">{s.aciklama}</small>}
          </li>
        ))}
      </ul>
      {kisa && <p className="tc-frm-soluk">En az iki harf yazın.</p>}
      {!kisa && arama.hata && <p className="tc-frm-hata" role="alert">Arama yapılamadı; bağlantıyı kontrol edip yeniden yazın.</p>}
      {!kisa && !arama.hata && !arama.suruyor && secenekler.length === 0 && (
        <p className="tc-frm-soluk" role="status">Uyan kayıt yok ya da bu kaynağı görme yetkiniz yok.</p>
      )}
    </div>
  );
}
