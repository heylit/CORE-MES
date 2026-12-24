import { useState } from 'react';
import type { SablonIcerigi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { CokSatir, Dugme, Girdi, Pencere } from '../../ortak/arayuz/index.ts';
import { farkOzeti, siradakiRevNo, tarihMetni } from './gorunum.ts';
import { useRevizyon } from './veri.ts';

export interface YayimBilgisi { revNo: string; revTarihi: string; ozet: string }

// İlk yayımdan sonraki her sürüm neyin değiştiğini söyler; yazı farktan gelir, yayımlayan düzeltir.
export function YayimPenceresi({ taban, icerik, bugun, bekliyor, hata, yayimla, kapat }: {
  taban: SablonTasarimCevabi | null; icerik: SablonIcerigi; bugun: string; bekliyor: boolean; hata: string | null; yayimla: (y: YayimBilgisi) => void; kapat: () => void;
}) {
  const son = taban?.revizyonlar[0] ?? null;
  const onceki = useRevizyon(taban?.id ?? 0, son?.id ?? null);
  const [rev, revYaz] = useState({ revNo: son === null ? taban?.asil?.asilRevNo ?? '' : siradakiRevNo(taban?.revizyonlar ?? []), revTarihi: son === null ? taban?.asil?.asilRevTarihi ?? '' : bugun });
  const [yazilan, yazilanYaz] = useState<string | null>(null);
  const onerilen = son === null ? 'İlk yayın' : onceki.data === undefined ? '' : farkOzeti(onceki.data.icerik, icerik);
  const ozet = yazilan ?? onerilen;
  const eksik = rev.revNo.trim() === '' || rev.revTarihi === '' || ozet.trim() === '';
  return (
    <Pencere acik kapat={kapat} baslik="Yeni sürüm yayımlansın mı?"
      alt={<Dugme tur="birincil" simge="check" disabled={eksik || bekliyor} yukleniyor={bekliyor} onClick={() => yayimla({ ...rev, ozet })}>Yayımla</Dugme>}>
      <div className="tc-frm-yigin">
        {hata !== null && <p className="tc-frm-hata" role="alert">{hata}</p>}
        <div className="tc-frm-rev">
          <Girdi etiket="Rev no" required maxLength={10} value={rev.revNo} onChange={(e) => revYaz({ ...rev, revNo: e.target.value })} />
          <Girdi etiket="Rev tarihi" type="date" required value={rev.revTarihi} onChange={(e) => revYaz({ ...rev, revTarihi: e.target.value })} />
        </div>
        <CokSatir etiket="Ne değişti" required rows={3} maxLength={500} value={ozet} onChange={(e) => yazilanYaz(e.target.value)}
          ipucu={son === null ? 'Kâğıttaki revizyon no ya da tarihi yok; ikisini de yazın.' : onceki.isLoading ? 'Son sürümle karşılaştırılıyor.' : 'Son sürümle farktan yazıldı; düzeltebilirsiniz.'} />
        {son !== null && <p className="tc-frm-soluk">{`Doldurulmuş ve açık formlar Rev ${son.revNo} (${tarihMetni(son.revTarihi)}) hâliyle kalır.`}</p>}
      </div>
    </Pencere>
  );
}
