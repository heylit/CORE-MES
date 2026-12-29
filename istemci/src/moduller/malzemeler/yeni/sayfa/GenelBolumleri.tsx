import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { EMIR_DURUMU } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { HareketTuru } from '#paylasilan/sozlesme/stok.ts';
import { Bant, Dugme, GitBaglantisi, Rozet } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { KucukResimKutusu, useKucukResimler } from '../../../cizimler/disari.ts';
import { musteriKodu, resimNo as resimNoOf, resimRevizyonu, yerlilikMetni } from '../katalog/kategori.ts';
import type { KartKaydi } from '../tipler.ts';
import type { SayfaSekmesi } from './MalzemeSayfasi.tsx';
import { AlisFiyatlari } from './IzBolumleri.tsx';
import { GENEL_SIPARIS, useAcikSiparisOkumasi, useEmirOkumasi, useIzOkumasi, useRotaOkumasi, useStokOkumasi } from './okumalar.ts';
import { birimli, gelecekOzeti, iseAyrilanlar, neredeOzeti, sayi, uretimdekiler, type EksikOzeti } from './sayilar.ts';

// Kart sayfasının canlı bölümlerinin ortak girdisi: hangi kart, hangi bilgi görünür, sekmelerin adresi.
export interface KartGorunumu {
  no: number;
  kod: string;
  birim: string;
  uretilen: boolean;
  stokGorur: boolean;
  izGorur: boolean;
  rotaGorur: boolean;
  emirGorur: boolean;
  siparisGorur: boolean;
  yerYazar: boolean;
  // Stok Merkezi'ni açabilen lot izine bağlantıyla gider.
  stokAcar: boolean;
  // Tesis günü ('GGGG-AA-GG').
  bugun: string;
  yol: (s: SayfaSekmesi) => string;
}

export const HAREKET_ADI: Readonly<Record<HareketTuru, string>> = {
  giris: 'Giriş', cikis: 'Çıkış', transfer: 'Taşıma', sayim_fazla: 'Sayım fazlası', sayim_eksik: 'Sayım eksiği', geri_alma: 'Geri alma',
};
const EN_COK = 3;
const EN_COK_HAREKET = 4;
const gun = (z: string): string => new Date(z).toLocaleDateString('tr-TR');

function Bolum({ baslik, sag, children }: { baslik: string; sag?: ReactNode; children: ReactNode }) {
  return (
    <section className="tc-ms-bolum" aria-label={baslik}>
      <header><h3>{baslik}</h3>{sag}</header>
      {children}
    </section>
  );
}
const Not = ({ children }: { children: ReactNode }) => <p className="tc-ms-not">{children}</p>;

interface Satir { anahtar: string | number; sol: ReactNode; alt?: ReactNode; sag: ReactNode; sagAlt?: ReactNode }
// Solda ne, sağda ne kadar: tabloya göre telefonda da tek bakışta okunur.
function Liste({ etiket, satirlar }: { etiket: string; satirlar: readonly Satir[] }) {
  return (
    <ul className="tc-ms-liste" aria-label={etiket}>
      {satirlar.map((s) => (
        <li key={s.anahtar}>
          <span><b>{s.sol}</b>{s.alt ? <small>{s.alt}</small> : null}</span>
          <span className="tc-ms-liste-sag"><b>{s.sag}</b>{s.sagAlt ? <small>{s.sagAlt}</small> : null}</span>
        </li>
      ))}
    </ul>
  );
}

interface Okuma<T> { data: T | undefined; isError: boolean; error: unknown; refetch: () => unknown }
// Bir okuma düşerse yalnız kendi bölümü söyler; kart ve öteki bölümler açık kalır.
function Okunan<T>({ okuma, hata, children }: { okuma: Okuma<T>; hata: string; children: (veri: T) => ReactNode }) {
  if (okuma.data !== undefined) return <>{children(okuma.data)}</>;
  if (!okuma.isError) return <p className="tc-ms-not" role="status">Yükleniyor</p>;
  return (
    <p className="tc-ms-okunamadi" role="status">
      <span>{hataIletisi(okuma.error, hata)}</span>
      <Dugme simge="rotate" onClick={() => { void okuma.refetch(); }}>Yenile</Dugme>
    </p>
  );
}

