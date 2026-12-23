import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../ortak/veri/api.ts';
import type {
  GelecekSepetCevabi, IstasyonSepetiCevabi, IstasyonSepetiSatiri, SepettenCekGovdesi, Teslim, TeslimAlGovdesi, TeslimCevabi, TeslimGonderGovdesi,
  TeslimKutusuCevabi, TeslimReddetGovdesi, TeslimYeri,
} from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Girdi, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { OkutSecici, type OkutSecenegi } from './OkutSecici.tsx';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { zamanMetni } from './gorunum.ts';
import { hataMetni, KaliteRozeti, korumaliPost, useIslem, useIzleyenGirdi, useStokKomutu } from './ortak.tsx';
import { adetGirdisi, adetMetni, adetSayisi, kutuAdi, stokMiktari } from './parca-adedi.ts';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { cevaptakiTeslimler, useTeslimEtiketi } from './teslim-etiketi.tsx';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';
import { urunSatiri, useAraStok } from './statu.ts';
import { AraStokRozeti, StatuGosterimi } from './ara-stok.tsx';
import { TeslimSatiri } from './TeslimSatiri.tsx';
import { teslimsizEtiketlenir, UretimEtiketiEylemi } from './uretim-etiketi.tsx';
import { kaliteGovdesi, satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';

// Malzeme · Teslim panelinin ve terminalin iki sepetinin (745) ortak satırları: gelen teslim, önceki istasyonda bekleyen, istasyonda duran.
const yeniKimlik = yeniIstekKimligi;

// 545 T4: çoğu teslim tam gelir; tek dokunuş gönderilen miktarı alır. 4404 k1: "Sayıyı düzelt" saydığı adedi açar; azı eksik alımdır (kalan
// gönderende kalır), fazlası uyarıyla alınır: gönderenin yerinde serbestse düşülür ve gönderene bildirilir, değilse sunucu almaz.
// bitti: teslim alındı ya da reddedildi (4404 D4: okutma sonucu kapanır, ikinci dokunuş eski sürümle gitmez).
// sade (4562): Okut > Bana gelen terminal kartı: ad ve adet, tek durum satırı, büyük "Teslim al"; düzelt ve reddet simgedir.
export function GelenTeslim({ t, bitti, sade = false }: { t: Teslim; bitti?: () => void; sade?: boolean }) {
  const [alinan, setAlinan] = useIzleyenGirdi(adetGirdisi(t.miktar, t));
  const [duzeltAcik, setDuzeltAcik] = useState(false);
  const [redAcik, setRedAcik] = useState(false);
  const [neden, setNeden] = useState('');
  const al = useStokKomutu((g: TeslimAlGovdesi) => api.post(`/stok/teslimler/${t.id}/teslim-al`, g), `${t.no} teslim alındı.`, bitti);
  const red = useStokKomutu((g: TeslimReddetGovdesi) => api.post(`/stok/teslimler/${t.id}/reddet`, g), `${t.no} reddedildi.`, bitti);
  const sayilan = stokMiktari(alinan, t.miktar, t);
  const fazla = alinan.trim() !== '' && Number.isFinite(Number(sayilan)) && Number(sayilan) > Number(t.miktar) ? Math.round((Number(sayilan) - Number(t.miktar)) * 1000) / 1000 : null;
  return (
    <TeslimSatiri t={t} {...(sade ? { gelen: true } : {})}>
      <div className={sade ? 'tc-stok-terminal-eylem' : 'tc-stok-dugmeler'}>
        <Dugme tur={duzeltAcik ? 'ikincil' : 'birincil'} simge="check" yukleniyor={al.komut.isPending && !duzeltAcik} disabled={al.komut.isPending}
          {...(sade ? { 'aria-label': `Teslim al, ${adetMetni(t.miktar, t)}` } : {})}
          onClick={() => al.komut.mutate({ surum: t.surum, alinan: t.miktar })}>{sade ? 'Teslim al' : `Teslim al, ${adetMetni(t.miktar, t)}`}</Dugme>
        <Dugme simge={sade ? 'edit' : undefined} {...(sade ? { 'aria-label': 'Sayıyı düzelt', title: 'Sayıyı düzelt' } : {})} onClick={() => setDuzeltAcik((a) => !a)} aria-expanded={duzeltAcik}>{sade ? null : 'Sayıyı düzelt'}</Dugme>
        <Dugme simge="x" {...(sade ? { 'aria-label': 'Reddet', title: 'Reddet' } : {})} onClick={() => setRedAcik((a) => !a)} aria-expanded={redAcik}>{sade ? null : 'Reddet'}</Dugme>
      </div>
      {duzeltAcik && (
        <div className="tc-stok-dugmeler">
          <Girdi etiket={kutuAdi('Sayılan', t)} inputMode="decimal" value={alinan} onChange={(o) => setAlinan(o.target.value)} />
          <Dugme tur="birincil" simge="check" yukleniyor={al.komut.isPending} disabled={alinan.trim() === ''}
            onClick={() => al.komut.mutate({ surum: t.surum, alinan: sayilan, ...(fazla === null ? {} : { fazlaOnayi: true as const }) })}>
            {fazla === null ? (t.birim === undefined ? 'Bu adedi al' : 'Bu miktarı al') : 'Fazlayla al'}
          </Dugme>
          {fazla !== null && (
            <span className="tc-stok-not tc-stok-bilgi-uyari" role="status">
              <Simge ad="alert" /> Gönderilenden {adetMetni(String(fazla), t)} fazla: gönderenin yerinde serbestse oradan düşülür ve gönderene bildirilir.
            </span>
          )}
        </div>
      )}
      {redAcik && (
        <div className="tc-stok-dugmeler">
          <Girdi etiket="Red nedeni" maxLength={200} value={neden} onChange={(o) => setNeden(o.target.value)} />
          <Dugme tur="tehlike" yukleniyor={red.komut.isPending} disabled={neden.trim() === ''} onClick={() => red.komut.mutate({ surum: t.surum, neden })}>Reddi gönder</Dugme>
        </div>
      )}
      {al.onayPenceresi}
    </TeslimSatiri>
  );
}

// Önceki istasyonda bekleyen satırı bu istasyona çeker; sepet satırı ve kart okutma ekranı (4704) aynı komutu kullanır.
export function useOncekiCek(istasyonId: number, sonra?: () => void) {
  const [kimlik, setKimlik] = useState(yeniKimlik);
  const etiketle = useTeslimEtiketi();
  // 4404: çekilen parçanın malzeme etiketi alanın cihazında basılır.
  const cek = useStokKomutu((g: SepettenCekGovdesi) => korumaliPost<TeslimCevabi>('/stok/teslim-kutusu/sepet/cek', g).then((c) => {
    etiketle(cevaptakiTeslimler(c), { on: 'Teslim alındı; malzeme istasyonunuza geçti.' });
    return c;
  }), null, () => { setKimlik(yeniKimlik()); sonra?.(); });
  return { cek, cekGonder: (x: GelecekSepetCevabi['satirlar'][number], m: string) => cek.komut.mutate({
    istasyonId, kaynakIstasyonId: x.kaynak.id, malzemeId: x.malzemeId, partiId: x.partiId, statuId: x.statuId, miktar: m, kaynakKimligi: kimlik, uretimEmriId: x.uretimEmriId, ...kaliteGovdesi(x),
  }) };
}

// 1338 a (madde 4): gelen teslimle aynı kalıp; tek dokunuş tamamını alır, "Eksik geldi" miktar alanını açar.
export function OncekiSepetSatiri({ istasyonId, x, sade = false }: { istasyonId: number; x: GelecekSepetCevabi['satirlar'][number]; sade?: boolean }) {
  const [miktar, setMiktar, miktariBirak] = useIzleyenGirdi(adetGirdisi(x.miktar, x));
  const [eksikAcik, setEksikAcik] = useState(false);
  const { cek, cekGonder } = useOncekiCek(istasyonId, miktariBirak);
  const eksikFormu = eksikAcik && (
    <div className="tc-stok-dugmeler">
      <Girdi etiket={x.birim === undefined ? 'Alınan miktar' : kutuAdi('Alınan', x)} inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} />
      <Dugme tur="birincil" simge="download" yukleniyor={cek.komut.isPending} disabled={miktar.trim() === ''} onClick={() => cekGonder(x, stokMiktari(miktar, x.miktar, x))}>Bu miktarı al</Dugme>
    </div>
  );
  if (sade) {
    return (
      <li className="tc-stok-kart">
        <span className="tc-stok-kart-ust">
          <strong className="tc-stok-kart-ad">{x.ad ?? x.kod ?? `Malzeme #${x.malzemeId}`}</strong>
          <span className="tc-stok-kart-adet">{adetMetni(x.miktar, x)}</span>
        </span>
        <span className="tc-stok-kart-durum">
          <Rozet ton="bilgi">Hazır</Rozet>
          <KaliteRozeti durum={x.kaliteDurumu} />
          <span>← {x.kaynak.ad}</span>
          {x.partiEtiketi && <span className="tc-stok-mono">{x.partiEtiketi}</span>}
        </span>
        <div className="tc-stok-terminal-eylem">
          <Dugme tur="birincil" simge="check" aria-label={`Teslim al, ${adetMetni(x.miktar, x)}`} yukleniyor={cek.komut.isPending && !eksikAcik} disabled={cek.komut.isPending}
            onClick={() => cekGonder(x, x.miktar)}>Teslim al</Dugme>
          <Dugme simge="edit" aria-label="Eksik geldi" title="Eksik geldi" onClick={() => setEksikAcik((a) => !a)} aria-expanded={eksikAcik} />
        </div>
        {eksikFormu}
        {cek.onayPenceresi}
      </li>
    );
  }
  return (
    <li className="tc-stok-is tc-stok-teslim-satir">
      <div>
        <strong>{x.ad ?? x.kod ?? `Malzeme #${x.malzemeId}`} · {adetMetni(x.miktar, x)} <KaliteRozeti durum={x.kaliteDurumu} /></strong>
        <span>{x.kaynak.ad} ({x.kaynak.kod}) · <StatuGosterimi statuId={x.statuId} />{x.partiEtiketi ? ` · ${x.partiEtiketi}` : ''}</span>
        {x.getiren && <span>{x.getiren}{x.gelis ? ` · ${zamanMetni(x.gelis)}` : ''}</span>}
        <div className="tc-stok-dugmeler">
          <Dugme tur="birincil" simge="check" yukleniyor={cek.komut.isPending && !eksikAcik} disabled={cek.komut.isPending}
            onClick={() => cekGonder(x, x.miktar)}>Teslim al, {adetMetni(x.miktar, x)}</Dugme>
          <Dugme onClick={() => setEksikAcik((a) => !a)} aria-expanded={eksikAcik}>Eksik geldi</Dugme>
        </div>
        {eksikAcik && (
          <div className="tc-stok-dugmeler">
            <Girdi etiket={x.birim === undefined ? 'Alınan miktar' : kutuAdi('Alınan', x)} inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} />
            <Dugme tur="birincil" simge="download" yukleniyor={cek.komut.isPending} disabled={miktar.trim() === ''} onClick={() => cekGonder(x, stokMiktari(miktar, x.miktar, x))}>Bu miktarı al</Dugme>
          </div>
        )}
      </div>
      {cek.onayPenceresi}
    </li>
  );
}

