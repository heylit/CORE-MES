import { TAKVIM_SIPARISTEN_ONCE, siparistenOnceSatirlar, takvimTermini } from '#paylasilan/teslim-takvimi.ts';
import { Dugme, Girdi, Rozet } from '../../ortak/arayuz/index.ts';
import { belirsizSayi, sayiGirdisi, tarihMetni } from './gorunum.ts';

// 4323 a: kalemin teslim takvimi (adet + termin). Boş takvim = tek termin. id kayıtlı satırdır ve kayıtta geri gider: emre bağlı satır
// kimliğiyle yerinde yazılır (Risk d1). Adet kartın birimindedir.
export interface TakvimDegeri { anahtar: number; id: number | null; adet: string; termin: string }
let takvimSayaci = 0;
export const takvimAnahtari = (): number => ++takvimSayaci;

const gecerliSatirlar = (l: readonly TakvimDegeri[]) => l.filter((t) => t.termin !== '' && t.adet.trim() !== '' && !belirsizSayi(t.adet))
  .map((t) => ({ adet: sayiGirdisi(t.adet), termin: t.termin }));
// 4423: uyarılı takvim (sipariş tarihinden önceki gün) kalem ayrıntısını açık getirir.
export const takvimdeErkenGun = (siparisTarihi: string, l: readonly TakvimDegeri[]): boolean =>
  siparistenOnceSatirlar(siparisTarihi, l.map((t) => ({ adet: '1', termin: t.termin === '' ? siparisTarihi : t.termin }))).length > 0;
export const takvimKalemTermini = (l: readonly TakvimDegeri[]): string | null => takvimTermini(gecerliSatirlar(l));

interface Ozellikler {
  kalem: number;
  takvim: TakvimDegeri[];
  // Kalem miktarı kartın biriminde (sipariş birimi seçildiyse çevrilmiş); boşsa null.
  hedef: number | null;
  birim: string | null;
  baslangicTermini: string;
  siparisTarihi: string;
  // Onaylı ya da emre bağlı kalem: satır eklenmez, silinmez. Emre bağlı taslakta yalnız günler, onaylının yeni sürümünde yalnız adetler değişir.
  kilitli: boolean;
  yalnizAdet: boolean;
  uret: boolean;
  hata: string | undefined;
  satirHatasi: (sira: number) => string | undefined;
  degistir: (takvim: TakvimDegeri[]) => void;
}

const sayi = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
// Bölünen adetlerin kalem miktarını tutup tutmadığı; teslimlerde ve partilerde aynı.
export const ToplamRozeti = ({ toplam, hedef }: { toplam: number; hedef: number }) => (
  <Rozet ton={Math.abs(toplam - hedef) < 0.0005 ? 'tamam' : 'uyari'} gorunum="cizgi">{`Toplam ${sayi(toplam)} / ${sayi(hedef)}`}</Rozet>
);

export function TeslimTakvimi({ kalem, takvim, hedef, birim, baslangicTermini, siparisTarihi, kilitli, yalnizAdet, uret, hata, satirHatasi, degistir }: Ozellikler) {
  const etiket = `Kalem ${kalem} teslim takvimi`;
  if (takvim.length === 0) {
    if (kilitli) return null;
    return (
      <div className="tc-sp-kalem-cesit" aria-label={etiket}>
        <span className="tc-sp-parti-bos">Tek termin. Kalem farklı günlerde teslim edilecekse takvim ekleyin.</span>
        <span>
          <Dugme simge="calendar" onClick={() => degistir([
            { anahtar: takvimAnahtari(), id: null, adet: hedef === null ? '' : String(hedef), termin: baslangicTermini },
            { anahtar: takvimAnahtari(), id: null, adet: '', termin: '' },
          ])}>Teslim takvimi</Dugme>
        </span>
      </div>
    );
  }
  const yaz = (i: number, yama: Partial<TakvimDegeri>) => degistir(takvim.map((t, j) => (j === i ? { ...t, ...yama } : t)));
  const toplam = takvim.reduce((t, x) => t + (x.adet.trim() === '' || belirsizSayi(x.adet) ? 0 : Number(sayiGirdisi(x.adet))), 0);
  const enGec = takvimKalemTermini(takvim);
  const erken = new Set(siparistenOnceSatirlar(siparisTarihi, takvim.map((t) => ({ adet: '1', termin: t.termin === '' ? siparisTarihi : t.termin }))));
  return (
    <div className="tc-sp-kalem-cesit" aria-label={etiket}>
      {takvim.map((t, i) => (
        <span key={t.anahtar} className="tc-sp-takvim-satir">
          <Girdi etiket={`Teslim ${i + 1} adet${birim === null ? '' : ` (${birim})`}`} inputMode="decimal" autoComplete="off" value={t.adet}
            // Tek teslim kalemin bütünüdür; adedi kalem miktarını izler.
            disabled={yalnizAdet ? takvim.length === 1 : kilitli} onChange={(o) => yaz(i, { adet: o.target.value })}
            {...(satirHatasi(i) === undefined ? {} : { hata: satirHatasi(i) })} />
          <Girdi etiket={`Teslim ${i + 1} termin`} type="date" value={t.termin} disabled={yalnizAdet}
            onChange={(o) => yaz(i, { termin: o.target.value })} {...(erken.has(i) ? { ipucu: TAKVIM_SIPARISTEN_ONCE } : {})} />
          {!kilitli && <Dugme simge="trash" aria-label={`Teslim ${i + 1} satırını sil`} onClick={() => degistir(takvim.filter((_, j) => j !== i))} />}
        </span>
      ))}
      <span className="tc-sp-parti-cipleri">
        {!kilitli && (
          <Dugme simge="plus" onClick={() => degistir([...takvim, { anahtar: takvimAnahtari(), id: null, adet: '', termin: '' }])}>Satır ekle</Dugme>
        )}
        {hedef !== null && <ToplamRozeti toplam={toplam} hedef={hedef} />}
        {enGec !== null && <Rozet ton="pasif" gorunum="cizgi">{`Kalem termini ${tarihMetni(enGec)} (en geç)`}</Rozet>}
        {erken.size > 0 && <Rozet ton="uyari" gorunum="cizgi">{`${String(erken.size)} teslim günü sipariş tarihinden önce`}</Rozet>}
      </span>
      {yalnizAdet ? takvim.length > 1 && <span className="tc-sp-parti-bos">Onaylı siparişte teslim günleri değişmez, yalnız adetler değişir.</span> : (
        <span className="tc-sp-parti-bos">
          {uret ? 'Kalemin termini en geç teslim günüdür; onayda tek emir açılır.' : 'Kalemin termini en geç teslim günüdür.'}
          {!kilitli && ' Tek termine dönmek için bütün satırları silin.'}
        </span>
      )}
      {hata !== undefined && <span className="tc-sp-hata" role="alert">{hata}</span>}
    </div>
  );
}
