import type { ReactNode } from 'react';
import type { LogoAynaKalemi } from '#paylasilan/sozlesme/logo.ts';
import type { BirlesikSiparisSatiri } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { LOGO_DURUM_ADI, Rozet } from '../../ortak/arayuz/index.ts';
import { BEKLEYEN_HALI, KalemKarti, aynaParaMetni, eksikOzeti } from '../logo/disari.ts';
import { kalemSayisiHucresi } from './liste-hucreleri.tsx';
import { miktarMetni, tarihMetni, terminMetni } from './gorunum.ts';

// 4763: henüz sipariş olmamış Logo belgesinin sipariş listesindeki satırı. Sipariş kimliği yoktur; satır anahtarı sunucudaki birleşik
// sıralamadaki gibi eksi Logo kayıt numarasıdır, siparişlerle çakışmaz. Kalem satırında yalnız `logoKalemi` hücreleri dolar.
export type LogoSatiri = Extract<BirlesikSiparisSatiri, { kaynak: 'logo' }> & { id: number; logoKalemi?: { k: LogoAynaKalemi; sira: number } };
export const logoSatiri = (b: Extract<BirlesikSiparisSatiri, { kaynak: 'logo' }>): LogoSatiri => ({ ...b, id: -b.logoKayitNo });

const kalemAdi = (k: LogoAynaKalemi): string => [k.kod, k.ad].filter(Boolean).join(' · ') || '—';
const kalemMiktari = (k: LogoAynaKalemi): string | null => (k.miktar === null ? null : `${miktarMetni(k.miktar)}${k.birim ? ` ${k.birim}` : ''}`);
const kalemFiyati = (k: LogoAynaKalemi, b: LogoSatiri): string | null => (k.birimFiyat === null ? null : aynaParaMetni(k.birimFiyat, b.paraBirimi));
// Okunamayan belgenin termini bilinmez; "Termin yok" yalnız okunan belgede yazılır.
export const belgeTermini = (b: Pick<LogoSatiri, 'hal' | 'termin'>): string => (b.termin === null && b.hal === 'okunamadi' ? '—' : terminMetni(b.termin));
const tekKalem = (b: LogoSatiri): LogoAynaKalemi | null => (b.kalemler.length === 1 ? b.kalemler[0] ?? null : null);
const kalemMetni = (b: LogoSatiri): string | null => {
  const k = tekKalem(b);
  return k !== null ? kalemAdi(k) : b.kalemler.length === 0 ? null : `${String(b.kalemler.length)} kalem`;
};
export const logoFirmaAdi = (b: Pick<LogoSatiri, 'coreFirma' | 'cariAdi' | 'cariKodu'>): string => b.coreFirma?.ad ?? b.cariAdi ?? b.cariKodu ?? 'Firma okunamadı';
const tekten = (b: LogoSatiri, f: (k: LogoAynaKalemi) => string | null): string | null => { const k = tekKalem(b); return k === null ? null : f(k); };

// Sütun anahtarına göre belge satırının hücresi; burada olmayan sütun (sevk, kalan, firma kodu, arşivleyen) boş kalır.
const HUCRE: Readonly<Record<string, (b: LogoSatiri, ara: string) => ReactNode>> = {
  no: (b) => (
    <span className="tc-sp-ad">
      <strong className="mono tc-sp-kod">{b.no ?? b.logoNo}</strong>
      {b.no !== null && <span className="tc-sp-soluk tc-sp-tek" title={`Logo no: ${b.logoNo}`}>Logo no: {b.logoNo}</span>}
    </span>
  ),
  firma: (b) => (b.coreFirma !== null ? b.coreFirma.ad : <span className="tc-sp-ad"><span>{logoFirmaAdi(b)}</span><span className="tc-sp-soluk">CORE'da yok</span></span>),
  musteriSiparisNo: (b) => b.musteriSiparisNo ?? '—',
  siparisTarihi: (b) => tarihMetni(b.tarih),
  termin: belgeTermini,
  tutar: (b) => (b.net === null ? null : <span className="tc-sp-ad"><span>{aynaParaMetni(b.net, b.paraBirimi)}</span><span className="tc-sp-soluk">Logo tutarı</span></span>),
  kalem: (b, ara) => (tekKalem(b) !== null ? kalemMetni(b) : kalemSayisiHucresi(ara, b.kalemler.map((k) => ({ ad: kalemAdi(k), aranan: [[k.kod, k.ad]] })))),
  miktar: (b) => tekten(b, kalemMiktari),
  birimFiyat: (b) => tekten(b, (k) => kalemFiyati(k, b)),
  durum: (b) => <Rozet ton={BEKLEYEN_HALI[b.hal].ton}>{BEKLEYEN_HALI[b.hal].metin}</Rozet>,
  logo: () => <Rozet ton="tamam">{LOGO_DURUM_ADI.logoda}</Rozet>,
};
const CSV: Readonly<Record<string, (b: LogoSatiri) => string>> = {
  no: (b) => [b.no ?? b.logoNo, b.no === null ? null : `(Logo ${b.logoNo})`].filter(Boolean).join(' '),
  firma: (b) => `${logoFirmaAdi(b)}${b.coreFirma === null ? ' (CORE\'da yok)' : ''}`,
  musteriSiparisNo: (b) => b.musteriSiparisNo ?? '',
  siparisTarihi: (b) => tarihMetni(b.tarih),
  termin: (b) => (b.termin === null ? '' : tarihMetni(b.termin)),
  tutar: (b) => (b.net === null ? '' : `${aynaParaMetni(b.net, b.paraBirimi)} (Logo tutarı)`),
  kalem: (b) => kalemMetni(b) ?? '',
  miktar: (b) => tekten(b, kalemMiktari) ?? '',
  birimFiyat: (b) => tekten(b, (k) => kalemFiyati(k, b)) ?? '',
  eksik: (b) => eksikOzeti(b.eksik) ?? '',
  durum: (b) => BEKLEYEN_HALI[b.hal].metin,
  logo: () => LOGO_DURUM_ADI.logoda,
};
const KALEM: Readonly<Record<string, (k: LogoAynaKalemi, b: LogoSatiri, sira: number) => ReactNode>> = {
  no: (_k, _b, sira) => <span className="tc-sp-soluk">{`${String(sira)}. kalem`}</span>,
  kalem: kalemAdi,
  miktar: kalemMiktari,
  birimFiyat: kalemFiyati,
  tutar: (k, b) => (k.tutar === null ? null : aynaParaMetni(k.tutar, b.paraBirimi)),
  eksik: (k) => (k.eksik === null ? null : <KalemKarti k={k} />),
};

export const logoHucresi = (anahtar: string, b: LogoSatiri, ara: string): ReactNode =>
  (b.logoKalemi !== undefined ? KALEM[anahtar]?.(b.logoKalemi.k, b, b.logoKalemi.sira) : HUCRE[anahtar]?.(b, ara)) ?? null;
export const logoCsv = (anahtar: string, b: LogoSatiri): string => CSV[anahtar]?.(b) ?? '';
export const logoKalemSatirlari = (b: LogoSatiri): LogoSatiri[] | null =>
  (b.logoKalemi !== undefined || b.kalemler.length <= 1 ? null : b.kalemler.map((k, i) => ({ ...b, logoKalemi: { k, sira: i + 1 } })));
