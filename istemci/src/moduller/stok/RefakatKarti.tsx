import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type {
  RefakatIziCevabi, RefakatKolAcGovdesi, RefakatLotaBaglaCevabi, RefakatLotaBaglaGovdesi, RefakatPartisi, RefakatPartisiAcGovdesi, RefakatPartisiCevabi, RefakatPartisiKartiCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EmirOkutSecici, EmirSecici } from './EmirSecici.tsx';
import { birimliMiktar, zamanMetni } from './gorunum.ts';
import { hataMetni, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { receteDisiMi } from './KartsizTeslim.tsx';
import { TeslimZinciri } from './TeslimZinciri.tsx';
import './stok.css';

// Refakat partisi (kart #123): depo lotu okutup emre ayırınca kart basılır; teslim kartla yapılır, alan kartı okutur.
// Veri yoksa satır basılmaz.
// İstisna kartının (Soru 129) lotu depo bağlayana kadar boştur.
export const refakatLotSatiri = (r: RefakatPartisi): string =>
  [r.lotNo === null ? 'Lot bekliyor (istisna kartı)' : `Lot ${r.lotNo}`, r.dokumNo && `Döküm ${r.dokumNo}`, r.tedarikciPartiNo && `Parti ${r.tedarikciPartiNo}`, r.sertifikaNo && `Sertifika ${r.sertifikaNo}`].filter(Boolean).join(' · ');
export const refakatMalzemeSatiri = (r: RefakatPartisi): string =>
  [r.malzemeAd ?? `Kart ${r.malzemeId}`, r.malzemeKod, `verilen ${birimliMiktar(r.verilen, r.birim)}`].filter(Boolean).join(' · ');

// Kartın izi (kart #126): üst, alt ve birleşen kartlar, aynı lotun kartları, kartla üretilen partiler ve sevkler. Kart adına
// basınca pencere o kartı gösterir.
export function RefakatIzi({ id, git }: { id: number; git: (id: number) => void }) {
  const q = useQuery({ queryKey: [...anahtarlar.hepsi, 'refakat-izi', id], queryFn: () => api.get<RefakatIziCevabi>(`/stok/refakat-partileri/${id}/iz`) });
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(q.error)} yenile={() => void q.refetch()} />;
  const z = q.data;
  const kartlar = (baslik: string, l: RefakatPartisi[]) => l.length > 0 && (
    <div><strong>{baslik}</strong><ul className="tc-stok-liste">{l.map((k) => (
      <li key={k.id}><button type="button" className="tc-stok-bag" onClick={() => git(k.id)}>{k.etiket}</button>{k.durum === 'iptal' ? ' · iptal' : k.birlestigi ? ` · ${k.birlestigi.etiket} kartına birleşti` : ''}</li>
    ))}</ul></div>
  );
  const bos = [z.ustler, z.altlar, z.birlesenler, z.ayniLot, z.ciktilar, z.sevkler].every((l) => l.length === 0);
  return (
    <section className="tc-stok-form" aria-label="Kartın izi">
      <h3 className="tc-stok-alt-baslik">İz</h3>
      {bos && <p className="tc-stok-not">Bu kartla henüz üretim, sevk ya da bağlı kart yok.</p>}
      {kartlar('Üst kartlar', z.ustler)}
      {kartlar('Alt parti kartları', z.altlar)}
      {kartlar('Bu karta birleşenler', z.birlesenler)}
      {kartlar('Aynı lotun diğer kartları', z.ayniLot)}
      {z.ciktilar.length > 0 && (
        <div><strong>Üretilen partiler</strong><ul className="tc-stok-liste">{z.ciktilar.map((c) => (
          <li key={c.partiId}>{c.lotNo} · {c.malzemeAd ?? c.malzemeKod ?? `Kart ${c.malzemeId}`} · elde {birimliMiktar(c.eldeki, c.birim)}</li>
        ))}</ul></div>
      )}
      {z.sevkler.length > 0 && (
        <div><strong>Sevkler</strong><ul className="tc-stok-liste">{z.sevkler.map((x) => (
          <li key={x.hareketId}>{zamanMetni(x.zaman)} · {x.lotNo} · {birimliMiktar(x.miktar, x.birim)}{x.emirNo ? ` · ${x.emirNo}` : ''}</li>
        ))}</ul></div>
      )}
    </section>
  );
}

