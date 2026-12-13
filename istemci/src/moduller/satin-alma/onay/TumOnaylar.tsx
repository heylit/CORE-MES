import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Girdi, Rozet, Secim, Tablo, useIzgaraListesi, type SiraDegeri, type Sutun } from '../../../ortak/arayuz/index.ts';
import { approvalState, awardTotals } from '../merkez/calc.ts';
import { kararVeren } from '../merkez/onaylayan.ts';
import { S, nameOf } from '../merkez/store.ts';
import { addDays, todayStr } from '../merkez/util.ts';
import { gecmisSuz, onayGecmisi, type OnayDurumu, type OnayGecmisiSatiri, type OnayTuru } from './gecmis.ts';
import './onay.css';

const TUR_ADI: Record<OnayTuru, string> = { talep: 'Talep onayı', karar: 'Karar onayı', siparis: 'Sipariş onayı', degisiklik: 'Sipariş değişikliği' };
const DURUM: Record<OnayDurumu, { ad: string; ton: 'uyari' | 'tamam' | 'hata' }> = {
  bekliyor: { ad: 'Bekliyor', ton: 'uyari' }, onaylandi: { ad: 'Onaylandı', ton: 'tamam' }, reddedildi: { ad: 'Reddedildi', ton: 'hata' },
};
const tl = (t: number | null) => (t === null ? null : `${t.toLocaleString('tr-TR', { maximumFractionDigits: 0 })} TL`);
const zaman = (ms: number) => new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const gunFarki = (a: number, b: number) => Math.max(0, Math.round((b - a) / 86_400_000));

const kararKisisi = (s: Pick<OnayGecmisiSatiri, 'kararVerenAdi' | 'vekaletenAdi'>): string | null =>
  (s.kararVerenAdi === null ? null : kararVeren({ name: s.kararVerenAdi, vekaleten: s.vekaletenAdi }));

function kararMetni(s: OnayGecmisiSatiri, simdi: number): string {
  if (s.karar !== null) return s.gonderim === null ? zaman(s.karar) : `${zaman(s.karar)} (${gunFarki(s.gonderim, s.karar)} gün)`;
  return s.gonderim === null ? 'Bekliyor' : `${gunFarki(s.gonderim, simdi)} gündür bekliyor`;
}

function sutunlar(simdi: number): Sutun<OnayGecmisiSatiri>[] {
  return [
    { anahtar: 'no', baslik: 'Talep', sirala: true, kartTamSatir: true, csv: (s) => `${s.talepNo} ${s.baslik}`, suzgecMetni: (s) => `${s.talepNo} ${s.baslik}`,
      hucre: (s) => <span className="sa-onay-kisi"><span className="sa-onay-no">{s.talepNo}</span>{s.baslik}</span> },
    { anahtar: 'tur', baslik: 'Tür', kirilmaz: true, csv: (s) => TUR_ADI[s.tur], hucre: (s) => TUR_ADI[s.tur] },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, suzgecMetni: (s) => DURUM[s.durum].ad, csv: (s) => DURUM[s.durum].ad,
      hucre: (s) => <Rozet ton={DURUM[s.durum].ton}>{DURUM[s.durum].ad}</Rozet> },
    { anahtar: 'karar-veren', baslik: 'Karar veren', suzgecMetni: (s) => kararKisisi(s), csv: (s) => kararKisisi(s),
      hucre: (s) => (s.kararVerenAdi === null ? null : (
        <span className="sa-onay-kisi">{s.kararVerenAdi}{s.vekaletenAdi !== null && <span className="sa-onay-vekaleten">vekaleten {s.vekaletenAdi} adına</span>}</span>
      )) },
    { anahtar: 'tutar', baslik: 'Tutar (KDV hariç)', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, csv: (s) => (s.tutar === null ? null : String(Math.round(s.tutar))), hucre: (s) => tl(s.tutar) },
    { anahtar: 'gonderen', baslik: 'Gönderen', kes: true, kartta: false, hucre: (s) => s.gonderenAdi },
    { anahtar: 'karar', baslik: 'Karar', mono: true, kirilmaz: true, sirala: true, csv: (s) => (s.karar === null ? null : new Date(s.karar).toISOString()), hucre: (s) => kararMetni(s, simdi) },
    { anahtar: 'not', baslik: 'Not', kes: true, bossaGizle: true, hucre: (s) => s.not || null },
  ];
}
const SIRA: Readonly<Record<string, (s: OnayGecmisiSatiri) => SiraDegeri>> = {
  no: (s) => s.talepNo, tutar: (s) => s.tutar, karar: (s) => s.karar ?? s.gonderim,
};

