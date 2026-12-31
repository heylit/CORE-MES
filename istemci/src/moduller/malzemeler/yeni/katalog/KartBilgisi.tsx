import type { ReactNode } from 'react';
import { Dugme, Kart, KayitIziHucresi, useLogoRozetleri } from '../../../../ortak/arayuz/index.ts';
import { Foy } from '../ortak/Foy.tsx';
import { KiminMalzemesi } from '../ortak/musteri-mali.tsx';
import { ResimAlani } from '../ortak/ResimAlani.tsx';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { Gezinti } from '../sekmeler.ts';
import type { KatalogKarti, KartKaydi } from '../tipler.ts';
import type { MalzemeYetkisi } from '../yetki.ts';
import { KartAlternatifleri } from '../alternatifler/KartAlternatifleri.tsx';
import { AltKartlarBolumu } from './AltKartlarBolumu.tsx';
import { DemirbasBolumu } from './DemirbasBolumu.tsx';
import { LogoBolumu } from './LogoBolumu.tsx';
import { LogoyaGonderBolumu } from './LogoyaGonderBolumu.tsx';
import { bolumAdimi } from '../sihirbaz/acilis.ts';
import { teknikMi } from '../sayfa/Kunye.tsx';
import { kimlikOf, yerineOf } from './liste.ts';
import { Muadiller, onayBilgisi, TalepPaneli, type TalepIslemi } from './paneller.tsx';

interface Ozellikler {
  kart: KatalogKarti;
  kartlar: readonly KatalogKarti[];
  yetki: MalzemeYetkisi;
  b: KuralBaglami;
  git: Gezinti;
  mesgul: boolean;
  ac: (kimlik: string) => void;
  talepIslemi: (x: KartKaydi, i: TalepIslemi, neden?: string) => void;
  birlestir: (kimlikler: string[]) => void;
  // Stok sekmesini görmeyen rolde Logo'daki stok ve hareketler Özet'te kalır (bugün gördüğü bilgi kaybolmaz).
  logoStokuBurada?: boolean;
  // Eksik bilgi, canlı listeler ve künye; sayfa kurar, burada uyarıların altına dizilir.
  children: ReactNode;
}

// Kartın elle yazılan operasyon listesi, Üretim sekmesindeki rotayla karışmasın.
const BOLUM_ADI: Readonly<Record<string, string>> = { Operasyonlar: 'Karttaki operasyonlar' };
export const teknikBolumuVar = (x: KartKaydi, b: KuralBaglami): boolean => K.foyVerisi(x, b).bolumler.some((f) => teknikMi(f.baslik));

// Bölüm kalemi: sayfadaki "Düzenle" ile aynı koşulda görünür, kartı o bölümün adımında açar.
function bolumDuzenle(kart: KatalogKarti, yetki: MalzemeYetkisi, b: KuralBaglami, git: Gezinti) {
  if (!yetki.yaz || K.pasifKilitli(kart.kayit, b)) return undefined;
  return (baslik: string) => {
    const adim = bolumAdimi(kart.kayit, baslik, b);
    return adim === null ? null : () => { git.yeniKart({ kart: kart.kimlik, bolum: String(adim) }); };
  };
}

// Malzeme sayfasının Özet sekmesi: uyarılar ve talep, sayfanın verdiği canlı listeler ve künye, Logo'ya gönderim ve demirbaş; en altta
// kaydı açan, düzenleyen ve onaylayan.
export function KartBilgisi({ kart, kartlar, yetki, b, mesgul, ac, talepIslemi, birlestir, logoStokuBurada = false, children }: Omit<Ozellikler, 'git'>) {
  const x = kart.kayit;
  const kayitlar = kartlar.map((k) => k.kayit);
  const yerine = yerineOf(x);
  const ayni = yerine ? [] : K.benzerKartlar(x, kayitlar, b).filter((r) => r.seviye === 'ayni');
  const hizmet = x.tur === 'hizmet';
  const kilitli = K.pasifKilitli(x, b);
  const logoNedeni = useLogoRozetleri('malzeme', [kart.no]).durum(kart.no)?.neden;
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
      {children}
      {logoStokuBurada && !hizmet && x.com.kod && <LogoBolumu kod={x.com.kod} birim={x.com.birim ?? ''} />}
      {!hizmet && <LogoyaGonderBolumu kimlik={kart.kimlik} yazar={yetki.yaz} />}
      {x.tur === 'demirbas' && <DemirbasBolumu kimlik={kart.kimlik} yazar={yetki.yaz && !kilitli} />}
      {(kart.iz !== undefined || onaylayan !== '') && <div className="tc-ms-iz">{kart.iz && <KayitIziHucresi iz={kart.iz} />}{onaylayan && <span className="tc-ms-not">{onaylayan}</span>}</div>}
    </div>
  );
}

// Teknik sekmenin föyü. Kısa bölümler önce: uzun özellik listesi sona kalınca iki sütun dengelenir.
export function KartTeknik({ kart, b, yetki, git }: Pick<Ozellikler, 'kart' | 'b' | 'yetki' | 'git'>) {
  if (!teknikBolumuVar(kart.kayit, b)) return null;
  const veri = K.foyVerisi(kart.kayit, b);
  const uzun = (baslik: string) => baslik === 'Teknik özellikler';
  return (
    <Kart>
      <Foy
        veri={{ ...veri, bolumler: [...veri.bolumler.filter((f) => !uzun(f.baslik)), ...veri.bolumler.filter((f) => uzun(f.baslik))] }} suz={teknikMi} basliksiz agirlik={false} duzenle={bolumDuzenle(kart, yetki, b, git)}
        bolumAdi={(baslik) => BOLUM_ADI[baslik] ?? baslik}
      />
    </Kart>
  );
}

// Dosyalar sekmesi: teknik resim, 3B model ve fotoğraf (yükleme ve silme kuralı ResimAlani'nda).
export function KartDosyalari({ kart }: { kart: KatalogKarti }) {
  return <ResimAlani tur={kart.kayit.tur} no={kart.no} />;
}

// Alternatifler: alt kartlar, alternatif setleri ve muadiller.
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
