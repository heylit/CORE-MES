import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { AcikSiparisSatirlariCevabi, AmbalajTuru, KodCozCevabi, MalKabulCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useGonderimKilidi } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AMBALAJ_KATALOGU } from './ambalaj.ts';
import { AmbalajIkonu } from './AmbalajIkonu.tsx';
import { gecerliGetiren, getirenAlanlari, type GetirenSecimi } from './getiren.ts';
import { AMBALAJ_TURLERI, lotluMu, LOT_IPUCU, miktarGirdisi } from './gorunum.ts';
import { KimGetirdi } from './KimGetirdi.tsx';
import { KiminMalzemesi, useKiminMalzemesi, type KiminSecimi } from './KiminMalzemesi.tsx';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';
import { BirimKarsiligi, IkinciBirimGirdisi, ikinciBirim, kalanMetni, SiparisMiktariGirdisi } from './birim-donusumu.tsx';

// Okutarak mal kabul (soru 91 a): satın alma teslimi yalnız açık sipariş satırıyla yazılır, sipariş teslimi de işlensin; siparişi
// olmayan mal "diğer" girişidir. Ambalaj seçimi (Otomatik ya da tip), miktar; aktif konum varsa oraya, yoksa "rafı okut" bekleyen
// girişi açılır: önerilen göz gösterilir, sıradaki konum okutması girişi o göze yazar (Vazgeç ile iptal).
type AmbalajSecimi = 'oto' | AmbalajTuru;
export const SIPARISSIZ = 'siparissiz';
export interface BekleyenGiris {
  malzemeId: number; ad: string; miktar: string; parti: string; ambalaj: AmbalajSecimi; ambalajSayisi: string;
  // null: siparişsiz, "diğer" girişi.
  siparisSatirId: number | null;
  // 3332-2: siparişe sipariş biriminde yazılacak miktar (tartılan kg ya da dönüşümsüz kartta elle).
  siparisMiktari?: string;
  // 5416: malı kim getirdi; siparişte yazan ya da kişinin seçtiği.
  getiren?: GetirenSecimi;
  // 5459: kimin malzemesi (null: bizim); sorulmadıysa yoktur.
  sahipFirmaId?: number | null;
}
type OkunanMalzeme = Extract<KodCozCevabi, { tur: 'malzeme' }>['ozet'];

// Lot etiketi kopya önerisi ambalaj sayısıdır; girilmediyse tek etiket.
export const kopyaSayisi = (sayi: string): number => (Number(sayi) > 0 ? Math.min(99, Math.trunc(Number(sayi))) : 1);
export function kabulGovdesi(b: BekleyenGiris, konumId: number | null): MalKabulGovdesi {
  return {
    tur: b.siparisSatirId === null ? 'diger' : 'satin_alma', ...(b.getiren === undefined ? {} : getirenAlanlari(b.getiren)), ...(b.sahipFirmaId === undefined ? {} : { sahipFirmaId: b.sahipFirmaId }),
    satirlar: [{
      malzemeId: b.malzemeId, miktar: miktarGirdisi(b.miktar), ...(konumId ? { konumId } : {}), parti: b.parti ? { tedarikciPartiNo: b.parti } : null,
      ...(b.siparisSatirId === null ? {} : { siparisSatirId: b.siparisSatirId }),
      ...(b.siparisSatirId !== null && b.siparisMiktari ? { siparisMiktari: miktarGirdisi(b.siparisMiktari) } : {}),
      ...(b.ambalaj === 'oto' ? {} : { ambalaj: { tur: b.ambalaj, olcu: AMBALAJ_KATALOGU[b.ambalaj].varsayilan, adet: b.ambalajSayisi ? Number(b.ambalajSayisi) : null } }),
    }],
  };
}

