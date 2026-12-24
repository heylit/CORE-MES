// Sayım onayları (1279 a, 1691 teyit): deponun eşiğini aşan sayım farkı stoğa yazılmadan burada bekler. Onay yetkilisi onaylar ya da nedenle
// reddeder (dört göz ayarı açıkken yalnız sayandan başkası, 4745); onayda sayımdaki fark yazılır, sayımdan sonraki hareketler korunur. Eşik depo başına yüzdedir; 0 her farkı onaya gönderir.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type {
  SayimEsigiGovdesi, SayimFarki, SayimFarkiOnayGovdesi, SayimFarkiRedGovdesi, SayimFarklariCevabi, TopluSayimOnayCevabi, TopluSayimOnayGovdesi,
} from '#paylasilan/sozlesme/stok.ts';
import { serbestYiginMi } from '#paylasilan/sayim-yigini.ts';
import { Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Pencere, Rozet, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarMetni, SAYIM_KAYNAGI, SIFIRLAMA_NEDENI, zamanMetni } from './gorunum.ts';
import { hataMetni, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { DurumRozeti, useDurumAdi } from './SayimTablosu.tsx';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';

type Esik = SayimFarklariCevabi['esikler'][number];
const DURUM: Record<SayimFarki['durum'], { ad: string; ton: 'uyari' | 'tamam' | 'pasif' }> = {
  bekliyor: { ad: 'Onay bekliyor', ton: 'uyari' }, onaylandi: { ad: 'Onaylandı', ton: 'tamam' }, reddedildi: { ad: 'Reddedildi', ton: 'pasif' },
};
export const farkMetni = (f: string) => (f.startsWith('-') ? miktarMetni(f) : `+${miktarMetni(f)}`);
// 4745: kararı sayanın kendisi verdiyse her listede aynı rozet.
export const TekKisiRozeti = ({ ret = false }: { ret?: boolean }) => <Rozet ton="uyari">{ret ? 'Tek kişi reddetti' : 'Tek kişi onayladı'}</Rozet>;
// Dört göz ayarı farklar listesiyle gelir; `acik` yalnız sayım yetkisi olanda (liste ucunun yetkisi) sorulur. Liste gelene dek kapalı
// sayılır: "onay yetkisi olan biri" iki durumda da doğrudur.
export function useSayimFarklari(acik = true) {
  return useQuery({ queryKey: anahtarlar.liste('sayim-farklari', {}), queryFn: () => api.get<SayimFarklariCevabi>('/stok/sayim-farklari'), enabled: acik });
}
export const useSayimOnaylayani = (acik = true): string => (useSayimFarklari(acik).data?.dortGoz === true ? 'ikinci yetkili' : 'onay yetkisi olan biri');
// 4815: dört göz açıkken onay yetkisi olanın kendi saydığı her fark eşiğe bakılmadan onaya gider.
export function useOnayaGidenFark(acik = true): string {
  const dortGoz = useSayimFarklari(acik).data?.dortGoz === true;
  return useIslem('stok.sayim-onayla') && dortGoz ? 'kendi saydığınız her fark' : 'eşiği aşan fark';
}
// Sistemde satırı olmayan (sayımda bulunan) malzemenin sistem miktarı 0'dır: "0" yerine "Kayıt yok" (3417 a).
const sistemMetni = (m: string) => (Number(m) === 0 ? 'Kayıt yok' : miktarMetni(m));
function RedPenceresi({ fark, kapat }: { fark: SayimFarki; kapat: () => void }) {
  const [neden, setNeden] = useState('');
  const { komut } = useStokKomutu((g: SayimFarkiRedGovdesi) => korumaliPost(`/stok/sayim-farklari/${fark.id}/reddet`, g), 'Sayım farkı reddedildi.', kapat);
  return (
    <Pencere acik kapat={kapat} baslik={`${fark.malzemeAd ?? `Kart ${fark.malzemeId}`} · ${fark.konumKod}`} tur="yan"
      alt={<Dugme tur="birincil" simge="x" yukleniyor={komut.isPending} disabled={neden.trim() === ''} onClick={() => komut.mutate({ surum: fark.surum, neden })}>Reddet</Dugme>}>
      <div className="tc-stok-form">
        <p className="tc-stok-not">Reddedilen fark stoğa yazılmaz; göz yeniden sayılabilir.</p>
        <Girdi etiket="Red nedeni" value={neden} maxLength={200} onChange={(e) => setNeden(e.target.value)} />
      </div>
    </Pencere>
  );
}

// Onaylayanın karardan önce bilmesi gerekenler (4997); sunucu yalnız bekleyen farkta yazar.
function FarkNotlari({ f }: { f: SayimFarki }) {
  return (
    <>
      {f.ayiranlar.length > 0 && <span className="tc-stok-uyari-yazi">Ayıran: {f.ayiranlar.map((a) => `${a.emirNo} (${miktarMetni(a.miktar)})`).join(', ')}</span>}
      {f.notlar.map((n) => <span key={n} className="tc-stok-uyari-yazi">{n}</span>)}
    </>
  );
}
// Kendi farkını onaylayan ikinci göz olmadan stoğu değiştirir: yazılacak satırları görmeden onay verilmez (4745).
function KendiOnayi({ farklar, ben, yukleniyor, onayla, vazgec }: { farklar: readonly SayimFarki[]; ben: number | null; yukleniyor: boolean; onayla: () => void; vazgec: () => void }) {
  const kendi = farklar.filter((f) => f.sayanKisiId === ben).length;
  return (
    <OnayPenceresi acik baslik={farklar.length === 1 ? 'Kendi farkınızı onaylıyorsunuz' : `${farklar.length} farkı onaylıyorsunuz`} onayMetni="Onayla" yukleniyor={yukleniyor} onayla={onayla} vazgec={vazgec}>
      <p>{farklar.length === 1 ? 'Bu farkı siz gönderdiniz.' : `${kendi} farkı siz gönderdiniz.`} Onaylayınca stok hemen değişir; kayıtta tek kişi onayı olarak görünür.</p>
      <ul className="tc-stok-onay-satirlari">
        {farklar.map((f) => (
          <li key={f.id}>
            <strong>{f.malzemeAd ?? `Kart ${f.malzemeId}`}</strong>
            <span className="tc-stok-not">{f.konumKod} · {f.partiEtiketi ?? 'Parti bilinmiyor'}</span>
            <span>{f.fark.startsWith('-') ? `${miktarMetni(f.fark.slice(1))} düşecek` : `${miktarMetni(f.fark)} eklenecek`}</span>
            <DurumRozeti statuId={f.statuId} kaliteDurumu={f.kaliteDurumu} />
            {f.acikEmirNo !== null && <span className="tc-stok-uyari-yazi">Bu lot {f.acikEmirNo} emrine ait ve emir açık.</span>}
            <FarkNotlari f={f} />
          </li>
        ))}
      </ul>
    </OnayPenceresi>
  );
}

function EsikSatiri({ esik, yazabilir }: { esik: Esik; yazabilir: boolean }) {
  const [deger, setDeger] = useState(esik.esikYuzde);
  const { komut } = useStokKomutu((g: SayimEsigiGovdesi) => korumaliPost(`/stok/depolar/${esik.depoId}/sayim-esigi`, g), 'Sayım eşiği kaydedildi.');
  if (!yazabilir) return <span>%{miktarMetni(esik.esikYuzde)}</span>;
  return (
    <span className="tc-stok-dugmeler">
      <Girdi etiket={`${esik.depoKod} sayım eşiği (%)`} inputMode="decimal" value={deger} onChange={(e) => setDeger(e.target.value)} />
      <Dugme simge="check" yukleniyor={komut.isPending} onClick={() => komut.mutate({ surum: esik.surum, esikYuzde: deger.replace(',', '.') })}>Kaydet</Dugme>
    </span>
  );
}

// Sayım ve düzeltme sayfasının Onay bekleyen sekmesi (3417 a): seçim kutusuyla toplu onay; satırdaki Onayla ve Reddet ikincildir.
// 3911 b: her genişlikte Stok Merkezi ızgarası (telefonda da tablo, konum sütunu sabit).

export function SayimOnayPaneli() {
  const onaylayabilir = useIslem('stok.sayim-onayla');
  const ben = useOturum().data?.id ?? null;
  const { bildir } = useBildirim();
  const [red, setRed] = useState<SayimFarki | null>(null);
  const [secim, setSecim] = useState<Record<number, number>>({});
  const [kendiOnay, setKendiOnay] = useState<{ farklar: SayimFarki[]; toplu: boolean } | null>(null);
  const liste = useSayimFarklari();
  const durumAdi = useDurumAdi();
  const { komut: onay } = useStokKomutu((f: SayimFarki) => korumaliPost(`/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum } satisfies SayimFarkiOnayGovdesi), 'Sayım farkı stoğa yazıldı.', () => setKendiOnay(null));
  // Her fark ayrı yazılır: reddedilenler bildirilir, ötekiler stoğa yazılmış olur.
  const { komut: toplu } = useStokKomutu(async (g: TopluSayimOnayGovdesi) => {
    const c = await korumaliPost<TopluSayimOnayCevabi>('/stok/sayim-farklari/toplu-onayla', g);
    const tamam = c.sonuclar.filter((x) => x.tamam).length;
    const red = c.sonuclar.filter((x) => !x.tamam);
    if (red.length === 0) bildir('tamam', `${tamam} fark stoğa yazıldı.`);
    else bildir('hata', `${tamam} fark stoğa yazıldı; ${red.length} fark yazılamadı: ${red.map((x) => x.ileti ?? '').filter((x) => x !== '').join(' ')}`);
    return c;
  }, null, () => { setSecim({}); setKendiOnay(null); });
  if (liste.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(liste.error)} yenile={() => void liste.refetch()} />;
  const bekleyen = liste.data.farklar.filter((f) => f.durum === 'bekliyor');
  const kendisi = (f: SayimFarki) => f.sayanKisiId === ben;
  const secilebilir = (f: SayimFarki) => onaylayabilir && (!liste.data.dortGoz || !kendisi(f));
  // Sunucu bunları yazmaz: toplam aynı, parça başka durumdaysa (4997) ya da eski sayımın fazlası başka durumdaki parça olabilirse (5003).
  const onaylanmaz = (f: SayimFarki) => f.yalnizRet || (f.baskaDurumda && f.kaynak === 'sayim' && !f.fark.startsWith('-'));
  const toplanir = (f: SayimFarki) => secilebilir(f) && !onaylanmaz(f);
  const seciliOlanlar = bekleyen.filter((f) => secim[f.id] !== undefined && toplanir(f));
  const sec = (f: SayimFarki) => setSecim((x) => {
    const y = { ...x };
    if (y[f.id] === undefined) y[f.id] = f.surum; else delete y[f.id];
    return y;
  });
  const topluGonder = (l: readonly SayimFarki[]) => toplu.mutate({ farklar: l.map((f) => ({ id: f.id, surum: f.surum })) });
  const kararli = liste.data.farklar.filter((f) => f.durum !== 'bekliyor');
  // 3417 Arayüz: onaylayan farkı kaydırmadan görür; miktarlar malzemenin hemen arkasında, parti malzemenin altında,
  // kaynak ve sayan sonda (iki kişili onayın amacı farkı görerek onaylamak, 3275 a).
  const bas: Sutun<SayimFarki>[] = [
    { anahtar: 'konum', baslik: 'Konum', mono: true, sabit: 'sol', hucre: (f) => <Link to={`/stok/konumlar/${f.konumId}`}>{f.konumKod}</Link>, csv: (f) => f.konumKod },
    {
      anahtar: 'malzeme', baslik: 'Malzeme / parti', csv: (f) => `${f.malzemeAd ?? `Kart ${f.malzemeId}`} · ${f.partiEtiketi ?? 'Parti bilinmiyor'}${serbestYiginMi(f) ? '' : ` · ${durumAdi(f)}`}`,
      hucre: (f) => (
        <span className="tc-stok-iki-satir">
          <Link to={`/stok/malzemeler/${f.malzemeId}`}>{f.malzemeAd ?? `Kart ${f.malzemeId}`}</Link>
          <span className="tc-stok-not">{f.partiEtiketi ?? 'Parti bilinmiyor'}</span>
          <DurumRozeti statuId={f.statuId} kaliteDurumu={f.kaliteDurumu} />
          <FarkNotlari f={f} />
          {f.baskaDurumda && <span className="tc-stok-uyari-yazi">Gözde işlem görmüş ya da kararı bekleyen parçası var ya da sayım sırasında vardı; {onaylanmaz(f) ? 'onaylanmaz, reddedip yeniden saydırın.' : 'eksiği ona göre denetleyin.'}</span>}
        </span>
      ),
    },
    { anahtar: 'sistem', baslik: 'Sayımda', hizala: 'sag', hucre: (f) => sistemMetni(f.sistemMiktar) },
    { anahtar: 'sayilan', baslik: 'Sayılan', hizala: 'sag', hucre: (f) => miktarMetni(f.sayilanMiktar) },
    { anahtar: 'fark', baslik: 'Fark', hizala: 'sag', hucre: (f) => <strong>{farkMetni(f.fark)}</strong> },
  ];
  const son: Sutun<SayimFarki>[] = [
    {
      anahtar: 'kaynak', baslik: 'Kaynak / neden', csv: (f) => `${SAYIM_KAYNAGI[f.kaynak]}${f.neden ? ` · ${SIFIRLAMA_NEDENI[f.neden]}` : ''}`,
      hucre: (f) => (
        <span className="tc-stok-iki-satir">
          <span>{SAYIM_KAYNAGI[f.kaynak]}</span>
          <span className="tc-stok-not">{f.neden ? SIFIRLAMA_NEDENI[f.neden] : '—'}{f.aciklama ? ` · ${f.aciklama}` : ''}</span>
        </span>
      ),
    },
    {
      anahtar: 'sayan', baslik: 'Sayan / zaman', csv: (f) => `${f.sayanAd ?? '—'} · ${zamanMetni(f.sayimZamani)}`,
      hucre: (f) => (
        <span className="tc-stok-iki-satir">
          <span>{f.sayanAd ?? '—'}</span>
          <span className="tc-stok-not">{zamanMetni(f.sayimZamani)}</span>
        </span>
      ),
    },
  ];
  const bekleyenSutunlari: Sutun<SayimFarki>[] = [
    ...(onaylayabilir ? [{
      anahtar: 'sec', baslik: '', sabit: 'sol' as const,
      hucre: (f: SayimFarki) => (toplanir(f)
        ? <input type="checkbox" aria-label={`${f.konumKod} ${f.malzemeAd ?? f.malzemeId} seç`} checked={secim[f.id] !== undefined} onChange={() => sec(f)} />
        : <span />),
    }] : []),
    ...bas,
    { anahtar: 'guncel', baslik: 'Bugün sistemde', hizala: 'sag', hucre: (f) => sistemMetni(f.guncelMiktar) },
    ...son,
    {
      anahtar: 'eylem', baslik: '', hizala: 'sag', sabit: 'sag',
      hucre: (f) => (!onaylayabilir ? <Rozet ton="uyari">Onay bekliyor</Rozet> : !secilebilir(f) ? <Rozet ton="pasif">Kendi sayımınız</Rozet> : (
        <span className="tc-stok-iki-satir">
          {kendisi(f) && <Rozet ton="pasif">Kendi sayımınız</Rozet>}
          <span className="tc-stok-dugmeler">
            <Dugme simge="check" disabled={onaylanmaz(f)} yukleniyor={onay.isPending && onay.variables?.id === f.id} onClick={() => (kendisi(f) ? setKendiOnay({ farklar: [f], toplu: false }) : onay.mutate(f))}>Onayla</Dugme>
            <Dugme simge="x" onClick={() => setRed(f)}>Reddet</Dugme>
          </span>
        </span>
      )),
    },
  ];
  const kararSutunlari: Sutun<SayimFarki>[] = [
    ...bas,
    ...son,
    { anahtar: 'durum', baslik: 'Karar', hucre: (f) => (f.dortGozsuz ? <TekKisiRozeti ret={f.durum === 'reddedildi'} /> : <Rozet ton={DURUM[f.durum].ton}>{DURUM[f.durum].ad}</Rozet>), csv: (f) => `${DURUM[f.durum].ad}${f.dortGozsuz ? ' (tek kişi)' : ''}` },
    { anahtar: 'karar', baslik: 'Karar veren', kes: true, hucre: (f) => f.kararAd ?? '—' },
    { anahtar: 'kararZamani', baslik: 'Karar zamanı', hucre: (f) => (f.kararZamani ? zamanMetni(f.kararZamani) : '—') },
    { anahtar: 'not', baslik: 'Not', kes: true, hucre: (f) => f.kararNotu ?? '—' },
  ];
  const esikSutunlari: Sutun<Esik>[] = [
    { anahtar: 'depo', baslik: 'Depo', sabit: 'sol', kes: true, hucre: (e) => `${e.depoKod} · ${e.depoAd}` },
    { anahtar: 'esik', baslik: 'Eşik', hucre: (e) => <EsikSatiri key={`${e.depoId}-${e.surum}`} esik={e} yazabilir={onaylayabilir} /> },
  ];
  return (
    <>
      {/* Toplu onay başlıkta değil gövdededir: dar ekranda uzun düğme başlığın yanına sığmaz. */}
      <Kart baslik={`Onay bekleyen · ${bekleyen.length}`}>
        {onaylayabilir && (
          <div className="tc-stok-eylem">
            <Dugme tur="birincil" simge="check" disabled={seciliOlanlar.length === 0} yukleniyor={toplu.isPending}
              onClick={() => (seciliOlanlar.some(kendisi) ? setKendiOnay({ farklar: seciliOlanlar, toplu: true }) : topluGonder(seciliOlanlar))}>
              {seciliOlanlar.length === 0 ? 'Seçilenleri onayla' : `Seçilenleri onayla (${seciliOlanlar.length})`}
            </Dugme>
          </div>
        )}
        <StokIzgarasi anahtar="stok:sayim-bekleyen" etiket="Onay bekleyen sayım farkları" sutunlar={bekleyenSutunlari} satirlar={bekleyen} satirAnahtari={(f) => f.id} bosMesaj="Onay bekleyen sayım farkı yok." />
      </Kart>
      <Kart baslik="Sayım eşiği">
        <p className="tc-stok-not">Farkın sistem miktarına oranı eşiği aşarsa onaya gider. 0 her farkı onaya gönderir; sistemde stok yoksa fark her zaman onaya gider. İşlem görmüş ya da serbest olmayan parçanın her farkı eşiğe bakılmadan onaya gider.{liste.data.dortGoz && ' Onay yetkisi olan kişinin kendi sayımı eşiğe bakılmadan onaya gider.'}</p>
        <Tablo etiket="Sayım eşikleri" kip="kaydir" sutunlar={esikSutunlari} satirlar={liste.data.esikler} satirAnahtari={(e) => e.depoId} bosMesaj="Depo yok." />
      </Kart>
      <Kart baslik="Karara bağlananlar">
        <StokIzgarasi anahtar="stok:sayim-kararli" etiket="Karara bağlanan sayım farkları" sutunlar={kararSutunlari} satirlar={kararli} satirAnahtari={(f) => f.id} bosMesaj="Karara bağlanan sayım farkı yok." />
      </Kart>
      {kendiOnay && (
        <KendiOnayi farklar={kendiOnay.farklar} ben={ben} yukleniyor={onay.isPending || toplu.isPending} vazgec={() => setKendiOnay(null)}
          onayla={() => (kendiOnay.toplu ? topluGonder(kendiOnay.farklar) : onay.mutate(kendiOnay.farklar[0]!))} />
      )}
      {red && <RedPenceresi fark={red} kapat={() => setRed(null)} />}
    </>
  );
}
