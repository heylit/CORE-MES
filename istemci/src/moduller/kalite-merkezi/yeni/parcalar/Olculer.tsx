import { useState } from 'react';
import type { KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { DurumKutusu, Dugme, kisaParca, Rozet, Secim, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useStudyoParcasi } from '../../studyo/veri.ts';
import type { ParcaOzeti } from '../kurallar.ts';

type Resim = KmStudyoParcaCevabi['resimler'][number];
type Balon = Resim['balonlar'][number];
const SINIF_ADI = { CC: 'CC, emniyet', KK: 'KK, müşteri kritiği', SC: 'SC, önemli', IC: 'İç önemli' } as const;
const sinifi = (b: Balon): string => [b.sinif ? SINIF_ADI[b.sinif] : '', b.kritik ? 'Kritik' : ''].filter(Boolean).join(', ');
const sinir = (v: string | null): string | null => (v === null ? null : v.replace('.', ','));

const SUTUNLAR: readonly Sutun<Balon>[] = [
  { anahtar: 'no', baslik: 'Balon', hizala: 'sag', mono: true, siraDegeri: (b) => b.no, csv: (b) => b.no, hucre: (b) => b.no },
  { anahtar: 'olcu', baslik: 'Ölçü', csv: (b) => b.nominal, hucre: (b) => <strong>{b.nominal}</strong> },
  { anahtar: 'alt', baslik: 'Alt', hizala: 'sag', mono: true, csv: (b) => b.alt, hucre: (b) => sinir(b.alt) },
  { anahtar: 'ust', baslik: 'Üst', hizala: 'sag', mono: true, csv: (b) => b.ust, hucre: (b) => sinir(b.ust) },
  { anahtar: 'sinif', baslik: 'Sınıf', csv: sinifi, hucre: (b) => (sinifi(b) ? <Rozet ton="uyari">{sinifi(b)}</Rozet> : null) },
  { anahtar: 'alet', baslik: 'Ölçü aleti', csv: (b) => b.alet, hucre: (b) => b.alet },
  { anahtar: 'siklik', baslik: 'Sıklık', csv: (b) => b.siklik, hucre: (b) => b.siklik },
];
const resimAdi = (r: Resim): string => `${r.ad}${r.revizyon ? ` · Rev ${r.revizyon}` : ''}${r.eski === true ? ' (eski revizyon)' : ''}`;

interface Ozellikler { parca: ParcaOzeti; yazar: boolean; studyo: () => void }

// Parçanın resmi, modeli ve ölçüleri; ölçü resim üzerinde yazılır, burada okunur.
export function Olculer({ parca: p, yazar, studyo }: Ozellikler) {
  const no = p.meta?.malzemeNo ?? null;
  const sorgu = useStudyoParcasi(no);
  const [resimId, resimIdYaz] = useState<number | null>(null);
  const etkin = (sorgu.data?.resimler ?? []).filter((r) => r.aktif).sort((a, b) => Number(a.eski ?? false) - Number(b.eski ?? false) || b.balonlar.length - a.balonlar.length || b.id - a.id);
  const teknik = etkin.filter((r) => r.tur === 'resim'), modeller = etkin.filter((r) => r.tur === 'model');
  const resim = etkin.find((r) => r.id === resimId) ?? etkin[0];
  if (no !== null && sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (no !== null && sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  if (resim === undefined) {
    const merkezde = sorgu.data?.alinmamis ?? 0;
    return (
      <div className="tc-km1-sekme-ic">
        {p.cizim.length === 0 && (
          <DurumKutusu durum="bos" mesaj={merkezde > 0 ? `Çizim Merkezi’nde ${String(merkezde)} resim ya da model var; ölçüsü alınmadı.` : 'Bu parçanın resmi ve ölçüsü yok.'}>
            {yazar && <Dugme tur="birincil" simge={merkezde > 0 ? 'ruler' : 'upload'} onClick={studyo}>{merkezde > 0 ? 'Resimden ölçü al' : 'Resim ya da model yükle'}</Dugme>}
          </DurumKutusu>
        )}
        <EskiResimler parca={p} studyo={studyo} />
      </div>
    );
  }
  const kritik = resim.balonlar.filter((b) => b.kritik).length;
  return (
    <div className="tc-km1-sekme-ic">
      <div className="tc-km-u-ayir">
        <span>
          {resim.balonlar.length > 0 ? `${String(resim.balonlar.length)} ölçü, ${String(kritik)} kritik` : 'Resim var, ölçüsü girilmemiş.'}
          <span className="tc-km1-soluk"> · {teknik.length} resim, {modeller.length} 3D model</span>
        </span>
        <Dugme tur={yazar && resim.balonlar.length === 0 ? 'birincil' : 'ikincil'} simge={yazar ? 'edit' : 'cube'} onClick={studyo}>{!yazar ? 'Resmi aç' : resim.balonlar.length === 0 ? 'Resimden ölçü al' : 'Resim üzerinde düzenle'}</Dugme>
      </div>
      {etkin.length > 1
        ? <Secim etiket="Resim ya da model" value={String(resim.id)} onChange={(o) => { resimIdYaz(Number(o.target.value)); }} secenekler={etkin.map((r) => ({ deger: String(r.id), baslik: `${resimAdi(r)}${r.tur === 'model' ? ' · 3D' : ''}, ${String(r.balonlar.length)} ölçü` }))} />
        : <p className="tc-km1-soluk">{resimAdi(resim)}</p>}
      {resim.balonlar.length > 0 && (
        <Tablo<Balon> key={resim.id} etiket="Ölçüler" sutunlar={SUTUNLAR} satirlar={[...resim.balonlar].sort((a, b) => a.no - b.no)} satirAnahtari={(b) => b.id}
          kisa={(b, sutun) => ({ baslik: kisaParca(`${String(b.no)} · ${b.nominal}`, 'olcu'), rozet: sinifi(b) ? sutun('sinif') : null, satirlar: [[b.alt === null && b.ust === null ? null : kisaParca(`${sinir(b.alt) ?? '…'} – ${sinir(b.ust) ?? '…'}`, 'alt'), b.alet ? kisaParca(b.alet, 'alet') : null]] })} />
      )}
      <EskiResimler parca={p} studyo={studyo} />
    </div>
  );
}

// Eski uygulamadan gelen resim kayıtları; ölçüsü yalnız sayı olarak durur.
function EskiResimler({ parca: p, studyo }: { parca: ParcaOzeti; studyo: () => void }) {
  if (p.cizim.length === 0) return null;
  return (
    <section aria-label="Eski resim kayıtları">
      <h3 className="tc-km1-ara-baslik">Eski resim kayıtları</h3>
      <ul className="tc-km1-eski-resim">
        {p.cizim.map((d) => (
          <li key={d._id}>
            <Rozet ton={d.dosyaTip === 'step' ? 'bilgi' : 'pasif'}>{d.dosyaTip === 'step' ? '3D model' : 'Teknik resim'}</Rozet>
            <button type="button" className="tc-km1-baglanti" onClick={studyo}>{d.dosyaAdi || String(d.no ?? '')}</button>
            <span className="tc-km1-soluk">{d.rev ? `Rev ${d.rev} · ` : ''}{(d.balonlar ?? []).length} ölçü</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
