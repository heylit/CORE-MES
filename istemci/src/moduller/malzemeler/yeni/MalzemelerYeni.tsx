import { useMemo } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Dugme, DurumKutusu } from '../../../ortak/arayuz/index.ts';
import { DIS_SAYFALAR, malzemeEtiketiYolu } from '../gorunumler.ts';
import { MalzemeAyarlari } from './ayarlar/index.tsx';
import { MalzemeSayfasi } from './sayfa/MalzemeSayfasi.tsx';
import type { AyarKismi } from './ayarlar-sayfasi/index.tsx';
import { BOLUMLER, YENI_KOK, adrestekiBolum, bolumYolu, type Bolum, type Gezinti } from './sekmeler.ts';
import { useBirimSistemi } from './tercihler.ts';
import { useKatalogOrtami } from './veri.ts';
import { useMalzemeYetkisi } from './yetki.ts';
import './malzemeler-yeni.css';

// Malzeme Kataloğu'nun doğal ekranı, menünün adresinde (572, 527 1 a): sayfayı gören herkes açar. Bölümler arası geçiş kabuğun ikinci
// menü şeridindedir; ekran kendi sekme şeridini çizmez (553 1 a).
export function MalzemelerYeni() {
  return <Icerik />;
}

function useGezinti(): Gezinti {
  const yonlendir = useNavigate();
  return useMemo<Gezinti>(() => {
    const gezin = (yol: string) => { void yonlendir(yol); };
    return {
      katalog: (kimlik) => gezin(kimlik ? `${YENI_KOK}/kart/${encodeURIComponent(kimlik)}` : YENI_KOK),
      yeniKart: (s = {}) => {
        const sorgu = new URLSearchParams(Object.entries(s).filter((x): x is [string, string] => typeof x[1] === 'string')).toString();
        gezin(sorgu ? `${bolumYolu('kart')}?${sorgu}` : bolumYolu('kart'));
      },
      ayarlar: (bolum) => gezin(bolum ? `${bolumYolu('ayarlar')}?${new URLSearchParams({ bolum }).toString()}` : bolumYolu('ayarlar')),
      sablonlar: () => gezin(bolumYolu('sablonlar')),
      kilavuz: () => gezin(`${bolumYolu('ayarlar')}?kisim=kilavuz`),
      disari: (a) => gezin(DIS_SAYFALAR[a]),
      etiketMerkezi: (nolar) => {
        const yol = malzemeEtiketiYolu(nolar);
        if (yol) gezin(yol);
        return yol !== null;
      },
    };
  }, [yonlendir]);
}

