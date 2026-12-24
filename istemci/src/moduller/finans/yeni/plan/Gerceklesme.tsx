import { useId, useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ButceRaporuCevabi, ButceRaporuKapsami, YilButcesiKalemi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { CokSatir, Dugme, DurumKutusu, Kart, Pencere, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { yolKur } from '../../../../ortak/veri/uc-cagrisi.ts';
import { tarih, varsaTl } from '../bicim.ts';
import { bekleyenBirimler, donemMetni, kisaKalemAdi, nedenSatirlari, NOT_KAYDI_ADLARI, notYazani, oranMetni, raporAyi, raporCsv, raporIlkSecimi, raporNotlari, satirAdi, satirDurumu, TOPLAM_ADI, type RaporSatiri } from './gerceklesme.ts';
import { OzetSeridi } from './parcalar.tsx';
import { AY_ADLARI, GENEL } from './yil-butcesi.ts';

const HEPSI = 'hepsi';
const varsa = (t: string | null): string => varsaTl(t === null ? null : Number(t));
type Satir = RaporSatiri & { toplam?: true };
const ikiSatir = (ust: string, alt: string): ReactNode => <span className="tc-fc-iki-satir"><span>{ust}</span>{alt !== '' && <span>{alt}</span>}</span>;

// 4947 madde 22: ayın ve yılın bütçesi, gerçekleşeni ve verilmiş siparişle bağlanan tutar. Sayıları sunucu hesaplar.
// `birimleri` boşsa kişi bütün birimleri görür; birim müdüründe yöneticisi olduğu departmanlardır.
export function Gerceklesme({ bugun, birimleri, gorunumSeridi }: { bugun: string; birimleri: ButceRaporuKapsami['birimler'] | null; gorunumSeridi: ReactNode }) {
  const [ilk] = useState(() => raporIlkSecimi(bugun));
  const [secim, secimYaz] = useState({ yil: ilk.yil, ay: ilk.ay });
  const [birim, birimYaz] = useState(birimleri === null ? HEPSI : String(birimleri[0]!.no));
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
        {(birimleri === null || birimleri.length > 1) && (
          <Secim
            etiket="Birim" value={birim} onChange={(e) => birimYaz(e.target.value)}
            secenekler={[...(birimleri === null ? [{ deger: HEPSI, baslik: 'Bütün birimler' }, { deger: GENEL, baslik: 'Şirket geneli' }] : []), ...(birimleri ?? r?.birimler ?? []).map((x) => ({ deger: String(x.no), baslik: x.ad }))]}
          />
        )}
      </div>
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && <DurumKutusu durum="hata" mesaj="Rapor alınamadı" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />}
      {r && r.kaynak === null && <DurumKutusu durum="bos" mesaj={`${r.yil} için onaylı yıl bütçesi yok. Rapor, bütçe onaylanınca açılır.`} />}
      {r?.kaynak && r.giderToplami && <Rapor r={r} kaynak={r.kaynak} toplam={r.giderToplami} birimAdi={birimAdi(r.birim)} mesgul={sorgu.isPlaceholderData} />}
      {r?.kaynak && <SapmaNedenleri r={r} birimAdi={birimAdi} mesgul={sorgu.isPlaceholderData} birimSec={(b) => birimYaz(b === null ? GENEL : String(b))} />}
    </>
  );
}

