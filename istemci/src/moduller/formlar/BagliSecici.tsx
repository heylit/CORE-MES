import { useEffect, useId, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { BAGLI_KAYNAKLAR } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { Dugme, Simge } from '../../ortak/arayuz/index.ts';
import { useEtkinSecenek } from '../../ortak/arayuz/etkin-secenek.ts';
import { api } from '../../ortak/veri/api.ts';
import { KAYNAK_ADI, bagliAdresi, bagliSecenekleri } from './gorunum.ts';

export interface BagliDeger { id: number; ad: string }

const BEKLEME_MS = 150;

// Kâğıttaki kutu gibi satır içinde açılır (açılır katman değil): dar ekranda liste formun akışında kalır, kâğıt taşmaz.
// Dolduran kaynağı okuma yetkisi olmasa da yalnız kod ve adla seçer (4016-3 b); `oge` sunucuya hangi öğe için arandığını söyler.
// `sikisik`: tablo hücresinde tek satır: seçili kutuya basmak arar, yanında yalnız kaldır simgesi.
export function BagliSecici({ kaynak, kayitId, oge, deger, sec, kapali, etiket, sikisik = false }: {
  kaynak: (typeof BAGLI_KAYNAKLAR)[number];
  kayitId: number;
  oge: string;
  deger: BagliDeger | null;
  sec: (d: BagliDeger | null) => void;
  kapali: boolean;
  etiket: string;
  sikisik?: boolean;
}) {
  const [aramada, aramadaYaz] = useState(false);
  const [metin, metinYaz] = useState('');
  const [aranan, arananYaz] = useState('');
  const kimlik = useId();
  useEffect(() => {
    const zaman = window.setTimeout(() => arananYaz(metin.trim()), BEKLEME_MS);
    return () => window.clearTimeout(zaman);
  }, [metin]);
  const adres = bagliAdresi(kaynak, kayitId, oge, aranan);
  const arama = useQuery({
    queryKey: ['formlar', 'bagli-secim', adres],
    queryFn: async () => bagliSecenekleri(kaynak, await api.get<unknown>(adres)),
    enabled: aramada && aranan.length >= 2,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const secenekler = aramada && aranan.length >= 2 ? (arama.data ?? []) : [];
  // Cevap gelene kadar önceki aramanın satırları durur; Enter onlardan birini yazmasın.
  const etkin = useEtkinSecenek(secenekler.map((s) => String(s.id)), metin.trim() === aranan && !arama.isPlaceholderData);

  if (kapali || !aramada) {
    const ac = () => { aramadaYaz(true); metinYaz(''); arananYaz(''); etkin.sifirla(); };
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

  const kapat = () => { aramadaYaz(false); metinYaz(''); arananYaz(''); };
  const secVeKapat = (s: BagliDeger) => { kapat(); if (s.id !== deger?.id || s.ad !== deger.ad) sec({ id: s.id, ad: s.ad }); };
  const kisa = metin.trim().length < 2;
  return (
    <div className="tc-frm-bagli">
      <span className="tc-frm-satir tc-frm-bagli-ara">
        <input
          className="tc-alan-kutu" type="search" role="combobox" aria-label={`${etiket} ara`} aria-controls={kimlik} aria-expanded={secenekler.length > 0}
          aria-activedescendant={etkin.sira >= 0 ? `${kimlik}-${String(etkin.sira)}` : undefined} placeholder="Kod ya da ad yazın" value={metin} autoFocus
          onChange={(o) => { metinYaz(o.target.value); etkin.sifirla(); }}
          onKeyDown={(o) => {
            if (o.key === 'ArrowDown') { o.preventDefault(); etkin.gez(1); }
            if (o.key === 'ArrowUp') { o.preventDefault(); etkin.gez(-1); }
            if (o.key === 'Enter') { o.preventDefault(); const s = secenekler[etkin.sira]; if (s) secVeKapat(s); }
            if (o.key === 'Escape') { o.stopPropagation(); kapat(); }
          }}
        />
        <Dugme onClick={kapat}>Vazgeç</Dugme>
      </span>
      <ul id={kimlik} role="listbox" aria-label={etiket} aria-busy={arama.isFetching} className="tc-frm-bagli-liste">
        {secenekler.map((s, sira) => (
          <li
            key={s.id} id={`${kimlik}-${String(sira)}`} role="option" aria-selected={s.id === deger?.id} data-etkin={sira === etkin.sira}
            className="tc-frm-bagli-secenek" onMouseDown={(o) => o.preventDefault()} onClick={() => secVeKapat(s)} onMouseMove={() => etkin.isaretle(String(s.id))}
          >
            <span className="tc-frm-bagli-kod">{s.ad}</span>
            {s.aciklama !== null && <small className="tc-frm-soluk">{s.aciklama}</small>}
          </li>
        ))}
      </ul>
      {kisa && <p className="tc-frm-soluk">En az iki harf yazın.</p>}
      {!kisa && arama.isError && <p className="tc-frm-hata" role="alert">Arama yapılamadı; bağlantıyı kontrol edip yeniden yazın.</p>}
      {!kisa && !arama.isError && !arama.isFetching && aranan === metin.trim() && secenekler.length === 0 && (
        <p className="tc-frm-soluk" role="status">Uyan kayıt yok.</p>
      )}
    </div>
  );
}
