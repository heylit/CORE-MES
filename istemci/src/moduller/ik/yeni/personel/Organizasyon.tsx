import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { IkDepartmanButceleriCevabi } from '#paylasilan/sozlesme/ik.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { izSutunlari } from '../ortak/iz-sutunu.ts';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { OnayPenceresi } from '../../../../ortak/arayuz/OnayPenceresi.tsx';
import { Rozet, type RozetTonu } from '../../../../ortak/arayuz/Rozet.tsx';
import { Simge } from '../../../../ortak/arayuz/Simge.tsx';
import { SayfaBasligi } from '../../../../ortak/arayuz/SayfaBasligi.tsx';
import { useListeKipi } from '../../../../ortak/arayuz/liste-kipi.ts';
import { Tablo, type Sutun } from '../../../../ortak/arayuz/Tablo.tsx';
import { api } from '../../../../ortak/veri/api.ts';
import { useSayfaKomutlari, type SayfaKomutu } from '../../../../ortak/rota/sayfa-komutlari.ts';
import { paraKisa, tarih, YOK } from '../bicim.ts';
import type { IkEkranOzellikleri } from '../gorunumler.ts';
import { ikSabitleri } from '../motor.ts';
import { KisiHucresi } from '../ortak/KisiHucresi.tsx';
import type { Departman, Personel, PozisyonTanimi } from '../tipler.ts';
import { useIkKomutu, yeniKimlik } from '../veri.ts';
import { DepartmanFormu } from './DepartmanFormu.tsx';
import {
  adSoyadMetni, aktifMi, bugun, eksikHazirDepartmanlar, eksikHazirPozisyonlar, orgAgaci, pozisyondakiCalisan, siraliDepartman, siraliPersonel, siraliPozisyonTanimi, ucretTarihte,
} from './kurallar.ts';
import { Bolum } from './parcalar.tsx';
import { PozisyonFormu } from './PozisyonFormu.tsx';
import './personel.css';

interface DepartmanSatiri { d: Departman; calisanlar: Personel[]; beyaz: number | null; mavi: number | null; brut: number }

// 2647 a (Arayüz K4): metinli rozet; doğru/yanlış anlamı olmadığından tamam ve hata tonu yok.
const ISCILIK: Record<'evet' | 'hayir' | 'yok', { ad: string; ton: RozetTonu }> = {
  evet: { ad: 'Doğrudan', ton: 'bilgi' }, hayir: { ad: 'Dolaylı', ton: 'pasif' }, yok: { ad: 'İşaretlenmedi', ton: 'uyari' },
};
const iscilikDurumu = (d: Departman): keyof typeof ISCILIK => (d.dogrudanIscilik === true ? 'evet' : d.dogrudanIscilik === false ? 'hayir' : 'yok');
const iscilik = (d: Departman) => ISCILIK[iscilikDurumu(d)];

