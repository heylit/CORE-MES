import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { KABUL_GEREKCESI_ILETISI, KURUL_BIRIM_ADLARI, YURURLUK_KAYDI_HALI_ADLARI, YURURLUK_TURU_ADLARI, yururlukTuruMetni } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { YururlukDegiseni, YururlukKabulGovdesi, YururlukKaydiCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { CokSatir, Dugme, DurumKutusu, Kart, Pencere, SayfaBasligi, Simge, Tablo, useBildirim, type Sutun } from '../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { emirYolu, KOK, malzemeMetni, talepYolu } from '../gosterim.tsx';
import { useKomut } from '../komut.ts';
import { Kunye } from '../ortak/Kunye.tsx';
import { SiradakiAdim } from '../ortak/SiradakiAdim.tsx';
import { Kurul } from '../talep/Kurul.tsx';
import { revizyonGecisi } from './YururlukKutusu.tsx';
import '../degisiklik-yonetimi.css';

const DEGISEN_SUTUNLARI: readonly Sutun<YururlukDegiseni & { sira: number }>[] = [
  { anahtar: 'yer', baslik: 'Yer', hucre: (d) => d.yer ?? '—', csv: (d) => d.yer ?? '' },
  { anahtar: 'alan', baslik: 'Alan', hucre: (d) => d.alan },
  { anahtar: 'eski', baslik: 'Eski', hucre: (d) => d.eski ?? '—', csv: (d) => d.eski ?? '' },
  { anahtar: 'yeni', baslik: 'Yeni', hucre: (d) => <strong>{d.yeni ?? '—'}</strong>, csv: (d) => d.yeni ?? '' },
];
// NC programının başlık alanlarında yer yoktur; bütün satırlar yersizse sütun boş durmaz.
const YERSIZ_SUTUNLAR = DEGISEN_SUTUNLARI.filter((s) => s.anahtar !== 'yer');

function KabulPenceresi({ kayit, ad, kapat }: { kayit: YururlukKaydiCevabi; ad: string; kapat: () => void }) {
  const { bildir } = useBildirim();
  const [gerekce, gerekceYaz] = useState('');
  const [yerelHata, yerelHataYaz] = useState<string | undefined>(undefined);
  const komut = useKomut(`${KOK}/yururluk-kayitlari/${kayit.id}/kabul`, () => { bildir('tamam', 'Revizyon gerekçeyle kabul edildi.'); kapat(); }, 'Kaydedilemedi');
  const gonder = () => {
    if (gerekce.trim() === '') { yerelHataYaz(KABUL_GEREKCESI_ILETISI); return; }
    yerelHataYaz(undefined);
    const govde: YururlukKabulGovdesi = { gerekce };
    komut.gonder(govde);
  };
  return (
    <Pencere
      acik kapat={kapat} baslik={`Gerekçeyle kabul et: ${ad}`}
      alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={komut.yukleniyor} onClick={gonder}>Kabul et</Dugme></>}
    >
      <div className="tc-dy-form">
        <p className="tc-dy-soluk">Revizyon yürürlükte kalır; ret ve gerekçeniz kayıtta birlikte durur.</p>
        <CokSatir etiket="Gerekçe" value={gerekce} maxLength={1000} required hata={yerelHata} onChange={(e) => { gerekceYaz(e.target.value); }} />
        {komut.hata && <p className="tc-dy-hata" role="alert">{komut.hata}</p>}
      </div>
    </Pencere>
  );
}

function Adim({ kayit, ad }: { kayit: YururlukKaydiCevabi; ad: string }) {
  const [kabul, kabulYaz] = useState(false);
  const ret = kayit.kurul?.find((s) => s.hal === 'reddetti');
  switch (kayit.hal) {
    case 'onay_istenmedi':
      return <SiradakiAdim tur="bitti" baslik="Yürürlükte, onay istenmedi" aciklama="Bu tür için ayar Geçer; kayıt yalnız geçmiş için tutulur." />;
    case 'bekliyor':
      return <SiradakiAdim tur="bekliyor" baslik="Yürürlükte, dört birimin onayı bekleniyor" aciklama="Üretim bu onayı beklemez." />;
    case 'onaylandi':
      return <SiradakiAdim tur="bitti" baslik="Dört birim onayladı" />;
    case 'emirle_onaylandi':
      return <SiradakiAdim tur="bitti" baslik="Değişiklik emriyle onaylandı" aciklama={kayit.emir === null ? undefined : <Link to={emirYolu(kayit.emir.id)}>{kayit.emir.no}</Link>} />;
    case 'reddedildi':
      return (
        <>
          <SiradakiAdim
            tur="durdu" baslik={ret === undefined ? 'Reddedildi, revizyon yürürlükte' : `${KURUL_BIRIM_ADLARI[ret.birim]} reddetti, revizyon yürürlükte`}
            aciklama={<>{ret?.imza?.aciklama && <>{`Gerekçe: ${ret.imza.aciklama}`}<br /></>}{kayit.kabulEngeli ?? (kayit.kabulEdebilir ? 'Yeni bir revizyonla düzeltin ya da gerekçe yazarak kabul edin.' : 'Düzeltmek ya da gerekçeyle kabul etmek Planlama Müdürü\'ne düşer.')}</>}
          >
            {kayit.kabulEdebilir && <Dugme tur="birincil" simge="check" onClick={() => { kabulYaz(true); }}>Gerekçeyle kabul et</Dugme>}
          </SiradakiAdim>
          {kabul && <KabulPenceresi kayit={kayit} ad={ad} kapat={() => { kabulYaz(false); }} />}
        </>
      );
    case 'kabul_edildi':
      return <SiradakiAdim tur="bitti" baslik="Ret gerekçeyle kabul edildi" aciklama={kayit.kabul === null ? undefined : `${kayit.kabul.kisiAdi ?? 'Bilinmeyen kişi'}, ${tarihSaatMetni(kayit.kabul.zaman)}: ${kayit.kabul.gerekce}`} />;
    case 'yerine_gecti':
      return <SiradakiAdim tur="bitti" baslik="Yerine yeni revizyon yürürlüğe girdi" />;
  }
}

