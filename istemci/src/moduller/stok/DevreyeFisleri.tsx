import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DevreyeDuzeltGovdesi, DevreyeFisi, DevreyeHareketiCevabi, MalzemeFisiGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Bant, CokSatir, Dugme, DurumKutusu, Girdi, OnayPenceresi, Pencere, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BELIRSIZ_MIKTAR, belirsizMiktarVar, birimliMiktar, miktarGirdisi, zamanMetni } from './gorunum.ts';
import { LogoDurumRozeti } from './MalzemeFisleri.tsx';
import { MalzemeSecici } from './MalzemeSecici.tsx';
import { useIslem } from './ortak.tsx';
import './stok.css';

const FIS_ADI: Record<DevreyeFisi['tur'], string> = { devreye_sarf: 'Hammadde', devreye_giris: 'Bitmiş parça', devreye_ara: 'Ara parça' };
const GEREKCE_AZAMI = 200;
const MIKTAR = /^\d{1,11}(\.\d{1,3})?$/;
const satirMetni = (s: DevreyeFisi['satirlar'][number]): string => `${s.malzemeAd ?? s.stokKodu ?? `Kart ${String(s.malzemeId)}`}: ${birimliMiktar(s.miktar, s.birim)}`;
const Satirlar = ({ f }: { f: DevreyeFisi }) => (f.satirlar.length === 0 ? <>Satır kalmadı</> : <span className="tc-stok-devreye-satir">{f.satirlar.map((s) => <span key={`${String(s.malzemeId)}-${s.aciklama ?? ''}`}>{satirMetni(s)}</span>)}</span>);

// Sırada bekleyen fiş ile kişinin göndermesini bekleyen fiş ayrı okunur; öteki durumlar belge listesiyle aynı adı taşır.
function FisDurumu({ f }: { f: DevreyeFisi }) {
  if (f.istekBekliyor) return <Rozet ton="bilgi">Sırada</Rozet>;
  if (f.logo.durum === 'bekliyor' && f.logodaEski) return <Rozet ton="uyari">Logo'da eski</Rozet>;
  if (f.logo.durum === 'gonderilmez' && f.gonderilebilir) return <Rozet ton="pasif">Gönderilmedi</Rozet>;
  return <LogoDurumRozeti logo={f.logo} />;
}
const gonderDugmesi = (f: DevreyeFisi): string => (f.logo.kayitNo === null ? "Logo'ya gönder" : f.satirlar.length === 0 ? "Logo'dan sil" : "Logo'da güncelle");

// Logo'da ne olacağı basmadan önce yazar: yeni fiş açılır, eskisi yenilenir ya da silinir.
function gonderSorusu(f: DevreyeFisi): { baslik: string; dugme: string; aciklama: string } {
  if (f.logo.kayitNo === null) return { baslik: `${f.no} Logo'ya gönderilsin mi?`, dugme: 'Gönder', aciklama: 'Logo\'da bu satırlarla fiş açılır:' };
  if (f.satirlar.length === 0) return { baslik: `${f.no} Logo'dan silinsin mi?`, dugme: 'Logo\'dan sil', aciklama: 'CORE\'da satırı kalmadı; Logo\'daki fiş silinir.' };
  return { baslik: `${f.no} Logo'da güncellensin mi?`, dugme: 'Güncelle', aciklama: 'Logo\'daki fiş silinir, aynı numarayla bu satırlarla yeniden açılır:' };
}

