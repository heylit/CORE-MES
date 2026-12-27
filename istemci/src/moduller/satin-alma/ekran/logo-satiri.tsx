import { useEffect, useRef, type ReactNode } from 'react';
import type { LogoAynaKalemi } from '#paylasilan/sozlesme/logo.ts';
import type { LogoBekleyenBelge } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { LOGO_DURUM_ADI, Rozet } from '../../../ortak/arayuz/index.ts';
import { BEKLEYEN_HALI, KalemKarti, aynaParaMetni, eksikOzeti } from '../../logo/disari.ts';
import type { HazirBelge } from '../merkez/belge-pdf.ts';
import { siparisEmriAyari, siparisEmriHTML } from '../merkez/siparis-emri.ts';
import { S, settings, yenile } from '../merkez/store.ts';
import { fmtDate, norm } from '../merkez/util.ts';

// 4763: henüz sipariş olmamış Logo belgesinin Siparişler listesindeki satırı. Talebi ve sipariş kimliği yoktur; kalem satırında yalnız
// `logoKalemi` hücreleri dolar.
export type LogoSatiri = LogoBekleyenBelge & { anahtar: string; logoKalemi?: { k: LogoAynaKalemi; sira: number } };
export const logoSatiri = (b: LogoBekleyenBelge): LogoSatiri => ({ ...b, anahtar: `logo:${String(b.logoKayitNo)}` });
export const logoSatiriMi = <S extends object>(s: S | LogoSatiri): s is LogoSatiri => 'logoKayitNo' in s;

const miktarBicimi = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
export const logoFirmaAdi = (b: Pick<LogoBekleyenBelge, 'coreFirma' | 'cariAdi' | 'cariKodu'>): string => b.coreFirma?.ad ?? b.cariAdi ?? b.cariKodu ?? 'Firma okunamadı';
export const logoBelgeNo = (b: Pick<LogoBekleyenBelge, 'no' | 'logoNo'>): string => b.no ?? b.logoNo;
const kalemAdi = (k: LogoAynaKalemi): string => [k.kod, k.ad].filter(Boolean).join(' · ') || '—';
const kalemMiktari = (k: LogoAynaKalemi): string | null => (k.miktar === null ? null : `${miktarBicimi.format(Number(k.miktar))}${k.birim ? ` ${k.birim}` : ''}`);
const miktarMetni = (b: LogoSatiri): string | null => {
  const [tek, ...oteki] = b.kalemler;
  return tek === undefined ? null : oteki.length > 0 ? `${String(b.kalemler.length)} kalem` : kalemMiktari(tek);
};
const konuMetni = (b: LogoSatiri): string => b.kalemler.map(kalemAdi).join(', ');
const tarihMetni = (g: string | null): string => (g === null ? '' : fmtDate(g));