// Alt parti (kol) kartı: bölmeyle doğan kol bu kartın lotuyla kendi kartını alır. Seçimde yalnız bu emrin kolları listelenir.
function AltPartiKartiAc({ r, ac }: { r: RefakatPartisi; ac: (id: number) => void }) {
  const [emir, setEmir] = useState('');
  const komut = useStokKomutu((g: RefakatKolAcGovdesi) => korumaliPost<RefakatPartisiCevabi>(`/stok/refakat-partileri/${r.id}/kol-ac`, g).then((c) => {
    ac(c.refakat.id); return c;
  }), 'Alt parti kartı hazır.');
  const onek = `${r.emirNo ?? ''}/`;
  return (
    <section className="tc-stok-form" aria-label="Alt parti kartı">
      <h3 className="tc-stok-alt-baslik">Alt parti kartı</h3>
      <EmirSecici deger={emir} degistir={setEmir} zorunlu ipucu="Emir bölündüyse alt parti bu kartın lotuyla kendi kartını alır."
        suzgec={(e) => r.emirNo !== null && e.emirNo.startsWith(onek) && !e.emirNo.slice(onek.length).includes('/')} />
      {komut.komut.isError && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{hataMetni(komut.komut.error)}</p>}
      <div><Dugme simge="route" disabled={emir === ''} yukleniyor={komut.komut.isPending} onClick={() => komut.komut.mutate({ uretimEmriId: Number(emir) })}>Alt parti kartı aç</Dugme></div>
    </section>
  );
}

// Lota bağlama (Soru 129, 131 a): depo gerçek lotu ya da eksik malzemenin geldiği refakat kartını okutur; lotsuz düşümler o lottan
// yeniden düşülür. Lot yetmezse yeten kısım bağlanır, kalan bekler.
function LotaBagla({ r, bagladi }: { r: RefakatPartisi; bagladi: (id: number) => void }) {
  const [kod, setKod] = useState('');
  const [sonuc, setSonuc] = useState<RefakatLotaBaglaCevabi | null>(null);
  const { bildir } = useBildirim();
  // 4348 A1: reçete dışı lot uyarısı bildirimde söylenir; kart sayfası bağlanınca bu bölümü kapatır, satır içi uyarı görünmezdi.
  const komut = useStokKomutu((g: RefakatLotaBaglaGovdesi) => korumaliPost<RefakatLotaBaglaCevabi>(`/stok/refakat-partileri/${r.id}/lota-bagla`, g).then((c) => {
    setSonuc(c); setKod('');
    if (c.uyari === undefined) bildir('tamam', 'Lota bağlandı.');
    else bildir('uyari', `${c.uyari} Lota bağlandı; iz kaydedildi.`, { sure: 10_000 });
    bagladi(c.refakat.id); return c;
  }), null);
  return (
    <section className="tc-stok-form" aria-label="Lota bağla">
      <h3 className="tc-stok-alt-baslik">Lota bağla</h3>
      <p className="tc-stok-not">Malzeme stokta yokken sayıldı; düşüm lotsuz yapıldı. Gerçek lotu ya da malzemenin geldiği refakat kartını okutun.</p>
      <Girdi etiket="Lot etiketi ya da refakat kartı" value={kod} onChange={(e) => setKod(e.target.value)} />
      {sonuc && Number(sonuc.bekleyen) > 0 && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="status">{birimliMiktar(sonuc.baglanan, r.birim)} bağlandı; lotta yetmeyen {birimliMiktar(sonuc.bekleyen, r.birim)} bekliyor.</p>}
      {komut.komut.isError && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{hataMetni(komut.komut.error)}</p>}
      <div><Dugme simge="tag" disabled={kod.trim() === ''} yukleniyor={komut.komut.isPending} onClick={() => komut.komut.mutate({ kod: kod.trim(), surum: r.surum })}>Lota bağla</Dugme></div>
    </section>
  );
}

