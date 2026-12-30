// Araçlar: liste, pasifleştirme; ekleme ve düzenleme AracFormu'ndadır.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Arac } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, Kart, OnayPenceresi, Rozet, Tablo, kayitIziSutunu, useBildirim, useListeKipi, type Sutun } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { AracFormu } from './AracFormu.tsx';
import { ARAC_TURU_ADI, sayiMetni } from './bicim.ts';
import { DigerSayfalar } from './DigerSayfalar.tsx';
import { useAracKomutu, useAraclar, useYetki } from './veri.ts';
import './sevkiyat.css';

export function Araclar() {
  const sorgu = useAraclar();
  const komut = useAracKomutu();
  const yetki = useYetki();
  const { bildir } = useBildirim();
  const kip = useListeKipi();
  // 'yeni': boş form; araç: o aracın düzenlemesi.
  const [acikForm, acikFormYaz] = useState<Arac | 'yeni' | null>(null);
  const [pasifOnayi, setPasifOnayi] = useState<Arac | null>(null);
  // Ctrl K komutu `?yeni=1` boş formu açar, yalnız tanım yazana (oturum gelmeden yetki boştur; sorgu o zamana kadar bekler).
  // Açılınca sorgu silinir ki geri ve yenile formu yeniden açmasın.
  const [adres, setAdres] = useSearchParams();
  const yeniIstegi = adres.get('yeni') === '1';
  useEffect(() => {
    if (!yeniIstegi || !yetki.tanimYaz) return;
    acikFormYaz('yeni');
    setAdres((o) => { const s = new URLSearchParams(o); s.delete('yeni'); return s; }, { replace: true });
  }, [yeniIstegi, yetki.tanimYaz, setAdres]);
  const pasiflestir = () => {
    if (!pasifOnayi) return;
    const ad = pasifOnayi.ad;
    komut.mutate({ tur: 'pasiflestir', id: pasifOnayi.id }, {
      onSuccess: () => { bildir('tamam', `${ad} pasifleştirildi.`); setPasifOnayi(null); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Pasifleştirilemedi')); setPasifOnayi(null); },
    });
  };
  if (sorgu.isPending) return <div className="tc-sevkiyat"><DurumKutusu durum="yukleniyor" /></div>;
  if (sorgu.isError) return <div className="tc-sevkiyat"><DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Araçlar alınamadı')} yenile={() => void sorgu.refetch()} /></div>;
  const { araclar, ornekMaliyetler } = sorgu.data;
  const aktifler = araclar.filter((a) => a.aktif);
  const bagsiz = (sorgu.data.idariAraclar ?? []).length === 0 ? 0 : aktifler.filter((a) => a.idariAracId == null).length;

  const sutunlar: Sutun<Arac>[] = [
    {
      anahtar: 'ad', baslik: 'Araç', sabit: 'sol',
      hucre: (a) => (
        <span className="tc-sevkiyat-arac-etiketi" data-renk={a.aktif ? (aktifler.indexOf(a) % 6) + 1 : undefined}>
          <i className="tc-sevkiyat-renk" aria-hidden="true" />{a.ad}{!a.aktif && <> <Rozet ton="pasif">Pasif</Rozet></>}
        </span>
      ),
    },
    { anahtar: 'tur', baslik: 'Tür', hucre: (a) => ARAC_TURU_ADI[a.tur] },
    { anahtar: 'plaka', baslik: 'Plaka', mono: true, hucre: (a) => a.plaka },
    { anahtar: 'kapasite', baslik: 'Kapasite', hizala: 'sag', hucre: (a) => `${sayiMetni(a.kapasiteKilogram)} kg · ${a.kapasitePalet} palet` },
    { anahtar: 'musait', baslik: 'Müsait', mono: true, kirilmaz: true, hucre: (a) => `${a.musaitBaslangic}–${a.musaitBitis}` },
    // Maliyet yetkisi olmayana oranlar gelmez (180, 200 a): sütun ve form alanları hiç çizilmez, boş oran 0 TL görünmez.
    ...(ornekMaliyetler ? [{
      anahtar: 'maliyet', baslik: 'Maliyet', hizala: 'sag' as const,
      hucre: (a: Arac) => a.varsayilanMaliyet && (
        <>
          {sayiMetni(a.kilometreMaliyeti ?? a.varsayilanMaliyet.kilometre)} TL/km · {sayiMetni(a.saatMaliyeti ?? a.varsayilanMaliyet.saat)} TL/sa · {sayiMetni(a.gunlukMaliyet ?? a.varsayilanMaliyet.gunluk)} TL/gün
          {(a.kilometreMaliyeti === null || a.saatMaliyeti === null || a.gunlukMaliyet === null) && <> <Rozet ton="bilgi">örnek değer</Rozet></>}
        </>
      ),
    }] : []),
    kayitIziSutunu((a) => a.iz),
    ...(yetki.tanimYaz ? [{
      anahtar: 'islem', baslik: 'İşlem', hizala: 'sag' as const, sabit: 'sag' as const,
      hucre: (a: Arac) => (a.aktif ? (
        <span className="tc-sevkiyat-satir tc-sevkiyat-satir-sag">
          <Dugme simge="edit" aria-label={`${a.ad} aracını düzenle`} title="Düzenle" onClick={() => acikFormYaz(a)} />
          <Dugme simge="trash" aria-label={`${a.ad} aracını pasifleştir`} title="Pasifleştir" onClick={() => setPasifOnayi(a)} />
        </span>
      ) : null),
    }] : []),
  ];

  return (
    <div className="tc-sevkiyat">
      <Kart baslik={`Araçlar · ${aktifler.length}`} sag={<><DigerSayfalar />{yetki.tanimYaz && <Dugme tur="birincil" simge="plus" onClick={() => acikFormYaz('yeni')}>Yeni araç</Dugme>}</>}>
        {bagsiz > 0 && <p className="tc-sevkiyat-ince">{bagsiz} araç İdari İşler’deki kaydına bağlı değil; serviste ya da görevde olduğu burada görünmez. Aracı düzenleyip bağlayın.</p>}
        <Tablo kip={kip} etiket="Araçlar" sutunlar={sutunlar} satirlar={araclar} satirAnahtari={(a) => a.id} bosMesaj="Araç yok." />
      </Kart>
      {acikForm !== null && <AracFormu arac={acikForm === 'yeni' ? null : acikForm} liste={sorgu.data} kapat={() => { acikFormYaz(null); }} />}
      <OnayPenceresi acik={pasifOnayi !== null} baslik="Araç pasifleştirilsin mi?" onayMetni="Pasifleştir" tehlikeli yukleniyor={komut.isPending}
        onayla={pasiflestir} vazgec={() => setPasifOnayi(null)}>
        <p><b>{pasifOnayi?.ad}</b> pasifleşince taslak plandaki işleri bekleyenlere düşer.</p>
      </OnayPenceresi>
    </div>
  );
}