function Nerede({ g }: { g: KartGorunumu }) {
  const stok = useStokOkumasi(g.no, g.stokGorur);
  return (
    <Bolum baslik="Nerede" sag={g.kod !== '' && <GitBaglantisi to={`/atolye?${new URLSearchParams({ ara: g.kod }).toString()}`}>Depoda göster</GitBaglantisi>}>
      <Okunan okuma={stok} hata="Stok okunamadı">
        {(v) => {
          const { yerler, serbestDisi, eksi } = neredeOzeti(v.bakiyeler);
          const yeri = v.ayar.varsayilanKonum?.kod ?? v.satir.varsayilanKonum ?? null;
          return (
            <>
              {yerler.length === 0 ? <Not>{serbestDisi > 0 ? 'Serbest stok yok.' : 'Stok yok.'}</Not> : (
                <Liste
                  etiket="Bulunduğu yerler"
                  satirlar={yerler.slice(0, EN_COK).map((b) => ({
                    anahtar: b.id, sol: <span className="tc-ms-mono">{b.konumKod}</span>,
                    alt: `${b.partiEtiketi ?? 'Parti bilinmiyor'}${b.kaliteDurumu === 'sartli' ? ', şartlı kabul' : ''}`,
                    sag: birimli(b.miktar, g.birim), sagAlt: `${gun(b.ilkGiris)} giriş`,
                  }))}
                />
              )}
              {yerler.length > EN_COK && <GitBaglantisi to={g.yol('stok')}>{`${String(yerler.length - EN_COK)} yer daha`}</GitBaglantisi>}
              {serbestDisi > 0 && <Not>{`Serbest sayılmayan ${birimli(serbestDisi, g.birim)}. `}<GitBaglantisi to={g.yol('stok')}>Bakiye satırları</GitBaglantisi></Not>}
              {eksi > 0 && <Not>{`${String(eksi)} yerde eksi bakiye var. `}<GitBaglantisi to={g.yol('stok')}>Bakiye satırları</GitBaglantisi></Not>}
              {yeri !== null ? <Not>{`Kartın depo yeri ${yeri}.`}</Not>
                : <Not>Depo yeri tanımlı değil. {g.yerYazar && <GitBaglantisi to={`/stok/malzemeler/${String(g.no)}`}>Yer tanımla</GitBaglantisi>}</Not>}
            </>
          );
        }}
      </Okunan>
    </Bolum>
  );
}

function Gelecek({ g }: { g: KartGorunumu }) {
  const iz = useIzOkumasi(g.no, g.izGorur);
  return (
    <>
      <h4>Beklenen sipariş</h4>
      <Okunan okuma={iz} hata="Gelecek siparişler okunamadı">
        {(v) => {
          if (v.gelecek.length === 0) return <Not>Açık satın alma siparişi yok.</Not>;
          const { digerBirim } = gelecekOzeti(v.gelecek, g.birim, g.bugun);
          return (
            <>
              <Liste
                etiket="Beklenen sipariş"
                satirlar={v.gelecek.slice(0, EN_COK).map((s, i) => ({
                  anahtar: i, sol: <span className="tc-ms-mono">{s.siparisNo}</span>, alt: s.tedarikciAdi, sag: `+${birimli(s.miktar, s.birim)}`,
                  sagAlt: s.tarih === null ? 'tarih yok' : s.tarih < g.bugun ? `gecikti, ${tarihMetni(s.tarih)}` : tarihMetni(s.tarih),
                }))}
              />
              {v.gelecek.length > EN_COK && <GitBaglantisi to={`${g.yol('stok')}#gelecek`}>{`${String(v.gelecek.length - EN_COK)} satır daha`}</GitBaglantisi>}
              {digerBirim > 0 && <Not>{`${String(digerBirim)} satır kartın biriminden farklı; toplama katılmadı.`}</Not>}
            </>
          );
        }}
      </Okunan>
    </>
  );
}