export function YururlukDetay() {
  const { id } = useParams();
  const kayitId = Number(id);
  const gecerli = Number.isInteger(kayitId) && kayitId > 0;
  const s = useQuery({ queryKey: anahtarlar.yururlukKaydi(kayitId), queryFn: () => api.get<YururlukKaydiCevabi>(`${KOK}/yururluk-kayitlari/${kayitId}`), enabled: gecerli });
  if (!gecerli) return <DurumKutusu durum="bos" mesaj="Kayıt bulunamadı." />;
  if (s.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(s.error, 'Kayıt alınamadı')} yenile={() => { void s.refetch(); }} />;
  if (s.isPending) return <DurumKutusu durum="yukleniyor" />;
  const k = s.data;
  const ad = `${k.malzemeler.map(malzemeMetni).join(', ')} ${yururlukTuruMetni(k.tur)}`;
  const { satirlar, toplam } = k.degisenler;
  const degisenParcalar = k.malzemeler.filter((m) => !m.yururlukte);
  return (
    <section className="tc-dy">
      <SayfaBasligi
        baslik={ad}
        alt={<nav aria-label="Konum" className="tc-dy-iz"><Link to={KOK}>Bugün</Link> / Değişiklik emri olmadan yürürlüğe girenler</nav>}
      />
      <Kunye
        etiket="Kayıt künyesi"
        alanlar={[
          ['Parça', <span className="tc-dy-mono">{k.malzemeler.map(malzemeMetni).join(', ')}</span>],
          ...(degisenParcalar.length > 0 && degisenParcalar.length < k.malzemeler.length
            ? [['Yerine yenisi giren parça', <span className="tc-dy-mono">{degisenParcalar.map(malzemeMetni).join(', ')}</span>] as const] : []),
          ['Tür', YURURLUK_TURU_ADLARI[k.tur]],
          ['Revizyon', <span className="tc-dy-mono">{revizyonGecisi(k)}</span>],
          ['Yürürlüğe alan', k.alan.kisiAdi ?? '—'],
          ['Zaman', tarihSaatMetni(k.alan.zaman)],
          ['Durum', YURURLUK_KAYDI_HALI_ADLARI[k.hal]],
        ]}
      />
      {k.musteriOnayi.length > 0 && (
        <p className="tc-dy-not tc-dy-not-uyari tc-dy-satir-ic"><Simge ad="alert" /><span>Müşteri onayı bekliyor: {k.musteriOnayi.map((t, sira) => <Fragment key={t.id}>{sira > 0 && ', '}<Link to={talepYolu(t.id)}>{t.no}</Link></Fragment>)}</span></p>
      )}
      <Adim kayit={k} ad={ad} />
      {k.kurul !== null && (
        <Kurul
          satirlar={k.kurul}
          konu={{
            no: ad, yol: `${KOK}/yururluk-kayitlari/${k.id}/imza`,
            retNotu: 'Revizyon yürürlükte kalır; düzeltmek ya da gerekçeyle kabul etmek Planlama Müdürü\'ne düşer. Öteki birimler artık imzalayamaz.', retIletisi: 'Revizyon reddedildi.',
            yetkiliNotu: 'Birime yetkili atayın ya da revizyonu yürürlüğe almayan bir sistem yöneticisi gerekçeyle imzalasın.',
          }}
        />
      )}
      <Kart baslik="Ne değişti">
        <Tablo
          etiket="Ne değişti" sutunlar={satirlar.some((d) => d.yer !== null) ? DEGISEN_SUTUNLARI : YERSIZ_SUTUNLAR} satirlar={satirlar.map((d, sira) => ({ ...d, sira }))} satirAnahtari={(d) => d.sira}
          bosMesaj="Eski ve yeni değer kayıtlı değil."
        />
        {toplam > satirlar.length && <p className="tc-dy-kucuk tc-dy-soluk">{`${toplam} değişikliğin ilk ${satirlar.length} tanesi.`}</p>}
      </Kart>
    </section>
  );
}
