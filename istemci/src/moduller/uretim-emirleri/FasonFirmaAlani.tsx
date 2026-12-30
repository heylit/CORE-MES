import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { FasonFirmalariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AramaliAlan, AramaliSecim, GitBaglantisi, IsaretKutusu, type AramaliSecenek } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { TEDARIKCILER } from './FasonaGonder.tsx';
import { siparisFirmaNotu, type FasonFirmaSecimi } from './fason-satiri.ts';
import './uretim-akisi.css';

type ElleAdimi = ElleHareketSecenekleri['emirler'][number]['adimlar'][number];
type FasonFirma = NonNullable<ElleAdimi['fasonFirma']>;

const ISARETSIZ = 'fason işaretli değil';

// 4668: fason firma seçicisi. Fason işaretli etkin firmalar listelenir; aramada işaretsiz etkin tedarikçiler de "fason işaretli değil" notuyla
// gelir ve seçilince "Fason olarak işaretle ve kullan" onayı istenir (işaretlemeyi sunucu müşteri-tedarikçi yetkisiyle yazar).
// gorunurEtiket: pencere formunda öteki alanlar gibi etiket üstte yazılır; tablo hücresinde sütun başlığı yeter.
export function FasonFirmaSecici({ etiket, secim, sec, hata, gorunurEtiket = false }: {
  etiket: string; secim: FasonFirmaSecimi | null; sec: (s: FasonFirmaSecimi | null) => void; hata?: string; gorunurEtiket?: boolean;
}) {
  const [ara, araYaz] = useState('');
  const firmalar = useFasonFirmalari(true);
  const aranan = ara.trim();
  const isaretsizler = useQuery({
    queryKey: [...anahtarlar.fasonFirmalari, 'ara', aranan] as const,
    queryFn: () => api.get<FasonFirmalariCevabi>(`/adimli-emirler/fason-firmalari?ara=${encodeURIComponent(aranan)}`),
    enabled: aranan.length >= 2,
  });
  const secenekler = new Map<string, AramaliSecenek & { fason: boolean }>();
  for (const x of firmalar.data?.firmalar ?? []) if (x.fason) secenekler.set(String(x.id), { deger: String(x.id), baslik: x.ad, ...(x.kod === null ? {} : { alt: x.kod }), fason: true });
  for (const x of isaretsizler.data?.firmalar ?? []) {
    if (!x.fason && !secenekler.has(String(x.id))) secenekler.set(String(x.id), { deger: String(x.id), baslik: x.ad, alt: x.kod === null ? ISARETSIZ : `${x.kod} · ${ISARETSIZ}`, fason: false });
  }
  // Seçilen işaretsiz firma arama kapanınca listeden düşmesin.
  if (secim !== null && !secenekler.has(secim.id)) secenekler.set(secim.id, { deger: secim.id, baslik: secim.ad, alt: ISARETSIZ, fason: secim.fason });
  const ozellikler = {
    etiket, secenekler: [...secenekler.values()], deger: secim?.id ?? '', yerTutucu: 'Firma seçin',
    sec: (d: string) => { const x = secenekler.get(d); sec(x === undefined ? null : { id: x.deger, ad: x.baslik, fason: x.fason, isaretle: false }); },
    araDegisti: araYaz,
    ek: aranan.length >= 2 && isaretsizler.isFetching ? <small className="tc-ua-ipucu-hucre">Tedarikçiler aranıyor</small> : undefined,
  };
  // Hata düzeltilecek kutuya bağlanır: firma yoksa seçiciye, işaretleme onayı eksikse işaret kutusuna.
  const alanHatasi = gorunurEtiket && secim === null ? hata : undefined;
  return (
    <>
      {gorunurEtiket ? <AramaliAlan {...ozellikler} {...(alanHatasi === undefined ? {} : { hata: alanHatasi })} /> : <AramaliSecim {...ozellikler} />}
      {hata !== undefined && alanHatasi === undefined && <small className="tc-ua-ipucu-hucre" data-bos="" role="alert">{hata}</small>}
      {secim !== null && !secim.fason && (
        <IsaretKutusu etiket="Fason olarak işaretle ve kullan" checked={secim.isaretle} aria-invalid={hata !== undefined || undefined} onChange={(o) => { sec({ ...secim, isaretle: o.target.checked }); }} />
      )}
    </>
  );
}