function Ayrilan({ g, basliksiz }: { g: KartGorunumu; basliksiz: boolean }) {
  const stok = useStokOkumasi(g.no, g.stokGorur);
  return (
    <>
      {!basliksiz && <h4>İşlere ayrılan</h4>}
      <Okunan okuma={stok} hata="Ayrılanlar okunamadı">
        {(v) => {
          const l = iseAyrilanlar(v.rezerveler);
          if (l.length === 0) return <Not>Hiçbir açık işe ayrılmamış.</Not>;
          return (
            <>
              <Liste
                etiket="İşlere ayrılan"
                satirlar={l.slice(0, EN_COK).map((r) => ({
                  anahtar: r.uretimEmriId, sol: <GitBaglantisi to={`/uretim-emirleri/${String(r.uretimEmriId)}`}>{r.emirNo ?? `#${String(r.uretimEmriId)}`}</GitBaglantisi>,
                  sag: birimli(r.miktar, g.birim),
                }))}
              />
              {l.length > EN_COK && <GitBaglantisi to={`${g.yol('stok')}#ayrilan`}>{`${String(l.length - EN_COK)} iş daha`}</GitBaglantisi>}
            </>
          );
        }}
      </Okunan>
    </>
  );
}

// Alış fiyatları künyenin Ticari bölümünde durur; cevapta fiyat yoksa (finans yetkisi) hiç çizilmez.
export function AlisBolumu({ g, kgSatiri }: { g: KartGorunumu; kgSatiri: boolean }) {
  const iz = useIzOkumasi(g.no, g.izGorur);
  return <Okunan okuma={iz} hata="Alış fiyatları okunamadı">{(v) => (v.para === null ? null : <AlisFiyatlari para={v.para} birim={g.birim} kgSatiri={kgSatiri} />)}</Okunan>;
}

function GelecekVeAyrilan({ g }: { g: KartGorunumu }) {
  return (
    <Bolum
      baslik={g.izGorur && g.stokGorur ? 'Gelecek ve ayrılan' : g.izGorur ? 'Gelecek' : 'İşlere ayrılan'}
      sag={g.izGorur && <GitBaglantisi to={`${g.yol('stok')}#ayrilan`}>Yetecek mi</GitBaglantisi>}
    >
      {g.izGorur && <Gelecek g={g} />}
      {g.stokGorur && <Ayrilan g={g} basliksiz={!g.izGorur} />}
    </Bolum>
  );
}

function SonHareketler({ g }: { g: KartGorunumu }) {
  const stok = useStokOkumasi(g.no, g.stokGorur);
  return (
    <Bolum baslik="Son hareketler" sag={<GitBaglantisi to={`/stok/hareketler?malzemeId=${String(g.no)}`}>Bütün hareketler</GitBaglantisi>}>
      <Okunan okuma={stok} hata="Hareketler okunamadı">
        {(v) => (v.sonHareketler.length === 0 ? <Not>Hiç stok hareketi yok.</Not> : (
          <Liste
            etiket="Son hareketler"
            satirlar={v.sonHareketler.slice(0, EN_COK_HAREKET).map((h) => ({
              anahtar: h.id, sol: HAREKET_ADI[h.tur],
              alt: [[h.kaynakKonumKod, h.hedefKonumKod].filter(Boolean).join(' → '), h.emirNo, h.kisiAd].filter(Boolean).join(', '),
              sag: `${h.tur === 'giris' ? '+' : h.tur === 'cikis' ? '-' : ''}${birimli(h.miktar, g.birim)}`, sagAlt: gun(h.zaman),
            }))}
          />
        ))}
      </Okunan>
    </Bolum>
  );
}

