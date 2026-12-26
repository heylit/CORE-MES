import { useState } from 'react';
import { GIZLENDI } from '#paylasilan/sorun-degerleri.ts';
import type { SorunPaketi } from '#paylasilan/sozlesme/sorun.ts';
import { Bant, Dugme, DurumKutusu, IsaretKutusu, Pencere, panoyaYaz, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { metinIndir } from '../../ortak/veri/metin-indir.ts';
import { useSorunPaketi, useSorunPaketiAl } from './sorun-sorgusu.ts';

// Gizlenen yer göze çarpar: kişi neyin çıkarıldığını okurken görür.
const Metin = ({ metin }: { metin: string }) => (
  <pre className="tc-izleme-kod tc-sorun-paket">{metin.split(GIZLENDI).flatMap((p, i) => (i === 0 ? [p] : [<mark key={i}>{GIZLENDI}</mark>, p]))}</pre>
);

export function PaketPenceresi({ id, geri }: { id: number; geri: () => void }) {
  const [secim, secimYaz] = useState({ ileti: false, not: false });
  const { bildir } = useBildirim();
  const q = useSorunPaketi(id, secim);
  const al = useSorunPaketiAl(id);
  const ver = (teslim: (p: SorunPaketi) => Promise<void> | void) => {
    al.mutate(secim, { onSuccess: (p) => { void teslim(p); }, onError: (hata) => { bildir('hata', hataIletisi(hata, 'Paket alınamadı.')); } });
  };
  const kopyala = async (p: SorunPaketi) => {
    if (await panoyaYaz(p.metin)) bildir('tamam', 'Paket panoya kopyalandı.');
    else bildir('hata', 'Tarayıcı kopyalamaya izin vermedi. “İndir” ile alın.');
  };
  const indir = (p: SorunPaketi) => { metinIndir(p.dosyaAdi, p.metin); bildir('tamam', `${p.dosyaAdi} indirildi.`); };
  // Seçim değişince eski metin görünürken alınmaz: kişi okuduğunu alır.
  const hazir = q.data !== undefined && !q.isPlaceholderData && !q.isFetching && !al.isPending;
  const ekli = secim.ileti || secim.not;
  return (
    <Pencere acik kapat={geri} baslik={`Geliştirme paketi S-${String(id)}`} tur="yan" genis alt={(
      <div className="tc-sorun-dugmeler">
        <Dugme tur="ikincil" simge="chev-left" onClick={geri}>Soruna dön</Dugme>
        <Dugme tur="ikincil" simge="kopya" disabled={!hazir} onClick={() => { ver(kopyala); }}>Kopyala</Dugme>
        <Dugme tur="birincil" simge="download" disabled={!hazir} onClick={() => { ver(indir); }}>İndir</Dugme>
      </div>
    )}>
      {q.data === undefined ? (q.isError ? <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />) : (
        <div className="tc-sorun-ayrinti">
          <Bant ton={ekli ? 'uyari' : 'bilgi'} rol="note" baslik="Dosyada tam olarak aşağıdaki metin olur">
            {ekli ? 'Eklediğiniz metin dışında kişi adı, adres, parola ve kayıt numarası girmez.' : 'Kişi adı, adres, parola ve kayıt numarası girmez.'} Sistem dosyayı kimseye göndermez; düzeltmeyi yapacak kişiye siz verirsiniz.
          </Bant>
          {(q.data.ileti !== null || q.data.not !== null) && (
            <div className="tc-sorun-kutu" role="group" aria-label="İsterseniz ekleyin">
              <b>İsterseniz ekleyin</b>
              <p className="tc-sistem-soluk">Bu metinlerde firma, kişi ya da parça adı olabilir. Okuyun, sakınca yoksa işaretleyin.</p>
              {q.data.ileti !== null && <><IsaretKutusu etiket="Hata metni" checked={secim.ileti} onChange={(o) => { secimYaz({ ...secim, ileti: o.target.checked }); }} /><Metin metin={q.data.ileti} /></>}
              {q.data.not !== null && <><IsaretKutusu etiket="Not" checked={secim.not} onChange={(o) => { secimYaz({ ...secim, not: o.target.checked }); }} /><Metin metin={q.data.not} /></>}
            </div>
          )}
          <Metin metin={q.data.metin} />
        </div>
      )}
    </Pencere>
  );
}