export const useFasonFirmalari = (acik: boolean) => useQuery({
  queryKey: anahtarlar.fasonFirmalari,
  queryFn: () => api.get<FasonFirmalariCevabi>('/adimli-emirler/fason-firmalari'),
  enabled: acik,
});

// 4668 D1: Üretim akışının fason satırında adımın firması. Doluysa salt okunur yazı; boşsa FasonFirmaSecici; firma ve gidiş Kaydet'te tek
// işlemde yazılır. Siparişin kayıtlı tedarikçisi öneridir; kayıtsızsa adıyla yazılır, ad benzerliğiyle seçim yoktur.
// etiket: pencere formunda öteki alanlar gibi üstte yazılır; tablo hücresinde verilmez.
export function FasonFirmaAlani({ f, secim, sec, yazabilir, hata, etiket }: {
  f: FasonFirma;
  // undefined: kişi henüz seçmedi; siparişin kayıtlı ve fason işaretli tedarikçisi öneri olarak seçilir.
  secim: FasonFirmaSecimi | null | undefined;
  sec: (s: FasonFirmaSecimi | null) => void;
  // Firma yazımı üretim yeri değişimidir (uretim-emirleri.duzenle); yetkisi olmayan yalnız notu görür.
  yazabilir: boolean;
  hata?: string;
  etiket?: string;
}) {
  const firmalar = useFasonFirmalari(yazabilir && f.id === null);
  const siparisFirmasi = f.siparis?.firmaId ?? null;
  const oneri = siparisFirmasi === null ? undefined : firmalar.data?.firmalar.find((x) => x.id === siparisFirmasi);
  useEffect(() => {
    if (secim === undefined && oneri !== undefined) sec({ id: String(oneri.id), ad: oneri.ad, fason: true, isaretle: false });
  }, [secim, oneri, sec]);
  if (f.id !== null) return <span className="tc-ua-firma"><span className="tc-ua-ipucu-hucre" data-firma="">Firma: {f.ad ?? `#${String(f.id)}`}</span></span>;
  const not = siparisFirmaNotu(f.siparis);
  if (!yazabilir) {
    return <span className="tc-ua-firma"><span className="tc-ua-ipucu-hucre" data-bos="">Bu adımın firması yok.{not === null ? '' : ` ${not}`} Firmayı emrin adımından seçin.</span></span>;
  }
  const secili = secim ?? null;
  const farkli = secili !== null && siparisFirmasi !== null && secili.id !== String(siparisFirmasi);
  return (
    <span className="tc-ua-firma">
      {not !== null && <span className="tc-ua-ipucu-hucre" data-bos="">{not}</span>}
      {not !== null && <GitBaglantisi to={TEDARIKCILER}>Müşteri ve Tedarikçi'de açın</GitBaglantisi>}
      {siparisFirmasi !== null && firmalar.data !== undefined && oneri === undefined && (
        <span className="tc-ua-ipucu-hucre" data-bos="">{f.siparis?.no ?? 'Sipariş'} tedarikçisi fason işaretli değil; aramadan seçip işaretleyin.</span>
      )}
      <FasonFirmaSecici etiket={etiket ?? 'Firma'} gorunurEtiket={etiket !== undefined} secim={secili} sec={sec} {...(hata === undefined ? {} : { hata })} />
      {farkli && f.siparis !== null && <small className="tc-ua-ipucu-hucre" data-bos="">Seçilen firma {f.siparis.no ?? 'siparişin'} tedarikçisinden farklı.</small>}
    </span>
  );
}
