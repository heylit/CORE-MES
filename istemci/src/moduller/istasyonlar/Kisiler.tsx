import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { DurumKutusu, Pencere, Rozet, sayiCoz, Secim, useBildirim, type DuzenSutunu, type Sutun } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { hata, kimligi, kimlikDegeri, kullanilabilir, LISTEDEN, type HucreKomutSonucu } from './hucreKurallari.ts';
import { kisaListe } from './kisaListe.tsx';
import { BUTUN_VARDIYALAR, kisiAnahtari, kisiSatirlari, TEZGAH_SINIRI_EN_COK, type KisiSatiri } from './kisiSatirlari.ts';
import { KisiKarti } from './KisiKarti.tsx';
import { ModulTablosu, useAdresSuzgeci, type TabloCipi } from './ModulTablosu.tsx';
import { TAKVIM_ANAHTARI, type TesisVerisi, type TesisYaz } from './tesisVerisi.ts';
import { TopluPencere } from './TopluPencere.tsx';
import { useHucreYazma } from './useHucreYazma.ts';

export interface KisiYetkisi { ata: boolean; yetkinlik: boolean; kisit: boolean; vardiya: boolean; kisiAc: boolean; benId: number }

const IK_YENI_KISI = '/ik/personel?yeni=1';
const ALINAMADI = 'Alınamadı';
const HEPSI = 'hepsi';
type Vardiya = TakvimCevabi['vardiyalar'][number];
const vardiyaBasligi = (x: Vardiya) => `${x.ad} ${x.baslangic}-${x.bitis}`;

// Toplu komutun reddi kapsam dışı kişileri ayrıntıda taşır; komut hepsini ya da hiçbirini yazar.
function reddedilenKisiler(h: unknown): number[] {
  if (!(h instanceof ApiHatasi)) return [];
  const ayrinti = h.govde.ayrinti as Record<string, unknown> | null | undefined;
  const liste = typeof ayrinti === 'object' && ayrinti !== null ? ayrinti['kisiIdleri'] : undefined;
  return Array.isArray(liste) ? liste.filter((x): x is number => typeof x === 'number') : [];
}

type Liste = 'istasyonlar' | 'makineler' | 'ayarlar';
const yetkinlikSutunu = (anahtar: string, baslik: string, alan: Liste): Sutun<KisiSatiri> => ({
  anahtar, baslik, kirilmaz: true, csv: (r) => (r.yetkinlik === null ? ALINAMADI : r.yetkinlik[alan].join(', ')), hucre: (r) => (r.yetkinlik === null ? ALINAMADI : kisaListe(r.yetkinlik[alan], 2)),
});
const enCok = (r: KisiSatiri) => (r.yetkinlik === null ? ALINAMADI : r.yetkinlik.kayit?.enCok ?? 'Sınırsız');
const SUTUNLAR: Sutun<KisiSatiri>[] = [
  { anahtar: 'ad', baslik: 'Kişi', kirilmaz: true, sabit: 'sol', csv: (r) => r.k.ad, hucre: (r) => (r.k.aktif ? r.k.ad : <>{r.k.ad} <Rozet ton="pasif">Pasif</Rozet></>) },
  { anahtar: 'uyari', baslik: 'Uyarı', csv: (r) => r.uyarilar.join(', '), hucre: (r) => (r.uyarilar.length === 0 ? null
    : <span className="tc-ist-rozetler">{r.uyarilar.map((u) => <Rozet key={u} ton="uyari">{u}</Rozet>)}</span>) },
  { anahtar: 'vardiya', baslik: 'Vardiya', kirilmaz: true, hucre: (r) => r.vardiya ?? ALINAMADI },
  { anahtar: 'atama', baslik: 'Atama', csv: (r) => r.atamalar.join(', '), hucre: (r) => kisaListe(r.atamalar, 2) },
  { anahtar: 'pay', baslik: 'İş payı %', hizala: 'sag', mono: true, hucre: (r) => r.pay },
  yetkinlikSutunu('yetkin', 'Yetkin (düzey)', 'istasyonlar'), yetkinlikSutunu('makine', 'Baktığı makineler', 'makineler'), yetkinlikSutunu('ayar', 'Ayar yaptığı', 'ayarlar'),
  { anahtar: 'encok', baslik: 'En çok tezgâh', hizala: 'sag', kirilmaz: true, hucre: enCok },
  { anahtar: 'merkez', baslik: 'İş merkezi', hucre: (r) => r.merkez },
];

function oku(r: KisiSatiri, sutun: string): string {
  if (sutun === 'vardiya') return r.vardiyaId == null ? HEPSI : kimlikDegeri(r.vardiyaId);
  return r.yetkinlik?.kayit?.enCok == null ? '' : String(r.yetkinlik.kayit.enCok);
}

