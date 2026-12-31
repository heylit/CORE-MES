import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KodCozCevabi, OkutCozCevabi, RefakatPartisi, SepetCevabi, Teslim, TeslimAlGovdesi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Rozet, Tablo } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api } from '../../ortak/veri/api.ts';
import { VARSAYILAN_TAZELIK_MS } from '../../ortak/veri/sorgu-istemcisi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { birimliMiktar, KONUM_ETIKETI, MALZEME_TURU, miktarMetni, zamanMetni } from './gorunum.ts';
import type { AlmaEki } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { teslimAlIsi } from './sepet-satirlari.tsx';
import { KaliteRozeti, korumaliPost, useIslem, useStokKomutu, useStokOkur } from './ortak.tsx';
import { KartRotasi } from './KartRotasi.tsx';
import { RefakatAcPenceresi, RefakatKartPenceresi, refakatLotSatiri, refakatMalzemeSatiri } from './RefakatKarti.tsx';
import { IsEmriniAc, KartSatirlari } from './KartSatirlari.tsx';
import { PartiIziPenceresi } from './PartiIzi.tsx';
import { SepeteEklePenceresi } from './SepeteEkle.tsx';
import { TeslimSatiri } from './TeslimSatiri.tsx';
import { KartEmirOzeti, useEmirParcaAdi } from '../uretim-emirleri/disari.ts';
import { KartMalzemeAkisi, useKartDurumu } from './KartMalzemeAkisi.tsx';
import { TeslimOkutmaSonucu } from './TeslimOkutma.tsx';
import { usePaneldenGit } from './panelden-git.ts';
import { LotSecenekleri } from './LotSecenekleri.tsx';
import { KartEkrani, useGuncelOkutma } from './KartEkrani.tsx';
import { DepoKarti, type DepoAkisi } from './DepoKarti.tsx';
import { depoKartiMi } from './depo-karti-kurallar.ts';
import { FasonIsleri } from './FasonIsleri.tsx';
import { okutulanFasonIsleri } from './fason-isi-kurallar.ts';
import { kartEkraniMi, terminalAdresi } from './kart-ekrani-kurallar.ts';
import { lotunSatiri } from './okut-akisi.ts';
import { MusteriMali } from './MusteriMali.tsx';

// 4348 A4: refakat kartının başlığı kâğıttaki gibi parçadır (hammadde değil); altında kartın etiketi ve adedi, hammadde ve lot.
// Emir okunamazsa ve iptal kartta (emir istenmez, 3155) başlık kartın etiketidir.
function KartBasligi({ r }: { r: RefakatPartisi }) {
  const parca = useEmirParcaAdi(r.uretimEmriId, r.durum !== 'iptal');
  return (
    <>
      <strong>{parca ?? r.etiket}</strong>
      <span className="tc-stok-mono">{[r.etiket, r.adet != null && `kart ${String(r.adet)} adet`].filter(Boolean).join(' · ')}</span>
      <span>Hammadde: {r.malzemeAd ?? r.malzemeKod ?? `Kart ${String(r.malzemeId)}`} · {r.lotNo === null ? 'lot bekliyor' : `Lot ${r.lotNo}`}</span>
    </>
  );
}

// Panelde okutulan kod (soru 89): sonuç okuyucunun altında durur, iş buradan seçilir. Gözler, lotlar ve toplam yalnız stok okuması
// olana (soru 93 a); herkes alabileceği yerdeki serbest miktarı ve kapsamı dışındaki istasyonları görür.
export interface Okunan { kod: string; cevap: OkutCozCevabi }
export type SonucEylemi = 'kabul' | 'sevk' | 'okutarak-al';

// Tam stok çözümü (eski Okut sayfasının sorgusu); Mal kabul ve Sevk bölümleri aynı önbelleği okur.
export const stokKodCozAnahtari = (kod: string) => [...anahtarlar.hepsi, 'kod-coz', kod] as const;
export function useStokKodCoz(kod: string | null) {
  const okur = useStokOkur();
  return useQuery({
    queryKey: stokKodCozAnahtari(kod ?? ''),
    // Okuyucunun yazdığı çözüm bölüm açılınca yeniden istenmez.
    staleTime: VARSAYILAN_TAZELIK_MS,
    queryFn: () => api.get<KodCozCevabi>(`/stok/kod-coz?kod=${encodeURIComponent(kod ?? '')}`),
    enabled: okur && kod !== null,
  });
}

