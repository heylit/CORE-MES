import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CokSatir, Dugme, FiltreCipleri, IsaretKutusu, OnayPenceresi, Rozet, Tablo, useIzgaraListesi, type SiraDegeri, type Sutun } from '../../../ortak/arayuz/index.ts';
import { approvalState, awardTotals, awardedQuoteFor, requiredApprover, supName } from '../merkez/calc.ts';
import { kararVeren } from '../merkez/onaylayan.ts';
import { S, nameOf } from '../merkez/store.ts';
import type { PurchaseRequest, RequestItem } from '../merkez/tipler.ts';
import { addDays, todayStr } from '../merkez/util.ts';
import { gecmisSuz, onayGecmisi, type OnayDurumu, type OnayGecmisiSatiri, type OnayTuru } from './gecmis.ts';
import { satirKarari, satirKarariVerilir, type SatirSonucu } from './satir-karari.ts';
import './onay.css';

const TUR_ADI: Record<OnayTuru, string> = { talep: 'Talep onayı', karar: 'Karar onayı', siparis: 'Sipariş onayı', degisiklik: 'Sipariş değişikliği' };
const DURUM: Record<OnayDurumu, { ad: string; ton: 'uyari' | 'tamam' | 'hata' }> = {
  bekliyor: { ad: 'Bekliyor', ton: 'uyari' }, onaylandi: { ad: 'Onaylandı', ton: 'tamam' }, reddedildi: { ad: 'Reddedildi', ton: 'hata' },
};
type Donem = '30' | '90' | '365' | 'hepsi';
const DONEMLER: readonly { deger: Donem; baslik: string }[] = [
  { deger: '30', baslik: 'Son 30 gün' }, { deger: '90', baslik: '90 gün' }, { deger: '365', baslik: '1 yıl' }, { deger: 'hepsi', baslik: 'Tümü' },
];
const tl = (t: number | null) => (t === null ? null : `${t.toLocaleString('tr-TR', { maximumFractionDigits: 0 })} TL`);
const zaman = (ms: number) => new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const gunFarki = (a: number, b: number) => Math.max(0, Math.round((b - a) / 86_400_000));

const kararKisisi = (s: Pick<OnayGecmisiSatiri, 'kararVerenAdi' | 'vekaletenAdi'>): string | null =>
  (s.kararVerenAdi === null ? null : kararVeren({ name: s.kararVerenAdi, vekaleten: s.vekaletenAdi }));

function kararMetni(s: OnayGecmisiSatiri, simdi: number): string {
  if (s.karar !== null) return s.gonderim === null ? zaman(s.karar) : `${zaman(s.karar)} (${gunFarki(s.gonderim, s.karar)} gün)`;
  return s.gonderim === null ? 'Bekliyor' : `${gunFarki(s.gonderim, simdi)} gündür bekliyor`;
}

// Kalem satırı (4440): onay satırının altında aynı sütunlarda açılır. Kararda kalemin seçilen teklifi ve tutarı (KDV hariç TL) yazılır.
interface KalemSatiri { kalem: RequestItem; tedarikci: string | null; tutar: number | null }
type Satir = OnayGecmisiSatiri & { kalemi?: KalemSatiri };

// Tedarikçi kartı olmayan (adı elle yazılmış) teklifte ad tekliften gelir; "Tedarikçi" yazılmaz.
function firmaAdi(r: PurchaseRequest, firmaId: string): string {
  const q = r.quotes.find((x) => x.supplierId === firmaId);
  return S.suppliers[firmaId]?.name ?? (q ? supName(q) : 'Bilinmeyen tedarikçi');
}

function kalemSatirlari(s: OnayGecmisiSatiri): Satir[] | null {
  const r = S.requests[s.talepId];
  if (!r || r.items.length === 0) return null;
  const ev = s.tur === 'talep' ? null : awardTotals(r)?.ev ?? null;
  return r.items.map((k) => {
    const qid = ev ? awardedQuoteFor(r, k.id) : null;
    const x = qid ? ev?.all.find((e) => e.q.id === qid) : undefined;
    const satir = x?.c.lines[k.id];
    return { ...s, anahtar: k.id, kalemi: { kalem: k, tedarikci: x ? supName(x.q) : null, tutar: satir && x ? satir.line * x.c.unitTRY : null } };
  });
}
const miktar = (k: RequestItem) => (k.qty === null ? null : `${k.qty.toLocaleString('tr-TR')} ${k.unit}`);

// Satırın kısa özeti: kararda seçilen tedarikçi(ler) ve teklif sayısı, talepte kalem sayısı.
function ozet(s: OnayGecmisiSatiri): string | null {
  const r = S.requests[s.talepId];
  if (!r) return null;
  const kalem = `${r.items.length} kalem`;
  if (s.tur === 'talep') return kalem;
  const t = awardTotals(r);
  const firmalar = (t?.suppliers ?? []).map((id) => firmaAdi(r, id));
  const firma = firmalar.length === 0 ? null : firmalar.length === 1 ? firmalar[0]! : `${firmalar[0]!} +${String(firmalar.length - 1)}`;
  return [firma, s.tur === 'karar' ? `${String(r.quotes.length)} teklif` : kalem].filter(Boolean).join(', ');
}
function gerekenOnay(s: OnayGecmisiSatiri): string | null {
  if (s.durum !== 'bekliyor' || s.tutar === null || s.tur === 'talep') return null;
  const l = requiredApprover(s.tutar);
  return l ? (l.rolAdi ?? l.role) : null;
}

