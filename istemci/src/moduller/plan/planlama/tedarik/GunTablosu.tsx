import { useMemo } from 'react';
import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import { kovaBasi } from '../malzeme/kurallar.ts';
import { aralikGunleri, gunlukTuketim } from '../malzeme/toplu-talep.ts';
import { gunYaz } from '../siparis/kurallar.ts';
import type { TedarikVerisi } from './kanca.ts';
import { fasoncuGunleri, miktarYaz, type TedarikKaydi } from './kurallar.ts';

const GUN_SAYISI = 14;
const ESIK = 1e-9;

// Önümüzdeki 14 gün: malzemede o gün gereken miktar, fasonda o gün fasoncuda olan iş sayısı.
export function GunTablosu({ l, v, acik, ac, fasoncuAc }: { l: readonly TedarikKaydi[]; v: TedarikVerisi; acik: string | null; ac: (id: string) => void; fasoncuAc: (ad: string) => void }) {
  const { d, D, fason, simdi, bugun, yer, talepler } = v; const taban = d?.taban ?? null;
  const t = useMemo(() => {
    if (d === null || taban === null) return null;
    const bas = kovaBasi(taban, 'gun', simdi); const bit = bas + (GUN_SAYISI - 1) * 24; const gunler = aralikGunleri(taban, bas, bit);
    return {
      gunler, malzeme: gunlukTuketim({ satirlar: d.plan.satirlar, taban, simdi, bas, bit, stok: d.stok, talep: (k) => talepler?.get(k) ?? 0 }).satirlar,
      fasoncu: fasoncuGunleri(D, fason, gunler, bugun, yer),
    };
  }, [d, taban, D, fason, simdi, bugun, yer, talepler]);
  if (t === null || d === null) return <DurumKutusu durum="bos" mesaj="Günlük görünüm plandan çıkar. Planı Kokpit'te kurunca burada görünür." />;
  const gorunen = new Set(l.map((x) => x.id)); const gorunenFasoncu = new Set(l.flatMap((x) => (x.f === undefined ? [] : [x.f.f.r.m])));
  const malzeme = t.malzeme.filter((s) => gorunen.has(`m:${s.kod}`)); const fasoncu = t.fasoncu.filter((f) => gorunenFasoncu.has(f.id) && f.gunler.size > 0);
  if (malzeme.length === 0 && fasoncu.length === 0) return <DurumKutusu durum="bos" mesaj="Bu listede önümüzdeki 14 günde gereken malzeme ya da fasoncuda iş yok." />;
  return (
    <>
      <ul className="tc-ypt-aciklama">
        {malzeme.length > 0 && <li><b>Malzeme:</b> o gün gereken miktar. <i data-kd="4">Kırmızı</i> günde en az bir işe malzeme yetmiyor.</li>}
        {fasoncu.length > 0 && <li><b>Fasoncu:</b> o gün orada olan iş sayısı. <i data-kd="3">Turuncu</i> günde geliş günü girilmemiş iş var ya da fasoncunun sınırı aşılıyor.</li>}
      </ul>
      <div className="tc-ypt-kap" tabIndex={0} role="group" aria-label="14 günlük görünüm">
        <table className="tc-ypt-gunler">
          <thead><tr><th>Malzeme ve fasoncu</th>{t.gunler.map((g, i) => <th key={g} data-bugun={i === 0 ? '' : undefined}>{gunYaz(D, g).split(' ').map((p) => <span key={p}>{p}</span>)}</th>)}</tr></thead>
          <tbody>
            {malzeme.map((s) => {
              const ad = d.kod(s.kod); const id = `m:${s.kod}`;
              return (
                <tr key={id}>
                  <th scope="row"><button type="button" data-acik={id === acik ? '' : undefined} onClick={() => { ac(id); }}>{ad} <small>{d.birim(s.kod)}</small></button></th>
                  {t.gunler.map((g) => {
                    const h = s.gunler.get(g);
                    if (h === undefined || h.tuketim <= ESIK) return <td key={g} />;
                    const not = h.eksik > ESIK ? `${miktarYaz(d, h.eksik, s.kod)} eksik` : 'yeterli';
                    return <td key={g}><button type="button" data-kd={h.eksik > ESIK ? 4 : 1} title={not} aria-label={`${ad}, ${gunYaz(D, g)}: ${miktarYaz(d, h.tuketim, s.kod)} gerekli, ${not}`} onClick={() => { ac(id); }}>{Math.ceil(h.tuketim - ESIK).toLocaleString('tr-TR')}</button></td>;
                  })}
                </tr>
              );
            })}
            {fasoncu.map((f) => (
              <tr key={f.id}>
                <th scope="row"><button type="button" onClick={() => { fasoncuAc(f.ad); }}>{f.ad} <small>{f.sinir === null ? 'fasoncudaki iş' : `fasoncudaki iş, en çok ${String(f.sinir)}`}</small></button></th>
                {t.gunler.map((g) => {
                  const h = f.gunler.get(g);
                  if (h === undefined) return <td key={g} />;
                  const not = [h.gunsuz ? 'geliş günü girilmemiş iş var' : '', h.sinirAsildi ? `sınırı ${String(f.sinir)} iş, aşılıyor` : ''].filter(Boolean).join('; ');
                  return <td key={g}><button type="button" data-kd={not === '' ? 1 : 3} title={not === '' ? undefined : not} aria-label={`${f.ad}, ${gunYaz(D, g)}: ${String(h.isler.length)} iş${not === '' ? '' : `, ${not}`}`} onClick={() => { fasoncuAc(f.ad); }}>{h.isler.length}</button></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
