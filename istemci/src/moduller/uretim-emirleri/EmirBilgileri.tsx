import { KAPANIS_SONUCU, emrinParcaRevYazisi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { AdimliEmirAyrintisi, EmirAyrintiCevabi, EmirRotasi, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { BilgiListesi, Rozet, Tablo, type BilgiSatiri, type Sutun } from '../../ortak/arayuz/index.ts';
import { ONCELIK_ADI } from './EmirDuzenle.tsx';
import { partiMetni } from './EmirUstu.tsx';
import { gunMetni, parcaRevMetni, planBitisiMetni, zamanMetni } from './gorunum.ts';
import { useParcaRevizyonlari } from './ParcaRevizyonuSeridi.tsx';

// 4484, 4710: "Bilgi" sekmesi. Emrin künyesi ve açıldığı rota ile parça revizyonu, bugün geçerli olanla yan yana. Parça
// tarafında geçerli olan kartın yayındaki çizimidir; okuma ParcaRevizyonuSeridi'ninkiyle aynıdır (aynı anahtar, tek istek). Yalnız gösterir; emir değişmez.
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

// Emir bilgileri formu: emrin künyesi. Revizyon farkı altındaki tabloda yazılır.
const SIPARIS_SONU: Partial<Record<NonNullable<AdimliEmirAyrintisi['bagliSiparis']>['durum'], string>> = { kapandi: ' · Tamamlandı', iptal: ' · İptal' };

interface BilgiGirdisi { emir: IzlemeEmri; adimli?: AdimliEmirAyrintisi | undefined; veri?: Pick<EmirAyrintiCevabi, 'partiOzeti' | 'kolHurdasi'> | undefined }
function bilgiSatirlari({ emir, adimli, veri }: BilgiGirdisi): BilgiSatiri[] {
  const r = emir.rota;
  return [
    ['Malzeme', <><b>{emir.parcaNo}</b> {emir.parcaAd}</>],
    ['Parça revizyonu', emir.parcaRevizyonu === undefined ? null : emir.parcaRevizyonu === null && emir.parcaCizimRevizyonId == null ? 'Seçilmemiş' : emrinParcaRevYazisi(emir)],
    ['Rota', r === undefined ? null : r === null ? 'Rotasız' : r.ad],
    ['Rota revizyonu', r == null ? null : `Rev ${r.harf}${r.yururlugeAlma === null ? '' : ` · yürürlük ${zamanMetni(r.yururlugeAlma) ?? ''}`}`],
    ['Emir adedi', emir.ustKayit === true ? partiMetni(veri?.partiOzeti) : String(emir.adet)],
    ...(adimli === undefined ? [] : [['Öncelik', ONCELIK_ADI[adimli.oncelik]] satisfies BilgiSatiri]),
    ['İstasyon', emir.ustKayit === true ? 'Partilerde' : emir.istasyon?.ad ?? null],
    ...(veri?.kolHurdasi == null ? [] : [['Kollardaki hurda', String(veri.kolHurdasi)] satisfies BilgiSatiri]),
    // 4702: hesaplanan gün planın bitişidir; sipariş termini yalnız bilgidir, emrin teslimiyle aynı olsa da ayrı adla yazılır.
    ['Planlanan bitiş', planBitisiMetni(emir)],
    ...(adimli?.bagliSiparis == null ? [] : [['Bağlı sipariş', `${adimli.bagliSiparis.no}${adimli.bagliSiparis.iadeKalemi === undefined ? '' : ` kalem ${String(adimli.bagliSiparis.iadeKalemi)} iadesinin yerine`}${SIPARIS_SONU[adimli.bagliSiparis.durum] ?? ''}`] satisfies BilgiSatiri]),
    ['Sipariş termini', emir.musteriTermini == null ? null : gunMetni(emir.musteriTermini)],
    ['Emrin teslimi', emir.termin == null ? null : gunMetni(emir.termin)],
    ['Açan', emir.acan.ad],
    ['Açılış', zamanMetni(emir.acilma)],
    ['Başlama', zamanMetni(emir.baslama)],
    ['Bitiş', zamanMetni(emir.bitis)],
    ...(emir.kapanisSonucu ? [['Kapanış', KAPANIS_SONUCU[emir.kapanisSonucu].etiket] satisfies BilgiSatiri] : []),
    ...(emir.birlestigiEmir ? [['Birleştiği emir', emir.birlestigiEmir.emirNo] satisfies BilgiSatiri] : []),
    ...(emir.iptal === null ? [] : [[emir.birlestigiEmir ? 'Birleşme' : 'İptal', zamanMetni(emir.iptal)] satisfies BilgiSatiri]),
  ];
}

export function EmirBilgileri({ emir, adimli, veri }: BilgiGirdisi) {
  const { data } = useParcaRevizyonlari(emir.id, emir.malzemeNo ?? null, emir.parcaRevizyonu !== undefined);
  const kartta = data === undefined ? undefined : data.revizyonlar.find((r) => r.revizyonId === data.varsayilanRevizyonId) ?? null;
  const tabloSatirlari = [
    rotaSatiri(emir.rota),
    emir.parcaRevizyonu === undefined || emir.malzemeNo == null ? null : {
      kalem: 'Parça (çizim)', emirde: emir.parcaRevizyonu === null && emir.parcaCizimRevizyonId == null ? 'Seçilmemiş' : emrinParcaRevYazisi(emir),
      simdi: kartta === undefined ? null : kartta === null ? 'Çizim yok' : parcaRevMetni(kartta.kod),
      guncel: kartta == null || (emir.parcaRevizyonu === null && emir.parcaCizimRevizyonId == null) ? null : data?.yeniCizim == null,
    },
  ].filter((x): x is RevizyonSatiri => x !== null);
  const tablo = tabloSatirlari.length > 0 && (
    <Tablo etiket="Emrin revizyonları" sutunlar={revizyonSutunlari} satirlar={tabloSatirlari} satirAnahtari={(s) => s.kalem} />
  );
  return (
    <section className="tc-emir-bilgi" aria-label="Emir bilgileri">
      <div className="tc-emir-bilgi-form"><BilgiListesi satirlar={bilgiSatirlari({ emir, adimli, veri })} /></div>
      {tablo}
    </section>
  );
}
