import { useState } from 'react';
import { CokSatir, Dugme, DurumKutusu, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { COMMITTED } from '../merkez/constants.ts';
import { oncekiAlimlar, type OncekiFirma, type OncekiKalem, type OncekiNot } from '../merkez/onceki-alimlar.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { go, ogrenilenleriKaydet } from '../merkez/ui.ts';
import { fiyatKilitli, money } from '../merkez/util.ts';
import { miktarMetni } from './nerede.ts';
import { gunYaz } from './ortak.ts';

// 4681: kalemlerin daha önce kimden, kaça alındığı ve o alımlardan kalan notlar; yalnız satın alma görür.
const tl = (n: number | null, hane?: number) => (n === null ? null : money(n, 'TRY', hane));

function kalemSutunlari(fiyat: boolean): Sutun<OncekiKalem>[] {
  return [
    { anahtar: 'kalem', baslik: 'Kalem', kes: true, kartta: true,
      hucre: (k) => { const m = k.malzemeId; return m === null ? k.ad : <button type="button" className="sa-tl-genel-form" onClick={() => { go('material', m); }}>{k.ad}</button>; } },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k) => (k.miktar === null ? null : `${miktarMetni(String(k.miktar))} ${k.birim}`) },
    ...(fiyat ? [
      { anahtar: 'son', baslik: 'Son alış (birim)', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k: OncekiKalem) => tl(k.sonAlis?.unitTRY ?? null) },
    ] satisfies Sutun<OncekiKalem>[] : []),
    { anahtar: 'firma', baslik: 'Son alınan firma', kes: true, kartta: true, hucre: (k) => k.sonAlis?.supplier ?? null },
    { anahtar: 'tarih', baslik: 'Son alış günü', kirilmaz: true, kartta: true, hucre: (k) => (k.sonAlis ? gunYaz(k.sonAlis.date) : null) },
    ...(fiyat ? [
      { anahtar: 'ortalama', baslik: '12 ay ort. teklif', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k: OncekiKalem) => tl(k.ortalama) },
      { anahtar: 'tahmini', baslik: 'Tahmini tutar', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k: OncekiKalem) => tl(k.tahmini, 0) },
    ] satisfies Sutun<OncekiKalem>[] : []),
    { anahtar: 'teklif', baslik: 'Teklif kaydı', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k) => (k.teklifKaydi > 0 ? k.teklifKaydi : null) },
  ];
}
const FIRMA_SUTUNLARI: Sutun<OncekiFirma>[] = [
  { anahtar: 'firma', baslik: 'Firma', kes: true, kartta: true, hucre: (f) => <button type="button" className="sa-tl-genel-form" onClick={() => { go('supplier', f.id); }}>{f.ad}</button> },
  { anahtar: 'secilme', baslik: 'Seçilen teklif', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (f) => (f.secilme > 0 ? f.secilme : null) },
];
const NOT_SUTUNLARI: Sutun<OncekiNot>[] = [
  { anahtar: 'no', baslik: 'Talep no', mono: true, kirilmaz: true, kartta: true, hucre: (n) => n.no },
  { anahtar: 'baslik', baslik: 'Talep', kes: true, kartta: true, hucre: (n) => n.baslik },
  { anahtar: 'not', baslik: 'Not', kartta: true, kartTamSatir: true, hucre: (n) => n.metin },
];

function Ogrenilenler({ r, yazar }: { r: PurchaseRequest; yazar: boolean }) {
  const kayitli = r.award?.lessons ?? '';
  // Yazılmamışsa kaydın kendisi gösterilir: başkasının kaydettiği not sayfa açıkken de gelir.
  const [taslak, taslakYaz] = useState<string | null>(null);
  if (!yazar) return <p>{kayitli || <span className="sa-talep-not">Not yok.</span>}</p>;
  const metin = taslak ?? kayitli;
  return (
    <div className="sa-ts-bolum">
      <CokSatir etiket="Bu alımdan öğrenilenler" ipucu="Bir sonraki alımda kalemlerin ve tedarikçinin sayfasında görünür." value={metin} onChange={(e) => { taslakYaz(e.target.value); }} />
      <div><Dugme simge="check" disabled={metin.trim() === kayitli} onClick={() => { ogrenilenleriKaydet(r, metin); taslakYaz(null); }}>Öğrenilenleri kaydet</Dugme></div>
    </div>
  );
}

export function OncekiAlimlar({ r, hazir, yazar }: { r: PurchaseRequest | null; hazir: boolean; yazar: boolean }) {
  if (!hazir) return <DurumKutusu durum="yukleniyor" />;
  if (!r) return <DurumKutusu durum="bos" mesaj="Bu talebin satın alma kaydı bulunamadı." />;
  const o = oncekiAlimlar(r);
  const fiyat = !fiyatKilitli();
  return (
    <div className="sa-ts-bolum">
      <Tablo etiket={`${r.no} kalemlerinin önceki alımları`} kip="kayit" sutunlar={kalemSutunlari(fiyat)} satirlar={o.kalemler} satirAnahtari={(k) => k.id} />
      {fiyat && o.tahminiToplam !== null && <p className="sa-talep-not">Son alış fiyatlarıyla tahmini tutar: {tl(o.tahminiToplam, 0)}</p>}
      {o.firmalar.length > 0 && <Tablo etiket="Daha önce teklif veren firmalar" kip="kayit" sutunlar={FIRMA_SUTUNLARI} satirlar={o.firmalar} satirAnahtari={(f) => f.id} />}
      {o.notlar.length > 0 && <Tablo etiket="Önceki alımlardan notlar" kip="kayit" sutunlar={NOT_SUTUNLARI} satirlar={o.notlar} satirAnahtari={(n) => n.talepId} />}
      {r.award && COMMITTED.includes(r.status) && <Ogrenilenler key={r.id} r={r} yazar={yazar} />}
    </div>
  );
}