// 4565: aynı istasyondaki sonraki adım ve fason adım bu satırdan gönderilmez (düğme yoktur); ileti gerçek sonraki adımı OP no ve adıyla
// söyler, var olmayan bir düğmeyi göstermez. Fasona gönderim üretim emrinde adımın "Fasona gönder" düğmesiyledir.
export function sonrakiYokIletisi(x: Pick<IstasyonSepetiSatiri, 'sonrakiYok' | 'sonrakiAdim'>): string | null {
  const adim = x.sonrakiAdim ? `OP ${x.sonrakiAdim.opNo}${x.sonrakiAdim.ad ? ` ${x.sonrakiAdim.ad}` : ''}` : null;
  switch (x.sonrakiYok) {
    case 'son-adim': return 'Rotanın son adımı: depoya ya da sevke teslim edin.';
    case 'ayni-istasyon': return `Sonraki: ${adim ?? 'sonraki adım'}, aynı istasyonda. Teslim gerekmez; ${x.sonrakiAdim ? `OP ${x.sonrakiAdim.opNo}` : 'sonraki adımı'} bu istasyonda başlatın.`;
    case 'fason': return `Sonraki adım fason${adim ? ` (${adim})` : ''}: fasona gönderim üretim emrinde adımın Fasona gönder düğmesiyle yapılır.`;
    case 'rota-disi': case null: return null;
  }
}

