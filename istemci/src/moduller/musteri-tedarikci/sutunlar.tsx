import type { ReactNode } from 'react';
import type { FirmaKaydi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { Rozet, kayitIziSutunu, kisaParca, type KisaTarif, type Sutun } from '../../ortak/arayuz/index.ts';
import { iliskiMetni, type FirmaSuzgeci } from './firma-suzgeci.ts';
import { IliskiRozetleri, PostaBagi, TelefonBagi } from './isaretler.tsx';
import { CrmRozeti, crmSorulur, type CrmBilgisi } from './logo-crm.tsx';
import { kategoriAdi } from './siniflandirma.ts';

type S = Sutun<FirmaKaydi>;
const kategoriler = (f: FirmaKaydi): string => f.kategoriler.map(kategoriAdi).join(', ');
const sektorler = (f: FirmaKaydi): string => f.sektorler.map((s) => s.ad).join(', ');

const FIRMA: S = { anahtar: 'ad', baslik: 'Firma', sabit: 'sol', csv: (f) => f.ad, hucre: (f) => <strong className="tc-mt-firma">{f.ad}</strong> };
const KOD: S = { anahtar: 'kod', baslik: 'Kod', mono: true, kirilmaz: true, hucre: (f) => f.kod };
const NE: S = { anahtar: 'kategori', baslik: 'Ne yapar, ne satar', kes: true, csv: kategoriler, hucre: (f) => kategoriler(f) || null };
const SEKTOR: S = { anahtar: 'sektor', baslik: 'Sektör', kes: true, csv: sektorler, hucre: (f) => sektorler(f) || null };
// Telefon ve e-posta listede düz yazıdır: satıra basmak kartı açar, arama ya da posta programını değil.
const TEL: S = { anahtar: 'telefon', baslik: 'Telefon', mono: true, kirilmaz: true, hucre: (f) => f.telefon };
const POSTA: S = { anahtar: 'eposta', baslik: 'E-posta', kirilmaz: true, hucre: (f) => f.ePosta };
const IL: S = { anahtar: 'il', baslik: 'İl', kirilmaz: true, hucre: (f) => f.il };
const SINIF: S = { anahtar: 'sinif', baslik: 'Sınıf', hucre: (f) => f.musteriSinifi };
const IZ = kayitIziSutunu((f: FirmaKaydi) => f.iz);

export interface SutunKaynagi {
  // Öteki modüllerin tedarikçi sütunları (firma-yuvasi.ts); yetkisi olmayana boş gelir.
  ek: readonly S[];
  uyari: (id: number) => ReactNode;
  crm: (id: number) => CrmBilgisi | null;
  // Yazma yetkisi yoksa null: bağlama düğmesi çizilmez.
  bagla: ((f: FirmaKaydi) => void) | null;
}

function logoSutunu({ crm, bagla }: SutunKaynagi): S {
  return {
    anahtar: 'logo', baslik: 'Logo', kirilmaz: true, csv: (f) => (f.logoKayitNo === null ? 'Bağlı değil' : 'Bağlı'),
    hucre: (f) => {
      if (f.logoKayitNo !== null) {
        return (
          <span className="tc-mt-logo-bag" title={f.logoCariKodu === null ? undefined : `Logo cari kodu ${f.logoCariKodu}`}>
            <Rozet ton="tamam">Bağlı</Rozet>{crmSorulur(f) && <CrmRozeti bilgi={crm(f.id)} />}
          </span>
        );
      }
      if (bagla === null) return <span className="tc-mt-yok">Bağlı değil</span>;
      return <button type="button" className="tc-mt-bagla" aria-label={`${f.ad} firmasını Logo'ya bağla`} onClick={(o) => { o.stopPropagation(); bagla(f); }}>Logo&apos;ya bağla</button>;
    },
  };
}

// Süzgece göre sütunlar: müşteride sınıf ve sektör, tedarikçi ve fasonda onay, belge ve puan önde gelir.
export function firmaSutunlari(s: FirmaSuzgeci, k: SutunKaynagi): S[] {
  const logo = logoSutunu(k);
  if (s === 'musteri') return [FIRMA, KOD, SINIF, SEKTOR, TEL, POSTA, IL, logo, IZ];
  if (s === 'tedarikci' || s === 'fason') return [FIRMA, ...k.ek, NE, TEL, KOD, IL, logo, SEKTOR, IZ];
  const iliski: S = { anahtar: 'iliski', baslik: 'İlişki', kirilmaz: true, csv: iliskiMetni, hucre: (f) => <IliskiRozetleri f={f} uyari={k.uyari(f.id)} /> };
  return [FIRMA, KOD, iliski, NE, TEL, POSTA, IL, logo, SEKTOR, IZ];
}

export const kisaFirma = (uyari: SutunKaynagi['uyari']): KisaTarif<FirmaKaydi> => (f, sutun) => ({
  baslik: sutun('ad'),
  rozet: kisaParca(<IliskiRozetleri f={f} uyari={uyari(f.id)} />, 'iliski'),
  alt: [sutun('kod'), sutun('il')],
  satirlar: [
    [f.kategoriler.length > 0 ? sutun('kategori') : null],
    [f.telefon ? kisaParca(<TelefonBagi no={f.telefon} />, 'telefon') : null, f.ePosta ? kisaParca(<PostaBagi adres={f.ePosta} />, 'eposta') : null],
  ],
});
