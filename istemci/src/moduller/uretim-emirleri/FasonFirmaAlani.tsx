import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { FasonFirmalariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AramaliSecim, GitBaglantisi, IsaretKutusu, type AramaliSecenek } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { TEDARIKCILER } from './FasonaGonder.tsx';
import { siparisFirmaNotu, type FasonFirmaSecimi } from './fason-satiri.ts';

type ElleAdimi = ElleHareketSecenekleri['emirler'][number]['adimlar'][number];
type FasonFirma = NonNullable<ElleAdimi['fasonFirma']>;

const ISARETSIZ = 'fason işaretli değil';

// 4668 D1: Üretim akışının fason satırında adımın firması. Doluysa salt okunur yazı; boşsa fason işaretli etkin firmalardan seçilir, aramada
// işaretsiz etkin tedarikçiler de "fason işaretli değil" notuyla gelir. İşaretsiz seçimde "Fason olarak işaretle ve kullan" onayı istenir;
// firma ve gidiş Kaydet'te tek işlemde yazılır. Siparişin kayıtlı tedarikçisi öneridir; kayıtsızsa adıyla yazılır, ad benzerliğiyle seçim yoktur.
export function FasonFirmaAlani({ f, secim, sec, yazabilir, hata }: {
  f: FasonFirma;
  // undefined: kişi henüz seçmedi; siparişin kayıtlı ve fason işaretli tedarikçisi öneri olarak seçilir.
  secim: FasonFirmaSecimi | null | undefined;
  sec: (s: FasonFirmaSecimi | null) => void;
  // Firma yazımı üretim yeri değişimidir (uretim-emirleri.duzenle); yetkisi olmayan yalnız notu görür.
  yazabilir: boolean;
  hata?: string;
}) {
  const [ara, araYaz] = useState('');
  const firmalar = useQuery({
    queryKey: anahtarlar.fasonFirmalari,
    queryFn: () => api.get<FasonFirmalariCevabi>('/adimli-emirler/fason-firmalari'),
    enabled: yazabilir && f.id === null,
  });
  const aranan = ara.trim();
  const isaretsizler = useQuery({
    queryKey: [...anahtarlar.fasonFirmalari, 'ara', aranan] as const,
    queryFn: () => api.get<FasonFirmalariCevabi>(`/adimli-emirler/fason-firmalari?ara=${encodeURIComponent(aranan)}`),
    enabled: yazabilir && f.id === null && aranan.length >= 2,
  });
  const siparisFirmasi = f.siparis?.firmaId ?? null;
  const oneri = siparisFirmasi === null ? undefined : firmalar.data?.firmalar.find((x) => x.id === siparisFirmasi);
  useEffect(() => {
    if (secim === undefined && oneri !== undefined) sec({ id: String(oneri.id), ad: oneri.ad, fason: true, isaretle: false });
  }, [secim, oneri, sec]);
  if (f.id !== null) return <span className="tc-ua-ipucu-hucre" data-firma="">Firma: {f.ad ?? `#${String(f.id)}`}</span>;
  const not = siparisFirmaNotu(f.siparis);
  if (!yazabilir) {
    return <span className="tc-ua-ipucu-hucre" data-bos="">Bu adımın firması yok.{not === null ? '' : ` ${not}`} Firmayı emrin adımından seçin.</span>;
  }
  const secenekler = new Map<string, AramaliSecenek & { fason: boolean }>();
  for (const x of firmalar.data?.firmalar ?? []) secenekler.set(String(x.id), { deger: String(x.id), baslik: x.ad, ...(x.kod === null ? {} : { alt: x.kod }), fason: true });
  for (const x of isaretsizler.data?.firmalar ?? []) {
    if (!x.fason && !secenekler.has(String(x.id))) secenekler.set(String(x.id), { deger: String(x.id), baslik: x.ad, alt: x.kod === null ? ISARETSIZ : `${x.kod} · ${ISARETSIZ}`, fason: false });
  }
  // Seçilen işaretsiz firma arama kapanınca listeden düşmesin.
  const secili = secim ?? null;
  if (secili !== null && !secenekler.has(secili.id)) secenekler.set(secili.id, { deger: secili.id, baslik: secili.ad, alt: ISARETSIZ, fason: secili.fason });
  const farkli = secili !== null && siparisFirmasi !== null && secili.id !== String(siparisFirmasi);
  return (
    <span className="tc-ua-firma">
      {not !== null && <span className="tc-ua-ipucu-hucre" data-bos="">{not}</span>}
      {not !== null && <GitBaglantisi to={TEDARIKCILER}>Müşteri ve Tedarikçi'de açın</GitBaglantisi>}
      {siparisFirmasi !== null && firmalar.data !== undefined && oneri === undefined && (
        <span className="tc-ua-ipucu-hucre" data-bos="">{f.siparis?.no ?? 'Sipariş'} tedarikçisi fason işaretli değil; aramadan seçip işaretleyin.</span>
      )}
      <AramaliSecim
        etiket="Firma" secenekler={[...secenekler.values()]} deger={secili?.id ?? ''} yerTutucu="Firma seçin"
        sec={(d) => { const s = secenekler.get(d); sec(s === undefined ? null : { id: s.deger, ad: s.baslik, fason: s.fason, isaretle: false }); }}
        araDegisti={araYaz}
        ek={aranan.length >= 2 && isaretsizler.isFetching ? <small className="tc-ua-ipucu-hucre">Tedarikçiler aranıyor</small> : undefined}
      />
      {hata !== undefined && <small className="tc-ua-ipucu-hucre" data-bos="" role="alert">{hata}</small>}
      {farkli && f.siparis !== null && <small className="tc-ua-ipucu-hucre" data-bos="">Seçilen firma {f.siparis.no ?? 'siparişin'} tedarikçisinden farklı.</small>}
      {secili !== null && !secili.fason && (
        <IsaretKutusu etiket="Fason olarak işaretle ve kullan" checked={secili.isaretle} onChange={(o) => { sec({ ...secili, isaretle: o.target.checked }); }} />
      )}
    </span>
  );
}
