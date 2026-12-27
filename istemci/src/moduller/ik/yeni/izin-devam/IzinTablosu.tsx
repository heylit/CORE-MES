import { useState } from 'react';
import { izinOnaylayanSutunlari, izSutunlari } from '../ortak/iz-sutunu.ts';
import { Dugme, Tablo, useBildirim, useListeKipi, useTelefon, type Sutun, type TabloAraci } from '../../../../ortak/arayuz/index.ts';
import { adSoyad, tarih } from '../bicim.ts';
import type { IkEkranOzellikleri } from '../gorunumler.ts';
import { IzinCipi } from '../ortak/DurumCipi.tsx';
import { useIzinKarari } from '../ortak/izin-karari.ts';
import { onayOzeti } from '../ortak/IzinOnayi.tsx';
import { KisiHucresi } from '../ortak/KisiHucresi.tsx';
import type { Izin } from '../tipler.ts';
import { IzinBelgesi } from './IzinBelgesi.tsx';
import { bakiye } from './hesap.ts';
import { IzinFormu } from './IzinFormu.tsx';
import { bakiyeAsimi, sayi, sayiYaz } from './kurallar.ts';
import './izin-devam.css';

export interface IzinTablosuOzellikleri { o: IkEkranOzellikleri; izinler: readonly Izin[]; kisiSutunu: boolean; arac?: TabloAraci<Izin> }

// Izin listesi (Izinler > Talepler ve kisi sayfasi): satir duzenlemeyi acar, onay sırası bakan kişideyse onay ve ret, her satirda izin formu yazdirma.
export function IzinTablosu({ o, izinler, kisiSutunu, arac }: IzinTablosuOzellikleri) {
  const { karar: kararYaz, calisiyor } = useIzinKarari();
  const { bildir } = useBildirim();
  const [duzenle, duzenleYaz] = useState<Izin | null>(null);
  const [belge, belgeYaz] = useState<Izin | null>(null);
  const personel = (id: string | undefined) => o.depo.tur('emp').find((p) => p.id === id) ?? null;
  const departman = (id: string | undefined) => o.depo.tur('dept').find((d) => d.id === id)?.ad;

  const karar = async (l: Izin, durum: 'Onaylandı' | 'Reddedildi') => {
    // IK-7 (karar b): yıllık izin kalanı aşıyorsa onaylayan uyarılır, onay sürer (izin formundaki uyarıyla aynı).
    const p = personel(l.empId);
    const kalan = durum === 'Onaylandı' && o.motor && p ? bakiyeAsimi({ ...l, durum }, l, bakiye(o.motor, p).kalan) : null;
    if (kalan !== null && p) bildir('hata', `Uyarı: ${adSoyad(p)} için kalan yıllık izin ${sayiYaz(kalan)} gün.`);
    await kararYaz(l.id, p, durum);
  };

  const kip = useListeKipi();
  const telefon = useTelefon();
  const sutunlar: Sutun<Izin>[] = [
    ...(kisiSutunu ? [{
      anahtar: 'kisi', baslik: 'Çalışan',
      hucre: (l: Izin) => { const p = personel(l.empId); return p ? <KisiHucresi personel={p} alt={departman(p.departmanId)} /> : '—'; },
      csv: (l: Izin) => { const p = personel(l.empId); return p ? adSoyad(p) : ''; },
    }] : []),
    { anahtar: 'tur', baslik: 'İzin türü', hucre: (l) => l.tur ?? '—' },
    { anahtar: 'tarihler', baslik: 'Tarihler', kirilmaz: true, hucre: (l) => `${tarih(l.baslangic)} – ${tarih(l.bitis)}` },
    { anahtar: 'gun', baslik: 'Gün', hizala: 'sag', hucre: (l) => sayiYaz(sayi(l.gun)), csv: (l) => sayi(l.gun) },
    {
      anahtar: 'durum', baslik: 'Durum', csv: (l) => [l.durum ?? '', onayOzeti(l, o.depo.izinOnaylari.get(l.id))].filter(Boolean).join(', '),
      hucre: (l) => {
        const ozet = onayOzeti(l, o.depo.izinOnaylari.get(l.id));
        return <span className="tc-ik-izin-durumu"><IzinCipi durum={l.durum} />{ozet && <small className="tc-ik-onay-ozeti">{ozet}</small>}</span>;
      },
    },
    ...izSutunlari(o.depo, (l: Izin) => l.id),
    ...(arac?.gorunum && !telefon ? izinOnaylayanSutunlari(o.depo) : []),
    { anahtar: 'talep', baslik: 'Talep', kirilmaz: true, hucre: (l) => (l.talepTarihi ? tarih(l.talepTarihi) : '') },
    {
      anahtar: 'eylem', baslik: 'İşlem', hizala: 'sag', csv: false, sabit: 'sag',
      hucre: (l) => (
        <span className="tc-iki-eylemler">
          <Dugme simge="printer" onClick={(e) => { e.stopPropagation(); belgeYaz(l); }} title="İzin formunu yazdır">Form</Dugme>
          {o.depo.izinOnaylari.get(l.id)?.benim && o.yetki.izinOnay && (
            <>
              <Dugme disabled={calisiyor} onClick={(e) => { e.stopPropagation(); void karar(l, 'Reddedildi'); }}>Reddet</Dugme>
              <Dugme tur="birincil" disabled={calisiyor} onClick={(e) => { e.stopPropagation(); void karar(l, 'Onaylandı'); }}>Onayla</Dugme>
            </>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <Tablo
        etiket="İzin kayıtları" kip={kip} sutunlar={sutunlar} satirlar={izinler} satirAnahtari={(l) => l.id} bosMesaj="Kayıt yok." arac={arac}
        satirSec={o.yetki.izinYaz ? (l) => { duzenleYaz(l); } : undefined}
      />
      <IzinFormu o={o} acik={duzenle !== null} kayit={duzenle} onDolu={{}} kapat={() => { duzenleYaz(null); }} />
      {belge && <IzinBelgesi o={o} izin={belge} kapat={() => { belgeYaz(null); }} />}
    </>
  );
}
