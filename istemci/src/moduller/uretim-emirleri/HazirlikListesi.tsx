import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { AdimMatrisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DurumKutusu } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import type { MatrisEmri } from './adim-matrisi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { listeGruplari } from './hazirlik-listesi.ts';
import './hazirlik-listesi.css';

// 4292: Hazırlık listesi. Açık adımların hazırlık maddeleri tek tabloda (satır adım, sütun madde). Görme Adım Durumu yetkisiyle,
// yazma aynı uçlarla; ayrı yetki yoktur.
export function HazirlikListesi() {
  const veri = useQuery({ queryKey: anahtarlar.adimMatrisi(false), queryFn: () => api.get<AdimMatrisiCevabi>('/adimli-emirler/adim-matrisi') });
  const emirler = useMemo(() => veri.data?.emirler ?? [], [veri.data]);
  const gruplar = useMemo(() => listeGruplari(emirler), [emirler]);
  const adimSayisi = gruplar.reduce((t, g) => t + g.kalemler.length, 0);
  const emirBasligi = (e: MatrisEmri) => (
    <span className="tc-hl-emir">
      <Link to={`/uretim-emirleri/${String(e.emirId)}`}>{e.emirNo}</Link>
      <span>{e.urun.kod} {e.urun.ad}</span>
      {e.teslim !== null && <span className="tc-hl-teslim">Teslim {tarihMetni(e.teslim)}</span>}
    </span>
  );
  return (
    <div className="tc-hl-kok">
      <div className="tc-hl-arac">
        <p className="tc-hl-sayac" role="status">{veri.isPending ? 'Yükleniyor' : `${String(adimSayisi)} adım`}</p>
      </div>
      {veri.isPending && <DurumKutusu durum="yukleniyor" />}
      {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Hazırlık listesi alınamadı.')} yenile={() => { void veri.refetch(); }} />}
      {veri.data && (gruplar.length === 0 ? <DurumKutusu durum="bos" mesaj="Açık adım yok." /> : (
        <div className="tc-hl-kap">
          <table className="tc-hl-tablo" aria-label="Hazırlık listesi">
            <thead><tr><th scope="col" className="tc-hl-adim-bas">Adım</th></tr></thead>
            {gruplar.map((g) => (
              <tbody key={g.emir.emirId}>
                <tr className="tc-hl-grup"><th scope="rowgroup">{emirBasligi(g.emir)}</th></tr>
                {g.kalemler.map((k) => (
                  <tr key={k.anahtar}><th scope="row" className="tc-hl-adim"><b>OP {k.adim.opNo}</b> {k.adim.ad}</th></tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      ))}
    </div>
  );
}