function hucreKomutu(r: KisiSatiri, sutun: string, ham: string, vardiyalar: readonly Vardiya[], takvimGeldi: (c: unknown) => void): HucreKomutSonucu | null {
  const deger = ham.trim();
  if (deger === oku(r, sutun)) return null;
  if (sutun === 'encok') {
    const n = sayiCoz(deger);
    if (n !== null && !(Number.isInteger(n) && n >= 1 && n <= TEZGAH_SINIRI_EN_COK)) return hata(`En çok tezgâh 1 ile ${String(TEZGAH_SINIRI_EN_COK)} arasında tam sayı olmalı; sınırsızsa boş bırakın.`);
    return { tur: 'gonder', yol: `/kisi-yetkinlikleri/${String(r.k.id)}/tezgah-siniri`, govde: { enCok: n } };
  }
  const gonder = (vardiyaId: number | null): HucreKomutSonucu | null => (vardiyaId === r.vardiyaId ? null
    : { tur: 'gonder', yol: `/kisi-vardiyalari/${String(r.k.id)}/belirle`, govde: { vardiyaId }, islendi: takvimGeldi });
  if (deger === '' || deger === HEPSI) return gonder(null);
  const vardiya = vardiyalar.find((x) => x.id === kimligi(deger));
  if (!vardiya) return hata(LISTEDEN);
  return vardiya.aktif ? gonder(vardiya.id) : hata('Pasif vardiya seçilemez.');
}