// Sistem Ayarları'ndaki "Malzeme Kataloğu" bölümü: menünün "Malzeme ayarları" ekranının kendisi. Bölüm geçişi bulunduğu sayfanın
// sorgusunda kalır, kişi Sistem Ayarları'ndan çıkmaz; öteki geçişler (karta dön, dış sayfa) modülün adresine gider.
export function MalzemeAyarlariBolumu() {
  const ortam = useKatalogOrtami();
  const yetki = useMalzemeYetkisi(ortam.data);
  const genel = useGezinti();
  const [, sorguYaz] = useSearchParams();
  const git = useMemo<Gezinti>(() => ({
    ...genel,
    ayarlar: (bolum) => sorguYaz(bolum ? { bolum } : {}),
  }), [genel, sorguYaz]);

  if (ortam.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (ortam.isError) return <DurumKutusu durum="hata" mesaj="Malzeme ayarları okunamadı." yenile={() => void ortam.refetch()} />;
  return <div className="tc-myeni"><MalzemeAyarlari ortam={ortam.data} yetki={yetki} git={git} /></div>;
}

// 3839 a: malzemenin kendi sayfası (/malzemeler/kart/:kimlik). Katalogun büyük üst başı burada yoktur; sayfa kendi künyesini çizer.
export function MalzemeSayfasiEkrani() {
  const ortam = useKatalogOrtami();
  const yetki = useMalzemeYetkisi(ortam.data);
  const git = useGezinti();
  if (ortam.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (ortam.isError) return <DurumKutusu durum="hata" mesaj="Malzeme ayarları okunamadı." yenile={() => void ortam.refetch()} />;
  if (!yetki.oku) return <DurumKutusu durum="bos" mesaj="Malzeme kartlarını görme yetkin yok." />;
  return <div className="tc-myeni"><MalzemeSayfasi ortam={ortam.data} yetki={yetki} git={git} /></div>;
}

function Icerik() {
  const { bolum: parca } = useParams();
  const ortam = useKatalogOrtami();
  const yetki = useMalzemeYetkisi(ortam.data);
  const git = useGezinti();
  const yonlendir = useNavigate();
  const bolum = adrestekiBolum(parca);

  if (ortam.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (ortam.isError) return <DurumKutusu durum="hata" mesaj="Malzeme ayarları okunamadı." yenile={() => void ortam.refetch()} />;
  // Tanımsız alt adres köke döner.
  if (bolum === null) return <Navigate replace to={YENI_KOK} />;
  // 4520 a: eski bölüm adresleri Ayarlar'ın bölümüne yönlenir (yer imi ve hızlı iş kırılmaz).
  const eski = ESKI_ADRESLER[bolum];
  if (eski) return <Navigate replace to={`${bolumYolu('ayarlar')}?kisim=${eski}`} />;

  const gorunen = BOLUMLER.filter((b) => b.gorur(yetki));
  const tanim = gorunen.find((b) => b.anahtar === bolum);
  return (
    <div className="tc-myeni">
      <UstBas
        kisa={bolum === 'kart'} qrAc={() => { void yonlendir(`${YENI_KOK}?qr=1`); }}
        yeniAc={bolum === 'katalog' && yetki.yaz ? () => git.yeniKart() : null}
      />
      <div className="tc-myeni-govde">
        {tanim ? <tanim.ekran ortam={ortam.data} yetki={yetki} git={git} /> : <DurumKutusu durum="bos" mesaj="Bu bölümü görme yetkin yok." />}
      </div>
    </div>
  );
}

const ESKI_ADRESLER: Partial<Record<Bolum, AyarKismi>> = { arsiv: 'silinen', logo: 'logo', kilavuz: 'kilavuz' };

const ACIKLAMA = 'Hammadde, yarı mamul, mamul, sarf malzemesi, demirbaş, ticari mal ve hizmetleri adım adım tanımla. Her kayıt kodlu bir katalog kalemine dönüşür.';

// Prototipin üst başı: büyük başlık ve açıklama; sağda QR okut ve birim düğmeleri, altında kayıt yeri notu. Katalogda yazabilene "Yeni malzeme"
// (4520 a: menüdeki "Yeni kart" maddesinin yerine).
// 4158 a: yeni kart sihirbazında tek satır (kisa): başlık küçük, açıklama ipucuna geçer, kayıt yeri notu çıkar.
function UstBas({ kisa, qrAc, yeniAc }: { kisa: boolean; qrAc: () => void; yeniAc: (() => void) | null }) {
  const [birim, birimYaz] = useBirimSistemi();
  return (
    <header className={kisa ? 'tc-myeni-ust tc-myeni-ust-kisa' : 'tc-myeni-ust'}>
      <div className="tc-myeni-ust-bas">
        <h1 title={kisa ? ACIKLAMA : undefined}>Malzeme Kataloğu</h1>
        {!kisa && <p className="tc-myeni-ust-aciklama">{ACIKLAMA}</p>}
      </div>
      <div className="tc-myeni-ust-sag">
        <div className="tc-myeni-araclar" role="group" aria-label="Birim sistemi">
          <button type="button" title="Etiketteki QR kodunu okut" onClick={qrAc}>QR okut</button>
          <button type="button" aria-pressed={birim === 'met'} onClick={() => birimYaz('met')}>mm, kg</button>
          <button type="button" aria-pressed={birim === 'imp'} onClick={() => birimYaz('imp')}>in, lb</button>
        </div>
        {yeniAc && <Dugme tur="birincil" simge="plus" onClick={yeniAc}>Yeni malzeme</Dugme>}
        {!kisa && <p className="tc-myeni-not">Kartlar CORE veritabanında</p>}
      </div>
    </header>
  );
}
