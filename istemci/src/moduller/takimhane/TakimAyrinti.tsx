import { Dugme, Kart, Pencere, Rozet } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import type { AcikTeslim, KutuphaneCevabi, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { aparatMi, kartTeslimleri, sureMetni, teslimEdilir, uzunTeslim } from './envanter.ts';
import { KutuphaneKalemGorunumu } from '../cnc-kurulum/disari.ts';
import type { KutuphaneSatiri } from './kutuphane.ts';
import { OrnekRozeti } from './Kutuphane.tsx';
import { KonumDagilimi } from './Parcalar.tsx';
import { SINIF_ADI, STOK_DURUMU_ADI, STOK_DURUMU_TONU, adetMetni, stokDurumu } from './gosterim.ts';
import './takimhane.css';

const bos = (d: string | number | null) => (d === null ? '—' : String(d));

// Kütüphane kaleminin çizimi (3D model ya da 2B çizim, CNC Kurulum kütüphanesindeki gibi). Kütüphaneye bağlı olmayan kartta yoktur.
function Gorunum({ kimlik, ozelKalemler }: { kimlik: string | null; ozelKalemler: KutuphaneCevabi['ozelKalemler'] }) {
  if (kimlik === null) return null;
  return (
    <>
      <h3 className="tc-tkm-bolum">Görünüm</h3>
      <KutuphaneKalemGorunumu kimlik={kimlik} ozelKalemler={ozelKalemler} />
    </>
  );
}

export interface TeslimIslemleri {
  // Kartın açık teslimleri (kişide, tezgâhta); bilinmiyorsa boş.
  teslimler: readonly AcikTeslim[];
  teslimEt: (t: TakimSatiri) => void;
  teslimAl: (t: AcikTeslim) => void;
}

// 4090: nerede ve ne zamandır. Kişide ve tezgâhta duranın gelişi bilinir; raf gözünün gelişi Geçmiş diliminde (D3) gelir.
function NeredeNeZamandir({ takim, islem }: { takim: TakimSatiri; islem: TeslimIslemleri }) {
  const yetki = useYetki();
  const simdi = new Date();
  const teslimler = kartTeslimleri(islem.teslimler, takim.kartKimlik);
  const yetkili = yetki.var('takimhane.cikis-iade');
  if (teslimler.length === 0 && takim.gozler.length === 0) return <p className="tc-tkm-soluk">Rafta, tezgâhta ya da kişide adet yok.</p>;
  return (
    <ul className="tc-tkm-nerede" aria-label="Nerede, ne zamandır">
      {teslimler.map((t) => {
        const sure = sureMetni(t.verildi, simdi);
        return (
          <li key={t.konumKimligi} data-uzun={uzunTeslim(t.verildi, simdi) ? '' : undefined}>
            <span className="tc-tkm-nerede-ne">
              <b>{t.alan}</b>
              <span className="tc-tkm-soluk">{t.alanTuru === 'kisi' ? 'Kişide' : 'Tezgâhta'} · {adetMetni(t.adet)} adet{sure ? ` · ${sure}` : ''}</span>
            </span>
            {yetkili && <Dugme simge="download" onClick={() => { islem.teslimAl(t); }}>Teslim al</Dugme>}
          </li>
        );
      })}
      {takim.gozler.map((g) => (
        <li key={g.konumKimligi}>
          <span className="tc-tkm-nerede-ne">
            <b className="mono">{g.kod}</b>
            <span className="tc-tkm-soluk">Rafta · {adetMetni(g.adet)} adet</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// Satır seçilince açılır: kartlı kalemde stok ve özellikler, kartsız örnek kalemde yalnız kütüphane bilgisi; ikisinde de çizim.
// Masaüstünde sağda sabit durur (yerinde), daha darda yan pencerede.
export function TakimAyrinti({ satir, ozelKalemler, kapat, islem = null, yerinde = false }: {
  satir: KutuphaneSatiri | null;
  ozelKalemler: KutuphaneCevabi['ozelKalemler'];
  kapat: () => void;
  islem?: TeslimIslemleri | null;
  yerinde?: boolean;
}) {
  const baslik = satir?.takim ? `${satir.takim.kod} · ${satir.takim.ad}` : satir ? satir.ad : 'Takım';
  const icerik = <AyrintiIcerigi satir={satir} ozelKalemler={ozelKalemler} islem={islem} />;
  if (yerinde) {
    return satir ? (
      <aside className="tc-tkm-ref-yan" aria-label="Takım ayrıntısı">
        <Kart baslik={baslik} sag={<Dugme simge="x" aria-label="Ayrıntıyı kapat" onClick={kapat} />}>{icerik}</Kart>
      </aside>
    ) : null;
  }
  return <Pencere acik={satir !== null} kapat={kapat} baslik={baslik} tur="yan">{icerik}</Pencere>;
}

function AyrintiIcerigi({ satir, ozelKalemler, islem }: {
  satir: KutuphaneSatiri | null;
  ozelKalemler: KutuphaneCevabi['ozelKalemler'];
  islem: TeslimIslemleri | null;
}) {
  const yetki = useYetki();
  const takim = satir?.takim ?? null;
  const d = takim ? stokDurumu(takim) : null;
  return (
    <>
      {satir && !takim && (
        <div className="tc-tkm-ayrinti">
          <div className="tc-tkm-ayrinti-ust">
            {satir.ornek && <OrnekRozeti />}
            <Rozet ton="pasif">Kart yok</Rozet>
          </div>
          <p className="tc-tkm-soluk">
            {satir.ornek
              ? 'Takım referans kütüphanesindeki kalem. Stok kartı açılana kadar atölyede kaydı yoktur; sayım ve çıkış yapılamaz.'
              : 'Atölyenin CNC kütüphanesine eklediği kalem. Stok kartı açılana kadar sayım ve çıkış yapılamaz.'}
          </p>
          <dl className="tc-tkm-ozellik">
            <div><dt>Kütüphane rafı</dt><dd>{satir.raf}</dd></div>
            <div><dt>Kod</dt><dd className="mono">{bos(satir.kod)}</dd></div>
          </dl>
          <Gorunum kimlik={satir.kimlik} ozelKalemler={ozelKalemler} />
        </div>
      )}
      {takim && d && (
        <div className="tc-tkm-ayrinti">
          <div className="tc-tkm-ayrinti-ust">
            <span className="tc-tkm-ayrinti-toplam mono">{takim.toplam}</span>
            <span className="tc-tkm-soluk">adet toplam</span>
            <Rozet ton={STOK_DURUMU_TONU[d]}>{STOK_DURUMU_ADI[d]}</Rozet>
            {islem && yetki.var('takimhane.cikis-iade') && teslimEdilir(takim) && (
              <Dugme simge="upload" onClick={() => { islem.teslimEt(takim); }}>Teslim et</Dugme>
            )}
          </div>
          <h3 className="tc-tkm-bolum">Nerede</h3>
          <KonumDagilimi konumlar={takim.konumlar} />
          {islem && <NeredeNeZamandir takim={takim} islem={islem} />}
          <h3 className="tc-tkm-bolum">Özellikler</h3>
          <dl className="tc-tkm-ozellik">
            <div><dt>Sınıf</dt><dd>{SINIF_ADI[takim.sinif]}</dd></div>
            <div><dt>Kategori</dt><dd>{takim.kategori}</dd></div>
            <div><dt>Çap</dt><dd className="mono">{takim.capMm === null ? '—' : `${takim.capMm} mm`}</dd></div>
            <div><dt>Kesici sayısı</dt><dd className="mono">{bos(takim.kesiciSayisi)}</dd></div>
            <div><dt>ISO kodu</dt><dd className="mono">{bos(takim.isoKodu)}</dd></div>
            <div><dt>Raf</dt><dd className="mono">{bos(takim.rafKodu)}</dd></div>
            <div><dt>Eşik (sipariş noktası)</dt><dd className="mono">{bos(takim.kritikSeviye)}</dd></div>
            <div><dt>Yeniden bilenir</dt><dd>{takim.yenidenBilenir ? 'Evet' : 'Hayır'}</dd></div>
            <div><dt>İzleme</dt><dd>{takim.izleme === 'adet' ? 'Adetle' : 'Tek tek'}</dd></div>
            <div>
              <dt>Uygulanabilir malzeme</dt>
              <dd>
                {takim.malzemeGruplari.length === 0
                  ? '—'
                  : <span className="tc-tkm-gruplar">{takim.malzemeGruplari.map((g) => <span key={g} className="tc-tkm-grup mono">{g}</span>)}</span>}
              </dd>
            </div>
          </dl>
          {satir && !aparatMi(satir) && <Gorunum kimlik={satir?.kimlik ?? null} ozelKalemler={ozelKalemler} />}
        </div>
      )}
    </>
  );
}
