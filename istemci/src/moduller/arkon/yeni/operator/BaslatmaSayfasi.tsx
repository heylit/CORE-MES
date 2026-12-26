import type { ReactNode } from 'react';
import { KURAL_GECISI_GEREKCE_EN_AZ, KURAL_GECISI_GEREKCE_EN_COK } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { Bant, CokSatir, Dugme, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import { ilkEksik, type BaslatmaSorusu, type SoruHali } from './baslatma-sorulari.ts';
import { DUZELT_KILIDI_MS, useTusKilidi } from './tus-kilidi.ts';
import './baslatma-sayfasi.css';

const BASLIK: Readonly<Record<BaslatmaSorusu, string>> = { makine: 'Makine', talimat: 'Talimat', madde: 'Zorunlu maddeler', uyari: 'Uyarı', kart: 'Malzeme' };

// Başlatmadan önce birden çok soru varsa hepsi burada sorulur. Kayıtlar Başlat'a basınca yazılır; vazgeçince hiçbiri yazılmaz.
export function BaslatmaSayfasi({ no, parca, bolumler, hal, tamam, gerekceYaz, govde, eksikMaddeler, talimatlaraDon, hata, yaziliyor, kapat, baslat, etiket }: {
  no: string; parca: string; bolumler: readonly BaslatmaSorusu[]; hal: SoruHali;
  // Bölümün cevabı verildi mi: yanındaki işaret.
  tamam: (b: BaslatmaSorusu) => boolean;
  gerekceYaz: (g: string) => void;
  govde: Readonly<Record<'makine' | 'talimat' | 'uyari' | 'kart', ReactNode>>;
  eksikMaddeler: readonly { id: number; ad: string }[]; talimatlaraDon: () => void;
  hata: string | null; yaziliyor: boolean; kapat: () => void; baslat: () => void; etiket: string;
}) {
  // Büyük tuşa hızlı ikinci dokunuş sayfanın düğmesine düşmesin.
  const kilitli = useTusKilidi('basla', DUZELT_KILIDI_MS, true);
  const eksik = ilkEksik(hal);
  const uzunluk = hal.gerekce.trim().length;
  const madde = !hal.acik.has('madde') ? <p className="tc-ay1-soluk">Hepsi işaretlendi.</p> : (
    <>
      <ul className="tc-ay1-tl-eksik">{eksikMaddeler.map((x) => <li key={x.id}>{x.ad}</li>)}</ul>
      {hal.maddeKipi === 'durdur' ? <p>Maddeler işaretlenmeden iş başlamaz.</p>
        : hal.maddeKipi === 'gec' ? <p>Başlatırsanız eksik maddeler adımın geçmişine yazılır.</p> : (
          <CokSatir etiket="Eksik maddeyle başlatma gerekçesi" required rows={2} maxLength={KURAL_GECISI_GEREKCE_EN_COK} value={hal.gerekce} onChange={(e) => { gerekceYaz(e.target.value); }}
            ipucu={uzunluk >= KURAL_GECISI_GEREKCE_EN_AZ ? 'Gerekçe, adınız ve saat geçilen kurallar listesine yazılır.' : `${String(uzunluk)} / en az ${String(KURAL_GECISI_GEREKCE_EN_AZ)}`} />
        )}
      <Dugme tur="ikincil" simge="flag" onClick={talimatlaraDon}>Talimatlara dön</Dugme>
    </>
  );
  return (
    <Pencere acik kapat={() => { if (!kilitli) kapat(); }} baslik="Başlamadan önce" alt={(
      <>
        <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="play" yukleniyor={yaziliyor} disabled={eksik !== null} data-kilitli={kilitli || undefined} aria-disabled={kilitli || undefined}
          onClick={() => { if (!kilitli && !yaziliyor) baslat(); }}>{eksik ?? etiket}</Dugme>
      </>
    )}>
      <p className="tc-ay1-bs-is"><b>{no}</b> · {parca}</p>
      {hata === null ? null : <Bant ton="hata" baslik="Başlatılamadı">{hata} İş başlamadı; yazdıklarınız duruyor.</Bant>}
      {bolumler.map((b) => (
        <section key={b} className="tc-ay1-bs-bolum" aria-label={BASLIK[b]} data-tamam={tamam(b) ? '' : undefined} data-engel={b === 'madde' && hal.acik.has('madde') && hal.maddeKipi === 'durdur' ? '' : undefined}>
          <h3><Simge ad={tamam(b) ? 'check' : 'alert'} boyut="k" />{BASLIK[b]}<span className="tc-gizli-etiket">{tamam(b) ? ' · tamam' : ' · bekliyor'}</span></h3>
          {b === 'madde' ? madde : govde[b]}
        </section>
      ))}
    </Pencere>
  );
}
