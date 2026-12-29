import type { ReactNode } from 'react';
import { Dugme, KayitIziHucresi, useLogoRozetleri } from '../../../../ortak/arayuz/index.ts';
import { Foy } from '../ortak/Foy.tsx';
import { KartKesiti } from '../olcu-modeli/OlcuModeli.tsx';
import { KiminMalzemesi } from '../ortak/musteri-mali.tsx';
import { ResimAlani } from '../ortak/ResimAlani.tsx';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { Gezinti } from '../sekmeler.ts';
import type { KatalogKarti, KartKaydi } from '../tipler.ts';
import type { KgFiyati } from '../veri.ts';
import type { MalzemeYetkisi } from '../yetki.ts';
import { KartAlternatifleri } from '../alternatifler/KartAlternatifleri.tsx';
import { AltKartlarBolumu } from './AltKartlarBolumu.tsx';
import { DemirbasBolumu } from './DemirbasBolumu.tsx';
import { LogoBolumu } from './LogoBolumu.tsx';
import { LogoyaGonderBolumu } from './LogoyaGonderBolumu.tsx';
import { bolumAdimi } from '../sihirbaz/acilis.ts';
import { kimlikOf, yerineOf } from './liste.ts';
import { Muadiller, onayBilgisi, TalepPaneli, type TalepIslemi } from './paneller.tsx';

interface Ozellikler {
  kart: KatalogKarti;
  kartlar: readonly KatalogKarti[];
  yetki: MalzemeYetkisi;
  b: KuralBaglami;
  git: Gezinti;
  kgFiyati: KgFiyati | null | undefined;
  mesgul: boolean;
  ac: (kimlik: string) => void;
  talepIslemi: (x: KartKaydi, i: TalepIslemi, neden?: string) => void;
  birlestir: (kimlikler: string[]) => void;
  // Stok sekmesini görmeyen rolde Logo'daki stok ve hareketler Genel'de kalır (bugün gördüğü bilgi kaybolmaz).
  logoStokuBurada?: boolean;
  // Kartın canlı bölümleri (stok, sipariş, üretim); künyenin üstünde durur.
  canli?: ReactNode;
  // Alış fiyatları; Ticari bölümünün altında, o bölüm yoksa kendi bölümünde.
  alis?: ReactNode;
}

// 4520 a: föy bölümleri sekmelere ayrılır. Teknik sekme: eşdeğerler, teknik ve ek özellikler; gerisi (tanım, form ve ölçüler,
// durum ve işlem, ticari, kod ve açıklamalar, öteki türlerin tek bölümü) Genel'dedir.
const TEKNIK_BOLUMLER: ReadonlySet<string> = new Set(['Eşdeğerler ve diğer adlar', 'Teknik özellikler', 'Ek özellikler']);
const teknikMi = (baslik: string): boolean => TEKNIK_BOLUMLER.has(baslik);
// Üretilen parçada kartın elle yazılan operasyon listesi, sayfadaki Üretim bölümünün rotasıyla karışmasın.
const BOLUM_ADI: Readonly<Record<string, string>> = { Operasyonlar: 'Karttaki operasyonlar' };
const bolumAdi = (baslik: string): string => BOLUM_ADI[baslik] ?? baslik;
export const teknikBolumuVar = (x: KartKaydi, b: KuralBaglami): boolean => K.foyVerisi(x, b).bolumler.some((f) => teknikMi(f.baslik));

// Bölüm kalemi: sayfadaki "Düzenle" ile aynı koşulda görünür, kartı o bölümün adımında açar.
function bolumDuzenle(kart: KatalogKarti, yetki: MalzemeYetkisi, b: KuralBaglami, git: Gezinti) {
  if (!yetki.yaz || K.pasifKilitli(kart.kayit, b)) return undefined;
  return (baslik: string) => {
    const adim = bolumAdimi(kart.kayit, baslik, b);
    return adim === null ? null : () => { git.yeniKart({ kart: kart.kimlik, bolum: String(adim) }); };
  };
}

