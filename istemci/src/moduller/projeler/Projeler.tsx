import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Proje, ProjeDurumu, ProjeKategorisi, ProjeListesiCevabi, ProjeListesiSorgusu, StatuListesiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { PROJE_KATEGORILERI, PROJE_KATEGORI_KODLARI, kategoriAdi } from '#paylasilan/sozlesme/proje-kategorileri.ts';
import {
  Dugme, DurumKutusu, IsaretKutusu, KademeRozeti, Kart, LOGO_DURUM_ADI, LogoRozeti, Rozet, Secim, Sekmeler, Tablo, kayitIziSutunu, useListeKipi, useLogoRozetleri, type Sekme, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { DURUMLAR, DURUM_METNI, DURUM_TONU, GOREV_ISLEMI, tarihMetni } from './gosterim.ts';
import { LogoProjeDugmesi, LogoProjeleri, logoProjeEksikSayisi, useLogoProjeOzeti } from './LogoProjeleri.tsx';
import { ProjeFormu } from './ProjeFormu.tsx';
import { Ilerleme } from './ProjeGorevleri.tsx';
import { StatuCipi } from './StatuPenceresi.tsx';
import './projeler.css';

const SUTUNLAR: Sutun<Proje>[] = [
  { anahtar: 'kod', baslik: 'Proje no', sirala: true, mono: true, kirilmaz: true, sabit: 'sol', hucre: (p) => p.kod },
  // Uzun ad ve müşteri kesilir (tamamı ipucunda): Statü ve Durum'u ekrandan itmesin.
  { anahtar: 'ad', baslik: 'Ad', sirala: true, kes: true, hucre: (p) => p.ad },
  { anahtar: 'firma', baslik: 'Müşteri', sirala: true, kes: true, hucre: (p) => p.firmaAd ?? '—' },
  {
    // 3588: bitişi yaklaşan ya da geçen proje, bildirimle aynı rozeti taşır (ortak parça).
    anahtar: 'bitis', baslik: 'Bitiş', sirala: true, mono: true, kirilmaz: true, csv: (p) => p.bitis ?? '',
    hucre: (p) => (p.kademe == null ? tarihMetni(p.bitis) : <span className="tc-prj-bitis-hucre">{tarihMetni(p.bitis)}<KademeRozeti kademe={p.kademe} /></span>),
  },
  { anahtar: 'statu', baslik: 'Statü', hucre: (p) => <StatuCipi statu={p.statu} />, csv: (p) => p.statu?.ad ?? '' },
  { anahtar: 'durum', baslik: 'Durum', sirala: true, hucre: (p) => <Rozet ton={DURUM_TONU[p.durum]}>{DURUM_METNI[p.durum]}</Rozet> },
  // Durum'dan sonra: 1280'de sığmayan sütunlar kaydırmaya düşer; Statü ve Durum kaydırmadan görünür.
  kayitIziSutunu((p) => p.iz),
  // 4613 a: kategori kodu (kod önekiyle aynı), adı ipucunda.
  {
    anahtar: 'kategori', baslik: 'Kategori', sirala: true, kirilmaz: true,
    hucre: (p) => (p.kategori === undefined ? '—' : <span className="tc-prj-kategori" title={kategoriAdi(p.kategori)}>{p.kategori}</span>),
    csv: (p) => (p.kategori === undefined ? '' : `${p.kategori} ${kategoriAdi(p.kategori)}`),
  },
  { anahtar: 'firmaKodu', baslik: 'Firma kodu', sirala: true, hucre: (p) => p.firmaKodu ?? '—' },
  { anahtar: 'baslangic', baslik: 'Başlangıç', sirala: true, mono: true, kirilmaz: true, hucre: (p) => tarihMetni(p.baslangic) },
  { anahtar: 'ilerleme', baslik: 'Görev ilerlemesi', hucre: (p) => <Ilerleme deger={p.ilerleme} />, csv: (p) => p.ilerleme },
  // 4612 a: proje iptal edilmez; teklifin sonucu (verildi, red, siparişe döndü, teklif iptal) burada okunur.
  {
    anahtar: 'sonuc', baslik: 'Sonuç', csv: (p) => (p.sonuc === null || p.sonuc === undefined ? '' : `${p.sonuc.metin} · ${p.sonuc.teklifNo}`),
    hucre: (p) => (p.sonuc === null || p.sonuc === undefined ? '—' : `${p.sonuc.metin} · ${p.sonuc.teklifNo}`),
  },
];

// 4611: durum süzgeci tablonun araç satırında çip; boş değer "Tümü".
const KATEGORI_SECENEKLERI = PROJE_KATEGORILERI.map((k) => ({ deger: k.kod, baslik: `${k.kod} · ${k.ad}` }));
const DURUM_CIPLERI = [...DURUMLAR.map((d) => ({ deger: d as string, baslik: DURUM_METNI[d] })), { deger: '', baslik: 'Tümü' }];

export function Projeler() {
  const oturum = useOturum();
  const yazabilir = oturum.data?.islemler.includes('projeler.yaz') === true;
  const dagitir = oturum.data?.islemler.includes(GOREV_ISLEMI) === true;
  const yonlendir = useNavigate();
  const kip = useListeKipi();
  // 4611: "Logo'da ara" kalktı; Logo'daki projeler "Logo'da eksik" sekmesinde ortak tabloda, satırda Al/Bağla (projeler.yaz).
  const [logoSekme, logoSekmeYaz] = useState(false);
  const logoEksik = logoProjeEksikSayisi(useLogoProjeOzeti().data);
  // Satın alma talebinin "yeni proje aç" bağlantısı formu açık getirir (`?yeni=1`); form kapanınca adresten düşer.
  const [adres, adresYaz] = useSearchParams();
  const adresten = adres.get('yeni') === '1';
  const [acildiMi, yeniYaz] = useState(false);
  const yeni = yazabilir && (acildiMi || adresten);
  const formuKapat = () => {
    yeniYaz(false);
    if (adresten) adresYaz((p) => { p.delete('yeni'); return p; }, { replace: true });
  };
  const liste = useListeDurumu({
    suzgecler: { ara: '', durum: 'aktif' as ProjeDurumu | '', statuId: '' as number | '', kategori: '' as ProjeKategorisi | '', arsiv: '' as '1' | '' },
    suzgecTurleri: { statuId: 'sayi' },
    suzgecDegerleri: { durum: DURUMLAR, kategori: PROJE_KATEGORI_KODLARI, arsiv: ['1'] },
    siralamaAlanlari: ['kod', 'kategori', 'ad', 'firma', 'firmaKodu', 'baslangic', 'bitis', 'durum'],
    sayfaBoyu: 50,
    adres: true,
  });
  const sorgu: ProjeListesiSorgusu = liste.sorgu;
  const statuler = useQuery({ queryKey: anahtarlar.statuler, queryFn: () => api.get<StatuListesiCevabi>('/projeler/statuler') });
  const statuSecenekleri = (statuler.data?.statuler ?? []).map((s) => ({ deger: String(s.id), baslik: s.etkin ? s.ad : `${s.ad} (kapalı)` }));
  const l = useQuery({
    queryKey: anahtarlar.liste(sorgu),
    queryFn: () => api.get<ProjeListesiCevabi>(`/projeler${sorguMetni(sorgu)}`),
    placeholderData: keepPreviousData,
  });
  useEffect(() => { if (l.data) liste.sayfaEsitle(l.data.sayfa, liste.sorgu.sayfa); }, [l.data]);
  // 3344: Logo'ya gidiş rozeti, görünen satırlar için tek istek.
  const logo = useLogoRozetleri('proje', (l.data?.satirlar ?? []).map((p) => p.id));
  // Proje listesi dokuz sütunla 1280'de sığmıyor: Logo durumu Durum hücresinde, "Logo: …" önekiyle proje durumunun altında.
  // 3768: Firma kodu bizim firma kodumuzdur (3399 a), müşteri kodu değil. Görünen satırların hiçbirinde yoksa sütun çizilmez: kod
  // listesi tanımlı olmayan kurulumda boş sütun müşterinin kodu eksikmiş gibi okunuyordu.
  const kodlu = (l.data?.satirlar ?? []).some((p) => p.firmaKodu !== null);
  const sutunlar: Sutun<Proje>[] = SUTUNLAR.filter((s) => kodlu || s.anahtar !== 'firmaKodu').map((s) => (s.anahtar !== 'durum' ? s : {
    ...s,
    baslik: 'Durum · Logo',
    // 4468: kart kipinde iki rozet etiketin altında tam satır (dar ekranda etiket rozete binmesin).
    kartTamSatir: true,
    hucre: (p: Proje) => {
      const d = logo.durum(p.id);
      return (
        <span className="tc-logo-rozet-hucre">
          <Rozet ton={DURUM_TONU[p.durum]}>{DURUM_METNI[p.durum]}</Rozet>
          <LogoRozeti bilgi={d} hata={logo.hata} baslik />
        </span>
      );
    },
    csv: (p: Proje) => { const d = logo.durum(p.id); return d === null ? DURUM_METNI[p.durum] : `${DURUM_METNI[p.durum]}; Logo: ${LOGO_DURUM_ADI[d.durum]}`; },
  }));
  const suzulu = liste.suzgecler.ara.trim() !== '' || liste.suzgecler.durum !== '' || liste.suzgecler.statuId !== ''
    || liste.suzgecler.kategori !== '' || liste.suzgecler.arsiv !== '';
  // Yalnız başlangıç süzgeci (Aktif) varken "süzgece uyan yok" yeni kurulumda yanıltıyordu: ne süzüldüğü söylenir.
  const yalnizAktif = liste.suzgecler.ara.trim() === '' && liste.suzgecler.durum === 'aktif' && liste.suzgecler.statuId === ''
    && liste.suzgecler.kategori === '' && liste.suzgecler.arsiv === '';

  const sekmeler: readonly Sekme<'projeler' | 'logo'>[] = logoEksik === null
    ? [{ anahtar: 'projeler', baslik: 'Projeler' }]
    : [{ anahtar: 'projeler', baslik: 'Projeler' }, { anahtar: 'logo', baslik: 'Logo\'da eksik', sayi: logoEksik }];
  const logoda = logoSekme && logoEksik !== null;
  const sekmeSecici = logoEksik === null ? null : (
    <div className="tc-prj-sekmeler">
      <Sekmeler etiket="Proje listesi" sekmeler={sekmeler} secili={logoda ? 'logo' : 'projeler'} sec={(d) => { logoSekmeYaz(d === 'logo'); }} />
    </div>
  );

  return (
    <Kart
      baslik="Projeler"
      sag={(
        <span className="tc-prj-islemler">
          {yazabilir && <Dugme tur="birincil" simge="plus" onClick={() => { yeniYaz(true); }}>Proje ekle</Dugme>}
          <LogoProjeDugmesi ac={() => { logoSekmeYaz(true); }} />
        </span>
      )}
    >
      <div className="tc-prj-icerik">
        {sekmeSecici}
        {logoda ? <LogoProjeleri yazabilir={yazabilir} /> : l.isError
          ? <DurumKutusu durum="hata" mesaj={hataIletisi(l.error, 'Projeler alınamadı')} yenile={() => { void l.refetch(); }} />
          : (
            <div className="tc-prj-liste-tablo">
              <Tablo
                etiket="Projeler"
                // Sütunlar 1280'e sığmayınca satırlar karta dönmesin: geniş ekranda tablo kalır, yana kayar.
                kip={kip}
                sutunlar={sutunlar}
                satirlar={l.data?.satirlar ?? []}
                satirAnahtari={(p) => p.id}
                mesgul={l.isPending}
                satirSec={(p) => { void yonlendir(`/projeler/${p.id}`); }}
                siralama={liste.siralama}
                siralamaDegistir={liste.siralamaDegistir}
                // 4611: arama, durum ve statü süzgeci tablonun araç satırında (öteki listelerdeki ortak düzen).
                arac={{
                  arama: { deger: liste.suzgecler.ara, degistir: (d) => { liste.suzgecDegistir({ ara: d }); }, etiket: 'Projelerde ara', yerTutucu: 'Proje no ya da ad' },
                  suzgec: { etiket: 'Durum', secenekler: DURUM_CIPLERI, secili: liste.suzgecler.durum, sec: (d) => { liste.suzgecDegistir({ durum: d as ProjeDurumu | '' }); } },
                  sol: (
                    <>
                      <Secim
                        etiket="Kategori" value={liste.suzgecler.kategori} bosSecenek="Tümü" secenekler={KATEGORI_SECENEKLERI}
                        onChange={(e) => { liste.suzgecDegistir({ kategori: e.target.value as ProjeKategorisi | '' }); }}
                      />
                      <Secim
                        etiket="Statü" value={String(liste.suzgecler.statuId)} bosSecenek="Tümü" secenekler={statuSecenekleri}
                        onChange={(e) => { liste.suzgecDegistir({ statuId: e.target.value === '' ? '' : Number(e.target.value) }); }}
                      />
                      {/* 4612 a: teklifi silinen projeler arşivde; arşiv ayrı görünümdür. */}
                      <IsaretKutusu
                        etiket="Arşiv" checked={liste.suzgecler.arsiv === '1'}
                        onChange={(e) => { liste.suzgecDegistir({ arsiv: e.target.checked ? '1' : '' }); }}
                      />
                    </>
                  ),
                  csv: { ad: 'projeler' },
                  gorunum: { anahtar: 'projeler' },
                }}
                bosMesaj={yalnizAktif ? 'Aktif proje yok' : suzulu ? 'Süzgece uyan proje yok' : 'Henüz proje yok'}
                // Başlangıç süzgeci "Aktif" olduğundan yeni kurulumda da süzgeç dolu görünür; ilk projeyi açan düğme süzgeçliyken de durur.
                bosEylem={l.isPending ? undefined : (
                  <div className="tc-durum-eylemler">
                    {suzulu && <Dugme simge="x" onClick={liste.suzgecleriTemizle}>{yalnizAktif ? 'Tüm projeleri göster' : 'Süzgeci temizle'}</Dugme>}
                    {yazabilir && <Dugme simge="plus" onClick={() => { yeniYaz(true); }}>Proje ekle</Dugme>}
                  </div>
                )}
                sayfalama={liste.sayfalama(l.data)}
              />
            </div>
          )}
      </div>
      {yeni && (
        <ProjeFormu
          proje={null} kapat={formuKapat}
          acildi={(p, sablon) => {
            // 3458-2 a: yeni projede ilk iş görevleri dağıtmaktır; görev yazamayan ya da "Şablonsuz" seçen projeye gider.
            void yonlendir(sablon === null || !dagitir ? `/projeler/${p.id}` : `/projeler/${p.id}/gorev-dagit${sablon === '' ? '' : `?sablon=${sablon}`}`);
          }}
        />
      )}
    </Kart>
  );
}
