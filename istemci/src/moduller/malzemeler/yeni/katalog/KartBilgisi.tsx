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
import { DepodaBolumu } from './DepodaBolumu.tsx';
import { TurKunyesi } from '../ortak/TurKunyesi.tsx';
import { kategoriAdi, turAdi, turKisa, turOf } from './kategori.ts';
import { LogoBolumu } from './LogoBolumu.tsx';
import { LogoyaGonderBolumu } from './LogoyaGonderBolumu.tsx';
import { kimlikOf, yerineOf } from './liste.ts';
import { Muadiller, OnayPaneli, Revizyonlar, TalepPaneli, type OnayIslemi, type TalepIslemi } from './paneller.tsx';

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
}

// Malzeme sayfasının "Kart" sekmesi (3839 a; eskiden sağdan açılan föy penceresi): birleştirilmiş ve mükerrer uyarısı, talep, onay,
// föy, Logo, demirbaş, resim, depo, alt kartlar, alternatifler, muadiller ve revizyon geçmişi. Eylemler sayfanın başlığındadır.
export function KartBilgisi({
  kart, kartlar, yetki, b, git, kgFiyati, mesgul, ac, onayIslemi, talepIslemi, birlestir,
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
      <Foy
        veri={K.foyVerisi(x, b)} {...(kgFiyati !== undefined ? { kgFiyati } : {})} kgFiyatiKilitli={!yetki.kgFiyatiOkur}
        kunye={<TurKunyesi tur={turOf(x)} kisa={turKisa(turOf(x), b)} ad={turAdi(turOf(x), b)} kategori={kategoriAdi(x, b)} tamAd />}
      />
      {x.tur === 'hammadde' && <KartKesiti x={x} b={b} />}
      {!hizmet && x.com.kod && <LogoBolumu kod={x.com.kod} birim={x.com.birim ?? ''} />}
      {!hizmet && <LogoyaGonderBolumu kimlik={kart.kimlik} yazar={yetki.yaz} />}
      {x.tur === 'demirbas' && <DemirbasBolumu kimlik={kart.kimlik} yazar={yetki.yaz && !kilitli} />}
      <ResimAlani tur={x.tur} no={kart.no} />
      {!hizmet && x.com.kod && <DepodaBolumu no={kart.no} kod={x.com.kod} birim={x.com.birim ?? ''} />}
      {!hizmet && <AltKartlarBolumu kart={kart} kartlar={kartlar} yetki={yetki} git={git} ac={ac} />}
      {!hizmet && <KartAlternatifleri kart={kart} kartlar={kartlar} yetki={yetki} ac={ac} />}
      <Muadiller x={x} kayitlar={kayitlar} b={b} ac={ac} />
      <Revizyonlar x={x} />
    </div>
  );
}