const bakiyeMiktari = (m: string) => <strong className={m.startsWith('-') ? 'tc-stok-eksi' : ''}>{miktarMetni(m)}</strong>;

function StokAyrintisi({ c }: { c: KodCozCevabi }) {
  if (c.tur === 'bilinmiyor') return null;
  if (c.tur === 'konum') {
    return (
      <Tablo etiket="Konumdaki stok" satirlar={c.bakiyeler} satirAnahtari={(b) => b.id} bosMesaj="Bu konum boş."
        sutunlar={[
          { anahtar: 'm', baslik: 'Malzeme', hucre: (b) => b.malzemeAd ?? `Kart ${b.malzemeId}` },
          { anahtar: 'p', baslik: 'Parti', hucre: (b) => <>{b.partiEtiketi ?? '—'} <MusteriMali {...b} /></> },
          { anahtar: 'q', baslik: 'Miktar', hizala: 'sag', hucre: (b) => bakiyeMiktari(b.miktar) },
        ]} />
    );
  }
  return (
    <>
      <p className="tc-stok-not">
        <span className="tc-stok-mono">{c.ozet.kod}</span> · {MALZEME_TURU[c.ozet.tur]} · {c.tur === 'lot' ? 'lotta' : 'depoda'} <strong>{miktarMetni(c.toplam)}</strong>
        {c.ozet.kullanilabilir ? '' : ' · kart kullanılabilir değil'}
      </p>
      <Tablo etiket={c.tur === 'lot' ? 'Lotun gözleri' : 'Malzemenin gözleri'} satirlar={c.bakiyeler} satirAnahtari={(b) => b.id} bosMesaj="Stokta yok."
        sutunlar={[
          { anahtar: 'k', baslik: 'Konum', mono: true, hucre: (b) => b.konumKod },
          ...(c.tur === 'lot' ? [] : [{ anahtar: 'p', baslik: 'Parti', hucre: (b: (typeof c.bakiyeler)[number]) => <>{b.partiEtiketi ?? '—'} <MusteriMali {...b} /></> }]),
          { anahtar: 'g', baslik: 'Giriş', hucre: (b) => zamanMetni(b.ilkGiris) },
          { anahtar: 'q', baslik: 'Miktar', hizala: 'sag', hucre: (b) => bakiyeMiktari(b.miktar) },
        ]} />
    </>
  );
}

// Depo sepetine ekleme (soru 95 a, stok.transfer); son ekleme geri alınabilir: satır eski miktarına döner ya da silinir.
function DepoSepetineEkle({ c }: { c: Extract<KodCozCevabi, { tur: 'malzeme' | 'lot' }> }) {
  const [acik, setAcik] = useState(false);
  const [son, setSon] = useState<{ satirId: number; onceki: string | null; metin: string } | null>(null);
  const geriAl = useMutation({
    mutationFn: (x: NonNullable<typeof son>) => (x.onceki === null
      ? api.post<SepetCevabi>(`/stok/sepet/satirlar/${x.satirId}/sil`, {})
      : api.post<SepetCevabi>(`/stok/sepet/satirlar/${x.satirId}/degistir`, { miktar: x.onceki })),
    onSuccess: () => setSon(null),
  });
  const ad = c.tur === 'lot' ? `${c.ozet.ad ?? c.ozet.kod} · ${c.parti.lotNo}` : c.ozet.ad ?? c.ozet.kod;
  return (
    <>
      <Dugme simge="box" onClick={() => setAcik(true)}>Depo sepetine ekle</Dugme>
      {son && (
        <p className="tc-stok-bilgi" role="status"><span>Son işlem: {son.metin}</span>
          <Dugme tur="ikincil" yukleniyor={geriAl.isPending} onClick={() => geriAl.mutate(son)}>Geri al</Dugme>
        </p>
      )}
      {acik && (
        <SepeteEklePenceresi malzemeId={c.ozet.id} ad={ad} bakiyeler={c.bakiyeler} otomatikYok={c.tur === 'lot'} kapat={() => setAcik(false)}
          eklendi={(s, g) => {
            const lot = { malzemeId: g.malzemeId, konumId: g.kaynakKonumId ?? null };
            const st = c.tur === 'lot' ? lotunSatiri(s.satirlar, { ...lot, partiId: g.partiId ?? null }) : s.satirlar.find((x) => x.malzemeId === lot.malzemeId && x.kaynakKonumId === lot.konumId);
            if (!st) return;
            const onceki = Number(st.miktar) - Number(g.miktar);
            setSon({ satirId: st.id, onceki: onceki > 0 ? String(Math.round(onceki * 1000) / 1000) : null, metin: `${ad} × ${miktarMetni(g.miktar)} sepete eklendi` });
          }} />
      )}
    </>
  );
}

