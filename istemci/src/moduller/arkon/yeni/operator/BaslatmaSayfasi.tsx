import { useRef, type ReactNode } from 'react';
import { KURAL_GECISI_GEREKCE_EN_AZ, KURAL_GECISI_GEREKCE_EN_COK } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { CokSatir, Dugme, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import { bolumTamam, eksikMetni, ilkEksik, type BaslatmaSorusu, type SoruHali } from './baslatma-sorulari.ts';
import { DUZELT_KILIDI_MS, useTusKilidi } from './tus-kilidi.ts';
import './baslatma-sayfasi.css';

const BASLIK: Readonly<Record<BaslatmaSorusu, string>> = { makine: 'Makine', talimat: 'Talimat', madde: 'Zorunlu maddeler', uyari: 'Uyarı', kart: 'Malzeme' };

// Cevaplanan bölüm tek satıra iner: cevabı ve varsa değiştirmesi.
export interface BolumOzeti { metin: string; degistir?: (() => void) | undefined }

// Başlatmadan önce birden çok soru varsa hepsi burada sorulur. Kayıtlar Başlat'a basınca yazılır; vazgeçince hiçbiri yazılmaz.
export function BaslatmaSayfasi({ no, parca, bolumler, acilan, hal, ozet, gerekceYaz, govde, eksikMaddeler, talimatlaraDon, hata, yaziliyor, kapat, baslat, etiket }: {
  no: string; parca: string; bolumler: readonly BaslatmaSorusu[]; hal: SoruHali;
  // Cevaplandığı hâlde değiştirilmek için açılan bölüm.
  acilan: BaslatmaSorusu | null;
  ozet: Readonly<Record<BaslatmaSorusu, BolumOzeti>>;
  gerekceYaz: (g: string) => void;
  govde: Readonly<Record<'makine' | 'talimat' | 'uyari' | 'kart', ReactNode>>;
  eksikMaddeler: readonly { id: number; ad: string }[]; talimatlaraDon: () => void;
  hata: string | null; yaziliyor: boolean; kapat: () => void; baslat: () => void; etiket: string;
}) {
  // Büyük tuşa hızlı ikinci dokunuş sayfanın düğmesine düşmesin.
  const kilitli = useTusKilidi('basla', DUZELT_KILIDI_MS, true);
  const bolumYeri = useRef(new Map<BaslatmaSorusu, HTMLElement>());
  const eksik = hal.engel === null ? ilkEksik(hal) : null;
  const eksigeGit = (b: BaslatmaSorusu) => {
    const yer = bolumYeri.current.get(b);
    yer?.scrollIntoView({ block: 'start' });
    yer?.querySelector<HTMLElement>('textarea, button, input')?.focus({ preventScroll: true });
  };
  const madde = (
    <>
      <ul className="tc-ay1-tl-eksik">{eksikMaddeler.map((x) => <li key={x.id}>{x.ad}</li>)}</ul>
      {hal.maddeKipi === 'durdur' ? <p>Maddeler işaretlenmeden iş başlamaz.</p>
        : hal.maddeKipi === 'gec' ? <p>Başlatırsanız eksik maddeler adımın geçmişine yazılır.</p> : (
          <CokSatir etiket="Eksik maddeyle başlatma gerekçesi" required rows={2} maxLength={KURAL_GECISI_GEREKCE_EN_COK} value={hal.gerekce} onChange={(e) => { gerekceYaz(e.target.value); }}
            ipucu={bolumTamam('madde', hal) ? 'Gerekçe, adınız ve saat geçilen kurallar listesine yazılır.' : `En az ${String(KURAL_GECISI_GEREKCE_EN_AZ)} harf`} />
        )}
      <Dugme tur="ikincil" simge="flag" onClick={talimatlaraDon}>Talimatlara dön</Dugme>
    </>
  );
  return (
    <Pencere acik kapat={() => { if (!kilitli) kapat(); }} baslik="Başlamadan önce" alt={(
      <>
        {hata === null ? null : <p role="alert" className="tc-ay1-bs-hata"><Simge ad="alert" boyut="k" /><span><b>Başlatılamadı.</b> {hata} İş başlamadı; yazdıklarınız duruyor.</span></p>}
        <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
        {eksik !== null ? <Dugme tur="ikincil" data-eksik="" onClick={() => { if (eksik === 'madde' && hal.maddeKipi === 'durdur') talimatlaraDon(); else eksigeGit(eksik); }}>{eksikMetni(eksik, hal)}</Dugme> : (
          <Dugme tur="birincil" simge="play" yukleniyor={yaziliyor} disabled={hal.engel !== null} data-kilitli={kilitli || undefined} aria-disabled={kilitli || undefined}
            onClick={() => { if (!kilitli && !yaziliyor) baslat(); }}>{hal.engel ?? etiket}</Dugme>
        )}
      </>
    )}>
      <p className="tc-ay1-bs-is"><b>{no}</b> · {parca}</p>
      {bolumler.map((b) => {
        const tamam = bolumTamam(b, hal);
        // Gerekçe yazılırken bölüm kapanmaz; yalnız maddeler işaretlenince iner.
        const kisa = tamam && acilan !== b && (b !== 'madde' || !hal.acik.has('madde'));
        const engel = b === 'madde' && !tamam && hal.maddeKipi === 'durdur';
        return (
          <section key={b} ref={(e) => { if (e === null) bolumYeri.current.delete(b); else bolumYeri.current.set(b, e); }} className="tc-ay1-bs-bolum" aria-label={BASLIK[b]} data-tamam={tamam ? '' : undefined} data-engel={engel ? '' : undefined}>
            <div className="tc-ay1-bs-baslik">
              <h3><Simge ad={tamam ? 'check' : engel ? 'alert' : 'daire'} boyut="k" />{BASLIK[b]}<span className="tc-gizli-etiket">{tamam ? ' · tamam' : ' · bekliyor'}</span></h3>
              {kisa ? <span>{ozet[b].metin}</span> : null}
              {kisa && ozet[b].degistir ? <Dugme tur="ikincil" onClick={ozet[b].degistir}>Değiştir</Dugme> : null}
            </div>
            {kisa ? null : b === 'madde' ? madde : govde[b]}
          </section>
        );
      })}
    </Pencere>
  );
}