function RotaOzeti({ g }: { g: KartGorunumu }) {
  const rota = useRotaOkumasi(g.no, g.rotaGorur);
  return (
    <Okunan okuma={rota} hata="Rota okunamadı">
      {(v) => {
        const yururlukte = v.revizyonlar.find((r) => r.durum === 'yururlukte');
        const taslak = v.revizyonlar.find((r) => r.durum === 'taslak' || r.durum === 'onay_bekliyor');
        return (
          <p className="tc-ms-rozetler">
            {yururlukte ? <Rozet ton="tamam">{`Rota Rev ${yururlukte.harf} yürürlükte`}</Rozet> : <Rozet ton="uyari">Yürürlükte rota yok</Rozet>}
            {taslak && <Rozet ton="bilgi">{`Rev ${taslak.harf} ${taslak.durum === 'taslak' ? 'taslak' : 'onay bekliyor'}`}</Rozet>}
          </p>
        );
      }}
    </Okunan>
  );
}

function AcikIsler({ g }: { g: KartGorunumu }) {
  const emirler = useEmirOkumasi(g.no, { acik: g.emirGorur });
  return (
    <Okunan okuma={emirler} hata="Üretim emirleri okunamadı">
      {(v) => {
        const { isler, taslak } = uretimdekiler(v.emirler);
        return (
          <>
            {isler.length === 0 ? <Not>Açık üretim emri yok.</Not> : (
              <Liste
                etiket="Açık işler"
                satirlar={isler.slice(0, EN_COK).map((e) => ({
                  anahtar: e.id, sol: <GitBaglantisi to={`/uretim-emirleri/${String(e.id)}`}>{e.emirNo}</GitBaglantisi>,
                  alt: `${EMIR_DURUMU[e.durum].etiket}${e.siradaki ? `, sırada ${e.siradaki.ad}` : ''}${e.adimSayisi > 0 ? ` (${String(e.tamamAdim)} / ${String(e.adimSayisi)})` : ''}`,
                  sag: birimli(e.adet, g.birim), sagAlt: e.teslim ? `teslim ${tarihMetni(e.teslim.slice(0, 10))}` : null,
                }))}
              />
            )}
            {isler.length > EN_COK && <GitBaglantisi to={g.yol('uretim')}>{`${String(isler.length - EN_COK)} iş daha`}</GitBaglantisi>}
            {taslak > 0 && <Not>{`${String(taslak)} taslak iş sayılmadı.`}</Not>}
          </>
        );
      }}
    </Okunan>
  );
}

function AcikSiparisler({ g }: { g: KartGorunumu }) {
  const siparisler = useAcikSiparisOkumasi(g.no, g.siparisGorur);
  return (
    <Bolum baslik="Açık siparişler" sag={<GitBaglantisi to={g.yol('satis')}>Satış</GitBaglantisi>}>
      <Okunan okuma={siparisler} hata="Siparişler okunamadı">
        {(v) => (v.satirlar.length === 0 ? <Not>Açık satış siparişi yok.</Not> : (
          <>
            <Liste
              etiket="Açık siparişler"
              satirlar={v.satirlar.slice(0, GENEL_SIPARIS).map((s) => ({
                anahtar: s.id, sol: <GitBaglantisi to={`/siparisler/${String(s.id)}`}>{s.no}</GitBaglantisi>, alt: s.firmaAd ?? s.firmaKodu,
                sag: s.termin === null ? '—' : tarihMetni(s.termin.slice(0, 10)), sagAlt: s.termin === null ? 'termin yok' : s.termin.slice(0, 10) < g.bugun ? 'termin geçti' : 'termin',
              }))}
            />
            {v.toplam !== null && v.toplam > GENEL_SIPARIS && <GitBaglantisi to={g.yol('satis')}>{`${sayi(v.toplam - GENEL_SIPARIS)} sipariş daha`}</GitBaglantisi>}
          </>
        ))}
      </Okunan>
    </Bolum>
  );
}