// Kart sayfasının panelindeki işlemler (2907, 2912 a): kart penceresinin işlemleri ayrı pencere açmadan panelin başındadır;
// lota bağlama ve alt parti formu düğmeyle açılır. Yeni kart doğunca (alt parti, lota bağlanan kart) sayfa onu seçer.
// 3716: emri iptal ya da okunamayan kartın nedeni basım düğmesinin yanında durur (kart durumundan bağımsız). Okunamayan emirde geçici hata olabilir:
// "Yeniden dene" listeyi yeniler, kart iptali ek onay ister (kartın hangi emre bağlı olduğu doğrulanamadı).
type KapaliEmir = { refakat: RefakatPartisi; durum: 'iptal' | 'okunamadi' };
const KAPALI_EMIR_NEDENI = { iptal: 'Emir iptal edildi; kart basılmaz.', okunamadi: 'Emir bilgisi şu an okunamıyor; kart basılmaz.' } as const;
const KapaliEmirNedeni = ({ id, durum }: { id: number; durum: KapaliEmir['durum'] }) => <span id={`kapali-emir-${String(id)}`} className="tc-stok-not">{KAPALI_EMIR_NEDENI[durum]}</span>;
function KapaliEmirIptali({ kapali, iptal, pending }: { kapali: KapaliEmir | undefined; iptal: () => void; pending: boolean }) {
  const [onay, setOnay] = useState(false);
  const istemci = useQueryClient();
  const onayli = kapali?.durum === 'okunamadi';
  return (
    <>
      {onayli && <Dugme simge="rotate" onClick={() => { void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }); }}>Yeniden dene</Dugme>}
      <Dugme simge="x" yukleniyor={pending} onClick={() => (onayli && !onay ? setOnay(true) : iptal())}>{onayli && onay ? 'Evet, kartı iptal et' : 'Kartı iptal et'}</Dugme>
      {onayli && onay && <span className="tc-stok-not" role="alert">Emir bilgisi okunamadığı için kartın hangi emre bağlı olduğu doğrulanamadı. İptal geri alınamaz.</span>}
    </>
  );
}