// Malzeme sayfasının Genel sekmesi (3839 a; 4520 a sekmelere bölündü): birleştirilmiş ve mükerrer uyarısı, talep, canlı bölümler, föyün
// tanım, ölçü (kesit çizimiyle) ve ticari bölümleri, Logo'ya gönderim ve demirbaş; en altta kaydı açan, düzenleyen ve onaylayan. Kod, ad ve tür sayfa başlığındadır; föy başı tekrar çizilmez.
export function KartBilgisi({
  kart, kartlar, yetki, b, git, kgFiyati, mesgul, ac, talepIslemi, birlestir, logoStokuBurada = false, canli, alis = null,
}: Ozellikler) {
  const x = kart.kayit;
  const kayitlar = kartlar.map((k) => k.kayit);
  const yerine = yerineOf(x);
  const ayni = yerine ? [] : K.benzerKartlar(x, kayitlar, b).filter((r) => r.seviye === 'ayni');
  const hizmet = x.tur === 'hizmet';
  const kilitli = K.pasifKilitli(x, b);
  const logoNedeni = useLogoRozetleri('malzeme', [kart.no]).durum(kart.no)?.neden;
  const foy = K.foyVerisi(x, b);
  const ticariVar = foy.bolumler.some((f) => f.baslik === 'Ticari');
  const onaylayan = K.onayDurum(x, b) === 'aktif' ? onayBilgisi(x, b) : '';
  return (
    <div className="tc-mk-kart-bilgisi">
      {logoNedeni && <p className="tc-ms-not">Logo: <span>{logoNedeni}</span></p>}
      {yerine && (
        <p className="tc-mk-uyari" data-ton="hata">
          <b>Bu kart birleştirildi.</b> Yerine{' '}
          <button type="button" className="tc-mk-bag" onClick={() => ac(yerine.id)}>{yerine.kod}</button> kartını kullan.
        </p>
      )}
      {ayni.length > 0 && (
        <p className="tc-mk-uyari" data-ton="hata">
          <b>Mükerrer:</b>{' '}
          {ayni.map((r, i) => (
            <span key={kimlikOf(r.x)}>{i > 0 && ', '}<button type="button" className="tc-mk-bag" onClick={() => ac(kimlikOf(r.x))}>{r.x.com.kod}</button></span>
          ))}{' '}
          ile aynı ({ayni[0]!.neden}).
          {yetki.yaz && yetki.onayla && <Dugme onClick={() => birlestir([kart.kimlik, ...ayni.map((r) => kimlikOf(r.x))])}>Birleştir…</Dugme>}
        </p>
      )}
      <KiminMalzemesi x={x} />
      <TalepPaneli x={x} yetki={yetki} b={b} mesgul={mesgul} islem={(i, n) => talepIslemi(x, i, n)} />
      {canli}
      <div className="tc-ms-kunye">
        <Foy
          veri={foy} {...(kgFiyati !== undefined ? { kgFiyati } : {})} kgFiyatiKilitli={!yetki.kgFiyatiOkur}
          suz={(baslik) => !teknikMi(baslik)} basliksiz duzenle={bolumDuzenle(kart, yetki, b, git)} bolumAdi={bolumAdi}
          ek={(baslik) => (x.tur === 'hammadde' && baslik === 'Form ve ölçüler' ? <aside className="tc-ms-kesit" aria-label="Kesit çizimi"><KartKesiti x={x} b={b} /></aside> : baslik === 'Ticari' ? alis : null)}
        />
        {!ticariVar && alis && <section className="tc-foy-bolum" aria-label="Alış">{alis}</section>}
      </div>
      {logoStokuBurada && !hizmet && x.com.kod && <LogoBolumu kod={x.com.kod} birim={x.com.birim ?? ''} />}
      {!hizmet && <LogoyaGonderBolumu kimlik={kart.kimlik} yazar={yetki.yaz} />}
      {x.tur === 'demirbas' && <DemirbasBolumu kimlik={kart.kimlik} yazar={yetki.yaz && !kilitli} />}
      {(kart.iz !== undefined || onaylayan !== '') && <div className="tc-ms-iz">{kart.iz && <KayitIziHucresi iz={kart.iz} />}{onaylayan && <span className="tc-ms-not">{onaylayan}</span>}</div>}
    </div>
  );
}

// Teknik sekme: föyün eşdeğer, teknik ve ek özellik bölümleri.
export function KartTeknik({ kart, b, yetki, git }: Pick<Ozellikler, 'kart' | 'b' | 'yetki' | 'git'>) {
  return <Foy veri={K.foyVerisi(kart.kayit, b)} suz={teknikMi} basliksiz agirlik={false} duzenle={bolumDuzenle(kart, yetki, b, git)} />;
}

// Dosyalar sekmesi: teknik resim, 3B model ve fotoğraf (yükleme ve silme kuralı ResimAlani'nda).
export function KartDosyalari({ kart }: { kart: KatalogKarti }) {
  return <ResimAlani tur={kart.kayit.tur} no={kart.no} />;
}

// Alternatifler sekmesi: alt kartlar, alternatif setleri ve muadiller.
export function KartAlternatifSekmesi({ kart, kartlar, yetki, b, git, ac }: Pick<Ozellikler, 'kart' | 'kartlar' | 'yetki' | 'b' | 'git' | 'ac'>) {
  const x = kart.kayit;
  const hizmet = x.tur === 'hizmet';
  return (
    <div className="tc-mk-kart-bilgisi">
      {!hizmet && <AltKartlarBolumu kart={kart} kartlar={kartlar} yetki={yetki} git={git} ac={ac} />}
      {!hizmet && <KartAlternatifleri kart={kart} kartlar={kartlar} yetki={yetki} ac={ac} />}
      <Muadiller x={x} kayitlar={kartlar.map((k) => k.kayit)} b={b} ac={ac} />
    </div>
  );
}