// 4421: bekleyen ve verilmiş bütün onaylar tek tabloda (Onaylar > Tüm onaylar). Satırlar merkezin yüklediği taleplerden türer
// (yeni uç yok); satır talebi Onaylar'da açar. Varsayılan aralık son 30 gündür; bekleyen her zaman görünür.
export function TumOnaylar() {
  const git = useNavigate();
  const bugun = todayStr();
  const [durum, durumYaz] = useState<'hepsi' | OnayDurumu>('hepsi');
  const [tur, turYaz] = useState<'hepsi' | OnayTuru>('hepsi');
  const [bas, basYaz] = useState(addDays(bugun, -30));
  const [son, sonYaz] = useState(bugun);
  const [vekaleten, vekaletenYaz] = useState(false);
  const tum = onayGecmisi(Object.values(S.requests), {
    kararTutari: (r) => awardTotals(r)?.totalTRY ?? null,
    kararBekliyor: (r) => r.status === 'approval' && approvalState(r).state === 'pending',
    ad: nameOf,
  });
  const araliktaki = gecmisSuz(tum, { durum: 'hepsi', tur, bas, son, yalnizVekaleten: vekaleten });
  const satirlar = durum === 'hepsi' ? araliktaki : araliktaki.filter((s) => s.durum === durum);
  const sut = sutunlar(Date.now());
  const izgara = useIzgaraListesi<OnayGecmisiSatiri>({ anahtar: 'sa-onay-gecmisi', sutunlar: sut, satirlar, siraDegeri: SIRA });
  const sayi = (d: OnayDurumu) => araliktaki.filter((s) => s.durum === d).length;
  return (
    <section className="sa-onay-bolum" aria-label="Tüm onaylar">
      <div className="sa-onay-suzgec">
        <Girdi etiket="Başlangıç" type="date" value={bas} max={son || undefined} onChange={(e) => basYaz(e.target.value)} />
        <Girdi etiket="Bitiş" type="date" value={son} min={bas || undefined} onChange={(e) => sonYaz(e.target.value)} />
        <Secim etiket="Tür" value={tur} onChange={(e) => turYaz(e.target.value as 'hepsi' | OnayTuru)}
          secenekler={[{ deger: 'hepsi', baslik: 'Hepsi' }, ...(Object.keys(TUR_ADI) as OnayTuru[]).map((t) => ({ deger: t, baslik: TUR_ADI[t] }))]} />
        <label className="sa-onay-isaret"><input type="checkbox" checked={vekaleten} onChange={(e) => vekaletenYaz(e.target.checked)} /> Yalnız vekaleten</label>
      </div>
      <Tablo etiket="Tüm onaylar" kip="kayit" izgara={izgara.izgara} sutunlar={sut} satirlar={izgara.satirlar} satirAnahtari={(s) => s.anahtar}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} bosMesaj="Bu süzgeçle onay yok."
        satirSec={(s) => { void git(`/satin-alma/onaylar?talep=${encodeURIComponent(s.talepId)}`); }}
        arac={{ gorunum: izgara.gorunum, csv: { ad: 'onaylar' }, suzgec: { etiket: 'Durum', secili: durum, sec: (d) => durumYaz(d as 'hepsi' | OnayDurumu), secenekler: [
          { deger: 'hepsi', baslik: `Hepsi ${araliktaki.length}` }, { deger: 'bekliyor', baslik: `Bekliyor ${sayi('bekliyor')}` },
          { deger: 'onaylandi', baslik: `Onaylandı ${sayi('onaylandi')}` }, { deger: 'reddedildi', baslik: `Reddedildi ${sayi('reddedildi')}` }] } }} />
    </section>
  );
}
