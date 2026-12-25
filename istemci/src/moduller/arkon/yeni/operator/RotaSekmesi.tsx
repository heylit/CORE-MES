import { useEffect, useRef } from 'react';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DurumKutusu, Ilerleme, Secim, Simge, Tablo, type IlerlemeTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { zamanMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { ADIM_STATUSU } from '../../../uretim-emirleri/disari.ts';
import { isEmriKimligi } from './emir-rotalari.ts';
import { AdimMalzemeIste, AdimTupu } from './Sepetler.tsx';
import type { Is } from './tipler.ts';

// 4240 D3: İş ayrıntısı penceresinin Rota sekmesi. Seçilen işin emrinin bütün adımları tabloda, salt okunur. Satır yalnız OP, adım,
// durum ve ilerlemedir (3338-2 a: elle işareti ve tedarik notu terminale gelmez); durumun nedenleri bugünkü gibi ipucundadır.
// D4: adımın istasyonu, makinesi (fasonda yalnız "Fason", firma terminale gelmez) ve sağlam/hedef adedi. Değer yoksa "—"; sıfır uydurulmaz.
type RotaCevabi = AdimDurumuTerminalCevabi;
type Adim = RotaCevabi['adimlar'][number];

export interface RotaSekmesiBilgisi {
  isler: readonly Is[];
  ekranda: number;
  // Rotası gösterilen işin sırası (isler içinde).
  secili: number;
  sec: (i: number) => void;
  // undefined: okunuyor; null: okunamadı ya da işin rotası yok.
  rotasi: (emirId: number | null) => RotaCevabi | null | undefined;
  // Ekrandaki emrin okuma hatası (terminal ucundan).
  ekranHatasi: boolean;
  // 4646: adım satırında giren ve çıkan malzeme tüpleri (stok okuması). Önizlemede ve verilmezse yok.
  malzeme?: boolean;
}

// Çubuk rengi durum çipinin tonuyla aynı (Bitti ve Üretimde yeşil, bekleyen sarı, duran kırmızı, öteki soluk).
const cubukTonu = (t: string): IlerlemeTonu => (t === 'tamam' || t === 'bilgi' ? 'calisiyor' : t === 'uyari' ? 'uyari' : t === 'hata' ? 'hata' : 'soluk');
// "Op 40 · Delik delme" -> "Op 40": seçicide yalnız işlem numarası.
const opKisa = (op: string): string => op.split(' · ')[0] ?? op;
const YOK = '—';
// Hedefi bilinmeyen (0 ya da eski cevap) adımda adet yazılmaz.
const adetMetni = (a: Adim): string => (a.hedef === undefined || a.hedef === 0 ? YOK : `${String(a.yapilan ?? 0)} / ${String(a.hedef)}`);
const makineMetni = (a: Adim): string => (a.fason ? 'Fason' : a.makine ?? YOK);

export function RotaSekmesi({ bilgi }: { bilgi: RotaSekmesiBilgisi }) {
  const { isler, ekranda, secili, sec, rotasi, ekranHatasi, malzeme = false } = bilgi;
  const adaylar = isler.map((is, i) => ({ is, i })).filter((x) => !x.is.empty && tmiEmirId(x.is.pkg) !== null);
  const x = isler[secili];
  const emirId = x && !x.empty ? tmiEmirId(x.pkg) : null;
  const isEmriId = isEmriKimligi(x);
  const urunKodu = x && !x.empty ? x.pkg?.partNo || null : null;
  const ekrandaIsEmriId = isEmriKimligi(isler[ekranda]);
  const tezgahta = new Set(isler.filter((y) => !y.empty && y.state !== 'done').map(isEmriKimligi).filter((e): e is number => e !== null));
  const v = rotasi(emirId);
  const ekranEmri = emirId !== null && emirId === tmiEmirId(isler[ekranda]?.pkg);
  // Uzun rotada liste işin kendi adımına gelir (bugünkü Emrin adımları gibi, 3126).
  const kok = useRef<HTMLDivElement>(null);
  const hazir = v ? v.adimlar.length : 0;
  useEffect(() => {
    const satir = kok.current?.querySelector('[data-bu]')?.closest('tr');
    // Kaydırmayı bilmeyen ortamda (jsdom) sessizce geçer.
    if (satir && typeof satir.scrollIntoView === 'function') satir.scrollIntoView({ block: 'nearest' });
  }, [secili, hazir]);

  if (adaylar.length === 0) return <DurumKutusu durum="bos" mesaj="Bu istasyonda rotalı iş yok" />;

  const secici = (
    <div className="tc-ay1-rs-ust">
      <Secim etiket="Rotası gösterilen iş" value={x ? siraAnahtari(x) : ''}
        onChange={(o) => { const y = adaylar.find((a) => siraAnahtari(a.is) === o.target.value); if (y) sec(y.i); }}
        secenekler={adaylar.map((a) => ({ deger: siraAnahtari(a.is), baslik: [a.is.no, opKisa(a.is.op), a.i === ekranda ? 'ekranda' : null].filter(Boolean).join(' · ') }))} />
      {/* Seçici kısa yazar (dar ekranda kesilmesin); işin tam adı altında (Arayüz ön bakışı 4240-D3). */}
      {x && !x.empty ? <small className="tc-ay1-rs-tam">{[x.part, x.op].filter(Boolean).join(' · ')}</small> : null}
      {v && v.adimlar.length ? <Ozet adimlar={v.adimlar} /> : null}
    </div>
  );

  let govde;
  if (emirId === null) govde = <DurumKutusu durum="bos" mesaj="Bu işin rota adımı yok" />;
  else if (ekranEmri && ekranHatasi && !v) govde = <DurumKutusu durum="hata" mesaj="Rota adımları okunamadı" />;
  else if (v === undefined) govde = <DurumKutusu durum="yukleniyor" mesaj="Rota okunuyor" />;
  else if (v === null) govde = <DurumKutusu durum="hata" mesaj="Rota adımları okunamadı" />;
  else if (v.adimlar.length === 0) govde = <DurumKutusu durum="bos" mesaj="Bu işin rota adımı yok" />;
  else {
    const sutunlar: Sutun<Adim>[] = [
      { anahtar: 'opno', baslik: 'OP', mono: true, kirilmaz: true, kartta: false, hucre: (a) => a.opNo },
      {
        anahtar: 'adim', baslik: 'Adım', kartTamSatir: true, hucre: (a) => (
          <span className="tc-ay1-rs-adim">
            <small className="tc-ay1-rs-op-kart tc-ay1-mono">OP {a.opNo}</small>
            <b>{a.ad}</b>
            {/* Tek etiket: ekrandaki adım "Ekranda" der (seçili işin adımıysa da işaret data-bu'dadır). */}
            {a.isEmriId === ekrandaIsEmriId ? <span className="tc-ay1-etiket tc-ay1-tcark-ekranda" data-bu={a.isEmriId === isEmriId || undefined}>Ekranda</span>
              : a.isEmriId === isEmriId ? <span className="tc-ay1-etiket" data-bu="">Bu adım</span>
                : tezgahta.has(a.isEmriId) && a.statu !== 'bitti' ? <span className="tc-ay1-etiket">Bu tezgâhta</span> : null}
            {/* 4366 a: önceki adımın beklemesi (kuruma, soğuma) sürüyorsa bitişi; bitmeden başlatma terminal kuralıyla sorulur. */}
            {a.beklemeBitisi ? <small className="tc-ay1-bekleme-bitisi"><Simge ad="clock" boyut="k" />Bekleme bitişi {zamanMetni(a.beklemeBitisi)}</small> : null}
          </span>
        ),
      },
      { anahtar: 'istasyon', baslik: 'İstasyon', hucre: (a) => a.istasyon ?? YOK },
      // Kod tireden bölünmesin (Arayüz ön bakışı 4240-D4); "Fason" makine adı sanılmasın diye soluk.
      { anahtar: 'makine', baslik: 'Makine', kirilmaz: true, hucre: (a) => (a.fason ? <span className="tc-ay1-rs-fason">{makineMetni(a)}</span> : makineMetni(a)) },
      { anahtar: 'adet', baslik: 'Adet', mono: true, kirilmaz: true, hizala: 'sag', hucre: (a) => adetMetni(a) },
      {
        anahtar: 'durum', baslik: 'Durum', hucre: (a) => {
          const g = ADIM_STATUSU[a.statu];
          return (
            <span className="tc-ay1-hz-cip" data-ton={g.ton === 'bilgi' ? 'tamam' : g.ton} data-sakin="" title={a.nedenler.join(', ') || undefined}>
              <Simge ad={g.simge} boyut="k" /><span>{g.ad}</span>
            </span>
          );
        },
      },
      // 4646: adımın giren (elde, gelecek) ve çıkan (edildi, bekliyor) malzemesi, sayacın tüpleriyle aynı tanım; adımın hedef ölçeğinde.
      ...(malzeme && emirId !== null ? [
        { anahtar: 'giren', baslik: 'Giren', hucre: (a: Adim) => <AdimTupu yon="gelen" istasyonId={a.fason ? null : a.istasyonId ?? null} emirId={emirId} opNo={a.opNo} urunKodu={urunKodu} hedef={a.hedef ?? 0} /> },
        { anahtar: 'cikan', baslik: 'Çıkan', hucre: (a: Adim) => <AdimTupu yon="cikan" istasyonId={a.fason ? null : a.istasyonId ?? null} emirId={emirId} opNo={a.opNo} urunKodu={urunKodu} hedef={a.hedef ?? 0} /> },
        // 4646 D2: adımın girdisi Okut panelinden istenir; teslim yeri adımın istasyonu.
        {
          anahtar: 'iste', baslik: 'Malzeme', kirilmaz: true, hucre: (a: Adim) => (
            <AdimMalzemeIste istasyonId={a.fason ? null : a.istasyonId ?? null} emirId={emirId} opNo={a.opNo} urunKodu={urunKodu} bitti={a.statu === 'bitti'}
              etiket={`${x?.no ?? ''} · OP ${String(a.opNo)}`} />
          ),
        },
      ] satisfies Sutun<Adim>[] : []),
      // 4646: tüpler varken İlerleme sütunu düşer (Adet ve Durum aynı bilgiyi verir; satır sığsın).
      ...(malzeme && emirId !== null ? [] : [
      {
        // Kartta düşer: Durum ve Adet aynı bilgiyi verir, telefonda kart kısalır (Arayüz bakışı 4240-D4 tercihi).
        anahtar: 'ilerleme', baslik: 'İlerleme', kartta: false, hucre: (a) => (
          <span className="tc-ay1-rs-ilerleme">
            <Ilerleme deger={a.yuzde} en={100} etiket={`OP ${String(a.opNo)} ilerleme`} ince ton={cubukTonu(ADIM_STATUSU[a.statu].ton)} />
            <small className="tc-ay1-mono">{`%${String(Math.round(a.yuzde))}`}</small>
          </span>
        ),
      },
      ] satisfies Sutun<Adim>[]),
    ];
    govde = (
      <Tablo<Adim> etiket={`${x?.no ?? ''} rotası`} sabitSira sutunlar={sutunlar} satirlar={v.adimlar} satirAnahtari={(a) => String(a.isEmriId)}
        bosMesaj="Bu işin rota adımı yok" />
    );
  }

  return (
    <div className="tc-ay1-rs" ref={kok}>
      {secici}
      {govde}
    </div>
  );
}

function Ozet({ adimlar }: { adimlar: readonly Adim[] }) {
  const biten = adimlar.filter((a) => a.statu === 'bitti').length;
  const metin = `${String(biten)}/${String(adimlar.length)} adım tamamlandı`;
  return (
    <div className="tc-ay1-rs-ozet">
      <span>{metin}</span>
      <Ilerleme deger={biten} en={adimlar.length} etiket={metin} ton="calisiyor" />
    </div>
  );
}
