import type { OkutCozCevabi, RefakatPartisi, Teslim, TeslimAlGovdesi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Simge } from '../../ortak/arayuz/index.ts';
import { useKontrol } from './kontrol.tsx';
import { korumaliPost, useStokKomutu } from './ortak.tsx';
import { usePaneldenGit } from './panelden-git.ts';
import { teslimAlIsi } from './sepet-satirlari.tsx';
import './uretim-lotu.css';

type Secenekler = NonNullable<Extract<OkutCozCevabi, { tur: 'malzeme' }>['lotSecenekleri']>;

// 4620 D4b (ön izleme tur 3 A): üretim lotu kartı okutulunca üç eşit seçenek. Uymayan kapalıdır, nedeni altında yazar; açık olanın
// altında ne olacağı. Önerilen (bugünkü ana eylem) ince birincil vurgu alır (Arayüz D4b). Teslim et Okut akışını "nereye" adımına alır.
// yalnizIs (5417): teslim kararını kartın kendisi veriyorsa yalnız "İş emri" kalır.
export function LotSecenekleri({ s, r, gelen, teslimEt, isAdresi, yalnizIs = false }: { s: Secenekler; r: RefakatPartisi; gelen: Teslim | null; teslimEt: (() => void) | null; isAdresi?: string; yalnizIs?: boolean }) {
  const git = usePaneldenGit();
  const al = useStokKomutu(({ id, ...g }: { id: number } & TeslimAlGovdesi) => korumaliPost<TeslimCevabi>(`/stok/teslimler/${id}/teslim-al`, g), 'Lot teslim alındı.');
  const kontrol = useKontrol({ baslik: 'Teslim alıyor musunuz?', dugme: 'Teslim al', isler: gelen ? [teslimAlIsi(gelen, gelen.miktar, (g) => al.komut.mutateAsync({ id: gelen.id, ...g }))] : [] });
  const satirlar = [
    { anahtar: 'is-emri', ad: 'İş emri', simge: 'play' as const, x: s.isEmri, git: () => git(isAdresi ?? `/uretim-terminali?emir=${String(r.uretimEmriId)}&kart=${String(r.id)}`) },
    { anahtar: 'teslim-et', ad: 'Teslim et', simge: 'truck' as const, x: teslimEt === null && s.teslimEt.acik ? { acik: false, metin: 'Teslim et bu ekranda yok; Okut ile gönderin.' } : s.teslimEt, git: () => teslimEt?.() },
    { anahtar: 'teslim-al', ad: 'Teslim al', simge: 'download' as const, x: s.teslimAl, git: () => { if (gelen) kontrol.sor(); } },
  ].filter((x) => !yalnizIs || x.anahtar === 'is-emri');
  return (
    <div className="tc-ulot-secenek-kap">
      <div className="tc-ulot-secenekler" role="group" aria-label="Malzeme kartı ile ne yapılacak">
        {satirlar.map((x) => (
          <button key={x.anahtar} type="button" className="tc-ulot-secenek" disabled={!x.x.acik || (x.anahtar === 'teslim-al' && al.komut.isPending)}
            {...(x.x.acik && s.onerilen === x.anahtar ? { 'data-onerilen': '' } : {})} aria-describedby={`ulot-${x.anahtar}-${String(r.id)}`} onClick={x.git}>
            <Simge ad={x.simge} boyut="b" />
            <strong>{x.ad}</strong>
            <span id={`ulot-${x.anahtar}-${String(r.id)}`}>{x.x.metin}</span>
          </button>
        ))}
      </div>
      {kontrol.pencere}
      {al.onayPenceresi}
    </div>
  );
}
