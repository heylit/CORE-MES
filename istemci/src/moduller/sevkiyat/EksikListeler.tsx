import { useState } from 'react';
import type { EksikListe, EksikListelerCevabi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import { Dugme, Pencere, Rozet } from '../../ortak/arayuz/index.ts';
import { tarihMetni } from './bicim.ts';
import { listeRozeti } from './kontrol-listesi.ts';
import { KontrolPenceresi } from './KontrolListesi.tsx';

// 4935: listesi eksik kalan teslimler. Kaliteye giden haber buraya açılır; teslimden sonra tamamlama da buradadır, çünkü teslim edilen durak
// Yükleme listesinden düşer, elle açılmış kalemsiz iş ise sevk talebi satırı değildir.
export function EksikListeler({ veri, yazar, kapat }: { veri: EksikListelerCevabi; yazar: boolean; kapat: () => void }) {
  const [acik, acikYaz] = useState<EksikListe | null>(null);
  const yer = (e: EksikListe) => e.yer || 'Firması yazılmamış sevk';
  return (
    <>
      <Pencere acik tur="yan" kapat={kapat} baslik="Kontrol listesi eksik teslimler">
        {veri.eksikler.length === 0 ? <p className="tc-sevkiyat-bos">Kontrol listesi eksik teslim yok.</p> : (
          <ul className="tc-sevkiyat-kl-eksikler" aria-label="Kontrol listesi eksik teslimler">
            {veri.eksikler.map((e) => {
              const r = listeRozeti(e);
              const doldurur = yazar && veri.maddeler.length > 0;
              return (
                <li key={e.anahtar}>
                  <span><b>{yer(e)}</b><small>{[tarihMetni(e.gun), ...e.goturenler.map((g) => (g === 'biz' ? 'bizim araç' : 'firma aldı')), e.irsaliyeler.length > 0 ? `irsaliye ${e.irsaliyeler.join(', ')}` : ''].filter(Boolean).join(' · ')}</small></span>
                  <Rozet ton={r.ton}>{r.metin}</Rozet>
                  {(doldurur || e.kayit !== null) && <Dugme simge="clipboard-check" aria-label={`${doldurur ? 'Listeyi tamamla' : 'Listeyi aç'}: ${yer(e)}`} onClick={() => acikYaz(e)}>{doldurur ? 'Listeyi tamamla' : 'Listeyi aç'}</Dugme>}
                </li>
              );
            })}
          </ul>
        )}
      </Pencere>
      {acik && <KontrolPenceresi baslik={yer(acik)} maddeler={veri.maddeler} hedef={{ isIdleri: acik.isIdleri, kalemIdleri: acik.kalemIdleri }} kayit={acik.kayit} yazar={yazar} kapat={() => acikYaz(null)} />}
    </>
  );
}
