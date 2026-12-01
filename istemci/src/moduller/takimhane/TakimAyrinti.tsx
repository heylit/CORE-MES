import { Pencere, Rozet } from '../../ortak/arayuz/index.ts';
import type { KutuphaneCevabi } from '#paylasilan/sozlesme/takimhane.ts';
import { KutuphaneKalemGorunumu } from '../cnc-kurulum/disari.ts';
import type { KutuphaneSatiri } from './kutuphane.ts';
import { OrnekRozeti } from './Kutuphane.tsx';
import { KonumDagilimi } from './Parcalar.tsx';
import { SINIF_ADI, STOK_DURUMU_ADI, STOK_DURUMU_TONU, stokDurumu } from './gosterim.ts';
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

// Satır seçilince açılır: kartlı kalemde stok ve özellikler, kartsız örnek kalemde yalnız kütüphane bilgisi; ikisinde de çizim.
export function TakimAyrinti({ satir, ozelKalemler, kapat }: {
  satir: KutuphaneSatiri | null;
  ozelKalemler: KutuphaneCevabi['ozelKalemler'];
  kapat: () => void;
}) {
  const takim = satir?.takim ?? null;
  const d = takim ? stokDurumu(takim) : null;
  const baslik = takim ? `${takim.kod} · ${takim.ad}` : satir ? satir.ad : 'Takım';
  return (
    <Pencere acik={satir !== null} kapat={kapat} baslik={baslik} tur="yan">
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
          </div>
          <h3 className="tc-tkm-bolum">Nerede</h3>
          <KonumDagilimi konumlar={takim.konumlar} />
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
          <Gorunum kimlik={satir?.kimlik ?? null} ozelKalemler={ozelKalemler} />
        </div>
      )}
    </Pencere>
  );
}
