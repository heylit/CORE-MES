import { useQuery } from '@tanstack/react-query';
import type { EmirRotasi, IzlemeEmri, ParcaRevizyonlariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { BilgiListesi, Rozet, Tablo, type BilgiSatiri, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import { parcaRevMetni, zamanMetni } from './gorunum.ts';

// 4484: emrin künyesi ve açıldığı rota ile parça revizyonu, bugün geçerli olanla yan yana. Parça tarafında geçerli olan kartın yayındaki
// çizimidir; okuma ParcaRevizyonuSeridi'ninkiyle aynıdır (aynı anahtar, tek istek). Yalnız gösterir; emir değişmez.
interface RevizyonSatiri { kalem: string; emirde: string; simdi: string | null; guncel: boolean | null }

function rotaSatiri(rota: EmirRotasi | null | undefined): RevizyonSatiri | null {
  if (rota == null) return null;
  return { kalem: `Rota (${rota.ad})`, emirde: `Rev ${rota.harf}`, simdi: rota.yururlukteHarf === null ? 'Yürürlükte yok' : `Rev ${rota.yururlukteHarf}`,
    guncel: rota.yururlukteHarf === null ? null : rota.yururlukteHarf === rota.harf };
}

const revizyonSutunlari: Sutun<RevizyonSatiri>[] = [
  { anahtar: 'kalem', baslik: 'Kalem', hucre: (r) => r.kalem },
  { anahtar: 'emirde', baslik: 'Emirde', mono: true, hucre: (r) => r.emirde },
  { anahtar: 'simdi', baslik: 'Şu an geçerli', mono: true, hucre: (r) => r.simdi },
  { anahtar: 'durum', baslik: 'Durum', csv: false, hucre: (r) => (r.guncel === null ? null
    : r.guncel ? <Rozet ton="tamam">Güncel</Rozet> : <Rozet ton="uyari">Yeni revizyon var</Rozet>) },
];

function useKartinParcaRevizyonu(emir: IzlemeEmri): string | null | undefined {
  const malzemeNo = emir.malzemeNo ?? null;
  const liste = useQuery({
    queryKey: [...anahtarlar.hepsi, 'parca-revizyonlari', malzemeNo] as const,
    queryFn: () => api.get<ParcaRevizyonlariCevabi>(`/adimli-emirler/parca-revizyonlari?malzemeNo=${String(malzemeNo)}`),
    enabled: malzemeNo !== null && emir.parcaRevizyonu !== undefined,
    retry: false,
  });
  if (!liste.data) return undefined;
  return liste.data.revizyonlar.find((r) => r.revizyonId === liste.data.varsayilanRevizyonId)?.kod ?? null;
}

// Emir bilgileri formu: emrin künyesi. Revizyon farkı altındaki tabloda yazılır.
function bilgiSatirlari(emir: IzlemeEmri): BilgiSatiri[] {
  const r = emir.rota;
  return [
    ['Malzeme', <><b>{emir.parcaNo}</b> {emir.parcaAd}</>],
    ['Parça revizyonu', emir.parcaRevizyonu === undefined ? null : emir.parcaRevizyonu === null ? 'Seçilmemiş' : parcaRevMetni(emir.parcaRevizyonu)],
    ['Rota', r === undefined ? null : r === null ? 'Rotasız' : r.ad],
    ['Rota revizyonu', r == null ? null : `Rev ${r.harf}${r.yururlugeAlma === null ? '' : ` · yürürlük ${zamanMetni(r.yururlugeAlma) ?? ''}`}`],
    ['Emir adedi', String(emir.adet)],
    ['İstasyon', emir.istasyon?.ad ?? null],
    // 4702: hesaplanan gün planın bitişidir; sipariş termini yalnız bilgidir, emrin teslimiyle aynı olsa da ayrı adla yazılır.
    ['Planlanan bitiş', zamanMetni(emir.planBitis ?? null) ?? (emir.bitis === null && emir.iptal === null ? 'Planda yok' : null)],
    ['Sipariş termini', emir.musteriTermini == null ? null : tarihMetni(emir.musteriTermini)],
    ['Emrin teslimi', emir.termin == null ? null : tarihMetni(emir.termin)],
    ['Açan', emir.acan.ad],
    ['Açılış', zamanMetni(emir.acilma)],
    ['Başlama', zamanMetni(emir.baslama)],
    ['Bitiş', zamanMetni(emir.bitis)],
  ];
}

export function EmirBilgileri({ emir }: { emir: IzlemeEmri }) {
  const kartta = useKartinParcaRevizyonu(emir);
  const tabloSatirlari = [
    rotaSatiri(emir.rota),
    emir.parcaRevizyonu === undefined || emir.malzemeNo == null ? null : {
      kalem: 'Parça (çizim)', emirde: emir.parcaRevizyonu === null ? 'Seçilmemiş' : parcaRevMetni(emir.parcaRevizyonu),
      simdi: kartta === undefined ? null : kartta === null ? 'Çizim yok' : parcaRevMetni(kartta), guncel: kartta == null || emir.parcaRevizyonu === null ? null : kartta === emir.parcaRevizyonu,
    },
  ].filter((x): x is RevizyonSatiri => x !== null);
  const tablo = tabloSatirlari.length > 0 && (
    <Tablo etiket="Emrin revizyonları" sutunlar={revizyonSutunlari} satirlar={tabloSatirlari} satirAnahtari={(s) => s.kalem} />
  );
  return (
    <section className="tc-emir-bilgi" aria-label="Emir bilgileri">
      <h3 className="tc-emir-bilgi-baslik">Emir bilgileri</h3>
      <div className="tc-emir-bilgi-form"><BilgiListesi satirlar={bilgiSatirlari(emir)} /></div>
      {tablo}
    </section>
  );
}
