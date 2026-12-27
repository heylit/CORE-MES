import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OnRotaKaydetGovdesi, OnRotaSecenekleriCevabi, OnRotaYazmaCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import {
  degisenHucreler, DurumKutusu, Dugme, ExcelYapistirPenceresi, KayitHatasi, Simge, Tablo, useBildirim, useHucreDuzeni, type SatirHatalari, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { useAcilisParcasi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { opHatalari, opKapali, opOku, opSutunlari, opYaz, sonrakiOpNo, yapistirilanOp } from './on-rota-tablo.ts';
import { bosOp, govdeKur, ilkDegerler, operasyonParcasi, type OnRota, type OpSatiri } from './on-rota-taslak.ts';
import './proses.css';

// Ön rotanın operasyon sırası hücre içinde (4208 A): hücreye basıp yazılır, Excel'den yapıştırılan satırlar önce kontrol penceresinden
// geçer (2 a, 4187 ile aynı). Değişiklik ekranda birikir; Kaydet bugünkü kaydet ucuyla parçanın bütün kaydını tek istekte yazar.
// Makineler çoklu seçimdir, hücrede değil "Düzenle" formunda seçilir.
export function OnRotaOperasyonlari({ r: canli }: { r: OnRota }) {
  const [taslak, taslakYaz] = useState<OpSatiri[] | null>(null);
  const { kayit: r, yeni } = useAcilisParcasi(canli, operasyonParcasi, taslak !== null);
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const secenekler = useQuery({ queryKey: anahtarlar.onRotaSecenekleri(), queryFn: () => api.get<OnRotaSecenekleriCevabi>('/proses/on-rota-secenekleri') });
  const ilk = useMemo(() => ilkDegerler(r, null), [r]);
  const [cakisma, hataYaz] = useState<string | null>(null);
  const [yapistirilan, yapistirilanYaz] = useState<string | null>(null);
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [istekKimligi, istekKimligiYaz] = useState(yeniIstekKimligi);
  const gorunen = taslak ?? ilk.operasyonlar;
  const s = useMemo(() => secenekler.data ?? { operasyonTipleri: [], istasyonlar: [], makineler: [] }, [secenekler.data]);
  const sutunlar = useMemo(() => opSutunlari(s), [s]);
  const oku = (o: OpSatiri, sutun: string) => opOku(o, sutun, s);
  const hata = useMemo(() => opHatalari({ ...ilk, operasyonlar: gorunen }), [ilk, gorunen]);
  const degisen = taslak === null ? new Map<string, Set<string>>()
    : degisenHucreler(taslak, ilk.operasyonlar, (o) => o.k, sutunlar.map((x) => x.anahtar), oku);
  const silinen = taslak === null ? 0 : ilk.operasyonlar.filter((o) => !taslak.some((t) => t.k === o.k)).length;
  const degisiklik = degisen.size + silinen;
  const degistir = (f: (l: OpSatiri[]) => OpSatiri[]) => { taslakYaz((l) => f(l ?? ilk.operasyonlar)); };
  const duzen = useHucreDuzeni<OpSatiri>({
    satirlar: gorunen, sutunlar, satirAnahtari: (o) => o.k, oku, yazabilir: secenekler.isSuccess, etiket: (o) => `OP ${o.opNo}`,
    kapali: (o, sutun) => opKapali(o, sutun, s),
    yaz: (k, sutun, deger) => { degistir((l) => l.map((o) => (o.k === k ? opYaz(o, sutun, deger, s) : o))); },
  });

  // Yeni satır çizildikten sonra tip hücresi açılır (hücre düzeni satırı ancak listede görünce açar).
  const [acilacak, acilacakYaz] = useState<string | null>(null);
  useEffect(() => {
    if (acilacak !== null && gorunen.some((o) => o.k === acilacak)) { duzen.ac(acilacak, 'tip'); acilacakYaz(null); }
  }, [acilacak, gorunen, duzen]);
  const ekle = () => {
    const o = bosOp(sonrakiOpNo(gorunen));
    degistir((l) => [...l, o]);
    acilacakYaz(o.k);
  };
  const geriAl = () => { duzen.kapat(); taslakYaz(null); hataYaz(null); };
  const kaydet = async () => {
    if (hata.hucre.size > 0 || hata.genel !== null) { bildirim.bildir('hata', 'Hatalı hücre var; kırmızı hücreleri düzeltin.'); return; }
    gonderiliyorYaz(true);
    hataYaz(null);
    try {
      const govde: OnRotaKaydetGovdesi = { surum: r.surum, ...govdeKur({ ...ilk, operasyonlar: gorunen }, (id) => s.operasyonTipleri.find((t) => String(t.id) === id)?.ad) };
      await tekrarKorumaliGonder((d) => api.post<OnRotaYazmaCevabi>(`/proses/on-rotalar/${String(r.id)}/kaydet`, govde,
        { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }), { istekKimligi });
      istekKimligiYaz(yeniIstekKimligi());
      await istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() });
      taslakYaz(null);
      duzen.kapat();
      bildirim.bildir('tamam', `${r.tanim} operasyonları kaydedildi.`);
    } catch (e) {
      if (eskiSurumHatasiMi(e)) { hataYaz(hataIletisi(e, 'Operasyonlar kaydedilemedi.')); void istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() }); }
      else bildirim.bildir('hata', hataIletisi(e, 'Operasyonlar kaydedilemedi.'));
    } finally {
      gonderiliyorYaz(false);
    }
  };

  if (secenekler.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (secenekler.isError) return <DurumKutusu durum="hata" hata={secenekler.error} yenile={() => { void secenekler.refetch(); }} />;

  const SUT: Sutun<OpSatiri>[] = [
    ...sutunlar.map((x): Sutun<OpSatiri> => ({
      anahtar: x.anahtar, baslik: x.baslik, kirilmaz: x.anahtar === 'opNo', sabit: x.anahtar === 'opNo' ? 'sol' : undefined,
      hizala: x.tur === 'sayi' ? 'sag' : undefined, kartta: ['tip', 'tanim', 'yer', 'ayarDk', 'birimDk'].includes(x.anahtar) ? true : undefined,
      csv: (o) => oku(o, x.anahtar),
      hucre: (o) => duzen.hucre(o, x, { hata: hata.hucre.get(o.k)?.[x.anahtar], degisti: degisen.get(o.k)?.has(x.anahtar) ?? false }),
    })),
    {
      anahtar: 'eylem', baslik: '', csv: false, kirilmaz: true, kartta: true, sabit: 'sag',
      hucre: (o) => <Dugme simge="trash" aria-label={`OP ${o.opNo} satırını sil`} onClick={() => { duzen.kapat(); degistir((l) => l.filter((x) => x.k !== o.k)); }} />,
    },
  ];
  const ilkHata = gorunen.map((o) => ({ o, e: Object.values(hata.hucre.get(o.k) ?? {})[0] })).find((x) => x.e !== undefined);
  const kirli = degisiklik > 0;
  return (
    <section className="tc-proses-oo" aria-label={`${r.tanim} operasyon sırası`}>
      <div className="tc-proses-om-baslik">
        <h4>Operasyon sırası</h4>
        <small>{gorunen.length} operasyon{kirli ? ' · kaydedilmemiş değişiklik var' : ''}</small>
        <div className="tc-proses-nc-eylem">
          <Dugme simge="upload" onClick={() => { yapistirilanYaz(''); }}>Excel'den yapıştır</Dugme>
          {kirli && <Dugme simge="x" onClick={geriAl}>Değişiklikleri geri al</Dugme>}
          <Dugme tur="birincil" simge="check" disabled={!kirli} yukleniyor={gonderiliyor} onClick={() => { void kaydet(); }}>
            {kirli ? `Kaydet (${String(degisiklik)} değişiklik)` : 'Kaydet'}
          </Dugme>
        </div>
      </div>
      <KayitHatasi ileti={cakisma} yenile={yeni ? geriAl : undefined} yazilanDurur />
      {r.durum === 'onayli' && kirli && <p className="tc-proses-not">Onaylı ön rota kaydedilince taslağa döner ve yeniden onay ister.</p>}
      <p className="tc-proses-om-ipucu" data-genis="">
        Hücreye basınca yazılır: Enter alttaki satıra, Tab sağdaki hücreye geçer, Esc vazgeçer. Gri hücre bu operasyonda sorulmaz; makineler "Düzenle" ile seçilir.
      </p>
      {(ilkHata !== undefined || hata.genel !== null) && (
        <p className="tc-proses-uyari" data-ton="hata" role="alert">
          {hata.genel ?? `OP ${ilkHata?.o.opNo ?? '?'} · ${ilkHata?.e ?? ''}`}
        </p>
      )}
      <Tablo<OpSatiri> etiket="Operasyon sırası" sabitSira kip="kaydir" sutunlar={SUT} satirlar={gorunen} satirAnahtari={(o) => o.k}
        serit={(o) => (hata.hucre.has(o.k) ? 'hata' : null)} bosMesaj="Operasyon yok. Excel'den yapıştırın ya da tek tek ekleyin." />
      {/* Excel'deki gibi tablonun son satırı: basınca yeni operasyon açılır; üstündeyken Ctrl+V yapıştırma penceresini doldurur. */}
      <button type="button" className="tc-proses-om-giris" onClick={ekle}
        onPaste={(o) => { const m = o.clipboardData.getData('text/plain'); if (m.trim() !== '') { o.preventDefault(); yapistirilanYaz(m); } }}>
        <Simge ad="plus" /><span className="tc-proses-om-giris-no">{sonrakiOpNo(gorunen)}</span>
        <span>Yeni operasyon: basıp yazın ya da Excel'den kopyaladığınızı yapıştırın (Ctrl+V)</span>
      </button>
      {yapistirilan !== null && (
        <ExcelYapistirPenceresi<OpSatiri> ilk={yapistirilan} sutunlar={sutunlar} satirAnahtari={(o) => o.k} oku={oku}
          ipucu="Başlık satırını da kopyalarsanız sütunlar adından eşlenir (OP, Operasyon tipi, Tanım, Ayar, Birim...); tip kodu ya da adı yazılabilir."
          donustur={(x, i) => yapistirilanOp(x, sonrakiOpNo(gorunen, i), s)}
          hatalar={(yeni) => {
            const h = opHatalari({ ...ilk, operasyonlar: [...gorunen, ...yeni] }).hucre;
            return new Map(yeni.flatMap((o) => { const e = h.get(o.k); return e === undefined ? [] : [[o.k, e]]; })) as SatirHatalari;
          }}
          kapat={() => { yapistirilanYaz(null); }}
          ekle={(l) => { degistir((m) => [...m, ...l]); yapistirilanYaz(null); }} />
      )}
    </section>
  );
}
