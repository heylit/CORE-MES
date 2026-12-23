import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { SiparisBagiBekleyenlerCevabi, SiparisBagiGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, Pencere, Rozet, Secim, Tablo } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarGirdisi, miktarMetni, zamanMetni } from './gorunum.ts';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';

type Bekleyen = SiparisBagiBekleyenlerCevabi['satirlar'][number];

// 4560 D3 (karar tur 2 a): Üretim akışından hizmet siparişi olmadan yazılan fason dönüşleri. Stok kabulde girdi; burada işin firmasının
// açık hizmet sipariş satırına bağlanınca teslim satın almaya yazılır.
const SORGU_ANAHTARI = anahtarlar.liste('fason-siparis-bekleyenler', {});
const bekleyenleriOku = () => api.get<SiparisBagiBekleyenlerCevabi>('/stok/fason-siparis-bekleyenler');
// Mal kabul sekmesinin sayısı; liste ile aynı sorgu (tek istek).
export function useSiparisBagiBekleyenSayisi(acik: boolean): number {
  return useQuery({ queryKey: SORGU_ANAHTARI, queryFn: bekleyenleriOku, enabled: acik }).data?.satirlar.length ?? 0;
}
// Mal kabul penceresinin "Sipariş bağı bekliyor" sekmesi. Tablo sığmayınca karta döner (pencere 768de dar); eylem kartın sonunda.
export function SiparisBagiBekleyenler() {
  const l = useQuery({ queryKey: SORGU_ANAHTARI, queryFn: bekleyenleriOku });
  const [secili, setSecili] = useState<Bekleyen | null>(null);
  const satirlar = l.data?.satirlar ?? [];
  if (l.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />;
  if (l.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (satirlar.length === 0) return <DurumKutusu durum="bos" mesaj="Sipariş bağı bekleyen fason dönüşü yok." />;
  return (
    <Kart baslik="Sipariş bağı bekleyen fason dönüşleri" sag={<Rozet ton="uyari">{satirlar.length}</Rozet>}>
      <p className="tc-stok-bilgi"><span>Parça stoğa girdi; hizmet sipariş satırına bağlanınca teslim satın almaya yazılır ve Logo irsaliyesi gidebilir.</span></p>
      <Tablo etiket="Sipariş bağı bekleyen fason dönüşleri" satirlar={satirlar} satirAnahtari={(x) => x.satirId}
        sutunlar={[
          { anahtar: 'kabul', baslik: 'Mal kabul', mono: true, kirilmaz: true, hucre: (x) => <Link to={`/stok/mal-kabul/${String(x.malKabulId)}`}>{x.malKabulNo}</Link> },
          { anahtar: 'is', baslik: 'Emir · OP', kartta: true, kartTamSatir: true,
            hucre: (x) => <span className="tc-stok-yigin"><span className="mono">{x.emirNo} · OP {x.opNo}</span><small>{x.firmaAdi ?? '—'} · {zamanMetni(x.zaman)}</small></span> },
          { anahtar: 'kart', baslik: 'Dönen kart', kes: true, kartta: true, kartTamSatir: true, hucre: (x) => [x.malzeme.kod, x.malzeme.ad].filter(Boolean).join(' · ') || `Kart ${String(x.malzeme.malzemeId)}` },
          { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (x) => `${miktarMetni(x.miktar)} ${x.malzeme.birim ?? ''}`.trim() },
          { anahtar: 'eylem', baslik: '', hizala: 'sag', sabit: 'sag', csv: false, hucre: (x) => <Dugme simge="clipboard-check" onClick={() => setSecili(x)}>Siparişe bağla</Dugme> },
        ]} />
      {secili && <BaglaPenceresi b={secili} kapat={() => setSecili(null)} />}
    </Kart>
  );
}

function BaglaPenceresi({ b, kapat }: { b: Bekleyen; kapat: () => void }) {
  const [aday, setAday] = useState(b.adaylar.length === 1 ? String(b.adaylar[0]!.siparisSatirId) : '');
  const [farkliOnay, setFarkliOnay] = useState(false);
  // 4828: siparişin birimindeki karşılığı sunucu karttan bulur; bulamazsa nedeniyle geri çevirir ve miktar burada yazılır.
  const [miktarNedeni, setMiktarNedeni] = useState<string | null>(null);
  const [siparisMiktari, setSiparisMiktari] = useState('');
  // Neden alanın altında yazar; aynı metin ayrıca bildirim olmaz.
  const miktarIstendi = useRef(false);
  const { komut } = useStokKomutu((g: SiparisBagiGovdesi) => korumaliPost(`/stok/mal-kabul-satirlari/${String(b.satirId)}/siparis-bagla`, g).catch((e: unknown) => {
    if (e instanceof ApiHatasi && e.govde.alan === 'siparisMiktari') { miktarIstendi.current = true; setMiktarNedeni(hataMetni(e)); }
    throw e;
  }),
    `${b.malKabulNo} siparişe bağlandı; teslim yazıldı.`, kapat, () => miktarIstendi.current);
  const secilen = b.adaylar.find((x) => String(x.siparisSatirId) === aday);
  const hazir = secilen !== undefined && (!secilen.farkliKart || farkliOnay) && (miktarNedeni === null || siparisMiktari !== '');
  return (
    <Pencere acik kapat={kapat} baslik="Hizmet siparişine bağla"
      alt={<Dugme tur="birincil" simge="clipboard-check" disabled={!hazir} yukleniyor={komut.isPending}
        onClick={() => { miktarIstendi.current = false; if (secilen) komut.mutate({ siparisSatirId: secilen.siparisSatirId, farkliKartOnayi: farkliOnay, ...(miktarNedeni !== null ? { siparisMiktari: miktarGirdisi(siparisMiktari) } : {}) }); }}>Bağla</Dugme>}>
      <div className="tc-stok-form">
        <p>{b.emirNo} · OP {b.opNo}, {b.firmaAdi ?? 'firma'}: {miktarMetni(b.miktar)} {b.malzeme.birim ?? ''} dönüş ({b.malKabulNo}).</p>
        {b.adaylar.length === 0 ? (
          <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Bu firmanın açık hizmet sipariş satırı yok. Satın alma hizmet siparişini verince burada bağlanır.</p>
        ) : (
          <Secim etiket="Hizmet sipariş satırı" value={aday} bosSecenek="Seçin" onChange={(e) => { setAday(e.target.value); setFarkliOnay(false); setMiktarNedeni(null); setSiparisMiktari(''); }}
            secenekler={b.adaylar.map((x) => ({ deger: String(x.siparisSatirId), baslik: `${x.siparisNo} · ${x.kalemAdi} · kalan ${miktarMetni(x.kalanMiktar)} ${x.birim}${x.isineBagli ? ' · bu işin' : ''}` }))} />
        )}
        {secilen && miktarNedeni !== null && (
          <Girdi etiket={`Siparişe teslim (${secilen.birim})`} inputMode="decimal" required value={siparisMiktari} onChange={(e) => setSiparisMiktari(e.target.value)}
            hata={siparisMiktari === '' ? miktarNedeni : undefined} ipucu={`Siparişte kalan ${miktarMetni(secilen.kalanMiktar)} ${secilen.birim}`} />
        )}
        {secilen?.farkliKart && (
          <IsaretKutusu etiket="Siparişin işlediği parçadan farklı kart döndü; farklı kartla bağla" checked={farkliOnay} onChange={(e) => setFarkliOnay(e.target.checked)} />
        )}
      </div>
    </Pencere>
  );
}
