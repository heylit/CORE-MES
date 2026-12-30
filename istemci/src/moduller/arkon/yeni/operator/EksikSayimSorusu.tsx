import { useState } from 'react';
import { Bant, Dugme, Pencere } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { GerekceliOnay, type GecisHedefi } from './GerekceliOnay.tsx';
import type { EksikSayim } from './eksik-sayim.ts';

interface Ozellikler {
  soru: EksikSayim;
  emirId: number | null;
  isEmriId: number | null;
  // Ayar Durdur değilse eklemeden de bitirilir; nedeni her ayarda yazılır.
  eklemedenBiter: boolean;
  // Adet eklenince hedefe kalan; varsa eksik bitirmenin gerekçesi istenir.
  hedefEksigi: number;
  kapat: () => void;
  say: () => void;
  eklemedenBitir: () => void;
}

export function EksikSayimSorusu({ soru, emirId, isEmriId, eklemedenBiter, hedefEksigi, kapat, say, eklemedenBitir }: Ozellikler) {
  const [gerekce, gerekceYaz] = useState<'evet' | 'hayir' | null>(null);
  const { adet, opNo, burada, sonrakinde } = soru.eksik;
  const gecis: GecisHedefi = { emirId, isEmriId, kural: 'eksik-bitirme', eylem: 'bitir', ayrinti: '' };
  if (gerekce === 'hayir') return (
    <GerekceliOnay baslik="Eklemeden bitir" kapat={() => { gerekceYaz(null); }} onayEtiketi="İşi bitir" simge="flag" devam={eklemedenBitir}
      gecis={{ ...gecis, eklenmedi: true, ayrinti: `Burada ${sayi(burada)}, OP ${String(opNo)} ${sayi(sonrakinde)} · ${sayi(adet)} adet eklenmeden bitirildi.` }}>
      <p>{`${sayi(adet)} adet bu operasyonda sayılmamış kalır.`}</p>
    </GerekceliOnay>
  );
  if (gerekce === 'evet') return (
    <GerekceliOnay baslik="Hedefe ulaşılmadı" kapat={() => { gerekceYaz(null); }} onayEtiketi={`${sayi(adet)} say ve bitir`} simge="flag" devam={() => { gerekceYaz(null); say(); }}
      gecis={{ ...gecis, ayrinti: `${sayi(adet)} adet eklenerek bitirildi · ${sayi(hedefEksigi)} adet eksik.` }}>
      <p>{`${sayi(adet)} adet eklenince hedefe ${sayi(hedefEksigi)} adet kalır.`}</p>
    </GerekceliOnay>
  );
  return (
    <Pencere acik kapat={kapat} baslik={`${sayi(adet)} parça burada sayılmadı`} alt={<>
      <Dugme tur="ikincil" onClick={kapat} disabled={soru.gidiyor}>Vazgeç</Dugme>
      {eklemedenBiter ? <Dugme tur="ikincil" onClick={() => { gerekceYaz('hayir'); }} disabled={soru.gidiyor}>Hayır, eklemeden bitir</Dugme> : null}
      <Dugme tur="birincil" simge="check" yukleniyor={soru.gidiyor} onClick={() => { if (hedefEksigi > 0) gerekceYaz('evet'); else say(); }}>{`Evet, ${sayi(adet)} say ve bitir`}</Dugme>
    </>}>
      <div className="tc-ay1-eksik-sayim">
        <dl className="tc-ay1-bitir-ozet">
          <div><dt>Burada iyi</dt><dd className="tc-ay1-mono">{sayi(burada)}</dd></div>
          <div><dt>{`OP ${String(opNo)} işlenen`}</dt><dd className="tc-ay1-mono">{sayi(sonrakinde)}</dd></div>
          <div data-tur="eksik"><dt>Eksik</dt><dd className="tc-ay1-mono">{sayi(adet)}</dd></div>
        </dl>
        <p>{`OP ${String(opNo)} burada sayılmamış parça aldı. Eksik ${sayi(adet)} parça bu operasyondan geçti mi?`}</p>
        {eklemedenBiter ? null : <p>Geçmediyse iş bitirilemez (ayar gereği); ustabaşına haber verin.</p>}
        {soru.hata === null ? null : <Bant ton="hata" baslik="Bitirilmedi">{soru.hata}</Bant>}
      </div>
    </Pencere>
  );
}