function Rapor({ r, kaynak, toplam, birimAdi, mesgul }: { r: ButceRaporuCevabi; kaynak: NonNullable<ButceRaporuCevabi['kaynak']>; toplam: RaporSatiri; birimAdi: string; mesgul: boolean }) {
  const ay = AY_ADLARI[r.ay - 1]!, notlar = raporNotlari(r), haric = r.personelHaric ? ', personel hariç' : '';
  const [kayitlar, kayitlarYaz] = useState(false);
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
        { etiket: `Gider ve yatırım, ${donemMetni(r)}${haric}`, deger: varsa(toplam.birikimli.gerceklesen), alt: toplam.birikimli.butce === null ? 'Bütçe girilmemiş' : `Bütçe ${varsa(toplam.birikimli.butce)}`, ton: toplam.birikimli.sinirAsildi ? 'eksi' : null },
        { etiket: 'Bağlanan', deger: varsa(toplam.baglanan), alt: 'Verilmiş, henüz faturalanmamış sipariş' },
        { etiket: `Yıl sonu tahmini${haric}`, deger: varsa(toplam.tahmin), alt: toplam.yillikButce === null ? 'Yıllık bütçe girilmemiş' : `Yıllık bütçe ${varsa(toplam.yillikButce)}` },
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
        {r.notKayitlari.length > 0 && <Dugme className="tc-fc-not-dugmesi" simge="list" disabled={mesgul} onClick={() => kayitlarYaz(true)}>Notlardaki fatura ve siparişler</Dugme>}
        {kayitlar && <NotKayitlari r={r} birimAdi={birimAdi} kapat={() => kayitlarYaz(false)} />}
      </Kart>
    </>
  );
}

type NotKaydi = ButceRaporuCevabi['notKayitlari'][number];
const FATURA_NOTLARI: readonly NotKaydi['not'][] = ['siparistenDagitilan', 'siparisiBagsiz'];
const notSutunlari = (fatura: boolean): Sutun<NotKaydi>[] => [
  { anahtar: 'no', baslik: fatura ? 'Fatura no' : 'Sipariş no', kirilmaz: true, hucre: (k) => k.no ?? 'Numarasız' },
  { anahtar: 'firma', baslik: 'Firma', hucre: (k) => k.firma ?? '—' },
  { anahtar: 'tarih', baslik: fatura ? 'Fatura tarihi' : 'Termin', kirilmaz: true, hucre: (k) => (k.tarih === null ? '—' : tarih(k.tarih)) },
  { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', mono: true, hucre: (k) => varsa(k.tutar) },
];
// Numara, kaydın kendi listesinde aranır; bir siparişin birden çok satırı olabilir.
function NotKayitlari({ r, birimAdi, kapat }: { r: ButceRaporuCevabi; birimAdi: string; kapat: () => void }) {
  const turler = [...new Set(r.notKayitlari.map((k) => k.not))];
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik="Notlardaki fatura ve siparişler" alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      <div className="tc-fc">
        <p className="tc-fy-not">{donemMetni(r)}, {birimAdi}. Tutarlar KDV hariç TL'dir; siparişte henüz faturalanmamış tutardır.</p>
        {turler.map((not) => (
          <section key={not} className="tc-fc-not-turu">
            <h3>{NOT_KAYDI_ADLARI[not]}</h3>
            <Tablo<NotKaydi> etiket={NOT_KAYDI_ADLARI[not]} sutunlar={notSutunlari(FATURA_NOTLARI.includes(not))} satirlar={r.notKayitlari.filter((k) => k.not === not)} satirAnahtari={(k) => r.notKayitlari.indexOf(k)} />
          </section>
        ))}
      </div>
    </Pencere>
  );
}

