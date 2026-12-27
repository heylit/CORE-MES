import { KM_CIDDIYETLER, type Ciddiyet } from '../../../../kalite-merkezi/disari.ts';
import { iadeMiktarMetni, iadeNedeni, iadeSonucu, type IadeLotu } from '#paylasilan/iade-beklentisi.ts';
import type { KararSecenegi } from './kurallar.ts';

// Şart için hazır cümleler (eldivenle yazmadan). Terminaller ayarı (2166-3) gelince oradan okunur; o zamana dek sabit örnek.
export const HAZIR_SARTLAR = ['Montajda seçilerek kullanılır', 'Müşteri sapma izniyle', 'Sonraki operasyonda düzeltilir'] as const;

// 4901: ölçüsü tam olmayan ilk parçanın onayında sık yazılan nedenler.
export const HAZIR_ONAY_NEDENLERI = ['Ölçü aleti kullanımda değil', 'Kalan ölçüler CMM sırasında', 'Müşteri sapma izniyle'] as const;

export interface Gerekce { ciddiyet: Ciddiyet; kusur: string | null; hazir: string | null; serbest: string; /** 4829: iade edilenin yenisi beklenir mi. */ yenisi: boolean }
export const bosGerekce = (): Gerekce => ({ ciddiyet: 'Majör', kusur: null, hazir: null, serbest: '', yenisi: true });

// Sunucuya giden tek not: seçilen kusur, hazır cümle ve yazılan metin (500 karakter sınırı sözleşmede).
export const gerekceNotu = (g: Gerekce): string => [g.kusur, g.hazir, g.serbest.trim()].filter(Boolean).join(' · ').slice(0, 500);

export function KararGerekcesi({ secenek, ilkParca = false, kurulMetni = null, kusurlar, gerekce, degistir, iade = null }: {
  // İlk parça kararı uygunsuzluk açmaz, ciddiyet sorulmaz; onayında kusur da yoktur.
  iade?: { lot: IadeLotu; hatali: string } | null; secenek: KararSecenegi; ilkParca?: boolean; /** 4877: seçilen ciddiyette kimlerin imzalayacağı ve kararın ne zaman uygulanacağı (hatalı parça kararı). */ kurulMetni?: ((c: Ciddiyet) => string) | null; kusurlar: readonly string[]; gerekce: Gerekce; degistir: (g: Gerekce) => void;
}) {
  const sart = secenek.deger === 'sartli_kabul';
  const ilkOnay = ilkParca && secenek.deger === 'onay';
  const hazirlar = sart ? HAZIR_SARTLAR : ilkOnay ? HAZIR_ONAY_NEDENLERI : [];
  const sonuc = iade === null ? null : iadeSonucu(iade.lot, iade.hatali);
  return (
    <div className="tc-kt-gerekce" aria-label={sart ? 'Şart' : 'Gerekçe'} role="group">
      {iade !== null && sonuc !== null ? (
        <div className="tc-kt-alan">
          <span className="tc-ay1-ust-yazi">Yenisi beklenir mi?</span>
          {sonuc.hal === 'sorulur' ? (
            <>
              <div className="tc-kt-segment" role="radiogroup" aria-label="Yenisi beklenir mi?">
                {([[true, 'Evet'], [false, 'Hayır']] as const).map(([d, ad]) => (
                  <button key={ad} type="button" role="radio" aria-checked={gerekce.yenisi === d} className="tc-kt-segment-tus" onClick={() => degistir({ ...gerekce, yenisi: d })}>{ad}</button>
                ))}
              </div>
              <small className="tc-ay1-soluk">{gerekce.yenisi ? `Siparişte ${iadeMiktarMetni(sonuc.beklenen, iade.lot.birim)} yeniden beklenir.` : 'Yeniden beklenmez; sonra gelen fazla sayılır.'} Sonradan değişmez.</small>
            </>
          ) : <small className="tc-ay1-soluk">{iadeNedeni(iade.lot, sonuc)}</small>}
        </div>
      ) : null}
      {ilkParca ? null : <div className="tc-kt-alan">
        <span className="tc-ay1-ust-yazi">Ciddiyet</span>
        <div className="tc-kt-segment" role="radiogroup" aria-label="Ciddiyet">
          {KM_CIDDIYETLER.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={gerekce.ciddiyet === c} className="tc-kt-segment-tus" onClick={() => degistir({ ...gerekce, ciddiyet: c })}>{c}</button>
          ))}
        </div>
        {kurulMetni ? <small className="tc-ay1-soluk">{kurulMetni(gerekce.ciddiyet)}</small> : null}
      </div>}
      {kusurlar.length && !ilkOnay ? (
        <div className="tc-kt-alan">
          <span className="tc-ay1-ust-yazi">Kusur</span>
          <div className="tc-kt-secmeler">
            {kusurlar.map((k) => (
              <button key={k} type="button" className="tc-kt-secme" data-ton="kotu" aria-pressed={gerekce.kusur === k}
                onClick={() => degistir({ ...gerekce, kusur: gerekce.kusur === k ? null : k })}>{k}</button>
            ))}
          </div>
        </div>
      ) : null}
      {hazirlar.length ? (
        <div className="tc-kt-alan">
          <span className="tc-ay1-ust-yazi">{sart ? 'Şart (zorunlu)' : 'Neden (zorunlu)'}</span>
          <div className="tc-kt-secmeler">
            {hazirlar.map((s) => (
              <button key={s} type="button" className="tc-kt-secme" aria-pressed={gerekce.hazir === s}
                onClick={() => degistir({ ...gerekce, hazir: gerekce.hazir === s ? null : s })}>{s}</button>
            ))}
          </div>
        </div>
      ) : null}
      <label className="tc-kt-alan">
        <span className="tc-ay1-ust-yazi">{sart ? 'Şart notu' : 'Not'}</span>
        <textarea className="tc-ay1-kalite-not" rows={2} maxLength={300} value={gerekce.serbest} aria-label={sart ? 'Şart notu' : 'Gerekçe notu'}
          onChange={(e) => degistir({ ...gerekce, serbest: e.target.value })} />
      </label>
    </div>
  );
}