// 4700: operatör saydığından az görürse farkın nerede olduğu yazılır.
const baskaYerIletisi = (x: Pick<IstasyonSepetiSatiri, 'baskaYerde' | 'birAdet' | 'birim'>): string | null => (x.baskaYerde === undefined || x.baskaYerde.length === 0 ? null
  : `${x.baskaYerde.map((y) => `${adetSayisi(y.miktar, x)} ${x.birim ?? 'adet'} ${y.konumKod}`).join(', ')} konumunda bu emre ayrıldı.`);

// emirli: gönderim satırın emriyle yazılır (iki sepet, 745); gelen sepet yoldaki teslimi emirden bulur. Panel sepeti emirsiz gönderir;
// rezerv payı satırı (4481 D2) emirsiz partiden emre ayrılan paydır, her yerde emriyle gider (yoksa başka emrin rezervine takılır).
// Sarf yalnız sayımdan düşer (896 a): sepet satırında elle kullanım yoktur.
// kilitli: toplu gönderim sürerken satır düğmesi kapalıdır; aynı satır ikinci kimlikle iki kez gönderilmesin.
// 4404 (kart a, 15:18Z): "Etiket bas ve teslim et" tek dokunuştur: teslim yolda açılır ve malzeme etiketi bu cihazda basılır. Adet kasa
// kasa bölünebilir (varsayılan tamamı, değişmezse satırın miktarı aynen gider); "Teslim yeri" rotadaki sonraki istasyonla gelir, kişi teslim kutusunun hedeflerinden başkasını seçebilir.
// 4652 D3: statüsüz emirli satırın başlığı emrin ürünüdür, ham malzeme ve emir no altında. 4660 (kart 2, b): ara stok (statülü) satırı
// ham malzemenin adıyla başlar; rozet biten adımı, sönük satır hangi ürün ve emir için olduğunu söyler. Emirsiz serbest satır bugünkü gibi.
const malzemeAdi = (x: IstasyonSepetiSatiri): string => x.ad ?? x.kod ?? `Malzeme #${x.malzemeId}`;
export function SepetSatiri({ istasyonId, x, emirli = false, kilitli = false, sade = false }: {
  istasyonId: number; x: IstasyonSepetiSatiri; emirler: IstasyonSepetiCevabi['emirler']; emirli?: boolean; kilitli?: boolean; sade?: boolean;
}) {
  const a = useAraStok()(x.statuId);
  // Ara stok (statülü): başlık ham malzeme, rozet biten adım, altta "<ürün> için · emir" (4660 kart 2, b). Statüsüz emirli satır
  // 4652 D3 gibi ürünle başlar, ham malzeme ve emir altta.
  const baslik = a === null ? x.urunAd ?? malzemeAdi(x) : malzemeAdi(x);
  const urunAlti = a !== null
    ? <AraStokRozeti a={a} alt={urunSatiri(a, x.urunAd ?? a.urun, x.emirNo)} />
    : x.urunAd !== undefined && <span className="tc-stok-kart-alt">{`ham: ${[malzemeAdi(x), x.emirNo].filter(Boolean).join(' · ')}`}</span>;
  const [kimlik, setKimlik] = useState(yeniKimlik);
  const kartiSoyle = useAcilanKartBildirimi('gidiyor');
  const etiketle = useTeslimEtiketi();
  const [adet, setAdet, adediBirak] = useIzleyenGirdi(adetGirdisi(x.miktar, x));
  const [yer, setYer, yeriBirak] = useIzleyenGirdi(x.sonraki ? yerDegeri({ istasyonId: x.sonraki.istasyonId }) : '');
  // Emirli gönderim emrin kartını açabilir (2931 a); açılan kart cevapta gelir. Başarı iletisi etiketin iletisidir.
  const gonder = useStokKomutu(async (g: TeslimGonderGovdesi) => {
    const c = await korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g);
    kartiSoyle(c.acilanKartlar);
    etiketle(cevaptakiTeslimler(c));
    return c;
  }, null, () => { setKimlik(yeniKimlik()); adediBirak(); });
  // 4475 D7: son adımdan çıkan parça da etiketle gider; yer depodur (ya da ara alan), etiket SONRAKİ DEPO yazar.
  const sonAdim = x.sonraki === null && x.sonrakiYok === 'son-adim';
  const not = sonrakiYokIletisi(x);
  const baskaYer = baskaYerIletisi(x);
  const serbestVar = Number(x.miktar) > 0;
  const hedef = yerCoz(yer);
  const [degistir, setDegistir] = useState(false);
  const gonderTikla = () => {
    if (hedef === null) return;
    gonder.komut.mutate({
      malzemeId: x.malzemeId, miktar: adet === adetGirdisi(x.miktar, x) ? x.miktar : stokMiktari(adet, x.miktar, x), partiId: x.partiId, statuId: x.statuId, kaynak: { istasyonId }, hedef,
      not: null, kaynakKimligi: kimlik, ...(emirli || x.rezervPayi === true ? { uretimEmriId: x.uretimEmriId } : {}), ...kaliteGovdesi(x),
    });
  };
  // sade (4489): Okut > Elimdekiler kartı; terminal sepetleri bugünkü satırı kullanır.
  if (!sade) {
    return (
      <li className="tc-stok-is tc-stok-teslim-satir">
        <div>
          <strong>{baslik} · {adetMetni(x.miktar, x)} <KaliteRozeti durum={x.kaliteDurumu} /></strong>
          {urunAlti}
          {a === null ? <span><StatuGosterimi statuId={x.statuId} />{x.partiEtiketi ? ` · ${x.partiEtiketi}` : ''}</span> : x.partiEtiketi && <span className="tc-stok-mono">{x.partiEtiketi}</span>}
          {baskaYer && <span className="tc-stok-not">{baskaYer}</span>}
          {Number(x.yolda) > 0 && <span>{adetMetni(x.yolda, x)} yolda; alan onaylayınca düşer</span>}
          {x.getiren && <span>{x.getiren}{x.gelis ? ` · ${zamanMetni(x.gelis)}` : ''}</span>}
          {(x.sonraki || sonAdim) && serbestVar && x.koken === 'uretim' && teslimeUygun(x) && (
            <div className="tc-stok-dugmeler tc-stok-eylem-sar">
              <TeslimYeriSecimi istasyonId={istasyonId} sonraki={x.sonraki} value={yer} onChange={setYer} />
              <Girdi etiket={kutuAdi('Teslim edilecek', x)} inputMode="decimal" value={adet} onChange={(o) => setAdet(o.target.value)} />
              <Dugme tur="birincil" simge="tag" disabled={kilitli || hedef === null || adet.trim() === ''} yukleniyor={gonder.komut.isPending} onClick={gonderTikla}>Etiket bas ve teslim et</Dugme>
            </div>
          )}
          {x.koken === 'teslim' && serbestVar ? <span className="tc-stok-not">Teslim alındı; burada işlenince teslim edilir.</span> : not && <span className="tc-stok-not">{not}</span>}
          {teslimsizEtiketlenir(x) && <UretimEtiketiEylemi istasyonId={istasyonId} x={x} kilitli={kilitli} />}
        </div>
        {gonder.onayPenceresi}
      </li>
    );
  }
  const gonderilebilir = (x.sonraki !== null || sonAdim) && serbestVar && x.koken === 'uretim' && teslimeUygun(x);
  // Son adımda önerilen yer yoktur: depo seçimi baştan açıktır, Değiştir/Vazgeç gerekmez.
  const secimAcik = degistir || x.sonraki === null;
  // 4489: kartta ne, kaç, sonraki yer ve tek eylem; adet ya da yer değiştirmek ve ayrıntı katlıdır. Varsayılan tüm adet ve rotadaki sonraki yer.
  const ust = (
    <span className="tc-stok-kart-ust">
      <strong className="tc-stok-kart-ad">{baslik}</strong>
      <span className="tc-stok-kart-adet">{adetMetni(x.miktar, x)}</span>
    </span>
  );
  const durum = (
    <span className="tc-stok-kart-durum">
      <KaliteRozeti durum={x.kaliteDurumu} />
      {x.sonraki ? <span>Sonraki: {x.sonraki.ad}{x.koken !== 'uretim' && serbestVar ? ' · burada işlenince gönderilir' : ''}</span> : <span>{not ?? 'Rota dışı: Başka yere teslim et ile gönderin.'}</span>}
      {baskaYer && <span>{baskaYer}</span>}
      {Number(x.yolda) > 0 && <span className="tc-stok-kart-yolda">{adetMetni(x.yolda, x)} yolda; alan alınca düşer</span>}
    </span>
  );
  const ayrinti = (
    <div className="tc-stok-kart-ayrinti-ic">
      {a === null ? <span><StatuGosterimi statuId={x.statuId} />{x.partiEtiketi ? ` · ${x.partiEtiketi}` : ''}</span> : x.partiEtiketi && <span>{x.partiEtiketi}</span>}
      {x.getiren && <span>{x.getiren}{x.gelis ? ` · ${zamanMetni(x.gelis)}` : ''}</span>}
      {x.sonraki && not && <span>{not}</span>}
    </div>
  );
  const eylem = gonderilebilir && (
    <div className="tc-stok-kart-eylem">
      <Dugme tur="birincil" simge="tag" disabled={kilitli || hedef === null || adet.trim() === ''} yukleniyor={gonder.komut.isPending} onClick={gonderTikla}>
        Etiket bas ve teslim et
      </Dugme>
      {x.sonraki !== null && (degistir
        ? <Dugme tur="ikincil" simge="x" onClick={() => { setDegistir(false); adediBirak(); yeriBirak(); }}>Vazgeç</Dugme>
        : <Dugme tur="ikincil" simge="edit" aria-label="Adet ya da yeri değiştir" onClick={() => setDegistir(true)}>Değiştir</Dugme>)}
      {secimAcik && (
        <div className="tc-stok-dugmeler tc-stok-eylem-sar">
          <TeslimYeriSecimi istasyonId={istasyonId} sonraki={x.sonraki} value={yer} onChange={setYer} />
          <Girdi etiket={kutuAdi('Teslim edilecek', x)} inputMode="decimal" value={adet} onChange={(o) => setAdet(o.target.value)} />
        </div>
      )}
    </div>
  );
  return (
    <li className="tc-stok-kart">
      {ust}
      {urunAlti}
      {durum}
      {eylem}
      {teslimsizEtiketlenir(x) && <div className="tc-stok-kart-eylem"><UretimEtiketiEylemi istasyonId={istasyonId} x={x} kilitli={kilitli} /></div>}
      <details className="tc-stok-kart-ayrinti"><summary>Ayrıntı</summary>{ayrinti}</details>
      {gonder.onayPenceresi}
    </li>
  );
}