// Departmanlar, pozisyon tanımları (2177-3 a) ve raporlama ilişkileri; şema personel kartlarındaki "bağlı olduğu yönetici" alanından oluşur.
export function Organizasyon(o: IkEkranOzellikleri) {
  const { depo, yetki, motor, git } = o;
  const gun = bugun();
  const [form, formYaz] = useState<{ kayit: Departman | null } | null>(null);
  const [pozisyonFormu, pozisyonFormuYaz] = useState<{ kayit: PozisyonTanimi | null } | null>(null);
  const [hazirOnay, hazirOnayYaz] = useState<'departman' | 'pozisyon' | null>(null);
  const [yalnizIsaretsiz, yalnizIsaretsizYaz] = useState(false);
  const komut = useIkKomutu();
  // 4947: bu yılın bütçesi onaylıysa departmanın tutarı finansın yıl bütçesindendir; departman kaydındaki eski tutar gösterilmez.
  const butceler = useQuery({ queryKey: ['ik', 'yeni', 'departman-butceleri'], queryFn: () => api.get<IkDepartmanButceleriCevabi>('/ik/departman-butceleri') });
  const onayli = butceler.data?.onay ? butceler.data : null;
  const butcesi = (d: Departman): number | null => {
    if (!butceler.data) return null;
    if (!onayli) return d.butce || null;
    const t = onayli.tutarlar.find((x) => x.departman === d.id);
    return t ? Number(t.tutar) : null;
  };
  const { bildir } = useBildirim();
  const sabit = ikSabitleri();
  const aktifler = siraliPersonel(depo.tur('emp').filter((p) => aktifMi(p, gun)), gun);
  const departmanAdi = (id: string | undefined) => (id ? depo.tur('dept').find((d) => d.id === id)?.ad ?? '' : '');
  const personelAdi = (id: string | undefined) => (id ? adSoyadMetni(depo.tur('emp').find((p) => p.id === id)) || YOK : YOK);

  const satirlar: DepartmanSatiri[] = siraliDepartman(depo.tur('dept')).map((d) => {
    const calisanlar = aktifler.filter((p) => p.departmanId === d.id);
    const yaka = (t: string) => (sabit ? calisanlar.filter((p) => sabit.collarOf(p) === t).length : null);
    return { d, calisanlar, beyaz: yaka('Beyaz yaka'), mavi: yaka('Mavi yaka'), brut: calisanlar.reduce((a, p) => a + ucretTarihte(p, gun), 0) };
  });

  // Arayüz K5: işaretsiz departman varsa dolaylı personel maliyeti hesaplanamaz; tek uyarı ve süzgeç.
  // Rozetle aynı koşul (Arayüz kod notu): true ve false dışındaki her değer işaretsizdir.
  const isaretsizler = satirlar.filter((r) => iscilikDurumu(r.d) === 'yok');
  const isaretsiz = isaretsizler.length;
  const gorunen = yalnizIsaretsiz && isaretsiz > 0 ? isaretsizler : satirlar;

  const kip = useListeKipi();
  const sutunlar: Sutun<DepartmanSatiri>[] = [
    { anahtar: 'ad', baslik: 'Departman', hucre: (r) => <b>{r.d.ad ?? ''}</b>, csv: (r) => r.d.ad ?? '' },
    { anahtar: 'iscilik', baslik: 'İşçilik', kirilmaz: true, hucre: (r) => <Rozet ton={iscilik(r.d).ton}>{iscilik(r.d).ad}</Rozet>, csv: (r) => iscilik(r.d).ad },
    { anahtar: 'kod', baslik: 'Kod', hucre: (r) => r.d.kod || YOK, mono: true },
    { anahtar: 'yonetici', baslik: 'Yönetici', hucre: (r) => personelAdi(r.d.yoneticiId) },
    { anahtar: 'calisan', baslik: 'Çalışan', hizala: 'sag', hucre: (r) => r.calisanlar.length },
    {
      anahtar: 'yaka', baslik: 'Beyaz / mavi yaka', csv: (r) => (r.beyaz === null ? null : `${r.beyaz} / ${r.mavi ?? 0}`),
      hucre: (r) => {
        if (!r.calisanlar.length || r.beyaz === null) return YOK;
        const metin = `${r.beyaz} beyaz, ${r.mavi ?? 0} mavi yaka`;
        return (
          <span className="tc-ikp-yaka" title={metin}>
            <progress max={r.calisanlar.length} value={r.beyaz} aria-label={metin} />
            <small>{`${r.beyaz} / ${r.mavi ?? 0}`}</small>
          </span>
        );
      },
    },
    { anahtar: 'brut', baslik: 'Aylık brüt toplamı', hizala: 'sag', hucre: (r) => paraKisa(r.brut), csv: (r) => r.brut },
    { anahtar: 'butce', baslik: onayli ? `${String(onayli.yil)} personel bütçesi` : 'Yıllık bütçe', hizala: 'sag', hucre: (r) => { const t = butcesi(r.d); return t === null ? YOK : paraKisa(t); }, csv: (r) => butcesi(r.d) },
    ...izSutunlari(depo, (r: DepartmanSatiri) => r.d.id),
  ];

  const pozisyonlar = siraliPozisyonTanimi(depo.tur('title'), departmanAdi);
  const eksikHazir = eksikHazirPozisyonlar(depo.tur('title'));
  const eksikDepartman = eksikHazirDepartmanlar(depo.tur('dept'));
  // Hazır listeler: listede adı olmayan genel adlar tek toplu kayıtla eklenir; bağlantılı alanlar boş kalır.
  const hazirEkle = async () => {
    const departman = hazirOnay === 'departman';
    const kayitlar: (Departman | PozisyonTanimi)[] = departman
      ? eksikDepartman.map((ad) => ({ id: yeniKimlik('dept'), kind: 'dept', ad }))
      : eksikHazir.map((h) => ({ id: yeniKimlik('title'), kind: 'title', ...h }));
    try {
      await komut.topluKaydet(kayitlar);
      // Arayüz K6: hazır departmanlar işaretsiz (NULL) eklenir; uyarı satırı boşta kalmasın.
      bildir('tamam', departman ? `${String(kayitlar.length)} departman eklendi; işçilik türünü seçin.` : `${String(kayitlar.length)} pozisyon eklendi.`);
    } catch {
      bildir('hata', departman ? 'Hazır departmanlar eklenemedi.' : 'Hazır pozisyonlar eklenemedi.');
    } finally {
      hazirOnayYaz(null);
    }
  };
  const pozisyonSutunlari: Sutun<PozisyonTanimi>[] = [
    { anahtar: 'ad', baslik: 'Pozisyon', hucre: (t) => <b>{t.ad ?? ''}</b>, csv: (t) => t.ad ?? '' },
    { anahtar: 'dept', baslik: 'Departman', hucre: (t) => departmanAdi(t.departmanId) || YOK, csv: (t) => departmanAdi(t.departmanId) || null },
    { anahtar: 'yaka', baslik: 'Yaka tipi', hucre: (t) => t.yakaTipi || YOK, csv: (t) => t.yakaTipi ?? null },
    { anahtar: 'kademe', baslik: 'Rol kademesi', hucre: (t) => t.kademe || YOK, csv: (t) => t.kademe ?? null },
    { anahtar: 'calisan', baslik: 'Çalışan', hizala: 'sag', hucre: (t) => pozisyondakiCalisan(t, aktifler), csv: (t) => pozisyondakiCalisan(t, aktifler) },
    ...izSutunlari(depo, (t: PozisyonTanimi) => t.id),
  ];

  const { kokler, altlar } = orgAgaci(aktifler);
  const gorulen = new Set<string>();
  const dugum = (p: Personel) => {
    if (gorulen.has(p.id)) return null;
    gorulen.add(p.id);
    const alt = altlar.get(p.id) ?? [];
    const yer = [p.pozisyon, departmanAdi(p.departmanId)].filter(Boolean).join(', ');
    return (
      <li key={p.id}>
        <button type="button" className="tc-ikp-dugum" onClick={() => { git('calisan', p.id); }}>
          <KisiHucresi personel={p} alt={yer || undefined} />
        </button>
        {alt.length > 0 && <ul>{alt.map(dugum)}</ul>}
      </li>
    );
  };

  const komutlar: SayfaKomutu[] = [
    ...(yetki.personelYaz ? [{ anahtar: 'yeni', baslik: 'Departman ekle', simge: 'building' as const, aciklama: null, sozcukler: ['yeni', 'departman', 'ekle'], calistir: () => { formYaz({ kayit: null }); } }] : []),
    ...satirlar.map((r) => ({
      anahtar: `dept-${r.d.id}`, baslik: r.d.ad ?? '', simge: 'building' as const, aciklama: `${r.calisanlar.length} çalışan`, sozcukler: [r.d.kod ?? ''].filter(Boolean),
      calistir: () => { if (yetki.personelYaz) formYaz({ kayit: r.d }); },
    })),
    ...(yetki.personelYaz && eksikDepartman.length ? [{ anahtar: 'hazir-departman', baslik: 'Hazır departman listesini ekle', simge: 'list' as const, aciklama: `${String(eksikDepartman.length)} genel departman`, sozcukler: ['hazır', 'departman', 'bölüm', 'liste'], calistir: () => { hazirOnayYaz('departman'); } }] : []),
    ...(yetki.personelYaz && eksikHazir.length ? [{ anahtar: 'hazir-pozisyon', baslik: 'Hazır pozisyon listesini ekle', simge: 'list' as const, aciklama: `${String(eksikHazir.length)} genel unvan`, sozcukler: ['hazır', 'pozisyon', 'unvan', 'liste'], calistir: () => { hazirOnayYaz('pozisyon'); } }] : []),
    ...(yetki.personelYaz ? [{ anahtar: 'yeni-pozisyon', baslik: 'Pozisyon ekle', simge: 'user' as const, aciklama: null, sozcukler: ['yeni', 'pozisyon', 'unvan', 'ekle'], calistir: () => { pozisyonFormuYaz({ kayit: null }); } }] : []),
  ];
  useSayfaKomutlari('ik-org', komutlar);

  return (
    <div className="tc-ikp">
      <SayfaBasligi
        baslik="Organizasyon" simge="building" alt="Departmanlar ve raporlama ilişkileri. Şema, personel kartlarındaki “bağlı olduğu yönetici” alanından oluşur."
        birincil={yetki.personelYaz ? { etiket: 'Departman ekle', simge: 'plus', yap: () => { formYaz({ kayit: null }); } } : undefined}
      />
      <Bolum
        baslik="Departmanlar"
        eylem={yetki.personelYaz && eksikDepartman.length > 0
          ? <Dugme simge="list" onClick={() => { hazirOnayYaz('departman'); }}>Hazır listeyi ekle</Dugme>
          : undefined}
      >
        {isaretsiz > 0 && (
          <p className="tc-ikp-uyari" role="status">
            <Simge ad="alert" /> {`${String(isaretsiz)} departman işaretlenmedi; dolaylı personel maliyeti hesaplanamıyor.`}{' '}
            <Dugme onClick={() => { yalnizIsaretsizYaz((x) => !x); }}>{yalnizIsaretsiz ? 'Tümünü göster' : 'Göster'}</Dugme>
          </p>
        )}
        {butceler.isError && <p className="tc-ikp-uyari" role="status"><Simge ad="alert" /> Departman bütçeleri okunamadı. <Dugme onClick={() => { void butceler.refetch(); }}>Yeniden dene</Dugme></p>}
        {onayli?.onay && <p className="tc-ikp-ipucu">{`${String(onayli.yil)} personel bütçesi finansın onaylı yıl bütçesindendir (onay ${tarih(tesisGunu(Date.parse(onayli.onay)))}).`}</p>}
        <Tablo
          etiket="Departmanlar" kip={kip} sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(r) => r.d.id}
          satirSec={yetki.personelYaz ? (r) => { formYaz({ kayit: r.d }); } : undefined}
          bosMesaj="Departman yok. Hazır listeyi ekleyin ya da personeli gruplamak için departman girin."
        />
      </Bolum>
      <Bolum
        baslik="Pozisyonlar"
        eylem={yetki.personelYaz ? (
          <>
            {eksikHazir.length > 0 && <Dugme simge="list" onClick={() => { hazirOnayYaz('pozisyon'); }}>Hazır listeyi ekle</Dugme>}
            <Dugme simge="plus" onClick={() => { pozisyonFormuYaz({ kayit: null }); }}>Pozisyon ekle</Dugme>
          </>
        ) : undefined}
      >
        <Tablo
          etiket="Pozisyonlar" kip={kip} sutunlar={pozisyonSutunlari} satirlar={pozisyonlar} satirAnahtari={(t) => t.id}
          satirSec={yetki.personelYaz ? (t) => { pozisyonFormuYaz({ kayit: t }); } : undefined}
          bosMesaj="Pozisyon tanımı yok. Hazır listeyi ekleyin ya da personel kartında seçilecek unvanları tek tek girin."
        />
      </Bolum>
      <Bolum baslik="Organizasyon şeması">
        {kokler.length ? <ul className="tc-ikp-agac">{kokler.map(dugum)}</ul> : <p className="tc-ikp-ipucu">Aktif personel yok.</p>}
      </Bolum>
      {yetki.personelYaz && (
        <DepartmanFormu acik={form !== null} kayit={form?.kayit ?? null} depo={depo} motor={motor} butceKapaliYil={butceler.data?.kapaliYil ?? null} kapat={() => { formYaz(null); }} />
      )}
      {yetki.personelYaz && (
        <PozisyonFormu
          acik={pozisyonFormu !== null} kayit={pozisyonFormu?.kayit ?? null} depo={depo} motor={motor} kapat={() => { pozisyonFormuYaz(null); }}
        />
      )}
      {yetki.personelYaz && (
        <OnayPenceresi
          acik={hazirOnay !== null} baslik={hazirOnay === 'departman' ? 'Hazır departman listesi' : 'Hazır pozisyon listesi'} onayMetni="Ekle"
          yukleniyor={komut.calisiyor} onayla={() => { void hazirEkle(); }} vazgec={() => { hazirOnayYaz(null); }}
        >
          {hazirOnay === 'departman' ? (
            <>
              <p>{`${String(eksikDepartman.length)} genel departman eklenecek: ${eksikDepartman.join(', ')}.`}</p>
              <p>Listede adı olan departman yeniden eklenmez. Kod, yönetici ve bütçe boş kalır; sonra düzenleyebilir ya da silebilirsiniz.</p>
            </>
          ) : (
            <>
              <p>{`${String(eksikHazir.length)} genel unvan departmansız eklenecek: ${eksikHazir.map((h) => h.ad).join(', ')}.`}</p>
              <p>Listede adı olan pozisyon yeniden eklenmez. Eklenenleri sonra düzenleyebilir ya da silebilirsiniz.</p>
            </>
          )}
        </OnayPenceresi>
      )}
    </div>
  );
}
