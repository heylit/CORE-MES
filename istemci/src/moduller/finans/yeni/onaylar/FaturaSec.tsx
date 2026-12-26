import { useCallback, useState, type ReactNode } from 'react';
import type { DuzenliFaturaAdayi } from '#paylasilan/sozlesme/finans.ts';
import { Dugme, Pencere } from '../../../../ortak/arayuz/index.ts';
import type { OdenenDuzenli } from '../akislar.ts';
import { kurusluMetin, tarih } from '../bicim.ts';
import { FaturaSecBaglami, type FaturaSec } from '../veri.ts';

type Secim = Awaited<ReturnType<FaturaSec>>;
interface Soru { adaylar: readonly DuzenliFaturaAdayi[]; odenen: OdenenDuzenli | null; cevapla: (s: Secim) => void }

export function FaturaSecSaglayici({ children }: { children: ReactNode }) {
  const [soru, soruYaz] = useState<Soru | null>(null);
  const sor = useCallback<FaturaSec>((adaylar, odenen) => new Promise((cevapla) => { soruYaz({ adaylar, odenen, cevapla }); }), []);
  return (
    <FaturaSecBaglami.Provider value={sor}>
      {children}
      {soru && <FaturaSecPenceresi adaylar={soru.adaylar} odenen={soru.odenen} cevapla={(s) => { soruYaz(null); soru.cevapla(s); }} />}
    </FaturaSecBaglami.Provider>
  );
}

const odendi = (a: DuzenliFaturaAdayi): boolean => Number(a.kalan) === 0;
const sonucu = (a: DuzenliFaturaAdayi, hesap: string | undefined): string => a.engel ?? (odendi(a) ? 'Zaten ödenmiş; bağlanır, hesaptan para çıkmaz.' : `Seçilirse ${hesap === undefined ? '' : `${hesap} hesabından `}${kurusluMetin(Number(a.kalan), a.paraBirimi)} ödenir.`);

// Hiçbiri önceden seçili gelmez: yanlış fatura ya da ikinci gider dokunuşla değil kararla yazılır.
function FaturaSecPenceresi({ adaylar, odenen, cevapla }: { adaylar: readonly DuzenliFaturaAdayi[]; odenen: OdenenDuzenli | null; cevapla: (s: Secim) => void }) {
  const [secili, seciliYaz] = useState<number | 'ayri' | null>(null);
  const fatura = adaylar.find((a) => a.id === secili) ?? null;
  const secenek = (deger: number | 'ayri', icerik: ReactNode, tutar: string | null, kapali: boolean) => (
    <label key={deger} className="tc-fy-fatura" data-kapali={kapali || undefined}>
      <input type="radio" name="tc-duzenli-fatura" checked={secili === deger} disabled={kapali} onChange={() => { seciliYaz(deger); }} />
      <span>{icerik}</span>
      {tutar !== null && <b className="tc-fy-tutar">{tutar}</b>}
    </label>
  );
  return (
    <Pencere
      acik
      kapat={() => { cevapla(null); }}
      baslik="Bu ödemenin faturası kayıtlı mı?"
      alt={(
        <>
          <Dugme onClick={() => { cevapla(null); }} data-ilk-odak>Geri dön</Dugme>
          <Dugme tur="birincil" disabled={secili === null} onClick={() => { cevapla(secili === 'ayri' ? 'ayri' : fatura); }}>
            {secili === 'ayri' ? 'Ayrı gider yaz' : fatura && odendi(fatura) ? 'Faturaya bağla' : 'Faturayı öde ve bağla'}
          </Dugme>
        </>
      )}
    >
      <div className="tc-fo-iste">
        {odenen && (
          <p className="tc-fy-satir tc-fy-odenen">
            <span><b>{odenen.ad}</b>{odenen.firma !== null && <small>{odenen.firma}</small>}</span>
            <span><b className="tc-fy-tutar">{kurusluMetin(odenen.tutar, odenen.paraBirimi)}</b>{odenen.kdvli && <small>KDV dahil</small>}</span>
          </p>
        )}
        <p>Faturası buradaysa onu seçin. Ayrı gider yazarsanız aynı gider iki kez kaydedilir.</p>
        <fieldset className="tc-fy-faturalar">
          <legend>Hangi fatura?</legend>
          {adaylar.map((a) => secenek(a.id, (
            <><b>{a.belgeNo ?? 'Numarasız'}</b> <small>{tarih(a.belgeTarihi)}{a.aciklama !== null && ` · ${a.aciklama}`}</small><small>{sonucu(a, odenen?.hesap)}</small></>
          ), kurusluMetin(Number(a.toplam), a.paraBirimi), a.engel !== null))}
          {secenek('ayri', <><b>Hiçbiri, ayrı bir gider</b> <small>{odenen ? `Yeni gider açılır, ${odenen.hesap} hesabından ${kurusluMetin(odenen.tutar, odenen.paraBirimi)} ödenir.` : 'Bu ödeme için yeni gider kaydı açılır.'}</small></>, null, false)}
        </fieldset>
      </div>
    </Pencere>
  );
}
