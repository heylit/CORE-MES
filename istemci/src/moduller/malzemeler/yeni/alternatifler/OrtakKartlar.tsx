import { useMemo, useState } from 'react';
import { alternatifOzeti } from '#paylasilan/malzeme-alternatif-ozeti.ts';
import type { OrtakAlternatifKarti } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { useNavigate } from 'react-router-dom';
import { Dugme, DurumKutusu, Girdi, IsaretKutusu, OnayPenceresi, Pencere, Rozet, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import type { KatalogKarti } from '../tipler.ts';
import { useKartlar } from '../veri.ts';
import { YENI_KOK } from '../sekmeler.ts';
import { kosulDurumu, kosulOzeti } from '../sihirbaz/kosullar.tsx';
import { TUR_ADI, formAdi, yerMetni } from './tablo.ts';
import { useOrtakKartBagla, useOrtakKartKaldir, useOrtakKartlar } from './veri.ts';

// 4089 a (elle bağlama): ortak alternatif kartları. Kart bir kez yazılır, Bağla ile seçilen malzemelere bağlanır; yeni malzeme
// kendiliğinden bağlanmaz. Bağlı malzemenin kartı ortak karttan değişir; malzeme kartında Ayır ile kendi kopyasına döner.
const TUR_TONU: Record<OrtakAlternatifKarti['tur'], RozetTonu> = { tam: 'tamam', ust: 'bilgi', sartli: 'uyari' };
export const ortakOzetMetni = (o: Pick<OrtakAlternatifKarti, 'nitelikler'>): string => alternatifOzeti(o.nitelikler, null, formAdi).join(' · ') || 'Bütün alanlar serbest';
const kartKodu = (k: KatalogKarti) => k.kayit.com.kod || `#${String(k.no)}`;
const GOSTERILEN = 50;

// 4280 D6b: ekleme ve düzenleme alternatifle aynı sihirbazdadır (`?ortak=`); düzenlenecek kart adres durumuyla gider.
type Pencereler = { tur: 'bagla' | 'kaldir'; kayit: OrtakAlternatifKarti } | null;
export const ortakSihirbazYolu = (id: number | 'yeni') => `${YENI_KOK}/yeni?ortak=${String(id)}`;

export function OrtakKartlar({ yaz }: { yaz: boolean }) {
  const ortak = useOrtakKartlar();
  const kartlar = useKartlar();
  const [pencere, pencereYaz] = useState<Pencereler>(null);
  const git = useNavigate();
  if (ortak.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (ortak.isError) return <DurumKutusu durum="hata" yenile={() => { void ortak.refetch(); }} />;
  const sutunlar: Sutun<OrtakAlternatifKarti>[] = [
    { anahtar: 'ad', baslik: 'Ortak kart', hucre: (o) => <b>{o.ad}</b> },
    { anahtar: 'durum', baslik: 'Tür', kartRozet: true, hucre: (o) => <Rozet ton={TUR_TONU[o.tur]}>{TUR_ADI[o.tur]}</Rozet>, csv: (o) => TUR_ADI[o.tur] },
    { anahtar: 'kosul', baslik: 'Koşullar', kartta: true, kartTamSatir: true, hucre: ortakOzetMetni },
    {
      anahtar: 'nerede', baslik: 'Nerede', kartta: true, hucre: (o) => {
        const k = kosulOzeti(kosulDurumu(o.kosul));
        return k.length === 0 ? yerMetni(o.kullanimYerleri) : (
          <span className="tc-kalt-hucre"><span>{yerMetni(o.kullanimYerleri)}</span><span className="tc-alt-soluk" data-alan="kosul-ozeti">{k.join(' · ')}</span></span>
        );
      },
      csv: (o) => [yerMetni(o.kullanimYerleri), ...kosulOzeti(kosulDurumu(o.kosul))].join(' · '),
    },
    { anahtar: 'bagli', baslik: 'Bağlı', kartta: true, hizala: 'sag', hucre: (o) => `${String(o.bagli.length)} malzeme`, csv: (o) => o.bagli.length },
    ...(yaz ? [{
      anahtar: 'eylem', baslik: '', sabit: 'sag' as const, csv: false as const, hucre: (o: OrtakAlternatifKarti) => (
        <span className="tc-alt-eylem">
          <Dugme simge="edit" onClick={() => { void git(ortakSihirbazYolu(o.id), { state: { ortakKart: o } }); }} aria-label={`${o.ad} düzenle`}>Düzenle</Dugme>
          <Dugme simge="plus" onClick={() => pencereYaz({ tur: 'bagla', kayit: o })} aria-label={`${o.ad} malzemelere bağla`}>Bağla</Dugme>
          <Dugme simge="trash" onClick={() => pencereYaz({ tur: 'kaldir', kayit: o })} aria-label={`${o.ad} kaldır`}>Kaldır</Dugme>
        </span>
      ),
    }] : []),
  ];
  return (
    <section className="tc-alt-bolum" aria-label="Ortak kartlar">
      <p className="tc-alt-not">
        Ortak kart bir kez yazılır ve Bağla ile seçtiğiniz malzemelere bağlanır; değişince bağlı her malzemede aynı anda değişir.
        Birebir ve Pay her malzemenin kendi değerini izler. Yeni açılan malzeme kendiliğinden bağlanmaz.
      </p>
      {yaz && <div className="tc-alt-eylem"><Dugme tur="birincil" simge="plus" onClick={() => { void git(ortakSihirbazYolu('yeni')); }}>Ortak kart ekle</Dugme></div>}
      <Tablo
        etiket="Ortak alternatif kartları" kip="kayit" sutunlar={sutunlar} satirlar={ortak.data.kartlar} satirAnahtari={(o) => o.id}
        bosMesaj="Ortak kart yok. Aynı alternatif kuralını birden çok malzemeye vermek için ortak kart ekleyin."
        ayrinti={(o) => (o.bagli.length === 0 ? null : (
          <ul className="tc-kalt-liste" aria-label={`${o.ad} bağlı malzemeler`}>
            {o.bagli.map((b) => (
              <li key={b.setId} className="tc-kalt-satir">
                <span className="mono">{b.kod ?? `#${String(b.anaNo)}`}</span>
                <span className="tc-kalt-ad-metin">{b.ad ?? ''}</span>
                <span className="tc-alt-soluk">{b.uyanSayisi === 0 ? 'uyan kart yok' : `${String(b.uyanSayisi)} kart uyuyor`}</span>
                {b.tur !== o.tur && <Rozet ton={TUR_TONU[b.tur]}>{`bu malzemede ${TUR_ADI[b.tur]}`}</Rozet>}
              </li>
            ))}
          </ul>
        ))}
      />
      {pencere?.tur === 'kaldir' && <KaldirPenceresi kayit={pencere.kayit} kapat={() => pencereYaz(null)} />}
      {pencere?.tur === 'bagla' && <BaglaPenceresi kayit={pencere.kayit} kartlar={kartlar.data ?? []} kapat={() => pencereYaz(null)} />}
    </section>
  );
}

function KaldirPenceresi({ kayit, kapat }: { kayit: OrtakAlternatifKarti; kapat: () => void }) {
  const kaldir = useOrtakKartKaldir();
  const { bildir } = useBildirim();
  const bagli = kayit.bagli.length;
  const sil = () => {
    kaldir.mutate({ id: kayit.id, surum: kayit.surum }, {
      onSuccess: () => { bildir('tamam', 'Ortak kart kaldırıldı'); kapat(); },
      onError: (e) => { bildir('hata', hataIletisi(e, 'Ortak kart kaldırılamadı')); kapat(); },
    });
  };
  return (
    <OnayPenceresi acik baslik={`${kayit.ad} kaldırılsın mı?`} onayMetni="Kaldır" tehlikeli yukleniyor={kaldir.isPending} onayla={sil} vazgec={kapat}>
      <p>{bagli > 0 ? `Bağlı ${String(bagli)} malzemenin alternatif kartı silinmez; her biri bugünkü haliyle malzemenin kendi kartı olarak kalır.` : 'Ortak kart hiçbir malzemeye bağlı değil.'}</p>
    </OnayPenceresi>
  );
}

// Elle bağlama: aktif hammadde kartlarından seçilenler. Sunucu aralığı, geniş eşiği ve sürümü malzeme başına yeniden denetler;
// biri tutmazsa hiçbiri bağlanmaz.
export function BaglaPenceresi({ kayit, kartlar, kapat }: { kayit: OrtakAlternatifKarti; kartlar: readonly KatalogKarti[]; kapat: () => void }) {
  const bagla = useOrtakKartBagla();
  const { bildir } = useBildirim();
  const [ara, araYaz] = useState('');
  const [secili, seciliYaz] = useState<number[]>([]);
  const [genis, genisYaz] = useState(false);
  const [hata, hataYaz] = useState<{ alan: string; ileti: string } | null>(null);
  const bagliNolar = useMemo(() => new Set(kayit.bagli.map((b) => b.anaNo)), [kayit.bagli]);
  const adaylar = useMemo(() => kartlar.filter((k) => k.kayit.tur === 'hammadde' && (k.kayit.onay?.durum ?? 'aktif') === 'aktif' && !bagliNolar.has(k.no)), [kartlar, bagliNolar]);
  const bulunan = useMemo(() => {
    const s = ara.trim().toLocaleLowerCase('tr');
    return s === '' ? adaylar : adaylar.filter((k) => `${kartKodu(k)} ${k.kayit.com.ad} ${k.kayit.grade ?? ''}`.toLocaleLowerCase('tr').includes(s));
  }, [ara, adaylar]);
  const degistir = (no: number) => seciliYaz((l) => (l.includes(no) ? l.filter((x) => x !== no) : [...l, no]));
  const gonder = () => {
    if (secili.length === 0) { hataYaz({ alan: 'hedefler', ileti: 'En az bir malzeme seçin.' }); return; }
    hataYaz(null);
    bagla.mutate({ id: kayit.id, surum: kayit.surum, hedefler: adaylar.filter((k) => secili.includes(k.no)).map((k) => ({ no: k.no, surum: k.surum })), genisOnay: genis }, {
      onSuccess: (c) => { bildir('tamam', `${String(c.baglar.length)} malzemeye bağlandı`); kapat(); },
      onError: (e) => hataYaz({ alan: e instanceof ApiHatasi ? e.govde.alan ?? 'hedefler' : 'hedefler', ileti: hataIletisi(e, 'Bağlanamadı') }),
    });
  };
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik={`${kayit.ad}: malzemelere bağla`}
      alt={(
        <div className="tc-mk-pencere-alt">
          <span className="tc-kalt-sag">
            <Dugme onClick={kapat}>Vazgeç</Dugme>
            <Dugme tur="birincil" yukleniyor={bagla.isPending} onClick={gonder}>{secili.length > 0 ? `${String(secili.length)} malzemeye bağla` : 'Bağla'}</Dugme>
          </span>
        </div>
      )}
    >
      <div className="tc-alt-form">
        <p className="tc-kalt-ozet">{ortakOzetMetni(kayit)}</p>
        <p className="tc-alt-not">Seçilen her malzemede bu ortak karta bağlı bir alternatif kartı açılır. Aralık mm olarak geçer; malzemenin ölçüsü aralığın dışındaysa bağlanmaz.</p>
        <Girdi etiket="Malzeme ara" type="search" placeholder="Stok kodu, ad ya da kalite" value={ara} onChange={(e) => araYaz(e.target.value)} />
        {bulunan.length === 0 ? <p className="tc-alt-soluk">Bağlanabilecek aktif hammadde kartı yok.</p> : (
          <fieldset className="tc-kalt-liste" aria-label="Bağlanacak malzemeler">
            {bulunan.slice(0, GOSTERILEN).map((k) => (
              <IsaretKutusu key={k.no} etiket={`${kartKodu(k)} · ${k.kayit.com.ad || ''}`} checked={secili.includes(k.no)} onChange={() => degistir(k.no)} />
            ))}
            {bulunan.length > GOSTERILEN && <p className="tc-alt-soluk">{`İlk ${String(GOSTERILEN)} kart gösterilir; aramayla daraltın.`}</p>}
          </fieldset>
        )}
        {hata?.alan === 'genisOnay' && <IsaretKutusu etiket="Bu kadar geniş olduğunu biliyorum" checked={genis} onChange={(e) => genisYaz(e.target.checked)} />}
        {hata && <p className="tc-kalt-hata" role="alert">{hata.ileti}</p>}
      </div>
    </Pencere>
  );
}