// Refakat kartıyla gelen teslim (Soru 118 a): alan kartı okutur, kendisine gelen teslim burada alınır; Teslim al listesi de kalır.
// 3155: gelen teslim varken "Al ve işi aç" tek düğmedir: teslimler alınır, terminal o emir ve kartla açılır (başlatılmaz, 1062).
// Terminal işi belirsizse (aynı emrin iki işi, çalışan başka iş) bugünkü gibi seçtirir; emrin burada işi yoksa söyler.
function KartlaGelenler({ gelenler, refakat }: { gelenler: Teslim[]; refakat: RefakatPartisi | null }) {
  const [alinan, setAlinan] = useState<number[]>([]);
  const git = usePaneldenGit();
  const istemci = useQueryClient();
  const uretir = useIslem('terminal.uret');
  const al = useStokKomutu(({ id, ...g }: { id: number } & TeslimAlGovdesi) => korumaliPost<TeslimCevabi>(`/stok/teslimler/${id}/teslim-al`, g)
    .then((c) => { setAlinan((l) => [...l, id]); return c; }), 'Teslim alındı.');
  const alVeAc = useMutation({
    mutationFn: async ({ l, ek }: { l: Teslim[]; ek: AlmaEki }) => {
      for (const t of l) {
        await korumaliPost<TeslimCevabi>(`/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar, ...(t.hataliKaydiId === undefined ? {} : ek) });
        setAlinan((x) => [...x, t.id]);
      }
    },
    // Yarıda kalan alımda da (biri alındı, sonraki reddedildi) stok ve kart okumaları yenilenir; iş yalnız hepsi alınınca açılır.
    onSettled: () => istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }),
    onSuccess: () => {
      if (refakat) git(`/uretim-terminali?emir=${String(refakat.uretimEmriId)}&kart=${String(refakat.id)}`);
    },
  });
  // Onay isteyen teslim (yetersiz stok, emre giden kart, SKT) onay penceresi olan tek tek yoldan alınır; tek düğme onaysız yazmaz.
  const onayIster = alVeAc.error instanceof ApiHatasi && alVeAc.error.govde.kod === 'ONAY_GEREKLI';
  const kalan = gelenler.filter((t) => !alinan.includes(t.id));
  const kontrol = useKontrol({ baslik: 'Teslim alıyor musunuz?', dugme: 'Teslim al', isler: kalan.map((t) => teslimAlIsi(t, t.miktar, (g) => al.komut.mutateAsync({ id: t.id, ...g }))) });
  if (kalan.length === 0) return alinan.length > 0 ? <p className="tc-stok-bilgi" role="status">Kartla gelen teslim alındı.</p> : null;
  const tekDugme = uretir && refakat !== null && refakat.durum === 'acik';
  return (
    <>
      {tekDugme && (
        <div className="tc-stok-eylem tc-stok-al-ac">
          <Dugme tur="birincil" simge="play" yukleniyor={alVeAc.isPending} onClick={() => kontrol.sor(undefined, (ek) => alVeAc.mutate({ l: kalan, ek }))}>Al ve işi aç</Dugme>
          {alVeAc.isError && <p className="tc-stok-not" role="alert">{onayIster
            ? 'Bu teslim onay istiyor; iş açılmadı. "Yalnız teslim al" ile onaylayıp alın, sonra işi açın.'
            : `Teslim alınamadı; iş açılmadı. ${alVeAc.error instanceof Error ? alVeAc.error.message : ''}`}</p>}
          <p className="tc-stok-not">Teslim alınır, terminal bu işle açılır; iş başlatılmaz.</p>
        </div>
      )}
      <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Kartla sana gelenler">
        {kalan.map((t) => (
          <TeslimSatiri key={t.id} t={t}>
            <Dugme {...(tekDugme ? {} : { tur: 'birincil' as const })} simge="download" yukleniyor={al.komut.isPending && al.komut.variables?.id === t.id} onClick={() => kontrol.sor([teslimAlIsi(t, t.miktar, (g) => al.komut.mutateAsync({ id: t.id, ...g }))])}>{tekDugme ? 'Yalnız teslim al' : 'Teslim al'}</Dugme>
          </TeslimSatiri>
        ))}
      </ul>
      {kontrol.pencere}
      {al.onayPenceresi}
    </>
  );
}

// `salt` (1912, Bilgi modu): yalnız ne, nerede, ne kadar; iş düğmesi ve teslim alma yok.
// 3085: `ust` okutmadan sonraki akıştır (adım şeridi, "Sepete eklendi", ana eylem); başlığın hemen altına girer ve öteki işler
// "Diğer işlemler" altına iner. `sepette`: okutulan zaten taşıma sepetinde; "Depo sepetine ekle" gösterilmez (B2).
interface SonucOzellikleri {
  okunan: Okunan; sec: (e: SonucEylemi) => void; kapat: () => void; salt?: boolean; ust?: ReactNode; sepette?: boolean;
  // 4620 D4b: lot kartının Teslim et seçeneği Okut akışını "nereye" adımına alır (Okut alanı verir; yoksa seçenek kapalı).
  teslimEt?: (() => void) | null;
  // 5417: verilirse (Okut paneli) depocunun kartı tek blok, tek ana düğmeyle açılır.
  depo?: DepoAkisi | null;
}
// 4704: işi yapacak kişinin okuttuğu kart kendi ekranında açılır; depocu, bilgi modu ve emri belli olmayan kod aşağıdaki kartta kalır.
export function OkutmaSonucu(o: SonucOzellikleri) {
  const depo = !o.salt && o.depo && depoKartiMi(o.okunan.cevap) ? o.depo : null;
  const kartli = depo !== null || (!o.salt && kartEkraniMi(o.okunan.cevap));
  const { cevap, hata, yenile } = useGuncelOkutma(o.okunan.kod, o.okunan.cevap, kartli || (!o.salt && okutulanFasonIsleri(o.okunan.cevap).length > 0));
  const eskimis = hata && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert"><span>Son durum okunamadı; görünen bilgi eski olabilir.</span><Dugme onClick={yenile}>Yenile</Dugme></p>;
  if (depo && depoKartiMi(cevap)) {
    return <>{eskimis}<DepoKarti c={cevap} depo={depo} uyari={cevap.kartliYolda ? <KartliYolda c={cevap} /> : null} islemler={<KartIslemleri {...o} c={cevap} depoda />} /></>;
  }
  if (!kartli || !kartEkraniMi(cevap)) return <>{eskimis}<SonucKarti {...o} okunan={{ kod: o.okunan.kod, cevap }} /></>;
  return (
    <>
      {eskimis}
      <KartEkrani c={cevap} sepet={o.ust ?? null} kapat={o.kapat} islemler={cevap.tur === 'malzeme' ? <KartIslemleri {...o} c={cevap} /> : null} />
    </>
  );
}

function KartliYolda({ c }: { c: Extract<OkutCozCevabi, { tur: 'malzeme' }> }) {
  return (
    <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="status">
      {(c.kartliYolda ?? []).map((y) => `${birimliMiktar(y.miktar, c.malzeme.birim)} ${y.etiket ?? y.teslimNo} kartıyla size yolda`).join('; ')}. Onu kartı okutarak teslim alın.
    </p>
  );
}

// Kart ekranının katlanmış işlemleri: okutma sonucunun kart, lot ve stok işlemlerinin tamamı.
// depoda (5417): teslim kararını kartın bloğu verir, buradan yalnız iş açılır.
function KartIslemleri({ okunan, c, sec, sepette = false, teslimEt = null, depoda = false }: SonucOzellikleri & { c: Extract<OkutCozCevabi, { tur: 'malzeme' }>; depoda?: boolean }) {
  const giris = useIslem('stok.giris'), depocu = useIslem('stok.transfer'), okur = useStokOkur();
  const cikis = useIslem('stok.cikis'), sevkOkur = useIslem('sevkiyat.oku'), fasoncu = useIslem('uretim-emirleri.fason');
  const [kartAcik, setKartAcik] = useState(false);
  const [izAcik, setIzAcik] = useState(false);
  const r = c.refakat;
  if (!r) return null;
  const digerleri = c.digerIstasyonlar ?? [];
  const hedefAdim = c.kartEmri?.hedefAdimlar[0];
  return (
    <>
      <p className="tc-stok-not">{refakatLotSatiri(r)} · {refakatMalzemeSatiri(r)}</p>
      {c.lotSecenekleri && <LotSecenekleri s={c.lotSecenekleri} r={r} gelen={c.gelenler?.[0] ?? null} teslimEt={teslimEt} yalnizIs={depoda} {...(hedefAdim === undefined ? {} : { isAdresi: terminalAdresi(r.uretimEmriId, hedefAdim, r.id) })} />}
      {depoda && !c.lotSecenekleri && <div className="tc-stok-eylem"><IsEmriniAc r={r} basladi={c.anaEylem === 'ise-git'} ikincil /></div>}
      {c.kartSatirlari && <KartSatirlari r={r} satirlar={c.kartSatirlari} kalan={c.kartKalani} />}
      {c.stok && <StokAyrintisi c={c.stok} />}
      <BaskaIstasyonlar satirlar={digerleri} />
      <div className="tc-stok-eylem">
        {giris && <Dugme simge="download" onClick={() => sec('kabul')}>Mal kabul</Dugme>}
        {(cikis || sevkOkur || fasoncu) && <Dugme simge="truck" onClick={() => sec('sevk')}>Sevk</Dugme>}
        {digerleri.length > 0 && <Dugme simge="scan" onClick={() => sec('okutarak-al')}>Kendim alıyorum</Dugme>}
        {depocu && !sepette && c.stok && (c.stok.tur === 'malzeme' || c.stok.tur === 'lot') && <DepoSepetineEkle key={okunan.kod} c={c.stok} />}
        {depocu && <Dugme simge="tag" onClick={() => setKartAcik(true)}>Refakat kartı</Dugme>}
        {okur && c.parti && <Dugme tur="ikincil" simge="truck" onClick={() => setIzAcik(true)}>Lot izi</Dugme>}
      </div>
      {izAcik && c.parti && <PartiIziPenceresi partiId={c.parti.id} lotNo={c.parti.etiket} kapat={() => setIzAcik(false)} />}
      {kartAcik && <RefakatKartPenceresi id={r.id} kapat={() => setKartAcik(false)} />}
    </>
  );
}

function BaskaIstasyonlar({ satirlar }: { satirlar: readonly { istasyonId: number; ad: string; kod: string; miktar: string }[] }) {
  if (satirlar.length === 0) return null;
  return (
    <ul className="tc-stok-satirlar" aria-label="Başka istasyonlarda">
      {satirlar.map((d) => <li key={d.istasyonId}><span>{d.ad} ({d.kod})</span><strong>{miktarMetni(d.miktar)}</strong></li>)}
    </ul>
  );
}

function SonucKarti({ okunan, sec, kapat, salt = false, ust = null, sepette = false, teslimEt = null }: SonucOzellikleri) {
  const c = okunan.cevap;
  // Tam stok çözümü okutma cevabıyla gelir (tek istek); okuyucu onu Mal kabul ve Sevk bölümlerinin önbelleğine de yazar.
  const stokCevabi = c.tur === 'malzeme' || c.tur === 'yer' ? c.stok : undefined;
  const giris = useIslem('stok.giris'), depocu = useIslem('stok.transfer');
  const cikis = useIslem('stok.cikis'), sevkOkur = useIslem('sevkiyat.oku'), fasoncu = useIslem('uretim-emirleri.fason');
  const sevkeder = cikis || sevkOkur || fasoncu;
  const [kartAc, setKartAc] = useState(false);
  const [izAcik, setIzAcik] = useState(false);
  const [baskaAcik, setBaskaAcik] = useState(false);
  const okur = useStokOkur();
  const kart = useKartDurumu(c.tur === 'malzeme' ? c.refakat ?? null : null, c);
  if (c.tur === 'teslim') return <TeslimOkutmaSonucu key={okunan.kod} c={c} salt={salt} kapat={kapat} />;
  if (c.tur !== 'malzeme' && c.tur !== 'yer') return null;
  const malzeme = c.tur === 'malzeme' ? c : null;
  const refakat = malzeme?.refakat ?? null;
  const digerleri = malzeme?.digerIstasyonlar ?? [];
  // Kapsam dışı istasyonun etiketi: oradan okutarak alınır (soru 96 b).
  const uzakIstasyon = c.tur === 'yer' && c.yer.tur === 'istasyon' && c.satirlar === null;
  const baslik = malzeme ? malzeme.malzeme.ad ?? malzeme.malzeme.kod ?? `Malzeme #${malzeme.malzeme.id}` : c.tur === 'yer' ? c.yer.ad ?? c.yer.kod : '';
  // Tek kart (614 1a): refakat kartında ana eylem tek düğmedir; öteki işler ve kartın satırları "Başka işlem" altında kalır.
  const anaEylem = refakat ? malzeme?.anaEylem ?? null : null;
  // 4620 D4b: üretim lotunda üç seçenek tek ana eylemin ve kartla gelenler listesinin yerini alır.
  const lotSecenekleri = refakat && refakat.durum !== 'iptal' ? malzeme?.lotSecenekleri ?? null : null;
  const tekKart = anaEylem !== null || ust !== null;
  // Lot etiketi tektir ve "kabulde" basılmaz; rafa kalkınca yanlış kalırdı (897 b). Kabul alanındaki miktar okutunca görünür.
  const parti = malzeme?.parti ?? null;
  const kabulde = malzeme && parti ? malzeme.yerler.filter((y) => y.tur === 'kabul' && y.partiId === parti.id) : [];
  return (
    <section className="tc-stok-is tc-stok-okut-sonuc" aria-label="Okutma sonucu">
      <div className="tc-stok-form">
        <div className="tc-stok-okut-sonuc-bas">
          <Rozet ton={malzeme ? 'tamam' : 'bilgi'}>{malzeme ? (refakat ? 'Malzeme kartı' : malzeme.parti ? 'Lot' : 'Malzeme') : KONUM_ETIKETI[c.tur === 'yer' ? c.yer.tur : 'raf_gozu']}</Rozet>
          {refakat ? <KartBasligi r={refakat} /> : <strong>{baslik}</strong>}
          {malzeme?.parti && !refakat && <span className="tc-stok-mono">{malzeme.parti.etiket}</span>}
          {kabulde.length > 0 && <Rozet ton="uyari">Kabulde</Rozet>}
          <Dugme simge="x" aria-label="Okutma sonucunu kapat" onClick={kapat} />
        </div>
        {(c.tur === 'malzeme' && (stokCevabi?.tur === 'lot' || stokCevabi?.tur === 'malzeme')) && (
          <p className="tc-stok-okut-ozet">
            <span>{stokCevabi.tur === 'lot' ? 'Lotta' : 'Depoda'} <strong>{miktarMetni(stokCevabi.toplam)}</strong></span>
            {stokCevabi.bakiyeler[0] && <span>· {stokCevabi.bakiyeler.map((b) => b.konumKod).slice(0, 2).join(', ')}{stokCevabi.bakiyeler.length > 2 ? ` +${stokCevabi.bakiyeler.length - 2}` : ''}</span>}
          </p>
        )}
        {malzeme?.kartliYolda && <KartliYolda c={malzeme} />}
        {refakat && refakat.durum !== 'iptal' && (
          <KartMalzemeAkisi r={refakat} satirlar={kart.satirlar} salt={salt} gelenVar={kart.gelenler.length > 0}
            gelenEylemi={lotSecenekleri ? null : <KartlaGelenler key={okunan.kod} gelenler={kart.gelenler} refakat={refakat} />} bekleyenEylemi={<KartRotasi r={refakat} />} />
        )}
        {!salt && refakat && lotSecenekleri && <LotSecenekleri s={lotSecenekleri} r={refakat} gelen={malzeme?.gelenler?.[0] ?? null} teslimEt={teslimEt} />}
        {refakat && refakat.durum !== 'iptal' && <KartEmirOzeti uretimEmriId={refakat.uretimEmriId} etiket={refakat.etiket} adetli />}
        {malzeme && <FasonIsleri isler={okutulanFasonIsleri(malzeme)} salt={salt} kod={okunan.kod} />}
        {!salt && ust}
        {kabulde.length > 0 && (
          <p className="tc-stok-bilgi tc-stok-bilgi-uyari">
            Rafa kaldırılmadı: {kabulde.map((y) => `${y.ad ?? y.kod} ${miktarMetni(y.miktar)}`).join(', ')}.{depocu && stokCevabi ? ' Rafa kaldırmak için depo sepetine ekle.' : ''}
          </p>
        )}
        {refakat && <p className="tc-stok-not">{refakatLotSatiri(refakat)} · {refakatMalzemeSatiri(refakat)}{refakat.durum === 'iptal' ? ' · kart iptal' : ''}</p>}
        {!salt && (!refakat || refakat.durum === 'iptal') && malzeme?.gelenler && malzeme.gelenler.length > 0 && <KartlaGelenler key={okunan.kod} gelenler={malzeme.gelenler} refakat={refakat} />}
        {!salt && refakat && !lotSecenekleri && (anaEylem === 'isi-ac' || anaEylem === 'ise-git') && <div className="tc-stok-eylem"><IsEmriniAc r={refakat} basladi={anaEylem === 'ise-git'} /></div>}
        {refakat && malzeme?.kartSatirlari && (!tekKart || baskaAcik) && <KartSatirlari r={refakat} satirlar={malzeme.kartSatirlari} kalan={malzeme.kartKalani} />}
        {stokCevabi ? <StokAyrintisi c={stokCevabi} /> : malzeme && malzeme.yerler.length > 0 && (
          <ul className="tc-stok-satirlar" aria-label="Alabileceğin yerler">
            {malzeme.yerler.map((y) => <li key={`${y.konumId}-${y.partiId ?? 0}-${y.statuId ?? 0}-${y.kaliteDurumu ?? ''}`}><span>{y.ad ?? y.kod} <KaliteRozeti durum={y.kaliteDurumu} /></span><strong>{miktarMetni(y.miktar)}</strong></li>)}
          </ul>
        )}
        <BaskaIstasyonlar satirlar={digerleri} />
        {!salt && tekKart && <div className="tc-stok-eylem"><Dugme tur="ikincil" simge="list" aria-expanded={baskaAcik} onClick={() => setBaskaAcik((a) => !a)}>{ust !== null ? 'Diğer işlemler' : 'Başka işlem'}</Dugme></div>}
        {!salt && (!tekKart || baskaAcik) && <div className="tc-stok-eylem">
          {refakat && !lotSecenekleri && anaEylem !== 'isi-ac' && anaEylem !== 'ise-git' && <IsEmriniAc r={refakat} />}
          {malzeme && giris && <Dugme {...(ust === null ? { tur: 'birincil' as const } : {})} simge="download" onClick={() => sec('kabul')}>Mal kabul</Dugme>}
          {malzeme && sevkeder && <Dugme simge="truck" onClick={() => sec('sevk')}>Sevk</Dugme>}
          {(digerleri.length > 0 || uzakIstasyon) && <Dugme simge="scan" onClick={() => sec('okutarak-al')}>Kendim alıyorum</Dugme>}
          {depocu && !sepette && stokCevabi && (stokCevabi.tur === 'malzeme' || stokCevabi.tur === 'lot') && <DepoSepetineEkle key={okunan.kod} c={stokCevabi} />}
          {depocu && malzeme?.parti && malzeme.parti.uretimEmriId == null && !refakat && <Dugme simge="tag" onClick={() => setKartAc(true)}>Refakat kartına geç</Dugme>}
          {depocu && refakat && <Dugme simge="tag" onClick={() => setKartAc(true)}>Refakat kartı</Dugme>}
          {okur && malzeme?.parti && <Dugme tur="ikincil" simge="truck" onClick={() => setIzAcik(true)}>Lot izi</Dugme>}
        </div>}
        {izAcik && malzeme?.parti && <PartiIziPenceresi partiId={malzeme.parti.id} lotNo={malzeme.parti.etiket} kapat={() => setIzAcik(false)} />}
        {kartAc && malzeme && (refakat
          ? <RefakatKartPenceresi id={refakat.id} kapat={() => setKartAc(false)} />
          : <RefakatAcPenceresi kaynak={{ lotKodu: okunan.kod }} ad={`${baslik} · ${malzeme.parti?.etiket ?? ''}`} kapat={() => setKartAc(false)} />)}
      </div>
    </section>
  );
}