// Sütun anahtarına göre belge satırının hücresi; burada olmayan sütun (talep, proje, sebep, kalan, işlem) boş kalır.
const HUCRE: Readonly<Record<string, (b: LogoSatiri) => ReactNode>> = {
  no: (b) => <span className="sa-ekran-govde"><span>{logoBelgeNo(b)}</span>{b.no !== null && <small className="sa-sp-logo-no">{`Logo no: ${b.logoNo}`}</small>}</span>,
  durum: (b) => <Rozet ton={BEKLEYEN_HALI[b.hal].ton}>{BEKLEYEN_HALI[b.hal].metin}</Rozet>,
  ted: (b) => (b.coreFirma !== null ? <b>{b.coreFirma.ad}</b> : <span className="sa-ekran-govde sa-sp-kayitsiz"><b>{logoFirmaAdi(b)}</b><small className="sa-sp-logo-no">CORE'da yok</small></span>),
  konu: konuMetni,
  beklenen: (b) => (b.termin === null ? null : fmtDate(b.termin)),
  gelen: miktarMetni,
  tutar: (b) => (b.net === null ? null : <span className="sa-ekran-govde"><span>{aynaParaMetni(b.net, b.paraBirimi)}</span><small className="sa-sp-logo-no">Logo tutarı</small></span>),
  logo: () => <Rozet ton="tamam">{LOGO_DURUM_ADI.logoda}</Rozet>,
  tarih: (b) => fmtDate(b.tarih),
};
const CSV: Readonly<Record<string, (b: LogoSatiri) => string>> = {
  no: (b) => `${logoBelgeNo(b)}${b.no === null ? '' : ` (Logo ${b.logoNo})`}`,
  durum: (b) => BEKLEYEN_HALI[b.hal].metin,
  ted: (b) => `${logoFirmaAdi(b)}${b.coreFirma === null ? ' (CORE\'da yok)' : ''}`,
  eksik: (b) => eksikOzeti(b.eksik) ?? '',
  konu: konuMetni,
  beklenen: (b) => b.termin ?? '',
  gelen: (b) => miktarMetni(b) ?? '',
  tutar: (b) => (b.net === null ? '' : `${aynaParaMetni(b.net, b.paraBirimi)} (Logo tutarı)`),
  logo: () => LOGO_DURUM_ADI.logoda,
  tarih: (b) => b.tarih,
};
const KALEM: Readonly<Record<string, (k: LogoAynaKalemi, b: LogoSatiri, sira: number) => ReactNode>> = {
  no: (_k, _b, sira) => <span className="sa-sp-kalem-no">{`${String(sira)}. kalem`}</span>,
  konu: kalemAdi,
  gelen: kalemMiktari,
  tutar: (k, b) => (k.tutar === null ? null : aynaParaMetni(k.tutar, b.paraBirimi)),
  eksik: (k) => (k.eksik === null ? null : <KalemKarti k={k} />),
};
export const logoHucresi = (anahtar: string, b: LogoSatiri): ReactNode =>
  (b.logoKalemi !== undefined ? KALEM[anahtar]?.(b.logoKalemi.k, b, b.logoKalemi.sira) : HUCRE[anahtar]?.(b)) ?? null;
export const logoCsv = (anahtar: string, b: LogoSatiri): string => CSV[anahtar]?.(b) ?? '';
export const logoKalemSatirlari = (b: LogoSatiri): LogoSatiri[] | null =>
  (b.logoKalemi !== undefined || b.kalemler.length <= 1 ? null
    : b.kalemler.map((k, i) => ({ ...b, anahtar: `${b.anahtar}#${String(i + 1)}`, logoKalemi: { k, sira: i + 1 } })));

export const logoAranan = (b: LogoSatiri): string => norm([b.no ?? '', b.logoNo, logoFirmaAdi(b), b.cariKodu ?? '', konuMetni(b)].join(' '));
// Listenin sütun sıralaması; burada olmayan sütun CSV değeriyle sıralanır. Gelen oranı belgede yoktur, sonda kalır.
const SIRA: Readonly<Record<string, (b: LogoSatiri) => string | number | null>> = {
  no: logoBelgeNo, ted: logoFirmaAdi, tutar: (b) => (b.net === null ? null : Number(b.net)), beklenen: (b) => b.termin, gelen: () => null,
};
export const logoSiraDegeri = (anahtar: string, b: LogoSatiri): string | number | null => (SIRA[anahtar] ?? ((x) => logoCsv(anahtar, x)))(b);
// Tarih sütununda süzgeç ekrandaki tarihe göre çalışır.
export const logoSuzgecMetni = (anahtar: string, b: LogoSatiri): string => (anahtar === 'beklenen' ? tarihMetni(b.termin) : anahtar === 'tarih' ? fmtDate(b.tarih) : logoCsv(anahtar, b));

// Belgenin kâğıdı: bilinmeyen (ödeme, KDV, Logo'da yoksa termin) boş basılır, uydurulmaz. Numarası CORE siparişi sayılmasın diye sunucu
// PDF'i yoktur; "EKSİK BELGE" ibaresiyle tarayıcıda basılır.
// Sunucunun ondalık metni noktalıdır; elle girişi okuyan parseNum "12.375"i on iki bin sayar.
const sayiya = (m: string | null): number | null => (m === null ? null : Number(m));
export function logoBelgesininEmri(b: LogoBekleyenBelge, logo: string | null): HazirBelge {
  const f = S.istekFormu;
  const ayar = siparisEmriAyari(f?.icerik);
  return {
    pdf: null,
    html: siparisEmriHTML({
      siparisNo: logoBelgeNo(b), siparisTarihi: b.tarih, rfqNo: null, talepNo: '',
      tedarikci: { ad: logoFirmaAdi(b), kod: b.cariKodu ?? '', eposta: '' },
      veren: { kurum: f?.kurum.unvan || settings().company || '', birim: 'Satın Alma', hazirlayan: '', eposta: f?.kurum.eposta ?? '' },
      odeme: '', paraBirimi: b.paraBirimi ?? '', teslimYeri: '', not: `Logo no: ${b.logoNo}`,
      kalemler: b.kalemler.map((k) => ({
        ad: k.ad ?? k.kod ?? 'Adı okunamadı', kod: k.kod ?? '', ek: k.eksik === null ? [] : [k.eksik], miktar: sayiya(k.miktar), birim: k.birim ?? '', net: sayiya(k.birimFiyat), teslim: '',
      })),
      nakliye: null, digerMasraf: null, kdvOrani: null, onaylayan: null, eksik: eksikOzeti(b.eksik) ?? BEKLEYEN_HALI[b.hal].metin,
      // Hangi kalemin olduğu bilinmediği için tabloya yazılmaz.
      teslimTarihi: b.termin === null ? 'Termin yok' : `En erken ${tarihMetni(b.termin)}`,
    }, ayar, logo),
  };
}

// Logo tarafı değişince (belge CORE kaydı oldu, satır kayda girdi) listenin kendi verisi de tazelenir; Siparişler'inki merkezin açılış verisidir.
export function useLogoDegisinceYenile(imza: string | undefined, tazele: () => unknown = yenile): void {
  const onceki = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (imza === undefined) return;
    if (onceki.current !== undefined && onceki.current !== imza) void tazele();
    onceki.current = imza;
  }, [imza, tazele]);
}