// Kalem satırında yalnız ad, tutar ve özet (miktar, seçilen tedarikçi) dolar; öteki sütunlar onay satırınındır.
const ustte = <T,>(f: (s: OnayGecmisiSatiri) => T) => (s: Satir): T | null => (s.kalemi ? null : f(s));

function sutunlar(simdi: number, kararAc: (s: OnayGecmisiSatiri, sonuc: SatirSonucu) => void): Sutun<Satir>[] {
  return [
    { anahtar: 'no', baslik: 'Talep', sirala: true, sabit: 'sol', kartTamSatir: true, csv: (s) => `${s.talepNo} ${s.baslik}`, suzgecMetni: (s) => `${s.talepNo} ${s.baslik}`,
      hucre: (s) => (s.kalemi
        ? <span className="sa-onay-kisi sa-onay-kalem">{s.kalemi.kalem.name}{s.kalemi.kalem.spec ? <span className="sa-onay-vekaleten">{s.kalemi.kalem.spec}</span> : null}</span>
        : <span className="sa-onay-kisi"><span className="sa-onay-no">{s.talepNo}</span>{s.baslik}</span>) },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, suzgecMetni: (s) => DURUM[s.durum].ad, csv: (s) => DURUM[s.durum].ad,
      hucre: ustte((s) => <Rozet ton={DURUM[s.durum].ton}>{DURUM[s.durum].ad}</Rozet>) },
    { anahtar: 'islem', baslik: 'İşlem', csv: false, suzgecsiz: true, kartta: true, kartTamSatir: true,
      hucre: ustte((s) => (satirKarariVerilir(s) ? (
        <span className="sa-onay-islem" onClick={(o) => { o.stopPropagation(); }}>
          <Dugme tur="birincil" simge="check" onClick={() => { kararAc(s, 'onay'); }} aria-label={`Onayla: ${s.talepNo}`}>Onayla</Dugme>
          <Dugme tur="tehlike" onClick={() => { kararAc(s, 'ret'); }} aria-label={`Reddet: ${s.talepNo}`}>Reddet</Dugme>
        </span>
      ) : null)) },
    { anahtar: 'tur', baslik: 'Tür', kirilmaz: true, kartta: true, csv: (s) => TUR_ADI[s.tur], hucre: ustte((s) => TUR_ADI[s.tur]) },
    { anahtar: 'tutar', baslik: 'Tutar (KDV hariç)', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, sirala: true, csv: (s) => (s.tutar === null ? null : String(Math.round(s.tutar))), hucre: (s) => tl(s.kalemi ? s.kalemi.tutar : s.tutar) },
    { anahtar: 'ozet', baslik: 'Özet', kes: true, kartta: true, csv: (s) => ozet(s), hucre: (s) => (s.kalemi ? [miktar(s.kalemi.kalem), s.kalemi.tedarikci].filter(Boolean).join(', ') : ozet(s)) },
    { anahtar: 'karar-veren', baslik: 'Karar veren', kartta: true, suzgecMetni: (s) => kararKisisi(s), csv: (s) => kararKisisi(s),
      hucre: ustte((s) => (s.kararVerenAdi === null ? null : (
        <span className="sa-onay-kisi">{s.kararVerenAdi}{s.vekaletenAdi !== null && <span className="sa-onay-vekaleten">vekaleten {s.vekaletenAdi} adına</span>}</span>
      ))) },
    { anahtar: 'gereken', baslik: 'Gereken onay', kes: true, bossaGizle: true, kartta: false, hucre: ustte(gerekenOnay) },
    { anahtar: 'gonderen', baslik: 'Gönderen', kes: true, kartta: false, hucre: ustte((s) => s.gonderenAdi) },
    { anahtar: 'karar', baslik: 'Tarih', mono: true, kirilmaz: true, sirala: true, csv: (s) => (s.karar === null ? null : new Date(s.karar).toISOString()), hucre: ustte((s) => kararMetni(s, simdi)) },
    { anahtar: 'not', baslik: 'Not', kes: true, bossaGizle: true, hucre: ustte((s) => s.not || null) },
  ];
}
const SIRA: Readonly<Record<string, (s: Satir) => SiraDegeri>> = {
  no: (s) => s.talepNo, tutar: (s) => s.tutar, karar: (s) => s.karar ?? s.gonderim,
};