// 3716: emri iptal (ya da okunamayan) kartın basım verisi okunamaz (sunucu 409); kart listedeki haliyle gösterilir, basım kapalı, iptal açık kalır.
export function KartIslemleri({ id, sec, kapaliEmir }: { id: number; sec: (id: number) => void; kapaliEmir?: KapaliEmir }) {
  const [form, setForm] = useState<'lot' | 'alt' | null>(null);
  const q = useQuery({
    queryKey: [...anahtarlar.hepsi, 'refakat-karti', id], queryFn: () => api.get<RefakatPartisiKartiCevabi>(`/stok/refakat-partileri/${id}/kart`), enabled: kapaliEmir === undefined,
  });
  const iptal = useStokKomutu((g: { surum: number }) => api.post<RefakatPartisiCevabi>(`/stok/refakat-partileri/${id}/iptal-et`, g), 'Refakat kartı iptal edildi.');
  const merkez = useIslem('sayfa.etiket-merkezi');
  const depocu = useIslem('stok.transfer');
  const yonlendir = useNavigate();
  if (kapaliEmir === undefined && q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (kapaliEmir === undefined && q.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(q.error)} yenile={() => void q.refetch()} />;
  const r = kapaliEmir?.refakat ?? q.data!.refakat;
  const acik = r.durum === 'acik' && r.birlestigi === null;
  const sonra = (yeni: number) => { setForm(null); sec(yeni); };
  const ac = (f: 'lot' | 'alt') => setForm(form === f ? null : f);
  return (
    <div className="tc-refakat-islemler">
      <div className="tc-refakat-dugmeler">
        {merkez && acik && r.partiId !== null && (
          <Dugme tur="birincil" simge="printer" disabled={kapaliEmir !== undefined} {...(kapaliEmir === undefined ? {} : { 'aria-describedby': `kapali-emir-${String(id)}` })} onClick={() => { void yonlendir(`/etiket-merkezi?tur=refakat-partisi&id=${String(id)}`); }}>Etiket Merkezi&apos;nde bas</Dugme>
        )}
        {kapaliEmir !== undefined && <KapaliEmirNedeni id={id} durum={kapaliEmir.durum} />}
        {depocu && acik && kapaliEmir === undefined && r.partiId === null && <Dugme simge="tag" aria-expanded={form === 'lot'} onClick={() => ac('lot')}>Lota bağla</Dugme>}
        {acik && kapaliEmir === undefined && r.partiId !== null && <Dugme simge="route" aria-expanded={form === 'alt'} onClick={() => ac('alt')}>Alt parti kartı</Dugme>}
        {r.durum === 'acik' && Number(r.verilen) === 0 && (
          <KapaliEmirIptali kapali={kapaliEmir} pending={iptal.komut.isPending} iptal={() => iptal.komut.mutate({ surum: r.surum })} />
        )}
      </div>
      {r.lotaBaglanmaZamani && <p className="tc-stok-not">İstisna kartıydı; {zamanMetni(r.lotaBaglanmaZamani)} lota bağlandı.</p>}
      {r.birlestigi && <p className="tc-stok-not">{r.birlestigi.etiket} kartına birleşti; okutulunca o kart açılır.</p>}
      {r.durum === 'iptal' && <p className="tc-stok-not">Kart iptal edildi.</p>}
      {form === 'lot' && <LotaBagla r={r} bagladi={sonra} />}
      {form === 'alt' && <AltPartiKartiAc r={r} ac={sonra} />}
    </div>
  );
}

// Kartı göster; hiç teslimi olmayan kart iptal edilir.
export function RefakatKartPenceresi({ id: ilkId, kapat, kapaliEmir }: { id: number; kapat: () => void; kapaliEmir?: KapaliEmir }) {
  const [id, setId] = useState(ilkId);
  const kapali = kapaliEmir !== undefined && kapaliEmir.refakat.id === id ? kapaliEmir : undefined;
  const q = useQuery({
    queryKey: [...anahtarlar.hepsi, 'refakat-karti', id], queryFn: () => api.get<RefakatPartisiKartiCevabi>(`/stok/refakat-partileri/${id}/kart`), enabled: kapali === undefined,
  });
  const iptal = useStokKomutu((g: { surum: number }) => api.post<RefakatPartisiCevabi>(`/stok/refakat-partileri/${id}/iptal-et`, g), 'Refakat kartı iptal edildi.', kapat);
  const r = kapali?.refakat ?? q.data?.refakat;
  const merkez = useIslem('sayfa.etiket-merkezi');
  const depocu = useIslem('stok.transfer');
  const yonlendir = useNavigate();
  return (
    <Pencere acik kapat={kapat} baslik={r ? `Refakat kartı ${r.etiket}` : 'Refakat kartı'} tur="yan"
      alt={<>
        {merkez && r?.durum === 'acik' && r.partiId !== null && (
          <Dugme tur="birincil" simge="printer" disabled={kapali !== undefined} {...(kapali === undefined ? {} : { 'aria-describedby': `kapali-emir-${String(id)}` })} onClick={() => { void yonlendir(`/etiket-merkezi?tur=refakat-partisi&id=${String(id)}`); }}>Etiket Merkezi&apos;nde bas</Dugme>
        )}
        {r && r.durum === 'acik' && Number(r.verilen) === 0 && (
          <KapaliEmirIptali kapali={kapali} pending={iptal.komut.isPending} iptal={() => iptal.komut.mutate({ surum: r.surum })} />
        )}
      </>}>
      {kapali === undefined && q.isPending && <DurumKutusu durum="yukleniyor" />}
      {kapali === undefined && q.isError && <DurumKutusu durum="hata" mesaj={hataMetni(q.error)} yenile={() => void q.refetch()} />}
      {kapali !== undefined && r && (
        <div className="tc-stok-form">
          <p className="tc-stok-not"><KapaliEmirNedeni id={id} durum={kapali.durum} />{r.durum === 'acik' ? ' Kartı iptal edebilirsiniz.' : ' Kart iptal edildi.'}</p>
          <div className="tc-stok-is tc-stok-okut-kaynak">
            <div>
              <strong>{r.etiket}</strong>
              <span>{refakatLotSatiri(r)}</span>
              <span>{refakatMalzemeSatiri(r)}</span>
            </div>
          </div>
        </div>
      )}
      {q.data && r && (
        <div className="tc-stok-form">
          <p className="tc-stok-not">Kart 100x150 mm. Teslimde bu kart okutulur; alan da kartı okutup alır. Aynı lotun kalanı bu kartla verilir.</p>
          <div className="tc-stok-is tc-stok-okut-kaynak">
            <div>
              <strong>{r.etiket} · {q.data.kart.urun.ad}</strong>
              <span>{refakatLotSatiri(r)}</span>
              <span>{refakatMalzemeSatiri(r)}</span>
              {r.ust && <span>Üst kart {r.ust.etiket}</span>}
              {r.lotaBaglanmaZamani && <span>İstisna kartıydı; {zamanMetni(r.lotaBaglanmaZamani)} lota bağlandı.</span>}
              {r.birlestigi && <span>{r.birlestigi.etiket} kartına birleşti; okutulunca o kart açılır.</span>}
              {r.durum === 'iptal' && <span>Kart iptal edildi.</span>}
            </div>
          </div>
          {depocu && r.durum === 'acik' && r.birlestigi === null && r.partiId === null && <LotaBagla r={r} bagladi={setId} />}
          {r.durum === 'acik' && r.birlestigi === null && r.partiId !== null && <AltPartiKartiAc r={r} ac={setId} />}
          <section className="tc-stok-form" aria-label="Malzeme akışı">
            <h3 className="tc-stok-alt-baslik">Malzeme akışı</h3>
            <TeslimZinciri id={r.id} lotlu={r.partiId !== null} />
          </section>
          <RefakatIzi id={r.id} git={setId} />
        </div>
      )}
    </Pencere>
  );
}

// Emre ayır (Soru 116 b): lot okutulmuştur ya Okut sonucunda (`lotKodu`) ya da sepete eklenirken (`sepetSatirId`); emir seçilir.
// Aynı emir ve lotun kartı varsa o açılır; yoksa yeni kart. 3337 (3337-2 a): sepet satırı karta dönüşür ve sepette kalır; kart bu
// cihazın varsayılan yazıcısına basılır (yoksa Etiket Merkezi'nde bekler), pencere kapanır, satır kartla teslim edilir.
// 4348 A3: Okut'tan lotla açılan kart da yeniyse basılır. Uç emirde lotun açık kartı varsa onu döndürür; yeni mi, önce okunan açık kartlarla
// ayırt edilir (TopluKart gibi). Liste okunamazsa kart açılır ama basılmaz, Etiket Merkezi'nde bekler.
export function RefakatAcPenceresi({ kaynak, ad, kapat }: { kaynak: { lotKodu: string } | { sepetSatirId: number }; ad: string; kapat: () => void }) {
  const [emir, setEmir] = useState('');
  const [adet, setAdet] = useState('');
  const [kart, setKart] = useState<number | null>(null);
  const [adetAcik, setAdetAcik] = useState(false);
  const adetGecerli = adet === '' || /^[1-9]\d{0,5}$/.test(adet);
  const sepetten = 'sepetSatirId' in kaynak;
  // 4404 D5: lottan açılan kart kendiliğinden basılmaz, kart penceresi açılır (Bas oradadır). Sepetten "Dönüştür ve bas" kişinin kendi
  // basma eylemidir: kart bu cihazın varsayılan yazıcısına gider (yoksa Etiket Merkezi'nde bekler).
  const basim = useDogrudanBasim('refakat-partisi');
  const ac = useStokKomutu(async (g: RefakatPartisiAcGovdesi) => {
    const c = await korumaliPost<RefakatPartisiCevabi>('/stok/refakat-partileri/ac', g);
    if (!sepetten) { setKart(c.refakat.id); return c; }
    if (basim.yazici !== null) basim.bas([c.refakat.id]);
    kapat();
    return c;
  }, sepetten ? (basim.yazici !== null ? 'Refakat kartı açıldı, yazıcıya gönderildi.' : "Refakat kartı açıldı; bu cihazda varsayılan yazıcı yok, kartı Etiket Merkezi'nden basın.") : 'Refakat kartı hazır.');
  // 4348 A1: reçete dışı lot uyarısında ana düğme "Yine de aç" olur ve onayla yinelenir (onay izde kalır); emir değişince uyarı silinir.
  const receteDisi = ac.komut.isError && receteDisiMi(ac.komut.error);
  if (kart !== null) return <RefakatKartPenceresi id={kart} kapat={kapat} />;
  return (
    <Pencere acik kapat={kapat} baslik={sepetten ? 'Refakat kartına dönüştür' : 'Refakat kartına geç'} tur="yan"
      alt={<Dugme tur="birincil" simge={receteDisi ? 'alert' : sepetten ? 'printer' : 'tag'} disabled={emir === '' || (adetAcik && !adetGecerli)} yukleniyor={ac.komut.isPending}
        onClick={() => ac.komut.mutate({ uretimEmriId: Number(emir), ...kaynak, ...(receteDisi ? { receteDisiOnay: true as const } : {}), ...(!adetAcik || adet === '' ? {} : { adet: Number(adet) }) })}>{receteDisi ? 'Yine de aç' : sepetten ? 'Dönüştür ve bas' : 'Kartı aç'}</Dugme>}>
      <div className="tc-stok-form">
        <p className="tc-stok-not">{ad}. {sepetten
          ? 'Lot bu emrin refakat kartına dönüşür; satır sepette kalır ve kartla teslim edilir. Lot etiketi depoda kalır.'
          : 'Lot bu emre bağlanır; bundan sonra malzeme refakat kartıyla teslim edilir.'}</p>
        <EmirOkutSecici deger={emir} degistir={(v) => { setEmir(v); ac.komut.reset(); }} />
        {/* 3337-3 a: kart adedi açılışta bir kez yazılır, sonra değişmez; varsayılan otomatiktir, sunucu lot miktarından ve emrin kalanından önerir. */}
        {adetAcik
          ? <Girdi etiket="Karttaki parça adedi" inputMode="numeric" value={adet} onChange={(o) => setAdet(o.target.value.trim())}
            ipucu="Kart bu kadar parça taşır, sonra değişmez. Boş bırakırsanız otomatik yazılır." {...(adetGecerli ? {} : { hata: 'Pozitif tam sayı yazın.' })} />
          : <p className="tc-stok-not"><strong>Karta yazılacak: otomatik.</strong> {sepetten
            ? 'Satırdaki miktar reçetede parça başına düşen malzemeye bölünür; emrin kartsız kalanını geçmez.'
            : 'Emrin kartsız kalan parça adedi yazılır.'}</p>}
        <div className="tc-stok-dugmeler">
          <Dugme tur="ikincil" simge={adetAcik ? 'x' : 'edit'} aria-expanded={adetAcik}
            onClick={() => { if (adetAcik) setAdet(''); setAdetAcik(!adetAcik); }}>{adetAcik ? 'Otomatiğe dön' : 'Adedi elle değiştir'}</Dugme>
        </div>
        {ac.komut.isError && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{hataMetni(ac.komut.error)}</p>}
      </div>
    </Pencere>
  );
}
