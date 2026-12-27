import type { KokpitModeli } from './kurallar.ts';
import { Acilir } from './Acilir.tsx';
import { cakismaYazisi, type KisiCakismasi as Cakisma } from './kisi-cakismasi.ts';

// 5291 b: "Aynı kişi iki işte" uyarısı, personel kısıtı çipinin yerinde (ikisi aynı anda çıkmaz: bu yalnız kısıt açıkken hesaplanır). Yalnız haber
// verir: planı değiştirmez, canlıya almayı durdurmaz. Satır işi planda gösterir; planlamacı işi taşıyınca satır kendiliğinden kalkar.
export function KisiCakismasi({ l, m, zaman, emirKisa, kilitli, goster }: {
  l: readonly Cakisma[];
  m: Pick<KokpitModeli, 'isler' | 'emirler' | 'tezgahlar'>;
  zaman: (t: number) => string;
  emirKisa: (no: string) => string;
  kilitli: boolean;
  goster: (emirId: string, isId: string) => void;
}) {
  if (l.length === 0) return null;
  const isAdi = (id: string): string => {
    const is = m.isler[id];
    if (is === undefined) return id;
    const no = m.emirler.find((e) => e.id === is.job)?.no ?? is.job;
    return `${m.tezgahlar.find((t) => t.id === is.m)?.kod ?? is.m} (${emirKisa(no)} ${is.ad})`;
  };
  return (
    <Acilir sinif="tc-pyq-kisi-cakisma" simge="alert" disabled={kilitli} etiket={`Aynı kişi iki işte: ${String(l.length)} çakışma. Plan bu saatlerde aynı kişiye birden çok iş veriyor.`}
      ad={<><span className="tc-pyq-cakisma-uzun">Aynı kişi iki işte</span><span className="tc-pyq-cakisma-kisa">Kişi çakışması</span></>} ek={<b className="tc-pyq-suz-say">{l.length}</b>}>
      {(kapat) => l.map((x) => {
        const y = cakismaYazisi(x, zaman, isAdi), son = x.isler.at(-1) ?? '';
        return (
          <button type="button" key={x.isler.join('|')} role="menuitem" data-cakisma="" title="İşi planda göster" onClick={() => { const is = m.isler[son]; kapat(); if (is !== undefined) goster(is.job, son); }}>
            <span><b>{y.saat}</b>{y.isler}<small>{y.neden}</small></span>
          </button>
        );
      })}
    </Acilir>
  );
}
