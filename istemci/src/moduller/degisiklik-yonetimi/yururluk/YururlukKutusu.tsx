import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { YURURLUK_TURU_ADLARI } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { YururlukKaydiSatiri, YururlukKayitlariCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { DurumKutusu, Kart, Rozet, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { zamanMetni } from '../../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { KOK, malzemeMetni, YururlukHalRozeti, yururlukYolu } from '../gosterim.tsx';

// Sürümlenen türün etiketi kaydın adıyla başlar ("ORN-1.H sürüm 4"); ad değişmediyse bir kez yazılır.
const SURUM_EKI = / sürüm \d+$/;
export function revizyonGecisi({ eskiRevizyon: eski, revizyon: yeni }: Pick<YururlukKaydiSatiri, 'eskiRevizyon' | 'revizyon'>): string {
  if (eski === null) return yeni;
  const ek = SURUM_EKI.exec(yeni)?.[0];
  return `${eski} → ${ek !== undefined && eski.replace(SURUM_EKI, '') === yeni.replace(SURUM_EKI, '') ? ek.trim() : yeni}`;
}
const parcalar = (k: YururlukKaydiSatiri): string => k.malzemeler.map(malzemeMetni).join(', ');

const SUTUNLAR: readonly Sutun<YururlukKaydiSatiri>[] = [
  { anahtar: 'parca', baslik: 'Parça', hucre: (k) => <div><strong className="tc-dy-mono">{parcalar(k)}</strong><div className="tc-dy-kucuk tc-dy-soluk">{YURURLUK_TURU_ADLARI[k.tur]}</div></div>, csv: parcalar },
  { anahtar: 'revizyon', baslik: 'Revizyon', hucre: revizyonGecisi, mono: true },
  { anahtar: 'alan', baslik: 'Yürürlüğe alan', hucre: (k) => <div>{k.alan.kisiAdi ?? '—'}<div className="tc-dy-kucuk tc-dy-soluk">{zamanMetni(k.alan.zaman)}</div></div>, csv: (k) => k.alan.kisiAdi ?? '' },
  {
    anahtar: 'hal', baslik: 'Durum', csv: (k) => k.hal,
    hucre: (k) => (
      <span className="tc-dy-satir-ic">
        <YururlukHalRozeti hal={k.hal} />
        {k.hal === 'bekliyor' && k.onaySayisi !== null && <span className="tc-dy-soluk">{`${k.onaySayisi}/4`}</span>}
        {k.musteriOnayi.length > 0 && <Rozet ton="uyari">Müşteri onayı bekliyor</Rozet>}
      </span>
    ),
  },
];

// 4952: hiç kayıt yokken kutu çıkmaz; boş kutu ayarı hiç kullanmayan ekibe iş gibi görünür.
export function YururlukKutusu() {
  const gezin = useNavigate();
  const [sayfa, sayfaYaz] = useState(1);
  const s = useQuery({
    queryKey: anahtarlar.yururlukKayitlari(sayfa), queryFn: () => api.get<YururlukKayitlariCevabi>(`${KOK}/yururluk-kayitlari?sayfa=${sayfa}&sayfaBoyu=10`), placeholderData: keepPreviousData,
  });
  if (s.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(s.error, 'Değişiklik emri olmadan yürürlüğe girenler alınamadı')} yenile={() => { void s.refetch(); }} />;
  if (s.data === undefined || (s.data.satirlar.length === 0 && s.data.sayfa === 1)) return null;
  const { acikSayisi, enEskiAcik } = s.data;
  return (
    <Kart
      baslik="Değişiklik emri olmadan yürürlüğe girenler" simge="alert"
      baslikEki={acikSayisi > 0 ? <Rozet ton="uyari">{`${acikSayisi} iş açık${enEskiAcik === null ? '' : `, en eskisi ${zamanMetni(enEskiAcik)}`}`}</Rozet> : undefined}
    >
      <Tablo
        etiket="Değişiklik emri olmadan yürürlüğe girenler" sutunlar={SUTUNLAR} satirlar={s.data.satirlar} satirAnahtari={(k) => k.id}
        satirSec={(k) => { void gezin(yururlukYolu(k.id)); }} mesgul={s.isPlaceholderData} bosMesaj="Kayıt yok."
        sayfalama={{ sayfa: s.data.sayfa, sayfaBoyu: s.data.sayfaBoyu, toplam: s.data.toplam, degistir: sayfaYaz, etiket: 'Yürürlük kaydı sayfaları' }}
      />
    </Kart>
  );
}
