import { Dugme, LogoRozeti, useLogoRozetleri } from '../../../../ortak/arayuz/index.ts';
import { Foy } from '../ortak/Foy.tsx';
import { KartKesiti } from '../olcu-modeli/OlcuModeli.tsx';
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
import { Muadiller, OnayPaneli, TalepPaneli, type OnayIslemi, type TalepIslemi } from './paneller.tsx';

interface Ozellikler {
  kart: KatalogKarti;
  kartlar: readonly KatalogKarti[];
  yetki: MalzemeYetkisi;
  b: KuralBaglami;
  git: Gezinti;
  kgFiyati: KgFiyati | null | undefined;
  mesgul: boolean;
  ac: (kimlik: string) => void;
  onayIslemi: (x: KartKaydi, i: OnayIslemi, neden?: string) => void;
  talepIslemi: (x: KartKaydi, i: TalepIslemi, neden?: string) => void;
  birlestir: (kimlikler: string[]) => void;
  // Stok sekmesini görmeyen rolde Logo'daki stok ve hareketler Genel'de kalır (bugün gördüğü bilgi kaybolmaz).
  logoStokuBurada?: boolean;
}

// 4520 a: föy bölümleri sekmelere ayrılır. Teknik sekme: eşdeğerler, teknik ve ek özellikler; gerisi (tanım, form ve ölçüler,
// durum ve işlem, ticari, kod ve açıklamalar, öteki türlerin tek bölümü) Genel'dedir.
const TEKNIK_BOLUMLER: ReadonlySet<string> = new Set(['Eşdeğerler ve diğer adlar', 'Teknik özellikler', 'Ek özellikler']);
const teknikMi = (baslik: string): boolean => TEKNIK_BOLUMLER.has(baslik);
export const teknikBolumuVar = (x: KartKaydi, b: KuralBaglami): boolean => K.foyVerisi(x, b).bolumler.some((f) => teknikMi(f.baslik));

// Bölüm kalemi: sayfadaki "Düzenle" ile aynı koşulda görünür, kartı o bölümün adımında açar.
function bolumDuzenle(kart: KatalogKarti, yetki: MalzemeYetkisi, b: KuralBaglami, git: Gezinti) {
  if (!yetki.yaz || K.pasifKilitli(kart.kayit, b)) return undefined;
  return (baslik: string) => {
    const adim = bolumAdimi(kart.kayit, baslik, b);
    return adim === null ? null : () => { git.yeniKart({ kart: kart.kimlik, bolum: String(adim) }); };
  };
}

// Malzeme sayfasının Genel sekmesi (3839 a; 4520 a sekmelere bölündü): birleştirilmiş ve mükerrer uyarısı, talep, onay, föyün tanım,
// ölçü ve ticari bölümleri (sağda kesit çizimi), Logo'ya gönderim ve demirbaş. Kod, ad ve tür sayfa başlığındadır; föy başı tekrar çizilmez.
export function KartBilgisi({
  kart, kartlar, yetki, b, git, kgFiyati, mesgul, ac, onayIslemi, talepIslemi, birlestir, logoStokuBurada = false,
}: Ozellikler) {
  const x = kart.kayit;
  const kayitlar = kartlar.map((k) => k.kayit);
  const yerine = yerineOf(x);
  const ayni = yerine ? [] : K.benzerKartlar(x, kayitlar, b).filter((r) => r.seviye === 'ayni');
  const hizmet = x.tur === 'hizmet';
  const kilitli = K.pasifKilitli(x, b);
  const logo = useLogoRozetleri('malzeme', [kart.no]);
  const logoDurumu = logo.durum(kart.no);
  return (
    <div className="tc-mk-kart-bilgisi">
      {(logoDurumu !== null || logo.hata) && (
        <div className="tc-mk-logo-durum">
          <LogoRozeti bilgi={logoDurumu} hata={logo.hata} baslik />
          {logoDurumu?.neden && <small className="tc-mk-soluk">{logoDurumu.neden}</small>}
        </div>
      )}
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
      <TalepPaneli x={x} yetki={yetki} b={b} mesgul={mesgul} islem={(i, n) => talepIslemi(x, i, n)} />
      <OnayPaneli x={x} yetki={yetki} b={b} mesgul={mesgul} islem={(i, n) => onayIslemi(x, i, n)} />
      <div className="tc-ms-genel">
        <Foy
          veri={K.foyVerisi(x, b)} {...(kgFiyati !== undefined ? { kgFiyati } : {})} kgFiyatiKilitli={!yetki.kgFiyatiOkur}
          suz={(baslik) => !teknikMi(baslik)} basliksiz duzenle={bolumDuzenle(kart, yetki, b, git)}
        />
        {x.tur === 'hammadde' && <aside className="tc-ms-genel-cizim" aria-label="Kesit çizimi"><KartKesiti x={x} b={b} /></aside>}
      </div>
      {logoStokuBurada && !hizmet && x.com.kod && <LogoBolumu kod={x.com.kod} birim={x.com.birim ?? ''} />}
      {!hizmet && <LogoyaGonderBolumu kimlik={kart.kimlik} yazar={yetki.yaz} />}
      {x.tur === 'demirbas' && <DemirbasBolumu kimlik={kart.kimlik} yazar={yetki.yaz && !kilitli} />}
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