// Sınırı aşan kalemin nedeni ve önlemi. Yazılmaması hiçbir işlemi durdurmaz; bekleyenler burada sayılır.
function SapmaNedenleri({ r, birimAdi, mesgul, birimSec }: { r: ButceRaporuCevabi; birimAdi: (b: ButceRaporuCevabi['birim']) => string; mesgul: boolean; birimSec: (b: ButceRaporuCevabi['birim']) => void }) {
  const [yazilan, yazilanYaz] = useState<YilButcesiKalemi | null>(null);
  const satirlar = nedenSatirlari(r), birimler = bekleyenBirimler(r), bekleyen = satirlar.filter((s) => s.bekliyor).length;
  if (satirlar.length === 0 && birimler.length === 0) return null;
  return (
    <Kart baslik="Sapma nedenleri" baslikEki={<span className="tc-fy-not">{bekleyen > 0 ? `${bekleyen} kalem neden bekliyor` : `${donemMetni(r)} için bekleyen yok`}</span>}>
      <ul className="tc-fc-nedenler" aria-label={`Sapma nedenleri, ${birimAdi(r.birim)}`}>
        {satirlar.map(({ kalem, satir, bekliyor }) => (
          <li key={kalem}>
            <div>
              <b>{kisaKalemAdi(kalem)}</b> <span className="tc-fy-not">sapma {varsa(satir.birikimli.sapma)}{satir.birikimli.oran === null ? '' : ` (${oranMetni(satir.birikimli.oran)})`}</span>
              {satir.sapmaNotu === null ? <p>Neden yazılmadı.</p> : (
                <>
                  <p>{satir.sapmaNotu.neden}</p>
                  {satir.sapmaNotu.onlem !== null && <p>Önlem: {satir.sapmaNotu.onlem}</p>}
                  <p className="tc-fy-not">{notYazani(satir.sapmaNotu, r.ay)}</p>
                </>
              )}
            </div>
            {r.notYazar && satir.birikimli.sinirAsildi && <Dugme simge="edit" disabled={mesgul} onClick={() => yazilanYaz(kalem)}>{bekliyor ? 'Neden yaz' : 'Nedeni değiştir'}</Dugme>}
          </li>
        ))}
      </ul>
      {birimler.length > 0 && (
        <div className="tc-fc-neden-birimler">
          <p className="tc-fy-not">Nedeni yazılmamış birimler:</p>
          {birimler.map((b) => <Dugme key={b.birim ?? GENEL} onClick={() => birimSec(b.birim)}>{birimAdi(b.birim)}: {b.kalemler.map(kisaKalemAdi).join(', ')}</Dugme>)}
        </div>
      )}
      {yazilan !== null && <NedenYaz r={r} kalem={yazilan} birimAdi={birimAdi(r.birim)} kapat={() => yazilanYaz(null)} />}
    </Kart>
  );
}

function NedenYaz({ r, kalem, birimAdi, kapat }: { r: ButceRaporuCevabi; kalem: YilButcesiKalemi; birimAdi: string; kapat: () => void }) {
  const eski = r.satirlar.find((s) => s.kalem === kalem)?.sapmaNotu ?? null;
  const buAyin = eski?.ay === r.ay ? eski : null;
  const [neden, nedenYaz] = useState(buAyin?.neden ?? ''), [onlem, onlemYaz] = useState(buAyin?.onlem ?? '');
  const istemci = useQueryClient(), { bildir } = useBildirim(), form = useId();
  const yazma = useMutation({
    mutationFn: () => tekrarKorumaliGonder((deneme) => api.post('/finans/butce-raporu/sapma-notu', { yil: r.yil, ay: r.ay, birim: r.birim, kalem, neden: neden.trim(), onlem: onlem.trim() || null }, deneme)),
    onSuccess: () => { bildir('tamam', 'Sapma nedeni kaydedildi.'); kapat(); },
    onError: (h) => bildir('hata', hataIletisi(h, 'Sapma nedeni kaydedilemedi.')),
    onSettled: () => istemci.invalidateQueries({ queryKey: ['finans', 'butce-raporu'] }),
  });
  const kisa = (m: string): boolean => m.trim().length < 3;
  return (
    <Pencere
      acik kapat={kapat} baslik={`${kisaKalemAdi(kalem)}: sapma nedeni`}
      alt={<><Dugme onClick={kapat} disabled={yazma.isPending}>Vazgeç</Dugme><Dugme tur="birincil" type="submit" form={form} yukleniyor={yazma.isPending} disabled={kisa(neden) || (onlem.trim() !== '' && kisa(onlem))}>Kaydet</Dugme></>}
    >
      <form id={form} className="tc-fc" onSubmit={(e) => { e.preventDefault(); if (!yazma.isPending) yazma.mutate(); }}>
        <p className="tc-fy-not">{donemMetni(r)}, {birimAdi}</p>
        <CokSatir etiket="Neden" required maxLength={500} value={neden} ipucu="Bütçe neden aşıldı ya da hedefin altında kalındı?" onChange={(e) => nedenYaz(e.target.value)} />
        <CokSatir etiket="Önlem (isteğe bağlı)" maxLength={500} value={onlem} ipucu="Ne yapılacak, kim yapacak?" onChange={(e) => onlemYaz(e.target.value)} />
      </form>
    </Pencere>
  );
}
