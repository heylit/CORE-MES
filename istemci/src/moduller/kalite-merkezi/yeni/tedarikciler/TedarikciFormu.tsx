import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KmTedarikciFirmalariCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { api } from '../../../../ortak/veri/api.ts';
import { AcikKayit, type AcikKayitDegeri } from '../AcikKayit.tsx';
import { AdimliForm, type KmAdim, type KmAlan, type KmSecenek } from '../AdimliForm.tsx';
import { Ekler, belgeleri } from '../Ekler.tsx';
import { Damga } from '../KayitListesi.tsx';
import { tedarikciNotu } from '../kurallar.ts';
import { SERTS, SUP_KAT } from '../sabitler.ts';
import type { Tedarikci } from '../tipler.ts';
import { useKmKomutu, type KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import { GenelBelge } from './GenelBelge.tsx';
import { Onaylar } from './Onaylar.tsx';
import '../gostergeler/k4.css';

// 4524 D3 (karar 1 a): firmaya bağlı kaydın kalite bilgisi (kritiklik, sertifikalar, denetim, irtibat, flow-down) firma kartındadır
// (Müşteriler ve Tedarikçiler > Kalite bilgileri); burada çizilmez, sunucu değişikliği 409 ile reddeder. Bağsız kayıtta yazılır; firmaya
// bağlanınca firma kartına geçer.
const firmayaBagsiz = (d: Record<string, unknown>): boolean => d.firmaId === undefined || d.firmaId === null || d.firmaId === '';
// Uygulamanın SUP_F'i. Kod önerisi kayıt sayısından (TED-001).
export const tedarikciAlanlari = (sayi: number): KmAlan[] => [
  { k: 'kod', etiket: 'Tedarikçi kodu', zorunlu: true, varsayilan: () => `TED-${String(sayi + 1).padStart(3, '0')}` },
  { k: 'ad', etiket: 'Firma adı', zorunlu: true, genis: 'yarim' },
  { k: 'kategori', etiket: 'Kategori', tur: 'secim', secenekler: SUP_KAT },
  // 4513 D6: onay durumu Satın alma > Tedarikçiler > Değerlendirme'de; eski alan çizilmez, değeri kayıtta olduğu gibi kalır.
  { k: 'onay', etiket: 'Onay durumu', tur: 'secim', secenekler: ['Onaylı', 'Şartlı onaylı', 'Aday', 'Askıda'], gorunur: () => false },
  { k: 'kritik', etiket: 'Kritiklik', tur: 'secim', secenekler: ['Kritik', 'Önemli', 'Standart'], gorunur: firmayaBagsiz },
  { k: 'yetkili', etiket: 'Yetkili üretici / distribütör', tur: 'secim', secenekler: ['Uygulanamaz', 'Evet', 'Hayır'], ipucu: 'Elektronik komponentte sahte parça riski için', gorunur: firmayaBagsiz },
  { k: 'sertBitis', etiket: 'En yakın sertifika bitişi', tur: 'tarih', gorunur: firmayaBagsiz },
  { k: 'serts', etiket: 'Sertifikalar', tur: 'isaretler', secenekler: SERTS, genis: 'tam', gorunur: firmayaBagsiz },
  { k: 'kaliteSkor', etiket: 'Kalite skoru (0–100)', tur: 'sayi', enAz: 0, enCok: 100 },
  { k: 'teslimatSkor', etiket: 'Zamanında teslimat (0–100)', tur: 'sayi', enAz: 0, enCok: 100 },
  { k: 'sonDenetim', etiket: 'Son tedarikçi denetimi', tur: 'tarih', gorunur: firmayaBagsiz },
  { k: 'iletisim', etiket: 'Kalite irtibatı', gorunur: firmayaBagsiz },
  { k: 'not', etiket: 'Not / şartlar (flow-down)', tur: 'cokSatir', genis: 'tam', gorunur: firmayaBagsiz },
];

// 236 a: kayıt Müşteri-Tedarikçi'deki firmaya `firmaId` ile bağlanır; satın alma siparişleri bu bağla eşlenir. Listede olmayan bağ
// (firma sonradan pasifleşmiş) seçenek olarak korunur, yoksa kaydetmek bağı sessizce koparırdı.
export type TedarikciFirmasi = KmTedarikciFirmalariCevabi['firmalar'][number];
export function firmaSecenekleri(firmalar: readonly TedarikciFirmasi[], mevcut: number | null | undefined): KmSecenek[] {
  const s: KmSecenek[] = [['', 'Bağlı değil'], ...firmalar.map((f): KmSecenek => [String(f.id), f.kod ? `${f.ad} (${f.kod})` : f.ad])];
  if (typeof mevcut === 'number' && !firmalar.some((f) => f.id === mevcut)) s.push([String(mevcut), `Firma #${mevcut} (listede yok)`]);
  return s;
}
// Seçim metin olarak döner; sunucu yalnız pozitif tam sayı ya da null kabul eder.
export function firmaKimligi(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
const FIRMA_ANAHTARI = ['kalite-merkezi', 'tedarikci-firmalari'] as const;

export function TedarikciFormu(p: { veri: KmVerisi; yetki: KmYetkisi; kayit: Tedarikci | null; kapat: () => void }) {
  return <AcikKayit veri={p.veri} kol="sup" acilan={p.kayit}>{(a) => <TedarikciIcerigi {...p} acik={a} />}</AcikKayit>;
}

function TedarikciIcerigi({ veri, yetki, acik, kapat }: { veri: KmVerisi; yetki: KmYetkisi; acik: AcikKayitDegeri<Tedarikci>; kapat: () => void }) {
  const { kayit, kimlik } = acik;
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  // Liste onay yetkisiyle açılır (sunucu ucu öyle); açılamazsa alan hiç çıkmaz ve kayıttaki bağ olduğu gibi kalır.
  const firmalar = useQuery({
    queryKey: FIRMA_ANAHTARI,
    queryFn: () => api.get<KmTedarikciFirmalariCevabi>('/kalite-merkezi/tedarikci-firmalari'),
    enabled: yetki.onayla,
  });
  const firmaVar = firmalar.data !== undefined;
  const alanlar = useMemo(() => {
    const a = tedarikciAlanlari(veri.sup.length);
    if (!firmalar.data) return a;
    const firma: KmAlan = {
      k: 'firmaId', etiket: 'Bağlı firma', tur: 'secim', secenekler: firmaSecenekleri(firmalar.data.firmalar, kayit?.firmaId),
      ipucu: "Müşteri-Tedarikçi'deki firma; satın alma siparişleri bu bağla eşlenir.",
    };
    return [...a.slice(0, 2), firma, ...a.slice(2)];
  }, [veri.sup.length, firmalar.data, kayit?.firmaId]);
  const adimlar: KmAdim[] = [
    { baslik: 'Firma', alanlar: ['kod', 'ad', ...(firmaVar ? ['firmaId'] : []), 'kategori', 'kritik', 'iletisim'] },
    {
      baslik: 'Onay ve sertifikalar', alanlar: ['onay', 'yetkili', 'sertBitis', 'serts', 'sonDenetim'],
      ipucu: 'Elektronik komponent tedarikçisinde yetkili distribütör bilgisi sahte parça riskini belirler.',
      icerik: () => (kayit
        ? <Ekler veri={veri} yetki={yetki} kol="sup" kimlik={kayit._id} no={kayit.kod || kayit.ad} tur="Tedarikçi sistem sertifikası" />
        : <p className="tc-km-soluk">Sertifika belgelerini tedarikçiyi kaydettikten sonra ekleyebilirsiniz.</p>),
    },
    // 2466 (2461-2 a), 3279-2 a: şirket, müşteri ve diğer onaylar onay yetkisinindir; adım yalnız ona görünür ve kayıtlı firma bağıyla çalışır.
    ...(yetki.onayla ? [{
      baslik: 'Onaylar',
      ipucu: 'Her onay hemen kaydedilir; Satın Alma onayları salt okur.',
      icerik: () => (
        <Onaylar
          firmaId={typeof kayit?.firmaId === 'number' ? kayit.firmaId : null}
          belgeler={kayit ? belgeleri(veri, 'sup', kayit._id).map((b) => ({ kimlik: b._id, ad: b.ad ?? b.belgeNo ?? b._id })) : []}
        />
      ),
    } satisfies KmAdim] : []),
    { baslik: 'Performans', alanlar: ['kaliteSkor', 'teslimatSkor', 'not'] },
  ];
  return (
    <AdimliForm
      baslik={kayit ? `${kayit.ad ?? ''} düzenle` : 'Tedarikçi ekle'}
      alanlar={alanlar}
      ilk={kayit}
      adimlar={adimlar}
      gecmis={kayit ? { kol: 'sup', kimlik: kayit._id } : null}
      taslak="sup"
      sonuc={(d) => {
        const g = tedarikciNotu({ kaliteSkor: d.kaliteSkor as number | null, teslimatSkor: d.teslimatSkor as number | null });
        return <>Sınıf: <Damga ton={g.ton}>{g.metin}</Damga></>;
      }}
      onizleme={(d) => <GenelBelge veri={veri} kod="KF-07" ad="Tedarikçi değerlendirme kartı" alanlar={alanlar} d={d} />}
      kaydet={async (d) => {
        const g = { ...(kayit ?? {}), ...d, _id: kimlik };
        if (firmaVar) g.firmaId = firmaKimligi(d.firmaId);
        await komut.kaydet('sup', g as Partial<Tedarikci>);
        bildir('tamam', kayit ? 'Tedarikçi güncellendi' : 'Tedarikçi eklendi');
        kapat();
      }}
      kapat={kapat}
      yenile={acik.yenile}
    />
  );
}