// 4421, 4436 a: bekleyen ve verilmiş bütün onaylar tek tabloda (Onaylar sekmesi). Satırlar merkezin yüklediği taleplerden türer
// (yeni uç yok). Bekleyen satırda Onayla ve Reddet küçük pencereyle karar verir (onayın içine girmeden); satır tıklanınca tam
// ayrıntı açılır. İşlem sütunu Durum'un yanındadır: ortak tablo 1024 altında sağa sabit sütunu satırla akıtır, 768'de görünmezdi.
// Varsayılan dönem son 30 gündür; bekleyen her zaman görünür.
export function TumOnaylar() {
  const git = useNavigate();
  const bugun = todayStr();
  const [durum, durumYaz] = useState<'hepsi' | OnayDurumu>('hepsi');
  const [donem, donemYaz] = useState<Donem>('30');
  const bas = donem === 'hepsi' ? '' : addDays(bugun, -Number(donem));
  const son = bugun;
  const [vekaleten, vekaletenYaz] = useState(false);
  const tum = onayGecmisi(Object.values(S.requests), {
    kararTutari: (r) => awardTotals(r)?.totalTRY ?? null,
    kararBekliyor: (r) => r.status === 'approval' && approvalState(r).state === 'pending',
    ad: nameOf,
  });
  const araliktaki = gecmisSuz(tum, { durum: 'hepsi', tur: 'hepsi', bas, son, yalnizVekaleten: vekaleten });
  const satirlar: Satir[] = durum === 'hepsi' ? araliktaki : araliktaki.filter((s) => s.durum === durum);
  const [karar, kararYaz] = useState<{ s: OnayGecmisiSatiri; sonuc: SatirSonucu } | null>(null);
  const [not, notYaz] = useState('');
  const [gidiyor, gidiyorYaz] = useState(false);
  const [notHatasi, notHatasiYaz] = useState<string | undefined>(undefined);
  const kararAc = (s: OnayGecmisiSatiri, sonuc: SatirSonucu) => { notYaz(''); notHatasiYaz(undefined); kararYaz({ s, sonuc }); };
  const kararVer = () => {
    if (!karar || gidiyor) return;
    if (karar.sonuc === 'ret' && not.trim() === '') { notHatasiYaz('Ret nedeni zorunlu.'); return; }
    gidiyorYaz(true);
    void satirKarari(karar.s, karar.sonuc, not.trim()).then((ok) => { gidiyorYaz(false); if (ok) kararYaz(null); });
  };
  const sut = sutunlar(Date.now(), kararAc);
  const izgara = useIzgaraListesi<Satir>({ anahtar: 'sa-onaylar', sutunlar: sut, satirlar, siraDegeri: SIRA });
  const sayi = (d: OnayDurumu) => araliktaki.filter((s) => s.durum === d).length;
  return (
    <section className="sa-onay-bolum" aria-label="Onaylar">
      <Tablo etiket="Onaylar" kip="kayit" izgara={izgara.izgara} sutunlar={sut} satirlar={izgara.satirlar} satirAnahtari={(s) => s.anahtar}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} bosMesaj="Bu süzgeçle onay yok."
        altSatirlar={kalemSatirlari}
        satirSec={(s) => { void git(`/satin-alma/onaylar?talep=${encodeURIComponent(s.talepId)}`); }}
        arac={{ gorunum: izgara.gorunum, csv: { ad: 'onaylar' },
          sol: <FiltreCipleri etiket="Dönem" secenekler={DONEMLER} secili={donem} sec={donemYaz} />,
          sag: <IsaretKutusu etiket="Yalnız vekaleten" checked={vekaleten} onChange={(e) => { vekaletenYaz(e.target.checked); }} />,
          suzgec: { etiket: 'Durum', secili: durum, sec: (d) => durumYaz(d as 'hepsi' | OnayDurumu), secenekler: [
          { deger: 'hepsi', baslik: `Hepsi ${araliktaki.length}` }, { deger: 'bekliyor', baslik: `Bekliyor ${sayi('bekliyor')}` },
          { deger: 'onaylandi', baslik: `Onaylandı ${sayi('onaylandi')}` }, { deger: 'reddedildi', baslik: `Reddedildi ${sayi('reddedildi')}` }] } }} />
      <OnayPenceresi acik={karar !== null} baslik={karar ? `${TUR_ADI[karar.s.tur]}: ${karar.sonuc === 'onay' ? 'onayla' : 'reddet'}` : ''}
        onayMetni={karar?.sonuc === 'ret' ? 'Reddet' : 'Onayla'} tehlikeli={karar?.sonuc === 'ret'} yukleniyor={gidiyor}
        onayla={kararVer} vazgec={() => { kararYaz(null); }}>
        {karar && (
          <div className="sa-onay-pencere">
            <p className="sa-onay-pencere-ozet"><b>{karar.s.talepNo}</b> {karar.s.baslik}{karar.s.tutar !== null ? `, ${tl(karar.s.tutar) ?? ''}` : ''}{ozet(karar.s) ? `, ${ozet(karar.s) ?? ''}` : ''}</p>
            <CokSatir etiket={karar.sonuc === 'ret' ? 'Ret nedeni' : 'Not'} required={karar.sonuc === 'ret'} rows={3} value={not}
              ipucu={karar.sonuc === 'ret' ? 'Gönderen görür.' : 'İsteğe bağlı.'} hata={notHatasi}
              onChange={(e) => { notYaz(e.target.value); notHatasiYaz(undefined); }} />
          </div>
        )}
      </OnayPenceresi>
    </section>
  );
}
