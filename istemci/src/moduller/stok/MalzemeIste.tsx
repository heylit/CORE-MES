import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { GelecekSepetCevabi, IsMalzemeleriCevabi, IstekAcGovdesi, IstekMalzemeleriCevabi, MalzemeYerleriCevabi, OkutCozCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Dugme, Girdi, KodOkuyucu, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { adetMiktari } from './adet-miktari.ts';
import { EksikGirdi, eksikGirdiler } from './girdi-kartlari.tsx';
import { birimliMiktar, miktarGirdisi } from './gorunum.ts';
import { gelecekSepetAnahtari, isMalzemeleriAnahtari, TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { depodanIsteIsi } from './iste-isi.ts';
import { KendimAl } from './KendimAl.tsx';
import { useKontrol } from './kontrol.tsx';
import { kisiMetni, turSimgesi } from './malzeme-takibi.ts';
import { Adet, Kalem, Kutucuk, Soz } from './okut-parcalari.tsx';
import type { Okunan } from './OkutmaSonucu.tsx';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';
import type { PanelIstemi } from './panel-olayi.ts';
import { useIstasyonAdi } from './sepet-satirlari.tsx';
import { urunSatiri, useAraStok } from './statu.ts';
import { banaCikan } from './teslim-yeri.ts';

// Malzeme iste (soru 89, 96; 5768): getirtmek ya da kendisi almak, aynı ekranın iki yolu. Okutma sonucundan gelen kişi kendisi alacaktır.
export function MalzemeIste({ kutu, okunan, istasyonId, istem = null }: { kutu: TeslimKutusuCevabi; okunan: Okunan | null; istasyonId: number | null; istem?: PanelIstemi | null }) {
  const [yol, setYol] = useState<'iste' | 'al'>(okunan === null ? 'iste' : 'al');
  return (
    <div className="tc-okp">
      <div className="tc-okp-izgara tc-okp-yollar" data-sutun="2" role="group" aria-label="Nasıl">
        <Kutucuk simge="truck" ad="Bana getirsinler" secili={yol === 'iste'} tikla={() => setYol('iste')} />
        <Kutucuk simge="user" ad="Kendim alıyorum" secili={yol === 'al'} tikla={() => setYol('al')} />
      </div>
      {yol === 'iste' ? <Getirsinler kutu={kutu} istasyonId={istasyonId} istem={istem} /> : <KendimAl kutu={kutu} istasyonId={istasyonId} baslangic={okunan} />}
    </div>
  );
}

// Bu sayıya kadar eksik doğrudan görünür; toplu düğme yalnız yazacağı her satır ekrandayken çıkar.
const ILK = 6;
function useEksikler(kutu: TeslimKutusuCevabi, istasyonId: number | null) {
  const isler = useQuery({ queryKey: isMalzemeleriAnahtari(istasyonId ?? 0), queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`), enabled: istasyonId !== null });
  const gelecek = useQuery({ queryKey: gelecekSepetAnahtari(istasyonId ?? 0), queryFn: () => api.get<GelecekSepetCevabi>(`/stok/teslim-kutusu/sepet/gelecek?istasyonId=${String(istasyonId)}`), enabled: istasyonId !== null });
  return { isler, gelecek, l: eksikGirdiler(isler.data?.isler ?? [], kutu.gelenler.filter((t) => banaCikan(t, istasyonId)), gelecek.data?.satirlar ?? []) };
}
// İstenecek eksik sayısı; okunamadıysa null. Önceki operasyondan beklenen parça istenmez, sayılmaz.
export function useEksikSayisi(kutu: TeslimKutusuCevabi, istasyonId: number | null): number | null {
  const { isler, gelecek, l } = useEksikler(kutu, istasyonId);
  return isler.data && gelecek.data ? l.filter(({ m }) => !m.tasinan).length : null;
}
function Eksikler({ kutu, istasyonId }: { kutu: TeslimKutusuCevabi; istasyonId: number }) {
  const buradaki = useIstasyonAdi(istasyonId);
  const [hepsi, setHepsi] = useState(false);
  const { isler, gelecek, l } = useEksikler(kutu, istasyonId);
  const istenir = l.filter(({ m }) => !m.tasinan).map(({ is, m }) => depodanIsteIsi(istasyonId, buradaki, is, m));
  const kontrol = useKontrol({ baslik: 'Depodan istiyor musunuz?', dugme: 'İste', isler: istenir });
  if (isler.isPending || gelecek.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (isler.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(isler.error)} yenile={() => { void isler.refetch(); }} />;
  if (l.length === 0) return kontrol.pencere;
  const gorunen = hepsi ? l : l.slice(0, ILK);
  return (
    <section className="tc-okp-kart tc-okp-eksik" aria-label="İşinizde eksik">
      <h3><Simge ad="alert" />İşinizde eksik<b>{l.length}</b>
        {istenir.length > 1 && gorunen.length === l.length && <Dugme tur="birincil" onClick={() => kontrol.sor()}>Hepsini iste ({istenir.length})</Dugme>}
      </h3>
      <ul>{gorunen.map((x) => <EksikGirdi key={x.anahtar} istasyonId={istasyonId} is={x.is} m={x.m} />)}</ul>
      {gorunen.length < l.length && <Dugme tur="ikincil" simge="down" onClick={() => setHepsi(true)}>{l.length - gorunen.length} tane daha</Dugme>}
      {kontrol.pencere}
    </section>
  );
}

type Aranan = IstekMalzemeleriCevabi['malzemeler'][number];
// Depodan ya da malzemenin bulunduğu istasyondan istenir; istasyondan istenen o istasyonun yetkilisine düşer. Teslim yeri paneldeki istasyondur.
// 4646 D2 (kart a): terminal rotasındaki adımdan açılınca (istem) adımın girdisi seçili gelir ve Adet alanı çıkar: miktar = adet x bir adetlik,
// elle değiştirilebilir. İstek notuna "N adet için" yazılır.
function Getirsinler({ kutu, istasyonId, istem }: { kutu: TeslimKutusuCevabi; istasyonId: number | null; istem: PanelIstemi | null }) {
  const [ara, setAra] = useState(() => istem?.kod ?? '');
  const [malzemeId, setMalzemeId] = useState<number | null>(istem?.malzemeId ?? null);
  const [kamera, setKamera] = useState(false);
  const [okutma, setOkutma] = useState<string | null>(null);
  const aranan = ara.trim();
  const l = useQuery({
    queryKey: [...TESLIM_KUTUSU, 'malzemeler', aranan],
    queryFn: () => api.get<IstekMalzemeleriCevabi>(`/stok/istek-malzemeleri?${new URLSearchParams({ ara: aranan })}`),
    enabled: aranan.length >= 2,
  });
  const secili = l.data?.malzemeler.find((m) => m.id === malzemeId);
  const okundu = async (kod: string) => {
    setKamera(false);
    setOkutma(null);
    try {
      const c = await api.get<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);
      if (c.tur !== 'malzeme') { setOkutma('Bu bir malzeme etiketi değil. Malzemenin ya da lotun etiketini okutun.'); return; }
      setAra(c.malzeme.kod ?? c.malzeme.ad ?? kod);
      setMalzemeId(c.malzeme.id);
    } catch (e) { setOkutma(hataMetni(e)); }
  };
  const bitti = () => { setMalzemeId(null); setAra(''); };
  if (secili !== undefined) return <Istek key={secili.id} kutu={kutu} istasyonId={istasyonId} m={secili} istem={istem?.malzemeId === secili.id ? istem : null} birak={() => setMalzemeId(null)} bitti={bitti} />;
  return (
    <>
      {istasyonId !== null && aranan === '' && <Eksikler kutu={kutu} istasyonId={istasyonId} />}
      <div className="tc-okp-ara">
        <Dugme tur={kamera ? 'birincil' : 'ikincil'} simge="scan" aria-label="Etiketten bul" title="Etiketten bul" aria-pressed={kamera} onClick={() => setKamera((a) => !a)} />
        <Girdi etiket="Malzeme ara" type="search" placeholder="Malzeme adı ya da kodu" value={ara} onChange={(o) => { setAra(o.target.value); setMalzemeId(null); setOkutma(null); }} />
      </div>
      <KodOkuyucu alansiz kameraAcik={kamera} okundu={(k) => { void okundu(k); }} />
      {okutma !== null && <Soz simge="alert" ton="hata">{okutma}</Soz>}
      {aranan.length >= 2 && (l.isPending ? <DurumKutusu durum="yukleniyor" />
        : l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => { void l.refetch(); }} />
        : l.data.malzemeler.length === 0 ? <Soz simge="search">Bulunamadı. Adın bir bölümünü yazın.</Soz>
        : <ul className="tc-okp-sonuc" aria-label="Malzemeler">{l.data.malzemeler.map((m) => <Bulunan key={m.id} m={m} sec={() => setMalzemeId(m.id)} />)}</ul>)}
    </>
  );
}
function Bulunan({ m, sec }: { m: Aranan; sec: () => void }) {
  const yok = Number(m.kullanilabilir) <= 0;
  return (
    <li>
      <button type="button" onClick={sec}>
        <span className="tc-mty-tur"><Simge ad={turSimgesi(m.tur)} /></span>
        <span className="tc-okp-ne"><strong>{m.ad ?? m.kod}</strong><small>{m.kod}</small><Statuler m={m} /></span>
        <b data-yok={yok ? '' : undefined}>{yok ? 'Stokta yok' : birimliMiktar(m.kullanilabilir, m.birim)}</b><Simge ad="chev-right" />
      </button>
    </li>
  );
}
// Ara stok ham malzemenin sayısına katılmaz; ayrı sırada operasyonuyla yazar.
function Statuler({ m }: { m: Aranan }) {
  const araStok = useAraStok();
  const ad = (id: number): string => { const a = araStok(id); return a === null ? `Statü #${id}` : [a.rozet, urunSatiri(a)].filter(Boolean).join(' · '); };
  return <>{m.statuler.map((s) => <small key={s.statuId}>{ad(s.statuId)}: {birimliMiktar(s.miktar, m.birim)}</small>)}</>;
}

function Istek({ kutu, istasyonId, m, istem, birak, bitti }: { kutu: TeslimKutusuCevabi; istasyonId: number | null; m: Aranan; istem: PanelIstemi | null; birak: () => void; bitti: () => void }) {
  const [kaynak, setKaynak] = useState<number | null>(null);
  const [adet, setAdet] = useState(() => (istem?.adet ? String(istem.adet) : ''));
  const [miktar, setMiktar] = useState(() => (istem?.adet ? adetMiktari(String(istem.adet), istem.birAdet) ?? '' : istem ? '' : '1'));
  const [notAcik, setNotAcik] = useState(false);
  const [not, setNot] = useState('');
  const yerler = useQuery({
    queryKey: [...TESLIM_KUTUSU, 'malzeme-yerleri', m.id],
    queryFn: () => api.get<MalzemeYerleriCevabi>(`/stok/teslim-kutusu/malzeme-yerleri?malzemeId=${m.id}`),
  });
  const adetDegisti = (a: string) => { setAdet(a); const x = istem ? adetMiktari(a, istem.birAdet) : null; if (x !== null) setMiktar(x); };
  // Aynı istasyon birden çok statüyle gelebilir; kaynak seçimi istasyon başınadır, statüyü kabul eden seçer.
  const istasyonlar = [...new Map((yerler.data?.istasyonlar ?? []).filter((y) => y.istasyonId !== istasyonId).map((y) => [y.istasyonId, y])).values()];
  const kaynakAd = istasyonlar.find((y) => y.istasyonId === kaynak)?.ad;
  const iste = useStokKomutu((g: IstekAcGovdesi) => korumaliPost('/stok/malzeme-istekleri/ac', g), kaynakAd ? `İstek ${kaynakAd} istasyonuna gönderildi.` : 'İstek depoya gönderildi.', bitti);
  // Adet yalnız bir adetliği bilinen girdide anlamlıdır; elle değişen miktar adetle tutmuyorsa nota adet yazılmaz.
  const adetli = istem !== null && adetMiktari('1', istem.birAdet) !== null;
  const adetNotu = adetli && adet !== '' && adetMiktari(adet, istem.birAdet) === miktar.trim() ? `${adet} adet için (${istem.etiket})` : null;
  const nereye = kutu.istasyonlar.find((i) => i.id === istasyonId)?.ad ?? 'Bana (istasyonsuz)';
  // İstasyondan istenen istek bir istasyona teslim edilir; sunucu da denetler.
  const yersiz = kaynakAd !== undefined && istasyonId === null;
  const kontrol = useKontrol({ baslik: 'İstiyor musunuz?', dugme: 'İste', isler: miktar.trim() === '' ? [] : [{
    anahtar: `m${m.id}`, ad: m.ad ?? m.kod, is: istem?.etiket ?? null, miktar: birimliMiktar(miktarGirdisi(miktar), m.birim), nereden: kaynakAd ?? 'Depo', nereye, not: not.trim() || null,
    yaz: (kaynakKimligi) => iste.komut.mutateAsync({
      malzemeId: m.id, miktar: miktarGirdisi(miktar), istasyonId, not: [adetNotu, not.trim()].filter((x) => x !== null && x !== '').join(' · ') || null, kaynakKimligi,
      ...(kaynakAd === undefined ? {} : { kaynakIstasyonId: kaynak! }),
    }),
  }] });
  const gonder = (o: FormEvent) => { o.preventDefault(); if (miktar.trim() !== '' && !yersiz) kontrol.sor(); };
  const depoda = yerler.data?.depo ?? m.kullanilabilir, yok = Number(depoda) <= 0, baska = yerler.data?.baskalari ?? [], kalanIstek = (yerler.data?.baskaSayisi ?? 0) - 2;
  return (
    <form className="tc-okp-kart" aria-label={m.ad ?? m.kod} onSubmit={gonder}>
      <Kalem simge={turSimgesi(m.tur)} ad={m.ad ?? m.kod} alt={<>{m.kod}{istasyonlar.length === 0 && !yok && <> · depoda {birimliMiktar(depoda, m.birim)}</>}</>} sag={<Dugme simge="edit" aria-label="Değiştir" title="Başka malzeme seç" onClick={birak} />} />
      {istasyonlar.length > 0 && (
        <div className="tc-okp-alan"><b>Nereden gelsin?</b>
          <div className="tc-okp-izgara" data-sutun="2" role="group" aria-label="Nereden">
            <Kutucuk simge="depo-rafi" ad="Depo" alt={yok ? 'Yok' : birimliMiktar(depoda, m.birim)} secili={kaynak === null} tikla={() => setKaynak(null)} />
            {istasyonlar.map((y) => <Kutucuk key={y.istasyonId} simge="makine" ad={y.ad} alt={birimliMiktar(y.miktar, m.birim)} secili={kaynak === y.istasyonId} tikla={() => setKaynak(y.istasyonId)} />)}
          </div>
        </div>
      )}
      {yok && kaynak === null && <Soz simge="alert" ton="uyari">Stokta yok. İstek yine açılır; depo ve satın alma görür.</Soz>}
      {yersiz && <Soz simge="alert" ton="uyari">İstasyondan istemek için üstten bulunduğunuz istasyonu seçin.</Soz>}
      {baska.length > 0 && <Soz simge="users">Zaten istendi: {baska.slice(0, 2).map((b) => `${kisiMetni(b.kisi)}, ${birimliMiktar(b.miktar, m.birim)}`).join(' · ')}{kalanIstek > 0 && ` · ${String(kalanIstek)} istek daha`}</Soz>}
      <div className="tc-okp-son">
        {adetli && <span className="tc-okp-alan"><b>Kaç parça için</b><Adet etiket="Adet" deger={adet} yaz={adetDegisti} birim="parça" /></span>}
        <span className="tc-okp-alan">{adetli && <b>İstenecek</b>}<Adet etiket={`Miktar${m.birim ? ` (${m.birim})` : ''}`} deger={miktar} yaz={setMiktar} birim={m.birim} /></span>
        <Dugme tur="birincil" simge="check" type="submit" disabled={miktar.trim() === '' || yersiz} yukleniyor={iste.komut.isPending}>İste</Dugme>
      </div>
      {notAcik ? <Girdi etiket="Not" maxLength={200} value={not} onChange={(o) => setNot(o.target.value)} /> : <Dugme tur="ikincil" simge="plus" onClick={() => setNotAcik(true)}>Not ekle</Dugme>}
      <small><Simge ad="pin" boyut="k" /> Teslim yeri: {nereye}</small>
      {kontrol.pencere}
      {iste.onayPenceresi}
    </form>
  );
}
