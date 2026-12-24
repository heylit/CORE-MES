import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Dugme, DurumKutusu, Kart, Pencere, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import type { AcikTeslim, KutuphaneCevabi, TakimGecmisiCevabi, TakimHareketi, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { anahtarlar } from './anahtarlar.ts';
import { OLAY_ADI, OLAY_SIMGESI, gozGelisi, hareketOlayi, iadeMetni, ucMetni } from './gecmis.ts';
import { aparatMi, kartTeslimleri, sureMetni, teslimEdilir, uzunTeslim } from './envanter.ts';
import { KutuphaneKalemGorunumu } from '../cnc-kurulum/disari.ts';
import type { KutuphaneSatiri } from './kutuphane.ts';
import { OrnekRozeti } from './Kutuphane.tsx';
import { KonumDagilimi } from './Parcalar.tsx';
import { TasinabilirYerler, type TasinanKart, type useTasima } from './Tasima.tsx';
import { SINIF_ADI, STOK_DURUMU_ADI, STOK_DURUMU_TONU, adetMetni, esikMetni, stokDurumu } from './gosterim.ts';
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
  tasi: ReturnType<typeof useTasima>['tasi'];
}

// 4090: nerede ve ne zamandır. Kişide ve tezgâhta duranın gelişi teslimden, raf gözününki geçmişten (gözü hedef alan son hareket) okunur.
function NeredeNeZamandir({ takim, islem, hareketler }: { takim: TakimSatiri; islem: TeslimIslemleri; hareketler: readonly TakimHareketi[] }) {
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
      {takim.gozler.map((g) => {
        const sure = sureMetni(gozGelisi(hareketler, g.kod), simdi);
        return (
          <li key={g.konumKimligi}>
            <span className="tc-tkm-nerede-ne">
              <b className="mono">{g.kod}</b>
              <span className="tc-tkm-soluk">Rafta · {adetMetni(g.adet)} adet{sure ? ` · ${sure}` : ''}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// 4090 Geçmiş: kartın son hareketleri (Stok tek defteri), yeniden eskiye. Geri alınan hareket üstü çizili ve işaretli.
// Ayrıntıyı açan çoğunlukla özelliğe bakar: geçmiş ilk birkaç hareketle başlar, gerisi istenince açılır (Özellikler bir ekranda kalsın).
export const GECMIS_ILK = 6;

function Gecmis({ sorgu, aparat }: { aparat: boolean; sorgu: { isPending: boolean; isError: boolean; error: unknown; data: TakimGecmisiCevabi | undefined; refetch: () => unknown } }) {
  const [tumu, tumuYaz] = useState(false);
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError || !sorgu.data) return <DurumKutusu durum="hata" hata={sorgu.error} mesaj="Geçmiş yüklenemedi." yenile={() => { void sorgu.refetch(); }} />;
  const hepsi = sorgu.data.hareketler;
  if (hepsi.length === 0) return <p className="tc-tkm-soluk">Bu kartın hareketi yok.</p>;
  const gorunen = tumu ? hepsi : hepsi.slice(0, GECMIS_ILK);
  return (
    <>
    <ol className="tc-tkm-gecmis" aria-label="Geçmiş">
      {gorunen.map((h) => {
        const olay = hareketOlayi(h);
        const yol = h.kaynak === null ? (h.hedef === null ? null : ucMetni(h.hedef)) : h.hedef === null ? ucMetni(h.kaynak) : `${ucMetni(h.kaynak)} → ${ucMetni(h.hedef)}`;
        return (
          <li key={h.id} className="tc-tkm-gecmis-satir" data-geri-alindi={h.geriAlindi ? '' : undefined}>
            <Simge ad={OLAY_SIMGESI[olay]} />
            <span className="tc-tkm-gecmis-ne">
              <span><b>{OLAY_ADI[olay]}</b> <span className="mono">{adetMetni(h.adet)} adet</span>{h.geriAlindi && <> <Rozet ton="pasif">Geri alındı</Rozet></>}</span>
              {yol && <span className="tc-tkm-soluk">{yol}</span>}
              {h.iade && <span className="tc-tkm-soluk">{iadeMetni(h.iade, aparat)}</span>}
              <span className="tc-tkm-soluk mono">{[tarihSaatMetni(h.zaman), h.kisiAd, h.emirNo].filter((x) => x !== null).join(' · ')}</span>
            </span>
          </li>
        );
      })}
    </ol>
    {hepsi.length > GECMIS_ILK && (
      <Dugme className="tc-tkm-gecmis-daha" simge={tumu ? 'up' : 'down'} aria-expanded={tumu} onClick={() => { tumuYaz((x) => !x); }}>
        {tumu ? 'Daha az göster' : `Tümünü göster (${String(hepsi.length)})`}
      </Dugme>
    )}
    </>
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

const tasinan = (t: TakimSatiri, aparat: boolean): TasinanKart => ({ kartKimlik: t.kartKimlik, kod: t.kod, ad: t.ad, gozler: t.gozler, tasinabilir: t.tasinabilir, aparat });

function AyrintiIcerigi({ satir, ozelKalemler, islem }: {
  satir: KutuphaneSatiri | null;
  ozelKalemler: KutuphaneCevabi['ozelKalemler'];
  islem: TeslimIslemleri | null;
}) {
  const yetki = useYetki();
  const takim = satir?.takim ?? null;
  const d = takim ? stokDurumu(takim) : null;
  const kart = takim?.kartKimlik ?? null;
  const aparat = satir !== null && aparatMi(satir);
  const gecmis = useQuery({
    queryKey: anahtarlar.gecmis(kart ?? 0), enabled: kart !== null,
    queryFn: () => api.get<TakimGecmisiCevabi>(`/takimhane/takimlar/${String(kart)}/gecmis`),
  });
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
          <p className="tc-tkm-soluk">{esikMetni(takim)}{takim.kritikSeviye === null ? ' · eşik girilmemiş' : ''}</p>
          <h3 className="tc-tkm-bolum">Nerede</h3>
          <KonumDagilimi konumlar={takim.konumlar} aparat={aparat} />
          {islem && <NeredeNeZamandir takim={takim} islem={islem} hareketler={gecmis.data?.hareketler ?? []} />}
          <TasinabilirYerler kart={tasinan(takim, aparat)} tasi={islem && yetki.var('takimhane.cikis-iade') ? islem.tasi : null} />
          <h3 className="tc-tkm-bolum">Geçmiş</h3>
          <Gecmis sorgu={gecmis} aparat={aparat} />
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
          {satir && !aparat && <Gorunum kimlik={satir.kimlik} ozelKalemler={ozelKalemler} />}
        </div>
      )}
    </>
  );
}
