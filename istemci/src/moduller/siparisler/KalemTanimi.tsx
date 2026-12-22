import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MalzemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { api } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AramaKutusu } from './AramaKutusu.tsx';
import { useMalzemeLogoSecimi } from '../../ortak/arayuz/index.ts';
import { miktarMetni } from './gorunum.ts';
import { kartSecimi, type SecilenKart } from './MalzemeSecici.tsx';

const TUR_ADI: Readonly<Record<string, string>> = { mamul: 'Mamul', yarimamul: 'Yarı mamul', ticari_mal: 'Ticari mal' };
const EN_AZ_HARF = 2;
const EN_COK_SONUC = 8;
const secenekleriAl = (ara: string) => api.get<MalzemeSecenekleriCevabi>(`/siparisler/malzeme-secenekleri${sorguMetni({ ara })}`);

interface Ozellikler {
  etiket: string;
  tanim: string;
  tanimYaz: (tanim: string) => void;
  sec: (kart: SecilenKart) => void;
  // Bağlı kartın adı; kart yoksa null.
  kartAdi: string | null;
  hata?: string;
}

// 3400-1: kalem tanımına yazınca satılabilir kartlar altında açılır; seçilen kart kaleme bağlanır. Seçilmezse yazılan tanımla
// kartsız kalem kalır (siparişe dönüşmeden kart seçilir). İki harften kısa metinde aranmaz. Ayrı seçim penceresi yoktur: kartlı
// kalemde kartın adından farklı yazılan metin de aranır; listeden seçilen kart eskisinin yerine geçer, seçilmezse kart kalır.
export function KalemTanimi({ etiket, tanim, tanimYaz, sec, kartAdi, hata }: Ozellikler) {
  const karta = kartAdi !== null;
  const [ara, araYaz] = useState('');
  useEffect(() => {
    const sayac = setTimeout(() => araYaz(tanim.trim()), 300);
    return () => clearTimeout(sayac);
  }, [tanim]);
  // Kartı seçili kalemin formu açtığı tanım aranmaz: kart zaten seçilidir. Kart bırakılınca ya da tanım değişince aranır.
  const [acilisTanimi] = useState(() => (karta ? tanim.trim() : null));
  const aranir = ara.length >= EN_AZ_HARF && ara !== kartAdi && !(karta && ara === acilisTanimi);
  const liste = useQuery({
    queryKey: anahtarlar.malzemeArama(ara),
    queryFn: () => secenekleriAl(ara),
    enabled: aranir,
  });
  const istemci = useQueryClient();
  const sonSec = useRef(sec);
  sonSec.current = sec;
  // 4555: teklif kaleminde de Logo'ya bakılır (sipariş kalemindeki gibi); Al kartı taslak açar ve alınan kart kaleme seçilir.
  const logo = useMalzemeLogoSecimi({
    alindiSonra: (k) => {
      void istemci.fetchQuery({ queryKey: anahtarlar.malzemeArama(k.kod), queryFn: () => secenekleriAl(k.kod), staleTime: 0 })
        .then((c) => {
          const bekleyenler = c.satirlar.filter((x) => x.onayBekliyor === true);
          const m = c.satirlar.find((x) => x.kod === k.kod) ?? (bekleyenler.length === 1 ? bekleyenler[0] : undefined);
          if (m !== undefined) sonSec.current(kartSecimi(m));
        })
        .catch(() => undefined);
    },
  });
  const satirlar = aranir ? (liste.data?.satirlar ?? []).slice(0, EN_COK_SONUC) : [];
  const not = !aranir ? undefined
    : liste.isError ? 'Kartlar alınamadı; yazdığınız tanımla devam edebilirsiniz.'
      : liste.isPending ? 'Aranıyor' : undefined;
  // 4555: "seçmezseniz" açıklaması açılır listenin değil kutunun altındadır; altta açılan Logo bölümünün başlığını örtmez. Alanın kendi
  // ipucu geniş kalem tablosunda gizlenir (kalem-tablosu.css), bu yüzden kutunun dışında ayrı satırdır.
  const ipucu = !aranir || not !== undefined ? undefined
    : karta ? 'Seçmezseniz kart kalır, tanım yazdığınız gibi gider.'
      : 'Seçmezseniz yazdığınız tanımla kartsız kalem olur; siparişe dönüşmeden kart seçilir.';

  return (
    <div className="tc-sp-yigin">
    <AramaKutusu
      etiket={etiket}
      zorunlu={!karta}
      placeholder={karta ? 'Boşsa malzeme adı yazılır; başka kart için yazın' : 'Yazın: kartlar listelenir ya da tanım olarak kalır'}
      metin={tanim}
      yaz={tanimYaz}
      secenekler={satirlar.map((m) => ({
        anahtar: String(m.no),
        kod: m.kod,
        ad: m.ad ?? m.kod,
        ek: [TUR_ADI[m.tur] ?? m.tur, m.birim, m.yerlilikOrani === null ? null : `%${miktarMetni(m.yerlilikOrani)} yerli`].filter(Boolean).join(' · '),
      }))}
      sec={(s) => { const m = satirlar.find((x) => String(x.no) === s.anahtar); if (m !== undefined) sec(kartSecimi(m)); }}
      {...(not === undefined ? {} : { not })}
      {...(hata === undefined ? {} : { hata })}
    />
    {ipucu !== undefined && <p className="tc-sp-ipucu">{ipucu}</p>}
    {aranir && logo.bolum(ara)}
    {logo.pencere}
    </div>
  );
}
