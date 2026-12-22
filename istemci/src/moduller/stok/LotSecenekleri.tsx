import { useNavigate } from 'react-router-dom';
import type { OkutCozCevabi, RefakatPartisi, Teslim, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useStokKomutu } from './ortak.tsx';
import './uretim-lotu.css';

type Secenekler = NonNullable<Extract<OkutCozCevabi, { tur: 'malzeme' }>['lotSecenekleri']>;

// 4620 D4b (ön izleme tur 3 A): üretim lotu kartı okutulunca üç eşit seçenek. Uymayan kapalıdır, nedeni altında yazar; açık olanın
// altında ne olacağı. Önerilen (bugünkü ana eylem) ince birincil vurgu alır (Arayüz D4b). Teslim et Okut akışını "nereye" adımına alır.
export function LotSecenekleri({ s, r, gelen, teslimEt, isAdresi }: { s: Secenekler; r: RefakatPartisi; gelen: Teslim | null; teslimEt: (() => void) | null; isAdresi?: string }) {
  const yonlendir = useNavigate();
  const al = useStokKomutu((t: Teslim) => api.post<TeslimCevabi>(`/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar }), 'Lot teslim alındı.');
  const satirlar = [
    { anahtar: 'is-emri', ad: 'İş emri', simge: 'play' as const, x: s.isEmri, git: () => { void yonlendir(isAdresi ?? `/uretim-terminali?emir=${String(r.uretimEmriId)}&kart=${String(r.id)}`); } },
    { anahtar: 'teslim-et', ad: 'Teslim et', simge: 'truck' as const, x: teslimEt === null && s.teslimEt.acik ? { acik: false, metin: 'Teslim et bu ekranda yok; Okut ile gönderin.' } : s.teslimEt, git: () => teslimEt?.() },
    { anahtar: 'teslim-al', ad: 'Teslim al', simge: 'download' as const, x: s.teslimAl, git: () => { if (gelen) al.komut.mutate(gelen); } },
  ];
  return (
    <div className="tc-ulot-secenek-kap">
      <div className="tc-ulot-secenekler" role="group" aria-label="Refakat kartı ile ne yapılacak">
        {satirlar.map((x) => (
          <button key={x.anahtar} type="button" className="tc-ulot-secenek" disabled={!x.x.acik || (x.anahtar === 'teslim-al' && al.komut.isPending)}
            {...(x.x.acik && s.onerilen === x.anahtar ? { 'data-onerilen': '' } : {})} aria-describedby={`ulot-${x.anahtar}-${String(r.id)}`} onClick={x.git}>
            <Simge ad={x.simge} boyut="b" />
            <strong>{x.ad}</strong>
            <span id={`ulot-${x.anahtar}-${String(r.id)}`}>{x.x.metin}</span>
          </button>
        ))}
      </div>
      {al.onayPenceresi}
    </div>
  );
}