function Cizim({ g, resimNo, revizyon }: { g: KartGorunumu; resimNo: string; revizyon: string }) {
  const resim = useKucukResimler('malzemeler', [g.no]).get(g.no);
  return (
    <Bolum baslik="Çizim" sag={<GitBaglantisi to={g.yol('dosyalar')}>Dosyalar</GitBaglantisi>}>
      {resim ? <Link className="tc-ms-cizim" to={g.yol('dosyalar')} aria-label="Çizimi aç"><KucukResimKutusu resim={resim} ad={resimNo || g.kod} boy="buyuk" /></Link> : <Not>Yayında çizim yok.</Not>}
      {/* Mamul ve yarı mamulde resim no ile revizyon sayfanın üstünde yazar. */}
      {!g.uretilen && <p className="tc-ms-rozetler">{resimNo ? <span className="tc-ms-mono">{resimNo}</span> : <span className="tc-ms-not">Teknik resim no yok</span>}{revizyon && <Rozet>{`Rev ${revizyon}`}</Rozet>}</p>}
    </Bolum>
  );
}

export function UrunKimligi({ x }: { x: KartKaydi }) {
  const alanlar: [string, string | null][] = [['Teknik resim no', resimNoOf(x)], ['Revizyon', resimRevizyonu(x)], ['Müşteri parça no', musteriKodu(x)], ['Yerlilik', yerlilikMetni(x)]];
  return (
    <dl className="tc-ms-urun-kimligi" aria-label="Ürün kimliği">
      {alanlar.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd data-bos={deger === null ? '' : undefined}>{deger ?? 'Yazılmamış'}</dd></div>)}
    </dl>
  );
}

// Boş kalan önemli alanlar tek satırda. Taslakta onayı durduranlar ayrı söylenir; aktif kartta hiçbiri iş durdurmaz.
export function EksikBilgi({ eksik, taslak, onayAkisi, tamamla }: { eksik: EksikOzeti; taslak: boolean; onayAkisi: boolean; tamamla: (() => void) | null }) {
  if (eksik.ilk === null) return null;
  const cumle = (bas: string, l: readonly string[]) => (l.length > 0 ? [`${bas}: ${l.join(', ')}.`] : []);
  const metin = taslak ? [...cumle(onayAkisi ? 'Onay için gerekli' : 'Aktifleştirmek için gerekli', eksik.zorunlu), ...cumle('Eksik bilgi', eksik.onerilen)] : cumle('Eksik bilgi', [...eksik.zorunlu, ...eksik.onerilen]);
  return (
    <Bant ton="uyari" rol="note">
      <span className="tc-ms-eksik">
        <span>{metin.join(' ')}</span>
        {tamamla && <Dugme simge="edit" onClick={tamamla}>Tamamla</Dugme>}
      </span>
    </Bant>
  );
}

// Genel sekmesinin canlı bölümleri. Bölümler sütun sütun akar: kısa bölümün altında boşluk kalmaz.
export function GenelBolumleri({ g, satilan, resimNo, revizyon }: { g: KartGorunumu; satilan: boolean; resimNo: string; revizyon: string }) {
  const nerede = g.stokGorur && <Nerede g={g} />;
  const hareketler = g.stokGorur && <SonHareketler g={g} />;
  const siparisler = satilan && g.siparisGorur && <AcikSiparisler g={g} />;
  const uretim = (g.rotaGorur || g.emirGorur) && (
    <Bolum baslik="Üretim" sag={<GitBaglantisi to={g.yol('uretim')}>Rota ve emirler</GitBaglantisi>}>
      {g.rotaGorur && <RotaOzeti g={g} />}
      {g.emirGorur && <AcikIsler g={g} />}
    </Bolum>
  );
  const gelecek = (g.izGorur || g.stokGorur) && <GelecekVeAyrilan g={g} />;
  const sutunlar = (g.uretilen
    ? [[nerede, hareketler], [uretim, siparisler], [<Cizim key="cizim" g={g} resimNo={resimNo} revizyon={revizyon} />]]
    : [[nerede], [gelecek], [hareketler, siparisler]]
  ).map((l) => l.filter((d) => d !== false)).filter((l) => l.length > 0);
  if (sutunlar.length === 0) return null;
  return (
    <div className="tc-ms-izgara">
      {sutunlar.map((l, i) => <div key={i} className="tc-ms-sutun">{l.map((d, j) => <Fragment key={j}>{d}</Fragment>)}</div>)}
    </div>
  );
}
