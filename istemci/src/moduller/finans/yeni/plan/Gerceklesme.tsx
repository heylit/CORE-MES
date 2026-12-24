import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ButceRaporuCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme, DurumKutusu, Kart, Rozet, Secim, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { yolKur } from '../../../../ortak/veri/uc-cagrisi.ts';
import { tarih, varsaTl } from '../bicim.ts';
import { donemMetni, oranMetni, raporAyi, raporCsv, raporIlkSecimi, raporNotlari, satirAdi, satirDurumu, TOPLAM_ADI, type RaporSatiri } from './gerceklesme.ts';
import { OzetSeridi } from './parcalar.tsx';
import { AY_ADLARI, GENEL } from './yil-butcesi.ts';

const HEPSI = 'hepsi';
const varsa = (t: string | null): string => varsaTl(t === null ? null : Number(t));
type Satir = RaporSatiri & { toplam?: true };
const ikiSatir = (ust: string, alt: string): ReactNode => <span className="tc-fc-iki-satir"><span>{ust}</span>{alt !== '' && <span>{alt}</span>}</span>;

// 4947 madde 22: ayın ve yılın bütçesi, gerçekleşeni ve verilmiş siparişle bağlanan tutar. Sayıları sunucu hesaplar.
export function Gerceklesme({ bugun, gorunumSeridi }: { bugun: string; gorunumSeridi: ReactNode }) {
  const [ilk] = useState(() => raporIlkSecimi(bugun));
  const [secim, secimYaz] = useState({ yil: ilk.yil, ay: ilk.ay });
  const [birim, birimYaz] = useState(HEPSI);
  const sorgu = useQuery({
    queryKey: ['finans', 'butce-raporu', secim.yil, secim.ay, birim], placeholderData: keepPreviousData,
    queryFn: () => api.get<ButceRaporuCevabi>(yolKur('/finans/butce-raporu', {}, { ...secim, birim })),
  });
  const r = sorgu.data;
  const birimAdi = (b: ButceRaporuCevabi['birim']): string => (b === HEPSI ? 'bütün birimler' : b === null ? 'Şirket geneli' : r?.birimler.find((x) => x.no === b)?.ad ?? `Departman ${b}`);
  return (
    <>
      <div className="tc-fc-arac">
        {gorunumSeridi}
        {r?.kaynak && (
          <div className="tc-fc-serit">
            <Dugme simge="download" onClick={() => { const c = raporCsv(r); csvIndir(`butce-gerceklesme-${r.yil}-${String(r.ay).padStart(2, '0')}`, c.basliklar, c.satirlar); }}>CSV</Dugme>
            <Dugme simge="printer" onClick={() => window.print()}>Yazdır / PDF</Dugme>
          </div>
        )}
      </div>
      <div className="tc-fc-yb-ust tc-fc-rapor-secim">
        {ilk.yillar.length > 1 && <Secim etiket="Yıl" value={String(secim.yil)} onChange={(e) => { const yil = Number(e.target.value); secimYaz({ yil, ay: raporAyi(yil, bugun) }); }} secenekler={ilk.yillar.map((y) => ({ deger: String(y), baslik: String(y) }))} />}
        <Secim etiket="Ay" value={String(secim.ay)} onChange={(e) => secimYaz({ ...secim, ay: Number(e.target.value) })} secenekler={AY_ADLARI.map((ad, i) => ({ deger: String(i + 1), baslik: `${ad} ${secim.yil}` }))} />
        <Secim
          etiket="Birim" value={birim} onChange={(e) => birimYaz(e.target.value)}
          secenekler={[{ deger: HEPSI, baslik: 'Bütün birimler' }, { deger: GENEL, baslik: 'Şirket geneli' }, ...(r?.birimler ?? []).map((x) => ({ deger: String(x.no), baslik: x.ad }))]}
        />
      </div>
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && <DurumKutusu durum="hata" mesaj="Rapor alınamadı" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />}
      {r && r.kaynak === null && <DurumKutusu durum="bos" mesaj={`${r.yil} için onaylı yıl bütçesi yok. Rapor, bütçe onaylanınca açılır.`} />}
      {r?.kaynak && r.giderToplami && <Rapor r={r} kaynak={r.kaynak} toplam={r.giderToplami} birimAdi={birimAdi(r.birim)} mesgul={sorgu.isPlaceholderData} />}
    </>
  );
}

