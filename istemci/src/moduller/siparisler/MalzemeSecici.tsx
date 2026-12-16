import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { KalemRevizyonu, MalzemeSecenegi, MalzemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { DurumKutusu, Girdi, Pencere, Rozet, Tablo, useMalzemeLogoSecimi, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';

export interface SecilenKart {
  no: number;
  kod: string | null;
  ad: string;
  birim: string | null;
  aciklamalar: readonly string[];
  // 3400-3: kartın yerlilik oranı (yüzde); yoksa ya da bilinmiyorsa null.
  yerlilikOrani: string | null;
  // 3429-3 F: kart türü (mamul, yarimamul, ticari...); yalnız aramadan seçilen kartta bilinir, kayıtlı kalemde yoktur.
  tur?: string;
  // 3438 a: kartın revizyonu ve ailenin yürürlükteki kartı; revizyon ailesinde değilse null, bilinmiyorsa yok.
  revizyon?: KalemRevizyonu | null;
  // 4515 (2 a): Logo'dan alınmış, onay bekleyen kart; kalem "Kart onay bekliyor" uyarısıyla girer. Bilinmiyorsa yok.
  onayBekliyor?: boolean;
  // Kayıtlı kalemde sunucunun kart uyarısı (onay bekliyor ya da reddedildi); aramadan seçilen kartta yok.
  uyari?: string;
}

export const KART_ONAY_BEKLIYOR = 'Kart onay bekliyor';
export const KART_ONAY_IPUCU = 'Kart Logo\'dan alındı, onay bekliyor; kalem uyarıyla girer, sipariş onayı geçer.';

// 2120: satırda kartın adı, altında Açıklama 1-3; ad yoksa tire, açıklama yoksa ikinci satır çizilmez.
export function KalemMetni({ ad, aciklamalar }: { ad: string | null; aciklamalar: readonly string[] }) {
  return (
    <span className="tc-sp-kalem-metni">
      <span>{ad ?? '—'}</span>
      {aciklamalar.length > 0 && <span className="tc-sp-kalem-ac">{aciklamalar.join(' · ')}</span>}
    </span>
  );
}

export const secilenKartMetni = (k: SecilenKart): string =>
  [`${k.kod ?? ''} ${k.ad}${k.birim ? ` (${k.birim})` : ''}`.trim(), ...k.aciklamalar].join(' · ');


export const kartSecimi = (m: MalzemeSecenegi): SecilenKart => ({
  no: m.no, kod: m.kod, ad: m.ad ?? m.kod, birim: m.birim, aciklamalar: m.aciklamalar, yerlilikOrani: m.yerlilikOrani, tur: m.tur, revizyon: m.revizyon,
  onayBekliyor: m.onayBekliyor === true,
});

// Sunucu yalnız aktif mamul, yarı mamul ve ticari mal kartlarını verir (SIP-02); Logo'dan alınmış onay bekleyen kart sonda, rozetli (4515).
const SUTUNLAR: readonly Sutun<MalzemeSecenegi>[] = [
  { anahtar: 'kod', baslik: 'Stok kodu', mono: true, kirilmaz: true, hucre: (m) => m.kod },
  {
    anahtar: 'ad', baslik: 'Ad',
    hucre: (m) => (m.onayBekliyor === true ? (
      <span className="tc-sp-kalem-termin">
        <KalemMetni ad={m.ad} aciklamalar={m.aciklamalar} />
        <Rozet ton="uyari" gorunum="cizgi">{KART_ONAY_BEKLIYOR}</Rozet>
      </span>
    ) : <KalemMetni ad={m.ad} aciklamalar={m.aciklamalar} />),
  },
  { anahtar: 'birim', baslik: 'Birim', hucre: (m) => m.birim ?? '—' },
];

interface Ozellikler {
  acik: boolean;
  kapat: () => void;
  sec: (kart: SecilenKart) => void;
}

// Kart seçimi malzemeler modülünün aramasını çağıran ortak arama ucundan yapılır; yalnız kullanımdaki kartlar gelir.
export function MalzemeSecici({ acik, kapat, sec }: Ozellikler) {
  const [metin, metinYaz] = useState('');
  const istemci = useQueryClient();
  // 4515 (2 a): Logo'dan alınan kart taslak açılır ve listede "Kart onay bekliyor" ile seçilir; liste alınca tazelenir.
  const q = metin.trim();
  const logo = useMalzemeLogoSecimi({ alindiSonra: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.malzemeArama(q) }); } });
  const liste = useQuery({
    queryKey: anahtarlar.malzemeArama(q),
    queryFn: () => api.get<MalzemeSecenekleriCevabi>(`/siparisler/malzeme-secenekleri${sorguMetni({ ara: q })}`),
    enabled: acik,
  });
  const satirlar = liste.data?.satirlar ?? [];

  return (
    <Pencere acik={acik} kapat={kapat} baslik="Malzeme kartı seç" tur="yan">
      <div className="tc-sp-yigin">
        <Girdi etiket="Kart ara" type="search" value={metin} onChange={(o) => metinYaz(o.target.value)} placeholder="Stok kodu ya da ad" autoComplete="off" />
        <p className="tc-sp-ipucu">Yalnız mamul, yarı mamul ve ticari mal kartları satılır.</p>
        {liste.isError ? (
          <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Kartlar alınamadı')} yenile={() => { void liste.refetch(); }} />
        ) : (
          <Tablo
            etiket="Malzeme kartları"
            sutunlar={SUTUNLAR}
            satirlar={satirlar}
            satirAnahtari={(m) => m.no}
            satirSec={(m) => sec(kartSecimi(m))}
            mesgul={liste.isPending}
            bosMesaj={liste.isPending ? 'Yükleniyor' : 'Satılabilir kart bulunamadı.'}
          />
        )}
        {/* 4463: Logo'da da kendiliğinden bakılır. */}
        {acik && logo.bolum(q)}
      </div>
      {logo.pencere}
    </Pencere>
  );
}