// Satıra basınca kişinin kartı açılır (adreste ?kisi=<id>); atama, yetkinlik, kısıt ve vardiya orada yazılır. Vardiya ve en çok tezgâh hücrede de yazılır.
export function Kisiler({ v, y, yetki }: { v: TesisVerisi; y: TesisYaz; yetki: KisiYetkisi }) {
  const git = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [adres, adresYaz] = useSearchParams();
  // Yalnız bağlantıyla gelinen kişinin satırı işaretlenir; satırına basılan kişinin yeri zaten bellidir.
  const [gelinen] = useState(() => adres.get('kisi'));
  const [suzgec, suzgecYaz] = useAdresSuzgeci();
  const [topluIdler, topluIdlerYaz] = useState<readonly number[] | null>(null);
  const [topluVardiya, topluVardiyaYaz] = useState('');
  const takvimGeldi = (c: unknown) => { istemci.setQueryData(TAKVIM_ANAHTARI, c); };
  const toplu = useMutation({
    mutationFn: (g: { kisiIdleri: readonly number[]; vardiyaId: number | null }) => api.post<TakvimCevabi>('/kisi-vardiyalari/toplu-belirle', g),
    onSuccess: (c, g) => {
      takvimGeldi(c);
      topluIdlerYaz(null);
      bildir('tamam', `${g.kisiIdleri.length.toLocaleString('tr-TR')} kişinin vardiyası kaydedildi.`);
    },
  });
  const satirlar = useMemo(() => kisiSatirlari(v), [v]);
  const kayitlar = useMemo(() => new Map(satirlar.map((r) => [kisiAnahtari(r.k.id), r])), [satirlar]);
  const vardiyalar = useMemo(() => v.takvim?.vardiyalar ?? [], [v.takvim]);
  const { yaz, iletiler } = useHucreYazma({ y, kayitlar, adi: (r) => r.k.ad, komut: (r, sutun, deger) => hucreKomutu(r, sutun, deger, vardiyalar, takvimGeldi) });
  const duzenSutunlari = useMemo((): DuzenSutunu[] => [
    { anahtar: 'vardiya', baslik: 'Vardiya', tur: 'secim', acilir: true,
      secenekler: [{ deger: HEPSI, baslik: BUTUN_VARDIYALAR }, ...kullanilabilir(vardiyalar, new Set(satirlar.map((r) => r.vardiyaId ?? null)), vardiyaBasligi)] },
    { anahtar: 'encok', baslik: 'En çok tezgâh', tur: 'sayi' },
  ], [vardiyalar, satirlar]);
  if (v.istasyonKisileri === null || v.makineKisileri === null || v.ekipUyeleri === null) {
    return <DurumKutusu durum="hata" mesaj="Kişi atamaları alınamadı." yenile={v.yenile} />;
  }

  const adresKisi = adres.get('kisi');
  const acik = adresKisi === null ? undefined : kayitlar.get(`kisi:${adresKisi}`);
  const kisiAc = (id: number | null) => { adresYaz((p) => { if (id === null) p.delete('kisi'); else p.set('kisi', String(id)); return p; }, { replace: true }); };
  const cip = (deger: string, baslik: string, uyar: (r: KisiSatiri) => boolean, okundu = true): TabloCipi<KisiSatiri> => ({ deger, baslik, uyar, sayi: okundu ? satirlar.filter(uyar).length : null });
  const yetkinlikOkundu = v.yetkinlikler !== null;
  const vardiyaYazar = yetki.vardiya && v.takvim != null;
  const sinirYazar = yetki.yetkinlik && yetkinlikOkundu;
  const reddedilen = new Set(reddedilenKisiler(toplu.error));
  const redAdlari = satirlar.filter((r) => reddedilen.has(r.k.id)).map((r) => r.k.ad);
  const not = (anahtar: string, metin: string, kapat: () => void) => ({ anahtar, metin, kapat });
  return (
    <>
      {v.kisiler === null && <p className="tc-ist-hata" role="alert">Kişi listesi alınamadı; yalnız ataması olan kişiler görünüyor.</p>}
      <ModulTablosu<KisiSatiri>
        ad="Kişiler" anahtar="istasyonlar-kisi" satirlar={satirlar} sutunlar={SUTUNLAR} satirAnahtari={(r) => kisiAnahtari(r.k.id)} yerTutucu="Kişi, istasyon, makine"
        cip={suzgec} cipDegistir={suzgecYaz} hedef={gelinen === null ? undefined : `kisi:${gelinen}`} bosMesaj="Kişi yok."
        iletiler={[
          ...(adresKisi !== null && !acik ? [not('adres', 'Bağlantıdaki kişi bu listede yok.', () => { kisiAc(null); })] : []),
          // Açık kartın iletisi kartta yazar.
          ...iletiler.filter((i) => !acik || !i.anahtar.startsWith(`${kisiAnahtari(acik.k.id)}:`)),
        ]}
        cipler={[
          cip('', 'Hepsi', () => true), cip('atanmamis', 'Atanmamış', (r) => r.k.atamalar.length === 0), cip('vardiyasiz', 'Vardiya seçilmemiş', (r) => r.vardiyaEksik, v.takvim !== null),
          cip('yetkinliksiz', 'Yetkinliği yok', (r) => r.yetkinlik?.istasyonlar.length === 0, yetkinlikOkundu), cip('dolan', 'Süresi dolan', (r) => (r.yetkinlik?.dolanlar.length ?? 0) > 0, yetkinlikOkundu),
        ]}
        gruplar={[{ anahtar: 'merkez', baslik: 'İş merkezi', yol: (r) => [r.merkez] }, { anahtar: 'vardiya', baslik: 'Vardiya', yol: (r) => [r.vardiya ?? ALINAMADI] }]} varsayilanGrup="merkez"
        satirSec={(r) => { kisiAc(r.k.id); }} yeni={yetki.kisiAc ? { metin: 'Kişi', ac: () => { void git(IK_YENI_KISI); } } : undefined}
        eylemler={vardiyaYazar ? [{ anahtar: 'vardiya', baslik: 'Vardiya ver', simge: 'clock', yap: (l) => { toplu.reset(); topluVardiyaYaz(''); topluIdlerYaz(l.map((r) => r.k.id)); } }] : []}
        duzenle={vardiyaYazar || sinirYazar ? {
          sutunlar: duzenSutunlari, oku, etiket: (r) => r.k.ad, yaz: (r, sutun, deger, gorulen) => { yaz({ k: kisiAnahtari(r.k.id), sutun, deger, gorulen }); },
          kapali: (_r, sutun) => (sutun === 'vardiya' ? !vardiyaYazar : !sinirYazar), hata: (r, sutun) => y.hatalar[`${kisiAnahtari(r.k.id)}:${sutun}`],
        } : undefined}
        kisa={(r, s) => ({ baslik: s('ad'), alt: [s('vardiya')], satirlar: [[s('atama')], [s('yetkin')]], uyarilar: [[s('uyari')]] })}
      />
      {acik && (
        <Pencere acik tur="yan" baslik={acik.k.ad} kapat={() => { kisiAc(null); }}>
          <KisiKarti key={acik.k.id} k={acik.k} v={v} y={y} yazabilir={yetki.ata} yetkinlikYazabilir={yetki.yetkinlik} kisitYazabilir={yetki.kisit} kendisi={acik.k.id === yetki.benId}
            vardiyaYazabilir={yetki.vardiya} cokVardiyali={acik.cokVardiyali} />
        </Pencere>
      )}
      {topluIdler && (
        <TopluPencere baslik={`${String(topluIdler.length)} kişiye vardiya ver`} onay="Vardiyayı uygula" kapali={topluVardiya === ''} mesgul={toplu.isPending} kapat={() => { topluIdlerYaz(null); }}
          ret={toplu.isError ? `${hataIletisi(toplu.error, 'Vardiya kaydedilemedi.')}${redAdlari.length > 0 ? ` Kapsamınız dışında: ${redAdlari.join(', ')}.` : ''}` : null}
          uygula={() => { toplu.mutate({ kisiIdleri: topluIdler, vardiyaId: topluVardiya === HEPSI ? null : Number(topluVardiya) }); }}>
          <p>{satirlar.filter((r) => topluIdler.includes(r.k.id)).map((r) => r.k.ad).join(', ')}</p>
          <Secim etiket="Vardiya" bosSecenek="Seçiniz" value={topluVardiya} onChange={(o) => { topluVardiyaYaz(o.target.value); }}
            secenekler={[...vardiyalar.filter((x) => x.aktif).map((x) => ({ deger: String(x.id), baslik: vardiyaBasligi(x) })), { deger: HEPSI, baslik: `${BUTUN_VARDIYALAR} (seçimi kaldır)` }]} />
        </TopluPencere>
      )}
    </>
  );
}