const yerDegeri = (y: TeslimYeri): string => ('istasyonId' in y ? `i:${y.istasyonId}` : `k:${y.konumId}`);
function yerCoz(deger: string): TeslimYeri | null {
  const m = /^([ik]):(\d+)$/.exec(deger);
  if (!m) return null;
  return m[1] === 'i' ? { istasyonId: Number(m[2]) } : { konumId: Number(m[2]) };
}

// 4404: seçenekler teslim kutusunun hedefleridir (bugünkü Teslim et'in listesi: aktif istasyonlar, ara alanlar, depo); gerisini sunucu
// denetler. Kutu okunamazsa yalnız rotadaki sonraki istasyon kalır. Rota dışı yer engellenmez (Uyarıyla geç): satır altında söylenir ve
// etikette SONRAKİ olarak seçilen yer basılır.
function TeslimYeriSecimi({ istasyonId, sonraki, value, onChange }: {
  istasyonId: number; sonraki: IstasyonSepetiSatiri['sonraki']; value: string; onChange: (deger: string) => void;
}) {
  const yetkili = useIslem('stok.istek');
  const kutu = useQuery({ queryKey: TESLIM_KUTUSU, queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu'), enabled: yetkili, retry: false });
  const depolar: OkutSecenegi[] = (kutu.data?.depoKonumlari ?? []).map((k) => ({ deger: yerDegeri({ konumId: k.id }), grup: 'Depo', baslik: k.ad ?? k.kod, alt: k.ad ? k.kod : null }));
  const aralar: OkutSecenegi[] = (kutu.data?.araAlanlar ?? []).map((k) => ({ deger: yerDegeri({ konumId: k.id }), grup: 'Ara alan', baslik: k.ad ?? k.kod, alt: k.ad ? k.kod : null }));
  // Son adımda rotada sonraki yer yoktur: depo önce gelir, kişi seçer.
  if (sonraki === null) return <OkutSecici etiket="Teslim yeri" bos="Depo seçin" secenekler={[...depolar, ...aralar]} deger={value} sec={onChange} />;
  const rotada = yerDegeri({ istasyonId: sonraki.istasyonId });
  const secenekler: OkutSecenegi[] = [
    { deger: rotada, grup: 'Rotada sonraki', baslik: sonraki.ad, alt: `OP ${sonraki.opNo}` },
    ...(kutu.data?.hedefIstasyonlar ?? []).filter((i) => i.id !== istasyonId && i.id !== sonraki.istasyonId)
      .map((i) => ({ deger: yerDegeri({ istasyonId: i.id }), grup: 'İstasyon', baslik: i.ad, alt: i.kod })),
    ...aralar,
    ...depolar,
  ];
  return (
    <>
      <OkutSecici etiket="Teslim yeri" bos="Yer seçin" secenekler={secenekler} deger={value} sec={onChange} />
      {value !== rotada && (
        <span className="tc-stok-not tc-stok-bilgi-uyari" role="status"><Simge ad="alert" /> Rota dışı yer: rotada sonraki OP {sonraki.opNo} {sonraki.ad}. Teslim yine açılır; etikete seçtiğiniz yer basılır.</span>
      )}
    </>
  );
}

// 2920 a: burada üretilen ve rotası belli satırlar tek dokunuşla sonraki istasyona gider; her satır ayrı teslim kaydıdır (satır
// düğmesiyle aynı uç ve gövde). Yalnız üretim kökenli satır: depodan gelen statüsüz girdi sunucuda "son işlenmiş hâl" sayılır
// (stok kurallar.ts sonrakiIstasyon) ve işlenmeden sonraki istasyona giderdi. Onay isteyen ya da reddedilen satır sepette kalır,
// nedeniyle listelenir ve satırın kendi düğmesiyle gönderilir; satır gidince listeden düşer. Tek satırda satır düğmesi yeter.
const satirAdi = (x: IstasyonSepetiSatiri): string => x.ad ?? x.kod ?? `Malzeme #${x.malzemeId}`;
export const rotadaGidenler = (satirlar: readonly IstasyonSepetiSatiri[]): IstasyonSepetiSatiri[] =>
  satirlar.filter((x) => x.sonraki !== null && x.koken === 'uretim' && Number(x.miktar) > 0 && teslimeUygun(x));

export function RotayaGoreGonder({ istasyonId, satirlar, suruyor }: {
  istasyonId: number; satirlar: readonly IstasyonSepetiSatiri[]; suruyor?: (s: boolean) => void;
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [kalanlar, setKalanlar] = useState<{ anahtar: string; metin: string }[]>([]);
  const gidenler = rotadaGidenler(satirlar);
  // Satırdan gönderilen ya da başka yoldan giden satır sepette serbest miktarı kalmayınca listeden düşer.
  const duranlar = new Set(satirlar.filter((x) => Number(x.miktar) > 0).map(satirAnahtari));
  const gorunenKalanlar = kalanlar.filter((k) => duranlar.has(k.anahtar));
  const etiketle = useTeslimEtiketi();
  // 4404: her teslim ayrı malzeme etiketidir; bütün etiketler tek iletide söylenir.
  const gonder = useMutation({
    mutationFn: async () => {
      let giden = 0;
      const teslimler: Teslim[] = [];
      const kalan: { anahtar: string; metin: string }[] = [];
      for (const x of gidenler) {
        const g: TeslimGonderGovdesi = {
          malzemeId: x.malzemeId, miktar: x.miktar, partiId: x.partiId, statuId: x.statuId, kaynak: { istasyonId }, hedef: { istasyonId: x.sonraki!.istasyonId },
          not: null, kaynakKimligi: yeniKimlik(), ...(x.rezervPayi === true ? { uretimEmriId: x.uretimEmriId } : {}), ...kaliteGovdesi(x),
        };
        try { teslimler.push(...cevaptakiTeslimler(await korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g))); giden += 1; } catch (h) {
          const onayli = h instanceof ApiHatasi && h.govde.kod === 'ONAY_GEREKLI';
          kalan.push({ anahtar: satirAnahtari(x), metin: `${satirAdi(x)}: ${onayli ? 'onay istiyor, satırdan gönderin' : hataMetni(h)}` });
        }
      }
      return { giden, kalan, teslimler };
    },
    onSuccess: ({ giden, kalan, teslimler }) => {
      setKalanlar(kalan);
      etiketle(teslimler, {
        on: `${giden} satır rotadaki sonraki istasyona gönderildi.`,
        ...(kalan.length === 0 ? {} : { son: `${kalan.length} satır sepette kaldı.`, hata: true }),
      });
    },
    onError: (h) => bildir('hata', hataMetni(h)),
    onMutate: () => suruyor?.(true),
    onSettled: () => { suruyor?.(false); return istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }); },
  });
  if (gidenler.length < 2 && gorunenKalanlar.length === 0) return null;
  return (
    <>
      {gidenler.length >= 2 && (
        <div className="tc-stok-dugmeler">
          <Dugme tur="birincil" simge="upload" yukleniyor={gonder.isPending} onClick={() => gonder.mutate()}>Rotaya göre gönder ({gidenler.length} satır)</Dugme>
        </div>
      )}
      {gorunenKalanlar.length > 0 && (
        <div className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">
          <ul aria-label="Sepette kalanlar">{gorunenKalanlar.map((k) => <li key={k.anahtar}>{k.metin}</li>)}</ul>
        </div>
      )}
    </>
  );
}
