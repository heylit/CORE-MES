import { useContext, useState, type FormEvent } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { anahtarlar } from '../veri/anahtarlar.ts';
import { useKayitliGorunumler, type KayitliGorunum } from '../veri/tablo-tercihi.ts';
import { Dugme } from './Dugme.tsx';
import { Simge } from './Simge.tsx';
import './gorunum-sekmeleri.css';

// 3881: listenin üstünde kayıtlı görünümler. Hazır görünümleri ekran verir; kullanıcı o anki görünümü (süzgeç, sıralama,
// sütun düzeni; ne saklanacağını ekran `simdiki` ile söyler) adıyla saklar, seçince ekran `uygula` ile geri kurar.
// Kayıtlar bu tarayıcıda, oturumdaki kullanıcıya göredir (3927); aynı adla saklamak eskisinin yerine geçer. Oturum bilinmiyorsa
// yalnız hazır görünümler çıkar, kaydetme yoktur.
export const GORUNUM_SINIRI = 12;

interface Ozellikler {
  etiket: string;
  tablo: string;
  hazir: readonly KayitliGorunum[];
  simdiki: () => unknown;
  uygula: (deger: unknown) => void;
}

export function GorunumSekmeleri({ etiket, tablo, hazir, simdiki, uygula }: Ozellikler) {
  const oturum = useContext(QueryClientContext)?.getQueryData<Kullanici | null>(anahtarlar.oturum);
  const kullaniciNo = oturum?.id ?? null;
  const [kayitli, kayitliYaz] = useKayitliGorunumler(tablo, kullaniciNo);
  // İlk hazır görünüm (Tümü) açılışta seçilidir: ekran süzgeçsiz açılır.
  const [secili, seciliYaz] = useState<string | null>(hazir[0]?.ad ?? null);
  const [yeniAd, yeniAdYaz] = useState<string | null>(null);
  const hazirAdlar = new Set(hazir.map((g) => g.ad));
  const kullanici = kayitli.filter((g) => !hazirAdlar.has(g.ad));
  const sec = (g: KayitliGorunum) => { seciliYaz(g.ad); uygula(g.deger); };
  const kaydet = (o: FormEvent) => {
    o.preventDefault();
    const ad = (yeniAd ?? '').trim();
    if (!ad || hazirAdlar.has(ad)) return;
    const kalan = kullanici.filter((g) => g.ad !== ad);
    kayitliYaz([...kalan, { ad, deger: simdiki() }].slice(-GORUNUM_SINIRI));
    seciliYaz(ad);
    yeniAdYaz(null);
  };
  const adHatali = yeniAd !== null && hazirAdlar.has(yeniAd.trim());
  return (
    <div className="tc-gorunumler" role="group" aria-label={etiket}>
      <div className="tc-gorunumler-liste">
        {hazir.map((g) => (
          <button key={`h:${g.ad}`} type="button" className="tc-gorunum" aria-pressed={secili === g.ad} onClick={() => { sec(g); }}>{g.ad}</button>
        ))}
        {kullanici.map((g) => (
          <span key={`k:${g.ad}`} className="tc-gorunum-kayitli">
            <button type="button" className="tc-gorunum" aria-pressed={secili === g.ad} onClick={() => { sec(g); }}>{g.ad}</button>
            <button
              type="button" className="tc-gorunum-sil" aria-label={`Görünümü sil: ${g.ad}`} title="Görünümü sil"
              onClick={() => { kayitliYaz(kullanici.filter((k) => k.ad !== g.ad)); if (secili === g.ad) seciliYaz(null); }}
            >
              <Simge ad="x" boyut="k" />
            </button>
          </span>
        ))}
        {yeniAd === null && kullaniciNo !== null && (
          <button type="button" className="tc-gorunum tc-gorunum-ekle" onClick={() => { yeniAdYaz(''); }}>
            <Simge ad="plus" boyut="k" /> Görünümü kaydet
          </button>
        )}
      </div>
      {yeniAd !== null && (
        <form className="tc-gorunum-form" onSubmit={kaydet}>
          <input
            className="tc-alan-kutu" aria-label="Görünüm adı" placeholder="Görünüm adı" maxLength={40} autoFocus value={yeniAd}
            aria-invalid={adHatali || undefined} onChange={(o) => { yeniAdYaz(o.target.value); }}
            onKeyDown={(o) => { if (o.key === 'Escape') { o.stopPropagation(); yeniAdYaz(null); } }}
          />
          <Dugme type="submit" tur="birincil" disabled={!yeniAd.trim() || adHatali}>Kaydet</Dugme>
          <Dugme type="button" onClick={() => { yeniAdYaz(null); }}>Vazgeç</Dugme>
          {adHatali && <span className="tc-gorunum-uyari" role="status">Bu ad hazır görünümde var.</span>}
        </form>
      )}
    </div>
  );
}
