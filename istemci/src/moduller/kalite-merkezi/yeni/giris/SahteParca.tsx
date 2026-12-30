import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { YOK } from '../bicim.ts';
import { Ikili, SonucRozeti } from './Ikili.tsx';
import {
  ELEMENT_SINIRI, SEKILLER, SERTLIK_BIRIMLERI, bosElement, elementSonucu, olcumluMu, type DogrulamaGirdisi, type ElementGirdisi, type KontrolHali, type TekAdi, type TekGirdi,
} from './dogrulama.ts';
import { olcumSinirHatasi } from './ortak.ts';

interface Ozellikler {
  d: DogrulamaGirdisi;
  h: Record<'kimya' | TekAdi, KontrolHali>;
  yaz: (d: DogrulamaGirdisi) => void;
  kilitli: boolean;
  sertifikaNo: string | null;
  sinirKaynagi: string | null;
}
const METIN_SINIRI = 20;

// 5677: sertifika ya da cihaz değeri standardın sınırıyla karşılaştırılır; bölüm boş bırakılabilir, kaydı durdurmaz.
export function SahteParca({ d, h, yaz, kilitli, sertifikaNo, sinirKaynagi }: Ozellikler) {
  const { kimya } = d;
  const olcumlu = kilitli ? kimya.elementler.some((e) => e.olculen !== '') : olcumluMu(kimya);
  const kimyaYaz = (x: Partial<DogrulamaGirdisi['kimya']>) => { yaz({ ...d, kimya: { ...kimya, ...x } }); };
  const elementYaz = (i: number, x: Partial<ElementGirdisi>) => { kimyaYaz({ elementler: kimya.elementler.map((e, j) => (j === i ? { ...e, ...x } : e)) }); };
  const sonucHucresi = (hal: KontrolHali, ad: string, sec: (s: DogrulamaGirdisi['kimya']['elle']) => void) => (hal.istenmez
    ? <span className="tc-km-gkk-soluk">İstenmiyor</span>
    : hal.elleSecilir ? <Ikili sik etiket={`${ad} sonuç`} deger={hal.sonuc} sec={sec} /> : <SonucRozeti s={hal.sonuc} />);
  const sekil = (ad: string, secili: string, secenekler: readonly string[], sec: (s: string) => void) => (kilitli
    ? <span>{secili || YOK}</span>
    : <select className="tc-alan-kutu" aria-label={`${ad} doğrulama şekli`} value={secili} onChange={(e) => { sec(e.target.value); }}>{secenekler.map((x) => <option key={x}>{x}</option>)}</select>);
  const elementSatiri = (baslik: string, k: 'alt' | 'ust' | 'sertifika' | 'olculen') => (
    <tr>
      <th scope="row">{baslik}</th>
      {kimya.elementler.map((e, i) => {
        const sinanan = k === (olcumlu ? 'olculen' : 'sertifika');
        const disi = sinanan && elementSonucu(e, olcumlu) === 'uygun_degil';
        return (
          <td key={i} data-sonuc={disi ? 'uygun_degil' : undefined}>
            {kilitli ? e[k] || YOK : (
              <input
                className={sinanan ? 'tc-alan-kutu tc-km-gf-yazilir' : 'tc-alan-kutu'} aria-label={`${e.ad || `${String(i + 1)}. element`} ${baslik.toLocaleLowerCase('tr')}`} aria-invalid={disi || undefined}
                maxLength={METIN_SINIRI} value={e[k]} onChange={(o) => { elementYaz(i, { [k]: o.target.value }); }}
              />
            )}
          </td>
        );
      })}
    </tr>
  );
  const elementHatasi = kilitli ? undefined : kimya.elementler.map((e) => ({ ad: e.ad, hata: olcumSinirHatasi(e) })).find((x) => x.hata !== null);
  const tekSatir = (ad: TekAdi, baslik: string) => {
    const t: TekGirdi = d[ad];
    const tekYaz = (x: Partial<TekGirdi>) => { yaz({ ...d, [ad]: { ...t, ...x } }); };
    const hata = kilitli ? null : olcumSinirHatasi(t);
    const kutu = (k: 'alt' | 'ust' | 'olculen', b: string) => (kilitli ? t[k] || YOK
      : <input className={k === 'olculen' ? 'tc-alan-kutu tc-km-gf-yazilir' : 'tc-alan-kutu'} aria-label={`${baslik} kontrolü ${b}`} maxLength={METIN_SINIRI} value={t[k]} onChange={(o) => { tekYaz({ [k]: o.target.value }); }} />);
    return (
      <tr data-sonuc={h[ad].istenmez ? undefined : h[ad].sonuc}>
        <th scope="row">
          <span className="tc-km-gf-tek-ad">{baslik}{ad === 'sertlik' && !kilitli
            ? <select className="tc-alan-kutu" aria-label="Sertlik birimi" value={t.birim} onChange={(o) => { tekYaz({ birim: o.target.value }); }}>{[...new Set([t.birim, ...SERTLIK_BIRIMLERI])].map((x) => <option key={x}>{x}</option>)}</select>
            : <small className="tc-km-gkk-soluk">{t.birim}</small>}</span>
        </th>
        <td data-ad="En az">{kutu('alt', 'en az')}</td>
        <td data-ad="En çok">{kutu('ust', 'en çok')}{hata !== null && <small className="tc-km-gkk-hata" role="alert">{hata}</small>}</td>
        <td data-ad="Ölçülen">{kutu('olculen', 'ölçülen')}</td>
        <td data-ad="Doğrulama şekli">{kilitli && h[ad].istenmez ? YOK : sekil(`${baslik} kontrolü`, t.sekil, SEKILLER[ad], (s) => { tekYaz({ sekil: s }); })}</td>
        <td data-ad="Sonuç">{sonucHucresi(h[ad], `${baslik} kontrolü`, (s) => { tekYaz({ elle: s }); })}</td>
      </tr>
    );
  };
  return (
    <>
      {!(kilitli && h.kimya.istenmez) && (
        <>
          <div className="tc-km-gf-kimya-ust">
            <h4>Kimyasal bileşim (%)</h4>
            <span className="tc-km-gkk-soluk">{[kimya.standart && `Standart ${kimya.standart}`, sertifikaNo && `sertifika ${sertifikaNo}`, sinirKaynagi && `sınırlar ${sinirKaynagi} kaydından`].filter(Boolean).join(' · ')}</span>
            {sekil('Kimyasal bileşim', kimya.sekil, SEKILLER.kimya, (s) => { kimyaYaz({ sekil: s }); })}
            {sonucHucresi(h.kimya, 'Kimyasal bileşim', (s) => { kimyaYaz({ elle: s }); })}
          </div>
          <div className="tc-km-gf-kaydir">
            <table className="tc-km-gf-tablo tc-km-gf-kimya" aria-label="Kimyasal bileşim">
              <thead><tr><th scope="col">Element</th>{kimya.elementler.map((e, i) => (
                <th key={i} scope="col">{kilitli ? e.ad : <input className="tc-alan-kutu tc-km-gf-yazilir" aria-label={`${String(i + 1)}. element adı`} maxLength={METIN_SINIRI} value={e.ad} onChange={(o) => { elementYaz(i, { ad: o.target.value }); }} />}</th>
              ))}</tr></thead>
              <tbody>{elementSatiri('En az', 'alt')}{elementSatiri('En çok', 'ust')}{elementSatiri('Sertifika', 'sertifika')}{olcumlu && elementSatiri('Ölçülen', 'olculen')}</tbody>
            </table>
          </div>
          {elementHatasi && <p className="tc-km-gkk-hata" role="alert">{elementHatasi.ad || 'Adsız element'}: {elementHatasi.hata}</p>}
          {!kilitli && <div><Dugme tur="ikincil" simge="plus" disabled={kimya.elementler.length >= ELEMENT_SINIRI} onClick={() => { kimyaYaz({ elementler: [...kimya.elementler, bosElement()] }); }}>Element ekle</Dugme></div>}
        </>
      )}
      <div className="tc-km-gf-kaydir">
        <table className="tc-km-gf-tablo tc-km-gf-satirli tc-km-gf-tek" aria-label="Sertlik ve iletkenlik">
          <thead><tr><th scope="col">Kontrol</th><th scope="col">En az</th><th scope="col">En çok</th><th scope="col">Ölçülen</th><th scope="col">Doğrulama şekli</th><th scope="col">Sonuç</th></tr></thead>
          <tbody>{tekSatir('sertlik', 'Sertlik')}{tekSatir('iletkenlik', 'İletkenlik')}</tbody>
        </table>
      </div>
    </>
  );
}
