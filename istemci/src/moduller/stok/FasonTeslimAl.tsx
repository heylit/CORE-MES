import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FasonTasiCevabi, FasonTasimaCevabi, FasonTeslimAlGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, KodOkuyucu, Pencere, Rozet, Secim, useBildirim, useOkutmaGecmisi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { HaritadaGoster } from '../atolye/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { birakmaMetni } from './FasonBirakma.tsx';
import { type Birakma, EKSIK_NEDENLERI, okutulanBirakmalar, okutulanParca } from './fason-teslim-kurallar.ts';
import { zamanMetni } from './gorunum.ts';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';
import { alanMetni, alanSecenegi } from './sevkiyat-alani-metni.ts';
import { useTeslimEtiketi } from './teslim-etiketi.tsx';

const secenek = (b: Birakma): string => `${b.yerAd} · ${String(b.adet)} adet · ${b.hedef === null ? 'çıkış alanında' : 'sevkiyat alanına götürüldü'} · ${zamanMetni(b.zaman)}`;

// 5415: depo, operatörün bıraktığı ya da götürdüğü parçayı etiketini okutup gördüğü adetle teslim alır. Etiket okunmuyorsa elle seçer; elle
// alındığı kayda yazılır. Eksik alınanın kalanı operatörde açık kalır, nedeni zorunludur.
// konumId: depocunun okuttuğu parçanın yeri; o yerin bırakmasıyla açılır, başka yerinki kendiliğinden seçilmez.
// okutulanKod: pencereden önce okutulan etiket; bırakmaya uyuyorsa ikinci kez okutulmaz.
export function FasonTeslimAlPenceresi({ isEmriId, konumId, okutulanKod, kapat }: { isEmriId: number; konumId?: number; okutulanKod?: string; kapat: () => void }) {
  const b = useQuery({ queryKey: anahtarlar.ayrinti('fason-tasima', isEmriId), queryFn: () => api.get<FasonTasimaCevabi>(`/stok/fason-adimlari/${String(isEmriId)}/tasima`) });
  const [secilen, setSecilen] = useState<number | null>(null);
  const [okutulan, setOkutulan] = useState<number | null>(null);
  // Okutulan etiketlerin lotları: eksik alınınca önce bunlardan düşer.
  const [parcalar, setParcalar] = useState<string[]>([]);
  const [adet, setAdet] = useState<string | null>(null);
  const [neden, setNeden] = useState('');
  const [alan, setAlan] = useState<string | null>(null);
  const [kaynakKimligi, setKaynakKimligi] = useState(() => yeniIstekKimligi());
  const gecmis = useOkutmaGecmisi();
  const { bildir } = useBildirim();
  const etiketle = useTeslimEtiketi();
  const yazilan = useRef<FasonTasiCevabi | null>(null);
  const d = b.data;
  const birakmalar = d?.birakmalar.filter((x) => x.alinir) ?? [];
  // Tek bırakma kendiliğinden seçilir; kişi bir şey yazınca seçim sabitlenir. Sabitlenen kalkarsa öteki kendiliğinden seçilmez: kişi görmediği
  // yerin parçasını alırdı.
  const buradakiler = konumId === undefined ? birakmalar : birakmalar.filter((y) => y.konumId === konumId);
  const x = secilen === null ? (buradakiler.length === 1 ? buradakiler[0] : undefined) : birakmalar.find((y) => y.id === secilen);
  const sabitle = () => { if (x !== undefined) setSecilen(x.id); };
  const { komut, onayPenceresi } = useStokKomutu(
    ({ id, ...g }: FasonTeslimAlGovdesi & { id: number }) => korumaliPost<FasonTasiCevabi>(`/stok/fason-devirleri/${String(id)}/teslim-al`, g).then((c) => { yazilan.current = c; return c; })
      // Reddedilince kişinin gördüğü adet durur: kendiliğinden bırakılanın tamamına dönerse ikinci basış görülmeyen parçayı alırdı.
      .catch((h: unknown) => { setAdet(String(g.alinan)); void b.refetch(); throw h; }),
    null, () => {
      const teslimler = yazilan.current?.teslimler ?? [];
      if (teslimler.length === 0) bildir('uyari', 'Parça alınmadı; nedeniyle kaydedildi, sorumlusu operatör.');
      else { bildir('tamam', 'Parça teslim alındı, sevkiyat alanında.'); etiketle(teslimler); }
      kapat();
    });
  // Başka bırakma yeni istektir: cevabı kaybolan ilk isteğin kimliğiyle gitse sunucu ilkinin sonucunu geri verirdi.
  const sec = (id: number) => { setKaynakKimligi(yeniIstekKimligi()); setSecilen(id); setAdet(null); setNeden(''); setAlan(null); };
  const okundu = (kod: string) => {
    if (d === undefined) return;
    const l = okutulanBirakmalar(kod, { ...d, birakmalar });
    if (l.length === 0) { gecmis.bildir(kod, 'hata', 'Bu işin etiketi değil.'); return; }
    const y = l.length === 1 ? l[0]! : l.find((z) => z.id === x?.id);
    if (y === undefined) { gecmis.bildir(kod, 'uyari', 'Bu etiket birden çok bırakmaya uyuyor; aşağıdan hangisi olduğunu seçip yeniden okutun.'); return; }
    if (y.id === x?.id) sabitle(); else sec(y.id);
    setOkutulan(y.id);
    const parca = okutulanParca(kod, y);
    if (parca !== null) setParcalar((l) => (l.includes(parca) ? l : [...l, parca]));
    gecmis.bildir(kod, 'tamam', `Etiket doğru: ${String(y.adet)} adet, ${y.yerAd}.`);
  };
  const ilkKod = useRef(okutulanKod);
  useEffect(() => {
    const kod = ilkKod.current;
    if (d === undefined || kod === undefined) return;
    ilkKod.current = undefined;
    if (okutulanBirakmalar(kod, { ...d, birakmalar }).length === 1) okundu(kod);
  }, [d]);
  const girilen = adet ?? (x === undefined ? '' : String(x.adet));
  const alinan = /^\d+$/.test(girilen.trim()) ? Number(girilen) : null;
  const fazla = x !== undefined && alinan !== null && alinan > x.adet;
  const eksik = x !== undefined && alinan !== null && alinan < x.adet;
  const onerilen = d?.alanlar.find((a) => a.konumId === x?.hedef?.konumId) ?? (d?.alanlar.length === 1 ? d.alanlar[0] : undefined);
  const hedef = alan ?? (onerilen === undefined ? '' : String(onerilen.konumId));
  const hedefAlani = d?.alanlar.find((a) => String(a.konumId) === hedef);
  const okutuldu = x !== undefined && okutulan === x.id;
  const okutulanlar = x === undefined ? [] : parcalar.filter((p) => x.lotlar.includes(p) || x.etiketler.includes(p));
  // Adet alanı açılışta ekranın altında kalır; ne kadar ve nasıl alındığını düğme söyler.
  const soz = x === undefined ? 'Teslim al' : alinan === 0 ? 'Alınamadığını kaydet' : alinan === null || fazla ? 'Teslim al' : okutuldu ? `${String(alinan)} adet teslim al` : `${String(alinan)} adedi elle al`;
  const engel = !d ? null
    : birakmalar.length === 0 ? 'Teslim alınacak parça kalmadı; az önce alınmış ya da geri çekilmiş olabilir.'
    : d.alanlar.length === 0 ? 'Teslim alınamaz: Fabrika Haritası’nda çizili sevkiyat alanı yok.' : null;
  return (
    <Pencere acik kapat={kapat} baslik={d ? `Teslim al: ${d.emirNo}` : 'Teslim al'} tur="yan"
      alt={<Dugme tur="birincil" simge="check" disabled={engel !== null || x === undefined || alinan === null || fazla || hedef === '' || (eksik && neden === '')} yukleniyor={komut.isPending}
        onClick={() => {
          sabitle();
          if (x !== undefined && alinan !== null) komut.mutate({ id: x.id, alinan, gorulenKalan: x.adet, neden: eksik ? neden : null, okutuldu, okutulanlar, hedefKonumId: Number(hedef), kaynakKimligi });
        }}>{engel === null ? soz : 'Teslim al'}</Dugme>}>
      {b.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(b.error)} yenile={() => void b.refetch()} />
        : !d ? <DurumKutusu durum="yukleniyor" />
        : (
          <div className="tc-stok-form">
            <dl className="tc-stok-okunan-liste">
              <div><dt>Fason</dt><dd>OP {d.opNo}{d.adim === null ? '' : ` ${d.adim}`}</dd></div>
              <div><dt>Firma</dt><dd>{d.firmaAd ?? 'Seçilmedi'}</dd></div>
            </dl>
            {engel !== null ? <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{engel}</p> : <>
              <KodOkuyucu dokunmatikteOdakYok okundu={okundu} geribildirim={gecmis} ipucu="Parçanın etiketini okutun; okunmuyorsa numarasını yazın." />
              {secilen !== null && x === undefined && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Seçtiğiniz parça az önce alınmış ya da geri çekilmiş. Hangisini aldığınızı yeniden seçin.</p>}
              {(birakmalar.length > 1 || x === undefined) && <Secim etiket="Hangi parça" value={x === undefined ? '' : String(x.id)} onChange={(e) => { if (e.target.value !== '') sec(Number(e.target.value)); }}
                secenekler={[...(x === undefined ? [{ deger: '', baslik: 'Etiketi okutun ya da seçin' }] : []), ...birakmalar.map((y) => ({ deger: String(y.id), baslik: secenek(y) }))]} />}
              {x !== undefined && <>
                <dl className="tc-stok-okunan-liste">
                  <div><dt>Nereden</dt><dd>{x.yerAd}: {birakmaMetni(x)}</dd></div>
                  <div><dt>Bırakan</dt><dd>{[x.kisiAd, zamanMetni(x.zaman)].filter(Boolean).join(' · ')}</dd></div>
                  {x.etiketler.length > 0 && <div><dt>Etiket</dt><dd className="tc-stok-mono">{x.etiketler.join(', ')}</dd></div>}
                  {x.lotlar.length > 0 && <div><dt>Lot</dt><dd className="tc-stok-mono">{[...x.lotlar, ...(x.lotsuz ? ['lotu bilinmeyen parça'] : [])].join(', ')}</dd></div>}
                </dl>
                <p className="tc-stok-not">{okutuldu ? <Rozet ton="tamam">Etiket okutuldu</Rozet> : 'Etiket okutulmadı; elle alındığı kayda yazılır.'}</p>
                {x.eksikNedeni !== null && <p className="tc-stok-bilgi tc-stok-bilgi-uyari">Daha önce {x.alinan} adet alındı, kalan için: {x.eksikNedeni}</p>}
                {d.alanlar.length === 1 ? <dl className="tc-stok-okunan-liste"><div><dt>Nereye</dt><dd>{alanMetni(d.alanlar[0]!)}</dd></div></dl>
                  : <Secim etiket="Nereye" value={hedef} onChange={(e) => { sabitle(); setAlan(e.target.value); }} secenekler={[...(onerilen === undefined ? [{ deger: '', baslik: 'Sevkiyat alanı seçin' }] : []), ...d.alanlar.map((a) => ({ deger: String(a.konumId), baslik: alanSecenegi(a) }))]} />}
                {hedefAlani !== undefined && <HaritadaGoster yer={{ alanId: hedefAlani.alanId }} />}
                <Girdi etiket="Gördüğünüz adet" inputMode="numeric" value={girilen} onChange={(e) => { sabitle(); setAdet(e.target.value); }} {...(fazla ? { hata: `${String(x.adet)} adet bırakılmış.` } : {})} />
                {eksik && <Secim etiket="Neden eksik" value={neden} onChange={(e) => { sabitle(); setNeden(e.target.value); }} secenekler={[{ deger: '', baslik: 'Neden seçin' }, ...EKSIK_NEDENLERI.map((n) => ({ deger: n, baslik: n }))]} />}
                {eksik && <p className="tc-stok-not">Kalan {x.adet - (alinan ?? 0)} adet operatörde açık kalır.</p>}
                {eksik && x.lotsuz && x.lotlar.length > 0 ? <p className="tc-stok-not">{okutulanlar.length > 0 ? 'Önce etiketini okuttuğunuz parça alınır.' : 'Bir kısmının lotu bilinmiyor. Doğru parça düşsün diye etiketteki ET- numarasını yukarıdaki Kod alanına yazın.'}</p>
                  : eksik && x.lotlar.length > 1 && <p className="tc-stok-not">{okutulanlar.length > 0 ? 'Önce etiketini okuttuğunuz lot alınır.' : `Aldığınız parçanın etiketini okutun; okutulmazsa önce ${x.lotlar[0]!} lotu alınır.`}</p>}
              </>}
            </>}
          </div>
        )}
      {onayPenceresi}
    </Pencere>
  );
}