function Rapor({ r, kaynak, toplam, birimAdi, mesgul }: { r: ButceRaporuCevabi; kaynak: NonNullable<ButceRaporuCevabi['kaynak']>; toplam: RaporSatiri; birimAdi: string; mesgul: boolean }) {
  const ay = AY_ADLARI[r.ay - 1]!, notlar = raporNotlari(r);
  // Kalemin açıklaması ikinci satıra iner; tablo 1280'de karta dönmeden sığar.
  const ad = (s: Satir): ReactNode => { if (s.toplam) return <b>{TOPLAM_ADI}</b>; const [bas, ek] = satirAdi(s).split(' ('); return ek === undefined ? bas : <span className="tc-fc-iki-satir sol"><span>{bas}</span> <span>({ek}</span></span>; };
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', hucre: ad },
    { anahtar: 'ay', baslik: `${ay} / bütçe`, hizala: 'sag', mono: true, hucre: (s) => ikiSatir(varsa(s.ay.gerceklesen), varsa(s.ay.butce)) },
    { anahtar: 'birikimli', baslik: 'Birikimli / bütçe', hizala: 'sag', mono: true, hucre: (s) => ikiSatir(varsa(s.birikimli.gerceklesen), varsa(s.birikimli.butce)) },
    { anahtar: 'sapma', baslik: 'Birikimli sapma', hizala: 'sag', mono: true, hucre: (s) => <span className={s.birikimli.sinirAsildi ? 'tc-fc-eksi' : ''}>{ikiSatir(varsa(s.birikimli.sapma), oranMetni(s.birikimli.oran))}</span> },
    { anahtar: 'baglanan', baslik: 'Bağlanan', hizala: 'sag', mono: true, hucre: (s) => (s.kalem === 'gelir' ? '—' : varsa(s.baglanan)) },
    { anahtar: 'tahmin', baslik: 'Tahmin / yıl bütçesi', hizala: 'sag', mono: true, hucre: (s) => ikiSatir(varsa(s.tahmin), varsa(s.yillikButce)) },
    { anahtar: 'durum', baslik: 'Durum', hucre: (s) => { const d = satirDurumu(s); return d === null ? '—' : <Rozet ton={d.ton}>{d.ad}</Rozet>; } },
  ];
  return (
    <>
      <OzetSeridi etiket="Gerçekleşme özeti" hucreler={[
        { etiket: `Gider ve yatırım, ${donemMetni(r)}`, deger: varsa(toplam.birikimli.gerceklesen), alt: toplam.birikimli.butce === null ? 'Bütçe girilmemiş' : `Bütçe ${varsa(toplam.birikimli.butce)}`, ton: toplam.birikimli.sinirAsildi ? 'eksi' : null },
        { etiket: 'Bağlanan', deger: varsa(toplam.baglanan), alt: 'Verilmiş, henüz faturalanmamış sipariş' },
        { etiket: 'Yıl sonu tahmini', deger: varsa(toplam.tahmin), alt: toplam.yillikButce === null ? 'Yıllık bütçe girilmemiş' : `Yıllık bütçe ${varsa(toplam.yillikButce)}` },
      ]} />
      <Kart baslik={`${donemMetni(r)}, ${birimAdi}`} baslikEki={<span className="tc-fy-not">{r.yil} bütçesi, onay {tarih(tesisGunu(Date.parse(kaynak.onay)))}{r.personelHaric ? '; personel hariç' : ''}</span>}>
        <div className="tc-fc-rapor-tablo">
          <Tablo<Satir>
            etiket={`Bütçe gerçekleşme raporu: ${donemMetni(r)}, ${birimAdi}`} sutunlar={sutunlar} satirlar={[...r.satirlar, { ...toplam, toplam: true }]} mesgul={mesgul}
            satirAnahtari={(s) => (s.toplam ? 'toplam' : s.kalem ?? 'kalemsiz')}
          />
        </div>
        <ul className="tc-fc-rapor-notlar">
          <li>Üstte gerçekleşen, altta bütçesi yazar. Birikimli, yılbaşından seçilen ayın sonuna kadardır; tahmin yıl sonunadır.</li>
          <li>Bütçesini yüzde 10'dan çok aşan gider "Bütçe aşıldı", daha az aşan "Sınır içinde" yazar. Gelirde ters yön sayılır ve eksiği seçilen ay bitince işaretlenir. Tutarlar KDV hariç TL'dir.</li>
          <li>Yıl sonu tahmini geçen ayların gerçekleşeni ile kalan ayların bütçesidir; bağlanan tutar tahmine girmez.</li>
          {notlar.map((n) => <li key={n}>{n}</li>)}
        </ul>
      </Kart>
    </>
  );
}
