import { useEffect, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { UretimGirisiCevabi, UretimGirisiEmri, UretimGirisiKaydi, UretimGirisiKayitlariCevabi, UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { URETIM_GIRISI_ARAMA_SINIRI, URETIM_GIRISI_SORUN_ADLARI, type UretimGirisiSuzgeci } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Pencere, Rozet, Tablo, useTelefon, Yenile, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../../ortak/arayuz/durum.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { zamanMetni } from '../../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from '../anahtarlar.ts';
import './uretim-girisi.css';

// 4770 D1: her emir bir satır, altında operasyonları; operasyonda gelen, fasona giden, sağlam ya da dönen, hurda, kalan ve varsa tek sorun.
// Yalnız okur: sorunun yazdığı eksik bugünkü yoldan (Kayıtlar > Üretim ekle) girilir. Süzgeç, arama ve sayfa sunucudadır.
const CIPLER: readonly { deger: UretimGirisiSuzgeci; ad: string }[] = [
  { deger: 'sorunlu', ad: 'Sorunlu' }, { deger: 'kalan', ad: 'Kalanı var' }, { deger: 'fason', ad: 'Fason' }, { deger: 'smartes', ad: 'SmartES' }, { deger: 'hepsi', ad: 'Hepsi' },
];
const DURUM: Readonly<Record<UretimGirisiOperasyonu['durum'], readonly [string, RozetTonu]>> = { bekliyor: ['Bekliyor', 'pasif'], calisiyor: ['Çalışıyor', 'bilgi'], tamam: ['Tamam', 'tamam'] };
const KAYIT_ADI: Readonly<Record<UretimGirisiKaydi['tur'], string>> = {
  saglam: 'Sağlam', hurda: 'Hurda', 'karar-bekliyor': 'Kalite kararı bekliyor', red: 'Reddedildi', hatali: 'Hatalı ayrıldı', giden: 'Fasona giden', donen: 'Fasondan dönen', 'donen-hurda': 'Hasarlı dönen',
};
const KAYNAK_ADI: Readonly<Record<NonNullable<UretimGirisiKaydi['kaynak']>, string>> = { terminal: 'Terminal', elle: 'Elle', smartes: 'SmartES', gecmis: 'Geçmiş giriş', fason: 'Fason' };
const ARAMA_BEKLEME_MS = 300;

interface Satir { emir: UretimGirisiEmri; op: UretimGirisiOperasyonu | null }
// Emir satırında operasyona ait hücre boş kalır; çizgi "değer yok" demektir.
const BOS = <span />;
const YOK = <span className="ug-yok">—</span>;
const adet = (n: number | null): ReactNode => (n === null ? YOK : sayiYaz(n));
const firmada = (o: UretimGirisiOperasyonu): number => (o.fason ? Math.max(0, (o.giden ?? 0) - (o.saglam ?? 0) - (o.hurda ?? 0)) : 0);
const denetlenmeyen = (e: UretimGirisiEmri): number => (e.operasyonlar.length === 0 ? 1 : e.operasyonlar.filter((o) => o.denetlenmedi !== null).length);
const yerMetni = (o: UretimGirisiOperasyonu): string => [o.yer ?? (o.fason ? 'Firma seçilmedi' : 'İstasyon yok'), o.makine, o.smartes ? 'SmartES' : null].filter(Boolean).join(' · ');

export function UretimGirisi({ ara }: { ara: string }) {
  const [suzgec, suzgecYaz] = useState<UretimGirisiSuzgeci>('sorunlu');
  // Sayfanın üst aramasından gelen metin tablo aramasına yazılır; yazarken her harfte istek gitmez.
  const [arama, aramaYaz] = useState(ara);
  const [giden, gidenYaz] = useState(ara);
  const [sayfa, sayfaYaz] = useState(1);
  useEffect(() => { aramaYaz(ara); }, [ara]);
  useEffect(() => {
    const yeni = arama.trim().slice(0, URETIM_GIRISI_ARAMA_SINIRI);
    if (yeni === giden) return undefined;
    const z = setTimeout(() => { gidenYaz(yeni); sayfaYaz(1); }, ARAMA_BEKLEME_MS);
    return () => { clearTimeout(z); };
  }, [arama, giden]);
  // null: kişi henüz aç-kapa yapmadı, ilk emir açık gelir.
  const [acik, acikYaz] = useState<ReadonlySet<string> | null>(null);
  const [secili, seciliYaz] = useState<number | null>(null);
  const smartesGorur = useOturum().data?.islemler.includes('sayfa.smartes') ?? false;

  const sorgu = useQuery({
    queryKey: anahtarlar.liste('uretim-girisi', { suzgec, ara: giden, sayfa }),
    queryFn: () => api.get<UretimGirisiCevabi>(`/stok/uretim-girisi-tablosu?${new URLSearchParams({ suzgec, sayfa: String(sayfa), ...(giden === '' ? {} : { ara: giden }) }).toString()}`),
    placeholderData: keepPreviousData,
  });
  const c = sorgu.data;
  if (c === undefined) {
    return sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} mesaj="Üretim girişi alınamadı." yenile={() => { void sorgu.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />;
  }
  const acikOlan = acik ?? new Set(c.satirlar.slice(0, 1).map((e) => String(e.emirId)));
  const acKapa = (k: string) => { const y = new Set(acikOlan); if (!y.delete(k)) y.add(k); acikYaz(y); };
  const denetlenmedi = c.denetlenmeyen > 0 ? `${sayiYaz(c.denetlenmeyen)} operasyon denetlenemedi` : null;
  const bos = giden !== '' ? 'Aramaya uyan emir yok.' : suzgec === 'sorunlu' ? ['Eksik ya da çelişkili üretim yok', denetlenmedi].filter(Boolean).join('; ') + '.' : 'Bu süzgeçte emir yok.';

  return (
    <div className="ug">
      <Yenile sorgu={sorgu} ad="Üretim girişi" />
      {sorgu.isError && <DurumKutusu durum="hata" hata={sorgu.error} mesaj="Üretim girişi yenilenemedi." yenile={() => { void sorgu.refetch(); }} />}
      <Tablo<Satir> etiket="Üretim girişi" kip="kayit" sutunlar={SUTUNLAR(acikOlan, smartesGorur)} satirlar={c.satirlar.map((emir) => ({ emir, op: null }))}
        satirAnahtari={(s) => (s.op === null ? String(s.emir.emirId) : `op${String(s.op.isEmriId)}`)}
        satirSec={(s) => { if (s.op === null) acKapa(String(s.emir.emirId)); else seciliYaz(s.op.isEmriId); }}
        altSatirlar={(s) => (s.op === null && s.emir.operasyonlar.length > 0 ? s.emir.operasyonlar.map((op) => ({ emir: s.emir, op })) : null)}
        acikSatir={{ acik: acikOlan, degistir: acKapa }}
        serit={(s) => ((s.op === null ? s.emir.sorunSayisi > 0 : s.op.sorun !== null && !s.op.sorun.bilgi) ? 'uyari' : null)}
        satirTuru={(s) => (s.op === null ? 'emir' : s.op.fason ? 'fason' : 'uretim')}
        bosMesaj={bos} mesgul={sorgu.isPlaceholderData}
        sayfalama={{ sayfa: c.sayfa, sayfaBoyu: c.sayfaBoyu, toplam: c.toplam, degistir: sayfaYaz, etiket: 'Üretim girişi sayfaları' }}
        arac={{
          sol: <>
            <FiltreCipleri etiket="Göster" secenekler={CIPLER.map((x) => ({ deger: x.deger, baslik: `${x.ad} (${sayiYaz(c.sayilar[x.deger])})` }))} secili={suzgec} sec={(z) => { suzgecYaz(z); sayfaYaz(1); }} />
            <span className="ug-sayac" role="status">{[`${sayiYaz(c.sorun)} sorun`, denetlenmedi].filter(Boolean).join(', ')}</span>
          </>,
          arama: { deger: arama, degistir: aramaYaz, etiket: 'Üretim girişinde ara', yerTutucu: 'Emir, parça, firma' },
        }} />
      {secili !== null && <KayitPenceresi isEmriId={secili} kapat={() => { seciliYaz(null); }} />}
    </div>
  );
}

// Satıra basmak kayıt penceresini açar; bağlantıya basınca o açılmaz.
const YAZILAMAYAN_SAYFASI = '/smartes/onay-bekleyenler';
function SorunYazisi({ emirId, sorun, smartesGorur }: { emirId: number; sorun: NonNullable<UretimGirisiOperasyonu['sorun']>; smartesGorur: boolean }) {
  // Dokunmatikte ipucu okunmaz: telefonda nedenin tamamı yazılır.
  const telefon = useTelefon();
  const ad = `${URETIM_GIRISI_SORUN_ADLARI[sorun.tur]}.`;
  const hedef = !smartesGorur ? null : sorun.tur === 'smartes-yazilamadi' ? `${YAZILAMAYAN_SAYFASI}?emir=${String(emirId)}` : sorun.tur === 'smartes-bekliyor' ? YAZILAMAYAN_SAYFASI : null;
  return (
    <span data-bilgi={sorun.bilgi ? '' : undefined} title={telefon ? undefined : sorun.ayrinti ?? undefined}>
      {hedef === null ? <b>{ad}</b> : <Link to={hedef} onClick={(o) => { o.stopPropagation(); }}><b>{ad}</b></Link>} {telefon ? sorun.ayrinti ?? sorun.metin : sorun.metin}
    </span>
  );
}

const SUTUNLAR = (acik: ReadonlySet<string>, smartesGorur: boolean): Sutun<Satir>[] => [
  { anahtar: 'is', baslik: 'Emir ve operasyon', sabit: 'sol', hucre: ({ emir, op }) => (op === null
    ? <span className="ug-is"><b>{emir.emirNo}</b><small>{[emir.parca, `${sayiYaz(emir.adet)} adet`, emir.smartes ? 'SmartES' : null, emir.kapanista ? 'kapanış bekliyor' : null].filter(Boolean).join(' · ')}</small></span>
    : <span className="ug-is ug-op"><b>OP {op.opNo} {op.ad}</b><small>{yerMetni(op)}</small></span>) },
  { anahtar: 'durum', baslik: 'Durum', hucre: ({ emir, op }) => {
    if (op === null) {
      if (emir.sorunSayisi > 0) return <Rozet ton="uyari">{emir.sorunSayisi} sorun</Rozet>;
      return denetlenmeyen(emir) > 0 ? <Rozet ton="pasif">Denetlenmedi</Rozet> : <Rozet ton="tamam" gorunum="cizgi">Sorun yok</Rozet>;
    }
    const [ad, ton] = DURUM[op.durum];
    return <span className="ug-durum"><Rozet ton={ton}>{op.fason && op.durum === 'calisiyor' ? 'Fasonda' : ad}</Rozet>{op.sorun !== null && <small>{URETIM_GIRISI_SORUN_ADLARI[op.sorun.tur]}</small>}</span>;
  } },
  { anahtar: 'gelen', baslik: 'Gelen', hizala: 'sag', kartta: true, hucre: ({ op }) => (op === null ? BOS : adet(op.gelen)) },
  { anahtar: 'giden', baslik: 'Fasona giden', hizala: 'sag', kartta: true, hucre: ({ op }) => (op === null ? BOS : adet(op.giden)) },
  { anahtar: 'saglam', baslik: 'Sağlam / dönen', hizala: 'sag', kartta: true, hucre: ({ emir, op }) => (op === null
    ? <span className="ug-sayi"><b>{adet(emir.biten)} / {sayiYaz(emir.adet)}</b><small>biten</small></span> : adet(op.saglam)) },
  { anahtar: 'hurda', baslik: 'Hurda', hizala: 'sag', kartta: true, hucre: ({ op }) => (op === null ? BOS
    : <span className="ug-sayi">{adet(op.hurda)}{(op.ayrilan ?? 0) > 0 && <small>{sayiYaz(op.ayrilan!)} ayrılan</small>}</span>) },
  { anahtar: 'kalan', baslik: 'Kalan', hizala: 'sag', kartta: true, hucre: ({ op }) => (op === null ? BOS
    : <span className="ug-sayi"><b data-eksi={(op.kalan ?? 0) < 0 ? '' : undefined}>{adet(op.kalan)}</b>{firmada(op) > 0 && <small>{sayiYaz(firmada(op))} firmada</small>}</span>) },
  { anahtar: 'sorun', baslik: 'Sorun', kartTamSatir: true, kartta: true, hucre: ({ emir, op }) => {
    if (op !== null) {
      return op.sorun === null && op.denetlenmedi === null ? BOS : (
        <span className="ug-sorun">
          {op.sorun !== null && <SorunYazisi emirId={emir.emirId} sorun={op.sorun} smartesGorur={smartesGorur} />}
          {op.denetlenmedi !== null && <small>Denetlenmedi: {op.denetlenmedi}</small>}
        </span>
      );
    }
    if (emir.operasyonlar.length === 0) return <span className="ug-sorun"><small>Denetlenmedi: operasyon yok</small></span>;
    const l = emir.operasyonlar.flatMap((o) => (o.sorun === null || o.sorun.bilgi ? [] : [`OP ${String(o.opNo)} ${URETIM_GIRISI_SORUN_ADLARI[o.sorun.tur].replace(/^(?!SmartES)./, (h) => h.toLocaleLowerCase('tr'))}`]));
    return l.length === 0 || acik.has(String(emir.emirId)) ? BOS : <span className="ug-sorun"><small>{l.join(', ')}</small></span>;
  } },
];

function KayitPenceresi({ isEmriId, kapat }: { isEmriId: number; kapat: () => void }) {
  const sorgu = useQuery({
    queryKey: anahtarlar.ayrinti('uretim-girisi-kayitlari', isEmriId),
    queryFn: () => api.get<UretimGirisiKayitlariCevabi>(`/stok/uretim-girisi-tablosu/${String(isEmriId)}/kayitlar`),
  });
  const c = sorgu.data;
  return (
    <Pencere acik kapat={kapat} baslik={c === undefined ? 'Operasyon kayıtları' : `${c.emirNo} OP ${String(c.opNo)} ${c.ad}: kayıtlar`} alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && <DurumKutusu durum="hata" hata={sorgu.error} mesaj={hataIletisi(sorgu.error, 'Kayıtlar alınamadı.')} yenile={() => { void sorgu.refetch(); }} />}
      {c?.kayitlar.length === 0 && <DurumKutusu durum="bos" mesaj="Bu operasyonda henüz kayıt yok." />}
      {c !== undefined && c.kayitlar.length > 0 && (
        <ul className="ug-kayitlar">
          {c.kayitlar.map((k) => (
            <li key={k.anahtar}>
              <span className="ug-kayit-adet">{sayiYaz(k.adet)}</span>
              <span className="ug-kayit-ne"><b>{KAYIT_ADI[k.tur]}{k.duzeltme ? ' (düzeltme)' : ''}</b><small>{[zamanMetni(k.zaman), k.kaynak === null ? null : KAYNAK_ADI[k.kaynak], k.kisi].filter(Boolean).join(' · ')}</small></span>
            </li>
          ))}
        </ul>
      )}
    </Pencere>
  );
}