// Okutulan kartın açık satırları; hizmet satırı (fason dönüşü) ayrıntılı ekrandadır. Tek satır varsa seçili gelir, hiç yoksa siparişsiz.
function SiparisSecimi({ malzemeId, secim, sec }: { malzemeId: number; secim: string; sec: (deger: string) => void }) {
  const a = useQuery({ queryKey: anahtarlar.liste('acik-siparis-satirlari', {}), queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari') });
  const satirlar = (a.data?.satirlar ?? []).filter((x) => x.malzemeId === malzemeId && x.malzemeTur !== 'hizmet');
  const tek = satirlar.length === 1 ? String(satirlar[0]!.id) : satirlar.length === 0 ? SIPARISSIZ : '';
  const yuklendi = a.isSuccess;
  useEffect(() => { if (yuklendi && secim === '' && tek !== '') sec(tek); }, [yuklendi, secim, tek, sec]);
  if (a.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (a.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(a.error)} yenile={() => { void a.refetch(); }} />;
  return (
    <>
      <Secim etiket="Sipariş" value={secim} onChange={(e) => sec(e.target.value)} required
        secenekler={[
          ...(satirlar.length > 1 ? [{ deger: '', baslik: 'Sipariş satırını seçin' }] : []),
          ...satirlar.map((x) => ({ deger: String(x.id), baslik: `${x.siparisNo || x.talepNo} · ${x.tedarikciAdi} · kalan ${kalanMetni(x)}` })),
          { deger: SIPARISSIZ, baslik: 'Siparişsiz: diğer giriş' },
        ]} />
      {satirlar.length === 0 && <p className="tc-stok-not">Bu malzemenin açık siparişi yok; diğer giriş olarak alınır.</p>}
    </>
  );
}

// siparisSatirId (3584): terminalde ekrandaki sipariş satırından açılınca o satır seçili gelir.
export function HizliMalKabul({ malzeme, konumId, bekleyenAc, bitti, siparisSatirId }: { malzeme: OkunanMalzeme; konumId: number | null; siparisSatirId?: number; bekleyenAc: (b: BekleyenGiris) => void; bitti: (belgeId: number, ambalajSayisi: number, belgeNo: string, uyarilar: readonly string[]) => void }) {
  const [miktar, setMiktar] = useState('');
  const [siparisMiktari, setSiparisMiktari] = useState('');
  const [parti, setParti] = useState('');
  const [ambalaj, setAmbalaj] = useState<AmbalajSecimi>('oto');
  const [sayi, setSayi] = useState('');
  const [siparis, setSiparis] = useState(siparisSatirId === undefined ? '' : String(siparisSatirId));
  const [getirenSecimi, setGetirenSecimi] = useState<GetirenSecimi | null>(null);
  const [sahipSecimi, setSahipSecimi] = useState<KiminSecimi | undefined>(undefined);
  const kimin = useKiminMalzemesi({ tur: siparis === SIPARISSIZ ? 'diger' : 'satin_alma', malzemeIdler: [malzeme.id], secim: sahipSecimi });
  const ad = malzeme.ad ?? malzeme.kod;
  const { komut, onayPenceresi } = useStokKomutu((g: MalKabulGovdesi) => korumaliPost<MalKabulCevabi>('/stok/mal-kabul', g).then((c) => { bitti(c.belge.id, kopyaSayisi(sayi), c.belge.no, c.uyarilar ?? []); return c; }), `Mal kabul edildi: ${ad}`, undefined, undefined, () => true);
  // Çift tık tek istek ve tek bildirim (STK-7).
  const kilitli = useGonderimKilidi();
  const giris = (): BekleyenGiris => ({ malzemeId: malzeme.id, ad, miktar, parti, ambalaj, ambalajSayisi: sayi, siparisSatirId: siparis === SIPARISSIZ ? null : Number(siparis), ...(siparisMiktari ? { siparisMiktari } : {}), getiren: gecerliGetiren(getirenSecimi, oneri), ...kimin.govde });
  const secildi = siparis !== '' && kimin.eksik === null;
  // 3332: seçili sipariş satırının dönüşümü (SiparisSecimi ile aynı sorgu, ikinci istek gitmez).
  const acik = useQuery({ queryKey: anahtarlar.liste('acik-siparis-satirlari', {}), queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari') });
  const secilen = acik.data?.satirlar.find((x) => String(x.id) === siparis);
  const d = secilen ? { ...secilen, stokBirimi: secilen.stokBirimi ?? null, donusum: secilen.donusum ?? null } : null;
  const oneri = secilen?.getiren ?? null;
  const sec = (v: string) => { setSiparis(v); setSiparisMiktari(''); };
  // 4682: GKK isteyen kart yalnız karantinaya girer; raf gönderilirse sunucu kabulü reddeder.
  const hedefKonum = malzeme.gkk ? null : konumId;
  return (
    <form className="tc-stok-form" onSubmit={(e) => { e.preventDefault(); if (secildi) { const g = kabulGovdesi(giris(), hedefKonum); kilitli(() => komut.mutateAsync(g)); } }}>
      <SiparisSecimi malzemeId={malzeme.id} secim={siparis} sec={sec} />
      <KiminMalzemesi kimin={kimin} secim={sahipSecimi} sec={setSahipSecimi} kapali={komut.isPending} />
      <div className="tc-stok-ambalajlar" role="group" aria-label="Ambalaj">
        <button type="button" className="tc-stok-ambalaj" aria-pressed={ambalaj === 'oto'} onClick={() => setAmbalaj('oto')}><AmbalajIkonu tur="oto" /><strong>Otomatik</strong><span>Malzemenin kayıtlı ambalajı</span></button>
        {AMBALAJ_TURLERI.map((t) => <button key={t} type="button" className="tc-stok-ambalaj" aria-pressed={ambalaj === t} onClick={() => setAmbalaj(t)}><AmbalajIkonu tur={t} /><strong>{AMBALAJ_KATALOGU[t].ad}</strong><span>{AMBALAJ_KATALOGU[t].olculer.find((o) => o.kod === AMBALAJ_KATALOGU[t].varsayilan)?.ad}</span></button>)}
      </div>
      <div className="tc-stok-iki">
        <Girdi etiket={`Sayılan miktar${malzeme.birim ? ` (${malzeme.birim})` : ''}`} inputMode="decimal" value={miktar} onChange={(e) => { setMiktar(e.target.value); if (d && ikinciBirim(d) !== null) setSiparisMiktari(''); }} required autoFocus />
        {d && <IkinciBirimGirdisi d={d} stokMiktar={miktar} degistir={(m, sm) => { setMiktar(m); setSiparisMiktari(sm); }} />}
        {d && <SiparisMiktariGirdisi d={d} deger={siparisMiktari} degistir={setSiparisMiktari} />}
        {d && <BirimKarsiligi d={d} girilen={miktar} />}
        {ambalaj !== 'oto' && <Girdi etiket="Ambalaj sayısı" inputMode="numeric" value={sayi} onChange={(e) => setSayi(e.target.value)} />}
        {malzeme.tur !== 'demirbas' && <Girdi etiket="Tedarikçi parti no" value={parti} onChange={(e) => setParti(e.target.value)} {...(lotluMu(malzeme.tur) ? { ipucu: LOT_IPUCU } : {})} />}
      </div>
      <KimGetirdi oneri={oneri} secim={getirenSecimi} sec={setGetirenSecimi} kapali={komut.isPending} />
      {kimin.eksik !== null && <p id="tc-kabul-neden" className="tc-stok-bilgi tc-stok-bilgi-uyari">{kimin.eksik}</p>}
      <div className="tc-stok-eylem">
        <Dugme tur="birincil" type="submit" yukleniyor={komut.isPending} disabled={!secildi} {...(kimin.eksik === null ? {} : { 'aria-describedby': 'tc-kabul-neden' })}>{malzeme.gkk ? 'Karantinaya teslim al' : konumId ? 'Aktif konuma teslim al' : 'Mal kabul alanına teslim al'}</Dugme>
        {!konumId && !malzeme.gkk && <Dugme tur="ikincil" simge="scan" disabled={!miktar || !secildi} onClick={() => bekleyenAc(giris())}>Rafı okut</Dugme>}
        <Link to="/stok/mal-kabul"><Dugme>Ayrıntılı mal kabul</Dugme></Link>
      </div>
      {malzeme.gkk && <p className="tc-stok-bilgi"><strong>GKK'ya gider:</strong> kalite kararına kadar karantinada bekler; onaylanınca rafa yerleştirilir ya da doğrudan üretime verilir.</p>}
      {onayPenceresi}
    </form>
  );
}
