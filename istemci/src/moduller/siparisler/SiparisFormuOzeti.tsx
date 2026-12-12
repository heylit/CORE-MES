import { Dugme } from '../../ortak/arayuz/index.ts';
import { paraMetni } from './gorunum.ts';
import type { SiparisOzeti } from './siparis-ozeti.ts';
import './siparis-formu.css';

interface OzetOzellikleri {
  ozet: SiparisOzeti;
  paraBirimi: string;
  kdvOrani: string;
  fiyatGorur: boolean;
  eksikler: readonly string[];
  kaydetMetni: string;
  gonderiliyor: boolean;
  vazgec: () => void;
  pdfIndir: () => void;
  pdfHazirlaniyor: boolean;
}

// Özet formun en altında akışın parçasıdır (3903 E): kalem sayısı, ön hesap tutarları ve eksik alanlar; kayıt düğmeleri altında yapışık çubukta.
// Tutar ön hesaptır; kesin tutarı sunucu kayıtta hesaplar. Fiyat yetkisi olmayan tutar görmez.
export function SiparisFormuOzeti({ ozet, paraBirimi, kdvOrani, fiyatGorur, eksikler, kaydetMetni, gonderiliyor, vazgec, pdfIndir, pdfHazirlaniyor }: OzetOzellikleri) {
  const pb = paraBirimi.trim().toUpperCase();
  return (
    <>
      <section className="tc-spf-bolum tc-spf-ozet-bolum" aria-labelledby="siparis-ozet">
      <h2 id="siparis-ozet" className="tc-spf-baslik">Özet</h2>
        <div className="tc-spf-ozet">
          <dl className="tc-spf-tutarlar">
            <div><dt>Kalem</dt><dd>{ozet.kalemSayisi}</dd></div>
            {fiyatGorur && (
              <>
                <div><dt>Ara toplam</dt><dd>{paraMetni(ozet.araToplam, pb)}</dd></div>
                <div><dt>{`KDV %${kdvOrani.trim() === '' ? '—' : kdvOrani.trim()}`}</dt><dd>{paraMetni(ozet.kdvTutari, pb)}</dd></div>
                <div className="tc-spf-genel"><dt>Genel toplam</dt><dd>{paraMetni(ozet.genelToplam, pb)}</dd></div>
              </>
            )}
          </dl>
          {fiyatGorur && <p className="tc-sp-ipucu">{ozet.fiyatsiz > 0 ? `${String(ozet.fiyatsiz)} kalem fiyatsız; toplama girmedi. Fiyatsız sipariş onaylanmaz.` : 'Ön hesap; kesin tutar kayıtta hesaplanır.'}</p>}
          {eksikler.length === 0
            ? <p className="tc-spf-tamam" role="status">Eksik alan yok.</p>
            : (
              <div className="tc-spf-eksik" role="status">
                <strong>{`${String(eksikler.length)} eksik`}</strong>
                <ul>{eksikler.map((e) => <li key={e}>{e}</li>)}</ul>
              </div>
            )}
        </div>
      </section>
      {/* 4423: düğmeler özetin dışında, formun altına yapışık: uzun formda Kaydet ilk ekranda görünür (teklif ve RFQ ile aynı). */}
      <div className="tc-sp-alt-cubuk tc-spf-cubuk">
        <Dugme onClick={vazgec} disabled={gonderiliyor}>Vazgeç</Dugme>
        <Dugme simge="download" yukleniyor={pdfHazirlaniyor} onClick={pdfIndir}>PDF indir</Dugme>
        <Dugme tur="birincil" type="submit" simge="check" yukleniyor={gonderiliyor}>{kaydetMetni}</Dugme>
      </div>
    </>
  );
}
