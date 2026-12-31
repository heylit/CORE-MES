import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../ortak/veri/api.ts';
import type {
  GelecekSepetCevabi, IstasyonSepetiCevabi, IstasyonSepetiSatiri, SepettenCekGovdesi, Teslim, TeslimAlGovdesi, TeslimCevabi, TeslimGonderGovdesi,
  TeslimKutusuCevabi, TeslimReddetGovdesi, TeslimYeri,
} from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Girdi, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { OkutSecici, type OkutSecenegi } from './OkutSecici.tsx';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { zamanMetni } from './gorunum.ts';
import { hataliAdi, kaliteAdi, KaliteRozeti, korumaliPost, useIslem, useIzleyenGirdi, useStokKomutu } from './ortak.tsx';
import { adetGirdisi, adetMetni, adetSayisi, kutuAdi, stokMiktari } from './parca-adedi.ts';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { cevaptakiTeslimler, useTeslimEtiketi } from './teslim-etiketi.tsx';
import { isMetni, type KontrolIsi } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';
import { urunSatiri, useAraStok } from './statu.ts';
import { AraStokRozeti, StatuGosterimi } from './ara-stok.tsx';
import { HaritadaGoster } from '../atolye/disari.ts';
import { FasonBirakma, FasonBirakmaPenceresi, type FasonIslemi } from './FasonBirakma.tsx';
import { birakilir, degerinYeri, DEPODA_NOTU, satirinYerleri, sonAdimMi, sonAdimSecenekleri, sonAdimYeriAdi, tekYer, YER_YOK, type SonAdimSatiri } from './son-adim-yeri.ts';
import { TeslimSatiri } from './TeslimSatiri.tsx';
import { teslimsizEtiketlenir, UretimEtiketiEylemi } from './uretim-etiketi.tsx';
import { fasonAdimi, fasonaHazir, kaliteGovdesi, satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';
import { kisiMetni, parcasi } from './malzeme-takibi.ts';
import { MalzemeSatiri } from './MalzemeSatiri.tsx';

// Malzeme · Teslim panelinin ve terminalin iki sepetinin (745) ortak satırları: gelen teslim, önceki istasyonda bekleyen, istasyonda duran.
const yeniKimlik = yeniIstekKimligi;

// Kontrol kutusunun satırı ile toplu almanın yazdığı komut aynı yerden kurulur; gösterilen sayı yazılan sayıdır.
const alEki = ({ takip }: Teslim): string | null => {
  if (!takip) return null;
  const { t } = takip, p = parcasi(takip);
  return [p?.op ?? t.op, p?.lot && `Lot ${p.lot}`, t.isteyen === null ? 'İsteksiz gönderildi' : t.isteyen.ben ? 'Siz istediniz' : `İsteyen ${t.isteyen.ad}`, p?.goturen && `Götüren ${kisiMetni(p.goturen)}`].filter(Boolean).join(' · ');
};
export const teslimAlIsi = (t: Teslim, alinan: string, yaz: (g: TeslimAlGovdesi) => Promise<unknown> = (g) => korumaliPost(`/stok/teslimler/${t.id}/teslim-al`, g)): KontrolIsi => ({
  anahtar: `t${t.id}`, ad: hataliAdi(t) ?? [t.malzemeAd ?? t.no, kaliteAdi(t.kaliteDurumu)].filter(Boolean).join(' · '), is: isMetni(t), miktar: adetMetni(alinan, t), nereden: t.kaynak.ad ?? t.kaynak.kod, nereye: t.hedef.ad ?? t.hedef.kod, imza: t.miktar,
  hedefYer: t.hedef.istasyonId == null ? { konumId: t.hedef.konumId } : { istasyonId: t.hedef.istasyonId },
  ekBilgi: alEki(t), not: alinan === t.miktar ? null : `Gönderilen ${adetMetni(t.miktar, t)}`, yaz: (_kimlik, ek) => yaz({ surum: t.surum, alinan, ...ek }), ...(t.hataliKaydiId === undefined ? {} : { hatali: true, bolunmez: t.hataliLotNo }),
});

// 545 T4: çoğu teslim tam gelir; tek dokunuş gönderilen miktarı alır. 4404 k1: "Sayıyı düzelt" saydığı adedi açar; azı eksik alımdır (kalan
// gönderende kalır), fazlası uyarıyla alınır: gönderenin yerinde serbestse düşülür ve gönderene bildirilir, değilse sunucu almaz.
// bitti: teslim alındı ya da reddedildi (4404 D4: okutma sonucu kapanır, ikinci dokunuş eski sürümle gitmez).
// sade (4562): Okut > Bana gelen terminal kartı: ad ve adet, tek durum satırı, büyük "Teslim al"; düzelt ve reddet simgedir.
export function GelenTeslim({ t, bitti, sade = false }: { t: Teslim; bitti?: () => void; sade?: boolean }) {
  const [alinan, setAlinan] = useIzleyenGirdi(adetGirdisi(t.miktar, t));
  const [duzeltAcik, setDuzeltAcik] = useState(false);
  const [redAcik, setRedAcik] = useState(false);
  const [neden, setNeden] = useState('');
  const al = useStokKomutu((g: TeslimAlGovdesi) => korumaliPost(`/stok/teslimler/${t.id}/teslim-al`, g), `${t.no} teslim alındı.`, bitti);
  const red = useStokKomutu((g: TeslimReddetGovdesi) => korumaliPost(`/stok/teslimler/${t.id}/reddet`, g), `${t.no} reddedildi.`, bitti);
  const sayilan = stokMiktari(alinan, t.miktar, t);
  const fazla = alinan.trim() !== '' && Number.isFinite(Number(sayilan)) && Number(sayilan) > Number(t.miktar) ? Math.round((Number(sayilan) - Number(t.miktar)) * 1000) / 1000 : null;
  const duzeltilen = duzeltAcik && alinan.trim() !== '';
  const kontrol = useKontrol({ baslik: 'Teslim alıyor musunuz?', dugme: 'Teslim al', isler: [
    teslimAlIsi(t, duzeltilen ? sayilan : t.miktar, (g) => al.komut.mutateAsync({ ...g, ...(duzeltilen && fazla !== null ? { fazlaOnayi: true as const } : {}) })),
  ] });
  const formlar = (
    <>
      {duzeltAcik && (
        <div className="tc-stok-dugmeler">
          <Girdi etiket={kutuAdi('Sayılan', t)} inputMode="decimal" value={alinan} onChange={(o) => setAlinan(o.target.value)} />
          <Dugme tur="birincil" simge="check" yukleniyor={al.komut.isPending} disabled={alinan.trim() === ''}
            onClick={() => kontrol.sor()}>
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
    </>
  );
  if (sade && t.takip) {
    return (
      <>
        <MalzemeSatiri ek={t.takip} ad={hataliAdi(t) ?? undefined} ustu={<KaliteRozeti durum={t.kaliteDurumu} />}
          icerik={<><div className="tc-stok-dugmeler"><Dugme simge="edit" onClick={() => setDuzeltAcik((a) => !a)} aria-expanded={duzeltAcik}>Sayıyı düzelt</Dugme><Dugme simge="x" onClick={() => setRedAcik((a) => !a)} aria-expanded={redAcik}>Reddet</Dugme></div>{formlar}</>}>
          <Dugme tur="birincil" yukleniyor={al.komut.isPending} aria-label={`Teslim al, ${adetMetni(t.miktar, t)}`} onClick={() => { setDuzeltAcik(false); kontrol.sor([teslimAlIsi(t, t.miktar, (g) => al.komut.mutateAsync(g))]); }}>Teslim al</Dugme>
        </MalzemeSatiri>
        {kontrol.pencere}
        {al.onayPenceresi}
      </>
    );
  }
  return (
    <TeslimSatiri t={t} {...(sade ? { gelen: true } : {})}>
      <div className={sade ? 'tc-stok-terminal-eylem' : 'tc-stok-dugmeler'}>
        <Dugme tur={duzeltAcik ? 'ikincil' : 'birincil'} simge="check" yukleniyor={al.komut.isPending && !duzeltAcik} disabled={al.komut.isPending}
          {...(sade ? { 'aria-label': `Teslim al, ${adetMetni(t.miktar, t)}` } : {})}
          onClick={() => { setDuzeltAcik(false); kontrol.sor([teslimAlIsi(t, t.miktar, (g) => al.komut.mutateAsync(g))]); }}>{sade ? 'Teslim al' : `Teslim al, ${adetMetni(t.miktar, t)}`}</Dugme>
        <Dugme simge={sade ? 'edit' : undefined} {...(sade ? { 'aria-label': 'Sayıyı düzelt', title: 'Sayıyı düzelt' } : {})} onClick={() => setDuzeltAcik((a) => !a)} aria-expanded={duzeltAcik}>{sade ? null : 'Sayıyı düzelt'}</Dugme>
        <Dugme simge="x" {...(sade ? { 'aria-label': 'Reddet', title: 'Reddet' } : {})} onClick={() => setRedAcik((a) => !a)} aria-expanded={redAcik}>{sade ? null : 'Reddet'}</Dugme>
      </div>
      {formlar}
      {kontrol.pencere}
      {al.onayPenceresi}
    </TeslimSatiri>
  );
}

type GelecekSatiri = GelecekSepetCevabi['satirlar'][number];
export const cekGovdesi = (istasyonId: number, x: GelecekSatiri, miktar: string, kaynakKimligi: string): SepettenCekGovdesi => ({
  istasyonId, kaynakIstasyonId: x.kaynak.id, malzemeId: x.malzemeId, partiId: x.partiId, statuId: x.statuId, miktar, kaynakKimligi, uretimEmriId: x.uretimEmriId, ...kaliteGovdesi(x),
});
// Şartlı kabul edilmiş parça serbestinden ayrı satırdır; satırda ve kontrol kutusunda adının yanında yazar.
export const kaliteliAd = (x: Pick<IstasyonSepetiSatiri, 'ad' | 'kod' | 'malzemeId' | 'kaliteDurumu'>): string => [malzemeAdi(x), kaliteAdi(x.kaliteDurumu)].filter(Boolean).join(' · ');
export const oncekiAnahtari = (x: GelecekSatiri): string => `o${x.kaynak.id}-${satirAnahtari(x)}-${x.uretimEmriId ?? 0}`;
export const cekIsi = (x: GelecekSatiri, m: string, buradaki: string, yaz: (kimlik: string) => Promise<unknown>): KontrolIsi => ({
  anahtar: oncekiAnahtari(x), ad: kaliteliAd(x), is: isMetni(x), miktar: adetMetni(m, x), nereden: x.kaynak.ad, nereye: buradaki, imza: x.miktar,
  not: m === x.miktar ? null : `Orada ${adetMetni(x.miktar, x)} var`, yaz,
});
// Kontrol kutusunun "nereye"si: istasyonun adı kutudan okunur, okunamazsa yer yine söylenir.
export function useIstasyonAdi(istasyonId: number): string {
  const yetkili = useIslem('stok.istek');
  const kutu = useQuery({ queryKey: TESLIM_KUTUSU, queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu'), enabled: yetkili, retry: false });
  return [...(kutu.data?.istasyonlar ?? []), ...(kutu.data?.hedefIstasyonlar ?? [])].find((i) => i.id === istasyonId)?.ad ?? 'Bu istasyon';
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
  return {
    cek,
    cekGonder: (x: GelecekSatiri, m: string) => cek.komut.mutate(cekGovdesi(istasyonId, x, m, kimlik)),
    cekYaz: (x: GelecekSatiri, m: string, k: string) => cek.komut.mutateAsync(cekGovdesi(istasyonId, x, m, k)),
  };
}

// 1338 a (madde 4): gelen teslimle aynı kalıp; tek dokunuş tamamını alır, "Eksik geldi" miktar alanını açar.
export function OncekiSepetSatiri({ istasyonId, x, sade = false }: { istasyonId: number; x: GelecekSepetCevabi['satirlar'][number]; sade?: boolean }) {
  const [miktar, setMiktar, miktariBirak] = useIzleyenGirdi(adetGirdisi(x.miktar, x));
  const [eksikAcik, setEksikAcik] = useState(false);
  const { cek, cekYaz } = useOncekiCek(istasyonId, miktariBirak);
  const buradaki = useIstasyonAdi(istasyonId);
  const isi = (m: string) => cekIsi(x, m, buradaki, (k) => cekYaz(x, m, k));
  const kontrol = useKontrol({ baslik: 'Teslim alıyor musunuz?', dugme: 'Teslim al', isler: [isi(eksikAcik && miktar.trim() !== '' ? stokMiktari(miktar, x.miktar, x) : x.miktar)] });
  const tamaminiSor = () => { setEksikAcik(false); kontrol.sor([isi(x.miktar)]); };
  const eksikFormu = eksikAcik && (
    <div className="tc-stok-dugmeler">
      <Girdi etiket={x.birim === undefined ? 'Alınan miktar' : kutuAdi('Alınan', x)} inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} />
      <Dugme tur="birincil" simge="download" yukleniyor={cek.komut.isPending} disabled={miktar.trim() === ''} onClick={() => kontrol.sor()}>Bu miktarı al</Dugme>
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
            onClick={tamaminiSor}>Teslim al</Dugme>
          <Dugme simge="edit" aria-label="Eksik geldi" title="Eksik geldi" onClick={() => setEksikAcik((a) => !a)} aria-expanded={eksikAcik} />
        </div>
        {eksikFormu}
        {kontrol.pencere}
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
            onClick={tamaminiSor}>Teslim al, {adetMetni(x.miktar, x)}</Dugme>
          <Dugme onClick={() => setEksikAcik((a) => !a)} aria-expanded={eksikAcik}>Eksik geldi</Dugme>
        </div>
        {eksikAcik && (
          <div className="tc-stok-dugmeler">
            <Girdi etiket={x.birim === undefined ? 'Alınan miktar' : kutuAdi('Alınan', x)} inputMode="decimal" value={miktar} onChange={(o) => setMiktar(o.target.value)} />
            <Dugme tur="birincil" simge="download" yukleniyor={cek.komut.isPending} disabled={miktar.trim() === ''} onClick={() => kontrol.sor()}>Bu miktarı al</Dugme>
          </div>
        )}
      </div>
      {kontrol.pencere}
      {cek.onayPenceresi}
    </li>
  );
}

// 4565: aynı istasyondaki sonraki adım ve fason adım bu satırdan gönderilmez; ileti gerçek sonraki adımı OP no ve adıyla söyler, var
// olmayan bir düğmeyi göstermez. 5031: fasona gidecek uygun parçanın nerede bekleyeceği yazar; onu depo alır. dugmeli (5415): bırakma
// düğmeleri aynı satırdaysa yer onların yanında yazar, burada yinelenmez.
export function sonrakiYokIletisi(x: Pick<IstasyonSepetiSatiri, 'sonrakiYok' | 'sonrakiAdim' | 'koken' | 'miktar' | 'kaliteDurumu' | 'depoda'>, { dugmeli = false }: { dugmeli?: boolean } = {}): string | null {
  const adim = x.sonrakiAdim ? `OP ${x.sonrakiAdim.opNo}${x.sonrakiAdim.ad ? ` ${x.sonrakiAdim.ad}` : ''}` : null;
  switch (x.sonrakiYok) {
    case 'son-adim': return x.depoda === undefined ? 'Rotanın son adımı: sevkiyat alanına ya da depoya teslim edin.' : DEPODA_NOTU;
    case 'ayni-istasyon': return `Sonraki: ${adim ?? 'sonraki adım'}, aynı istasyonda. Teslim gerekmez; ${x.sonrakiAdim ? `OP ${x.sonrakiAdim.opNo}` : 'sonraki adımı'} bu istasyonda başlatın.`;
    case 'fason': {
      const f = fasonAdimi(x);
      const yer = !fasonaHazir(x) || (dugmeli && f !== null) ? '' : f?.birakilabilir === 0 ? ' Parça bırakıldı; depo teslim alacak.' : ' Parçayı istasyonun çıkış alanına bırakın; depo alacak.';
      return `Sıradaki: ${adim === null ? 'fason' : `${adim}, fason`}.${yer}`;
    }
    case 'rota-disi': case null: return null;
  }
}

// 4700: operatör saydığından az görürse farkın nerede olduğu yazılır.
// 5000: bitmiş ya da iptal edilmiş işin parçası neden burada: sonraki istasyonda almadan sayılmıştır, eksiği kalmıştır.
export const kapaliIsHali = (x: { kapaliIs?: 'bitti' | 'iptal' | undefined }): string | null =>
  (x.kapaliIs === undefined ? null : `${x.kapaliIs === 'bitti' ? 'bitti' : 'iptal edildi'}, eksiği var`);
export const kapaliIsNotu = (x: { kapaliIs?: 'bitti' | 'iptal' | undefined }): string | null =>
  (x.kapaliIs === undefined ? null : `Bu iş ${x.kapaliIs === 'bitti' ? 'bitti' : 'iptal edildi'} ama eksiği kaldı; bu parça onu kapatır.`);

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
const SEVKIYATA_TASI = 'Sevkiyat alanına taşı';
const malzemeAdi = (x: Pick<IstasyonSepetiSatiri, 'ad' | 'kod' | 'malzemeId'>): string => x.ad ?? x.kod ?? `Malzeme #${x.malzemeId}`;
// yalnizEtiket (5415): terminalin Etiketler penceresinde fasona gidecek parça bırakılmaz, yalnız etiketi basılır.
export function SepetSatiri({ istasyonId, x, emirli = false, kilitli = false, sade = false, yalnizEtiket = false }: {
  istasyonId: number; x: IstasyonSepetiSatiri; emirler: IstasyonSepetiCevabi['emirler']; emirli?: boolean; kilitli?: boolean; sade?: boolean; yalnizEtiket?: boolean;
}) {
  const a = useAraStok()(x.statuId);
  // Ara stok (statülü): başlık ham malzeme, rozet biten adım, altta "<ürün> için · emir" (4660 kart 2, b). Statüsüz emirli satır
  // 4652 D3 gibi ürünle başlar, ham malzeme ve emir altta.
  const baslik = a === null ? x.urunAd ?? malzemeAdi(x) : malzemeAdi(x);
  const urunAlti = a !== null
    ? <AraStokRozeti a={a} alt={urunSatiri(a, x.urunAd ?? a.urun, x.emirNo)} />
    : x.urunAd !== undefined && <span className="tc-stok-kart-alt">{`ham: ${[malzemeAdi(x), x.emirNo].filter(Boolean).join(' · ')}`}</span>;
  const kartiSoyle = useAcilanKartBildirimi('gidiyor');
  const etiketle = useTeslimEtiketi();
  const [adet, setAdet, adediBirak] = useIzleyenGirdi(adetGirdisi(x.miktar, x));
  const kutu = useKutu();
  const yerler = satirinYerleri(kutu, x);
  const [yer, setYer, yeriBirak] = useIzleyenGirdi(x.sonraki ? yerDegeri({ istasyonId: x.sonraki.istasyonId }) : tekYer(yerler));
  // Emirli gönderim emrin kartını açabilir (2931 a); açılan kart cevapta gelir. Başarı iletisi etiketin iletisidir.
  const gonder = useStokKomutu(async (g: TeslimGonderGovdesi) => {
    const c = await korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g);
    kartiSoyle(c.acilanKartlar);
    etiketle(cevaptakiTeslimler(c));
    return c;
  }, null, adediBirak);
  // 4475 D7: son adımdan çıkan parça da etiketle gider. 5440: depodaki parça teslim istemez, yalnız istenirse sevkiyat alanına taşınır.
  const sonAdim = sonAdimMi(x);
  const depoda = x.depoda !== undefined;
  const yersiz = sonAdim && !depoda && kutu !== undefined && yerler.length === 0;
  const fasonaGiden = fasonAdimi(x);
  const fason = yalnizEtiket ? null : fasonaGiden;
  const not = sonrakiYokIletisi(x, { dugmeli: fason !== null });
  const baskaYer = baskaYerIletisi(x);
  const kapali = kapaliIsNotu(x);
  const [fasonIslemi, setFasonIslemi] = useState<FasonIslemi | null>(null);
  const birakma = fason !== null && <FasonBirakma istasyonId={istasyonId} x={x} f={fason} kilitli={kilitli} ac={setFasonIslemi} />;
  const etiket = teslimsizEtiketlenir(x) && (fason === null || (x.sonEtiketId !== undefined && Number(x.etiketlenen ?? '0') > 0)) && <UretimEtiketiEylemi istasyonId={istasyonId} x={x} kilitli={kilitli} yalnizYeniden={fason !== null} />;
  const fasonPenceresi = fasonIslemi !== null && <FasonBirakmaPenceresi islem={fasonIslemi} kapat={() => { setFasonIslemi(null); }} />;
  const serbestVar = Number(x.miktar) > 0;
  const hedef = yerCoz(yer);
  const [degistir, setDegistir] = useState(false);
  const buradaki = useIstasyonAdi(istasyonId);
  const hedefAdi = yerAdi(kutu, yer, x);
  const giden = adet === adetGirdisi(x.miktar, x) ? x.miktar : stokMiktari(adet, x.miktar, x);
  const kontrol = useKontrol({ baslik: 'Gönderiyor musunuz?', dugme: depoda ? 'Etiket bas ve taşı' : 'Etiket bas ve teslim et', isler: hedef === null ? [] : [{
    ...gonderIsi(x, giden, buradaki, hedefAdi),
    yaz: (kaynakKimligi) => gonder.komut.mutateAsync({
      malzemeId: x.malzemeId, miktar: giden, partiId: x.partiId, statuId: x.statuId, kaynak: { istasyonId }, hedef,
      not: null, kaynakKimligi, ...(emirli || sonAdim || x.rezervPayi === true ? { uretimEmriId: x.uretimEmriId } : {}), ...kaliteGovdesi(x),
      ...(birakilir(degerinYeri(yerler, yer)) ? { birak: true } : {}),
    }),
  }] });
  const gonderTikla = () => { if (hedef !== null) kontrol.sor(); };
  const [tasi, setTasi] = useState(false);
  const gonderilebilir = (depoda ? yerler.length > 0 : x.sonraki !== null || (sonAdim && !yersiz)) && serbestVar && x.koken === 'uretim' && teslimeUygun(x);
  const tasinir = depoda && gonderilebilir && !tasi;
  const yersizNotu = yersiz && serbestVar && x.koken === 'uretim' && teslimeUygun(x) && <span className="tc-stok-not tc-stok-bilgi-uyari" role="status"><Simge ad="alert" /> {YER_YOK}</span>;
  // sade (4489): Okut > Elimdekiler kartı; terminal sepetleri bugünkü satırı kullanır.
  if (!sade) {
    return (
      <li className="tc-stok-is tc-stok-teslim-satir">
        <div>
          <strong>{baslik} · {adetMetni(x.miktar, x)} <KaliteRozeti durum={x.kaliteDurumu} /></strong>
          {urunAlti}
          {a === null ? <span><StatuGosterimi statuId={x.statuId} />{x.partiEtiketi ? ` · ${x.partiEtiketi}` : ''}</span> : x.partiEtiketi && <span className="tc-stok-mono">{x.partiEtiketi}</span>}
          {baskaYer && <span className="tc-stok-not">{baskaYer}</span>}
          {kapali && <span className="tc-stok-not">{kapali}</span>}
          {Number(x.yolda) > 0 && <span>{adetMetni(x.yolda, x)} yolda; alan onaylayınca düşer</span>}
          {x.getiren && <span>{x.getiren}{x.gelis ? ` · ${zamanMetni(x.gelis)}` : ''}</span>}
          {gonderilebilir && !tasinir && (
            <div className="tc-stok-dugmeler tc-stok-eylem-sar">
              <TeslimYeriSecimi istasyonId={istasyonId} x={x} value={yer} onChange={setYer} />
              <Girdi etiket={kutuAdi('Teslim edilecek', x)} inputMode="decimal" value={adet} onChange={(o) => setAdet(o.target.value)} />
              <Dugme tur="birincil" simge="tag" disabled={kilitli || hedef === null || adet.trim() === ''} yukleniyor={gonder.komut.isPending} onClick={gonderTikla}>{depoda ? 'Etiket bas ve taşı' : 'Etiket bas ve teslim et'}</Dugme>
            </div>
          )}
          {tasinir && <div className="tc-stok-dugmeler"><Dugme simge="pallet" onClick={() => setTasi(true)}>{SEVKIYATA_TASI}</Dugme></div>}
          {yersizNotu}
          {x.koken === 'teslim' && serbestVar ? <span className="tc-stok-not">Teslim alındı; burada işlenince teslim edilir.</span> : not && <span className="tc-stok-not">{not}</span>}
          {birakma}
          {etiket}
        </div>
        {fasonPenceresi}
        {kontrol.pencere}
        {gonder.onayPenceresi}
      </li>
    );
  }
  // Son adımda rotadaki yer yoktur: yer seçimi baştan açıktır, Değiştir/Vazgeç gerekmez.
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
      {kapali && <span>{kapali}</span>}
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
  const eylem = tasinir ? <div className="tc-stok-kart-eylem"><Dugme tur="ikincil" simge="pallet" onClick={() => setTasi(true)}>{SEVKIYATA_TASI}</Dugme></div> : gonderilebilir && (
    <div className="tc-stok-kart-eylem">
      <Dugme tur="birincil" simge="tag" disabled={kilitli || hedef === null || adet.trim() === ''} yukleniyor={gonder.komut.isPending} onClick={gonderTikla}>
        {depoda ? 'Etiket bas ve taşı' : 'Etiket bas ve teslim et'}
      </Dugme>
      {x.sonraki !== null && (degistir
        ? <Dugme tur="ikincil" simge="x" onClick={() => { setDegistir(false); adediBirak(); yeriBirak(); }}>Vazgeç</Dugme>
        : <Dugme tur="ikincil" simge="edit" aria-label="Adet ya da yeri değiştir" onClick={() => setDegistir(true)}>Değiştir</Dugme>)}
      {secimAcik && (
        <div className="tc-stok-dugmeler tc-stok-eylem-sar">
          <TeslimYeriSecimi istasyonId={istasyonId} x={x} value={yer} onChange={setYer} />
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
      {yersizNotu}
      {eylem}
      {birakma && <div className="tc-stok-kart-eylem">{birakma}</div>}
      {fason === null && fasonaGiden?.cikisAlani === true && <HaritadaGoster yer={{ cikisIstasyonId: istasyonId }}>Çıkış alanını haritada göster</HaritadaGoster>}
      {etiket && <div className="tc-stok-kart-eylem">{etiket}</div>}
      <details className="tc-stok-kart-ayrinti"><summary>Ayrıntı</summary>{ayrinti}</details>
      {fasonPenceresi}
      {kontrol.pencere}
        {gonder.onayPenceresi}
    </li>
  );
}

export const gonderIsi = (x: IstasyonSepetiSatiri, miktar: string, nereden: string, nereye: string): Omit<KontrolIsi, 'yaz'> => ({
  anahtar: sepetSatiriAnahtari(x), ad: kaliteliAd(x), is: isMetni(x), miktar: adetMetni(miktar, x), nereden, nereye, imza: x.miktar,
  not: miktar === x.miktar ? null : `Burada ${adetMetni(x.miktar, x)} var`,
});

export const yerDegeri = (y: TeslimYeri): string => ('istasyonId' in y ? `i:${y.istasyonId}` : `k:${y.konumId}`);
export function yerCoz(deger: string): TeslimYeri | null {
  const m = /^([ik]):(\d+)$/.exec(deger);
  if (!m) return null;
  return m[1] === 'i' ? { istasyonId: Number(m[2]) } : { konumId: Number(m[2]) };
}

// x null: parça geri veriliyor, rotadaki yeri yoktur.
export function yerAdi(kutu: TeslimKutusuCevabi | undefined, deger: string, x: SonAdimSatiri | null): string {
  const y = yerCoz(deger), sonraki = x?.sonraki;
  if (y === null) return '';
  const sonYer = x === null ? undefined : degerinYeri(satirinYerleri(kutu, x), deger);
  if (sonYer !== undefined) return sonAdimYeriAdi(sonYer);
  if ('istasyonId' in y) return y.istasyonId === sonraki?.istasyonId ? sonraki.ad : kutu?.hedefIstasyonlar.find((i) => i.id === y.istasyonId)?.ad ?? 'Seçilen istasyon';
  const k = [...(kutu?.depoKonumlari ?? []), ...(kutu?.araAlanlar ?? [])].find((i) => i.id === y.konumId);
  return k?.ad ?? k?.kod ?? 'Seçilen yer';
}
function useKutu(): TeslimKutusuCevabi | undefined {
  const yetkili = useIslem('stok.istek');
  return useQuery({ queryKey: TESLIM_KUTUSU, queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu'), enabled: yetkili, retry: false }).data;
}

// 4404: seçenekler teslim kutusunun hedefleridir (bugünkü Teslim et'in listesi: aktif istasyonlar, ara alanlar, depo); gerisini sunucu
// denetler. Kutu okunamazsa yalnız rotadaki sonraki istasyon kalır. Rota dışı yer engellenmez (Uyarıyla geç): satır altında söylenir ve
// etikette SONRAKİ olarak seçilen yer basılır.
// x null: parça geri veriliyor; yer depo ya da ara alandır.
export function TeslimYeriSecimi({ istasyonId, x, value, onChange }: {
  istasyonId: number; x: SonAdimSatiri | null; value: string; onChange: (deger: string) => void;
}) {
  const kutu = useKutu();
  if (x !== null && sonAdimMi(x)) return <OkutSecici etiket="Teslim yeri" bos="Yer seçin" secenekler={sonAdimSecenekleri(satirinYerleri(kutu, x))} deger={value} sec={onChange} />;
  const sonraki = x?.sonraki ?? null;
  const depolar: OkutSecenegi[] = (kutu?.depoKonumlari ?? []).map((k) => ({ deger: yerDegeri({ konumId: k.id }), grup: 'Depo', baslik: k.ad ?? k.kod, alt: k.ad ? k.kod : null }));
  const aralar: OkutSecenegi[] = (kutu?.araAlanlar ?? []).map((k) => ({ deger: yerDegeri({ konumId: k.id }), grup: 'Ara alan', baslik: k.ad ?? k.kod, alt: k.ad ? k.kod : null }));
  if (sonraki === null) return <OkutSecici etiket="Teslim yeri" bos="Depo seçin" secenekler={[...depolar, ...aralar]} deger={value} sec={onChange} />;
  const rotada = yerDegeri({ istasyonId: sonraki.istasyonId });
  const secenekler: OkutSecenegi[] = [
    { deger: rotada, grup: 'Rotada sonraki', baslik: sonraki.ad, alt: `OP ${sonraki.opNo}` },
    ...(kutu?.hedefIstasyonlar ?? []).filter((i) => i.id !== istasyonId && i.id !== sonraki.istasyonId)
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

// 2920 a: burada üretilen ve rotası belli satırlar birlikte sonraki istasyona gider; her satır ayrı teslim kaydıdır (satır düğmesiyle aynı
// uç ve gövde). Yalnız üretim kökenli satır: depodan gelen statüsüz girdi sunucuda "son işlenmiş hâl" sayılır (stok kurallar.ts
// sonrakiIstasyon) ve işlenmeden sonraki istasyona giderdi. Reddedilen ya da onay isteyen satır sepette ve kutuda nedeniyle kalır.
export const sepetSatiriAnahtari = (x: IstasyonSepetiSatiri): string => `${satirAnahtari(x)}-${x.uretimEmriId ?? 0}`;
export const rotadaGidenler = (satirlar: readonly IstasyonSepetiSatiri[]): IstasyonSepetiSatiri[] =>
  satirlar.filter((x) => x.sonraki !== null && x.koken === 'uretim' && Number(x.miktar) > 0 && teslimeUygun(x));
// Etiketler toplu işin sonunda tek iletide basılsın diye teslimler `biriktir`e verilir.
export const rotayaGonderIsi = (istasyonId: number, x: IstasyonSepetiSatiri, buradaki: string, biriktir: (t: Teslim[]) => void): KontrolIsi => ({
  ...gonderIsi(x, x.miktar, buradaki, x.sonraki!.ad),
  yaz: async (kaynakKimligi) => {
    const g: TeslimGonderGovdesi = {
      malzemeId: x.malzemeId, miktar: x.miktar, partiId: x.partiId, statuId: x.statuId, kaynak: { istasyonId }, hedef: { istasyonId: x.sonraki!.istasyonId },
      not: null, kaynakKimligi, ...(x.rezervPayi === true ? { uretimEmriId: x.uretimEmriId } : {}), ...kaliteGovdesi(x),
    };
    biriktir(cevaptakiTeslimler(await korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g)));
  },
});

export function RotayaGoreGonder({ istasyonId, satirlar, suruyor }: {
  istasyonId: number; satirlar: readonly IstasyonSepetiSatiri[]; suruyor?: (s: boolean) => void;
}) {
  const gidenler = rotadaGidenler(satirlar);
  const buradaki = useIstasyonAdi(istasyonId);
  const etiketle = useTeslimEtiketi();
  const teslimler = useRef<Teslim[]>([]);
  // 4404: her teslim ayrı malzeme etiketidir; bütün etiketler tek iletide söylenir.
  const kontrol = useKontrol({
    baslik: 'Hepsini gönderiyor musunuz?', dugme: 'Etiket bas ve teslim et', isler: gidenler.map((x) => rotayaGonderIsi(istasyonId, x, buradaki, (t) => { teslimler.current.push(...t); })),
    bitti: (n) => { etiketle(teslimler.current, { on: `${n} satır rotadaki sonraki istasyona gönderildi.` }); teslimler.current = []; },
  });
  useEffect(() => { suruyor?.(kontrol.suruyor); }, [kontrol.suruyor, suruyor]);
  if (gidenler.length < 2 && !kontrol.pencere) return null;
  return (
    <>
      {gidenler.length >= 2 && (
        <div className="tc-stok-dugmeler">
          <Dugme tur="birincil" simge="upload" yukleniyor={kontrol.suruyor} onClick={() => kontrol.sor()}>Rotaya göre gönder ({gidenler.length} satır)</Dugme>
        </div>
      )}
      {kontrol.pencere}
    </>
  );
}