interface FisSorusu { fis: DevreyeFisi; islem: 'gonder' | 'vazgec' }
// Pencere tek komutundur: sonucu bilinmeyen gönderimde açık kalır, yeniden basınca aynı kimlikle gider; sunucu reddederse liste tazelenir.
function FisIslemPenceresi({ fis, islem, kapat }: FisSorusu & { kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const bitir = () => { kapat(); void istemci.invalidateQueries(); };
  const komut = useKorumaliKomut<MalzemeFisiGonderGovdesi, DevreyeFisi>({
    gonder: (g, x) => api.post<DevreyeFisi>(`/stok/devreye-fisleri/${String(fis.id)}/${islem}`, g, x),
    onSuccess: () => { bildir('tamam', islem === 'gonder' ? `${fis.no} sıraya alındı.` : `${fis.no} gönderilmeyecek.`); bitir(); },
    onError: (hata) => { bildir('hata', hataIletisi(hata, 'İşlem yapılamadı. Bağlantıyı kontrol edip yeniden deneyin.')); if (!yenidenDenenebilirMi(hata)) bitir(); },
  });
  const metin = islem === 'gonder' ? gonderSorusu(fis)
    : { baslik: `${fis.no} sıradan çıkarılsın mı?`, dugme: 'Sıradan çıkar', aciklama: 'Fiş Logo\'ya gitmez; CORE\'daki stok değişmez. Sonra yeniden gönderebilirsiniz.' };
  return (
    <OnayPenceresi acik baslik={metin.baslik} onayMetni={metin.dugme} vazgecMetni="Kapat" yukleniyor={komut.isPending} onayla={() => { komut.mutate({ surum: fis.surum }); }} vazgec={kapat}>
      <p>{metin.aciklama}</p>
      {islem === 'gonder' && fis.satirlar.length > 0 && <ul>{fis.satirlar.map((s) => <li key={`${String(s.malzemeId)}-${s.aciklama ?? ''}`}>{satirMetni(s)}</li>)}</ul>}
      {fis.logo.durum === 'hata' && fis.logo.neden !== null && <Bant ton="uyari" rol="note">{fis.logo.neden}</Bant>}
    </OnayPenceresi>
  );
}

// 4760 D4: devreye alma fişleri kendiliğinden Logo'ya gitmez; kişi gönderir, gitmeden vazgeçer. Düğmeyi sunucu söyler.
export function DevreyeFisleri({ fisler }: { fisler: readonly DevreyeFisi[] }) {
  const gonderebilir = useIslem('stok.malzeme-fisi-gonder');
  const [soru, soruYaz] = useState<FisSorusu | null>(null);
  if (fisler.length === 0) return null;
  const islemli = gonderebilir && fisler.some((f) => f.gonderilebilir || f.vazgecilebilir);
  const sutunlar: Sutun<DevreyeFisi>[] = [
    { anahtar: 'no', baslik: 'Fiş', sabit: 'sol', kirilmaz: true, hucre: (f) => <span className="tc-stok-devreye-satir"><strong>{f.no}</strong><span className="tc-stok-not">{FIS_ADI[f.tur]}</span></span>, csv: (f) => f.no },
    { anahtar: 'satir', baslik: 'Malzeme ve miktar', kartTamSatir: true, hucre: (f) => <Satirlar f={f} />, csv: (f) => f.satirlar.map(satirMetni).join(' ') },
    {
      anahtar: 'logo', baslik: 'Logo', kartTamSatir: true, csv: (f) => f.logo.neden ?? f.logo.durum,
      hucre: (f) => (
        <span className="tc-stok-devreye-satir">
          <span><FisDurumu f={f} /></span>
          {f.logo.kayitNo !== null && <span className="tc-stok-not">{`Logo kayıt ${f.logo.kayitNo}`}</span>}
          {f.logo.neden !== null && <span className="tc-stok-not">{f.logo.neden}</span>}
        </span>
      ),
    },
    ...(islemli ? [{
      anahtar: 'islem', baslik: 'İşlem', kartTamSatir: true, csv: () => '',
      hucre: (f: DevreyeFisi) => (f.gonderilebilir ? <Dugme simge="upload" onClick={() => { soruYaz({ fis: f, islem: 'gonder' }); }}>{gonderDugmesi(f)}</Dugme>
        : f.vazgecilebilir ? <Dugme onClick={() => { soruYaz({ fis: f, islem: 'vazgec' }); }}>Göndermekten vazgeç</Dugme> : '—'),
    }] : []),
  ];
  return (
    <>
      <Tablo etiket="Devreye alma fişleri" sutunlar={sutunlar} satirlar={fisler} satirAnahtari={(f) => f.id} />
      {soru !== null && <FisIslemPenceresi key={`${String(soru.fis.id)}-${soru.islem}`} {...soru} kapat={() => { soruYaz(null); }} />}
    </>
  );
}

const yerAnahtari = (y: { konumId: number; partiId: number | null }): string => `${String(y.konumId)}:${y.partiId === null ? '' : String(y.partiId)}`;

const satirYolu = (id: number, malzemeId?: number): string => `/stok/devreye-hareketleri/${String(id)}${malzemeId === undefined ? '' : `?malzemeId=${String(malzemeId)}`}`;

function DuzeltFormu({ d, kapat }: { d: DevreyeHareketiCevabi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [malzeme, malzemeYaz] = useState(String(d.malzemeId));
  const [miktar, miktarYaz] = useState(d.miktar.replace('.', ','));
  const [yer, yerYaz] = useState<string | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const [hata, hataYaz] = useState<{ miktar?: string; yer?: string; gerekce?: string }>({});
  const malzemeId = /^\d{1,9}$/.test(malzeme) ? Number(malzeme) : 0;
  // Malzeme değişince alınabilecek yerler yeniden okunur; okunana kadar yer seçilemez.
  const baska = useQuery({
    queryKey: [...anahtarlar.hepsi, 'devreye-hareketi', d.id, malzemeId], gcTime: 0, retry: false, enabled: malzemeId > 0 && malzemeId !== d.malzemeId,
    queryFn: () => api.get<DevreyeHareketiCevabi>(satirYolu(d.id, malzemeId)),
  });
  const s = malzemeId === d.malzemeId ? d : baska.data;
  const adaylar = s?.adaylar ?? [];
  const seciliYer = adaylar.find((a) => yerAnahtari(a) === yer) ?? (s === d ? adaylar.find((a) => yerAnahtari(a) === yerAnahtari(d)) : undefined);
  const duzelt = useKorumaliKomut<DevreyeDuzeltGovdesi, { hareketId: number }>({
    gonder: (g, x) => api.post<{ hareketId: number }>(`${satirYolu(d.id)}/duzelt`, g, x),
    onSuccess: () => { bildir('tamam', 'Satır düzeltildi.'); kapat(); void istemci.invalidateQueries(); },
    onError: (x) => { bildir('hata', hataIletisi(x, 'Düzeltilemedi. Bağlantıyı kontrol edip yeniden deneyin.')); },
  });
  const onayla = () => {
    const m = miktarGirdisi(miktar);
    const miktarHatasi = belirsizMiktarVar(m) ? BELIRSIZ_MIKTAR : MIKTAR.test(m) && Number(m) > 0 ? undefined : 'Sıfırdan büyük, en çok üç ondalıklı bir sayı yazın.';
    const h = { miktar: miktarHatasi, yer: d.kaynakSecilir && seciliYer === undefined ? 'Malzemeyi ve alındığı yeri seçin.' : undefined, gerekce: gerekce.trim() === '' ? 'Gerekçe yazın.' : undefined };
    hataYaz(h);
    if (h.miktar !== undefined || h.yer !== undefined || h.gerekce !== undefined) return;
    duzelt.mutate({ miktar: m, kaynak: seciliYer === undefined ? null : { malzemeId, konumId: seciliYer.konumId, partiId: seciliYer.partiId }, gerekce: gerekce.trim() });
  };
  const birim = s === undefined ? null : s.birim;
  // Malzeme değiştiyse eskisi depoya döner, yenisi düşer: ikisinin de sayımı sorulur.
  const sayilanlar = (s === undefined || s === d ? [d] : [d, s]).flatMap((x) => (x.sonSayim === null ? [] : [`${x.malzemeAd ?? x.malzemeKod ?? 'Malzeme'}: ${zamanMetni(x.sonSayim)}`]));
  return (
    <>
      <p>{`${d.fisNo} fişinin satırı geri alınır, yenisi aynı fişe yazılır; eski kayıt durur. Fiş Logo'daysa yeniden gönderilene kadar orada değişmez.`}</p>
      {sayilanlar.length > 0 && (
        <Bant ton="uyari" rol="note">
          <span className="tc-stok-devreye-satir"><span>Malzeme bu satır yazıldıktan sonra sayılmış; düzeltince stok sayımla uyuşmayabilir.</span>{sayilanlar.map((x) => <span key={x}>{x}</span>)}</span>
        </Bant>
      )}
      {d.kaynakSecilir ? <MalzemeSecici etiket="Malzeme" deger={malzeme} degistir={(v) => { malzemeYaz(v); yerYaz(null); }} /> : <p><strong>{d.malzemeAd ?? d.malzemeKod}</strong>{` · ${d.konum}`}</p>}
      <Girdi etiket={`Doğru miktar${birim === null ? '' : ` (${birim})`}`} inputMode="decimal" required value={miktar} hata={hata.miktar}
        ipucu={d.enCok === null ? undefined : `En çok ${birimliMiktar(d.enCok, d.birim)}`} onChange={(o) => { miktarYaz(o.target.value); hataYaz({ ...hata, miktar: undefined }); }} />
      {d.kaynakSecilir && (baska.isError && s === undefined ? <Bant ton="hata" rol="alert">{hataIletisi(baska.error, 'Alınabilecek yerler okunamadı')}</Bant>
        : s !== undefined && adaylar.length === 0 ? <Bant ton="uyari">Bu malzemenin alınabileceği stok yok.</Bant> : (
          <Secim etiket="Alındığı yer" required disabled={s === undefined} value={seciliYer === undefined ? '' : yerAnahtari(seciliYer)} hata={hata.yer} bosSecenek="Seçin"
            onChange={(o) => { yerYaz(o.target.value); hataYaz({ ...hata, yer: undefined }); }}
            secenekler={adaylar.map((a) => ({ deger: yerAnahtari(a), baslik: `${a.konum}${a.lotNo === null ? '' : ` · ${a.lotNo}`} · ${birimliMiktar(a.eldeki, birim)}` }))} />
        ))}
      <CokSatir etiket="Gerekçe" required maxLength={GEREKCE_AZAMI} value={gerekce} hata={hata.gerekce} onChange={(o) => { gerekceYaz(o.target.value); hataYaz({ ...hata, gerekce: undefined }); }} />
      <div className="tc-stok-dugmeler">
        <Dugme onClick={kapat} disabled={duzelt.isPending}>Vazgeç</Dugme>
        <Dugme tur="birincil" onClick={onayla} yukleniyor={duzelt.isPending}>Düzelt</Dugme>
      </div>
    </>
  );
}

// Devreye almanın yazdığı stok satırının düzeltmesi.
export function DevreyeDuzeltPenceresi({ hareketId, kapat }: { hareketId: number; kapat: () => void }) {
  const veri = useQuery({ queryKey: [...anahtarlar.hepsi, 'devreye-hareketi', hareketId], gcTime: 0, queryFn: () => api.get<DevreyeHareketiCevabi>(satirYolu(hareketId)) });
  return (
    <Pencere acik kapat={kapat} baslik="Devreye alma satırını düzelt">
      <div className="tc-stok">
        {veri.isPending && <DurumKutusu durum="yukleniyor" />}
        {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Satır okunamadı')} yenile={() => { void veri.refetch(); }} />}
        {veri.data !== undefined && !veri.isError && <DuzeltFormu d={veri.data} kapat={kapat} />}
      </div>
    </Pencere>
  );
}
