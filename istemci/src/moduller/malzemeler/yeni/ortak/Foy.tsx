import type { ReactNode } from 'react';
import { KilitliDeger, YETKI_ADI } from '../../../../ortak/arayuz/KilitliDeger.tsx';
import { Rozet } from '../../../../ortak/arayuz/Rozet.tsx';
import { Simge } from '../../../../ortak/arayuz/Simge.tsx';
import type { FoyKgFiyati, FoyVerisi } from '../kurallar/index.ts';
import { kgFiyatiEkle, kgFiyatiSatirlari } from '../kurallar/index.ts';
import './foy.css';

// kgFiyati: undefined, fiyatı okuyamayan rol (satır çizilmez); null, okuyabilen rolde fiyatı bilinmeyen kart ("—").
// kunye: başlıkta koddan önce (kart penceresinde tür ve kategori).
// kgFiyatiKilitli: kg fiyatını görmeyen rolde föyün altında kilit çizilir (3401-1 a).
// 4520 a: malzeme sayfası föyü sekmelere böler. suz: gösterilecek bölümler (başlığa göre); basliksiz: kod ve ad sayfa başlığında
// olduğu için föy başı çizilmez; agirlik false: ağırlık satırı başka sekmededir.
// bolumAdi: bölümün ekrandaki adı (sayfada aynı adda başka bölüm varsa); ek: bölümün altına çizilen parça (kesit çizimi).
// duzenle: bölümü düzenlemeye açan eylem; null dönen bölümde (eşdeğerler gibi kaliteden gelen bilgi) kalem çizilmez.
export function Foy({ veri, kgFiyati, kunye, kgFiyatiKilitli = false, suz, basliksiz = false, agirlik = true, duzenle, bolumAdi, ek }: {
  veri: FoyVerisi; kgFiyati?: FoyKgFiyati | null; kunye?: ReactNode; kgFiyatiKilitli?: boolean;
  suz?: (baslik: string) => boolean; basliksiz?: boolean; agirlik?: boolean; duzenle?: ((baslik: string) => (() => void) | null) | undefined;
  bolumAdi?: (baslik: string) => string; ek?: (baslik: string) => ReactNode;
}) {
  if (veri.bos) return <p className="tc-foy-bos">Föy, seçimlerini yaptıkça burada oluşur.</p>;
  const tam = kgFiyati === undefined ? veri : kgFiyatiEkle(veri, kgFiyatiSatirlari(veri, kgFiyati));
  const v = suz ? { ...tam, bolumler: tam.bolumler.filter((b) => suz(b.baslik)) } : tam;
  const kisa = v.bolumler.length === 1 && v.bolumler[0]?.baslik === '';
  return (
    <article className={kisa ? 'tc-foy tc-foy-kisa' : 'tc-foy'} aria-label={`Föy: ${v.kod}`}>
      {!basliksiz && (
        <header className="tc-foy-bas" data-tur={v.tur} {...(v.tur === 'hammadde' && v.aile ? { 'data-aile': v.aile } : {})}>
          {kunye && <div className="tc-foy-kunye">{kunye}</div>}
          <div className="tc-foy-kod">{v.kod}</div>
          <h3 className="tc-foy-ad">{v.ad}</h3>
        </header>
      )}
      {agirlik && v.agirliklar.length > 0 && (
        <div className="tc-foy-agirlik">
          {v.agirliklar.map((a) => (
            <div key={a.ad}><small>{a.ad}</small><b>{a.deger}</b></div>
          ))}
        </div>
      )}
      {v.bolumler.map((b, i) => {
        const ac = b.baslik ? duzenle?.(b.baslik) ?? null : null;
        const ad = bolumAdi?.(b.baslik) ?? b.baslik;
        return (
        <section key={`${b.baslik}-${String(i)}`} className="tc-foy-bolum" aria-label={ad || undefined}>
          {b.baslik && (
            <div className="tc-foy-bolum-bas">
              <h4>{ad}</h4>
              {ac && <button type="button" className="tc-foy-kalem" aria-label={`${ad} bölümünü değiştir`} title="Bu bölümü değiştir" onClick={ac}><Simge ad="edit" boyut="k" /></button>}
            </div>
          )}
          <dl>
            {b.satirlar.map((s, j) => (
              <div key={`${s.ad}-${String(j)}`} className="tc-foy-satir">
                <dt>{s.ad}</dt>
                <dd>{s.deger}{s.degisti && <> <Rozet ton="uyari">{kisa ? 'Değişti' : 'Değiştirildi'}</Rozet></>}</dd>
              </div>
            ))}
          </dl>
          {b.not && <p className="tc-foy-not">{b.not}</p>}
          {ek?.(b.baslik)}
        </section>
        );
      })}
      {kgFiyatiKilitli && v.tur === 'hammadde' && (
        <section className="tc-foy-bolum" aria-label="Fiyat">
          <dl><div className="tc-foy-satir"><dt>Birim fiyat</dt><dd><KilitliDeger yetki={YETKI_ADI.satinAlmaFiyati} /></dd></div></dl>
        </section>
      )}
    </article>
  );
}
