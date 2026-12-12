import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdimliEmirCevabi, FasonGidisDuzeltCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
export { fasonGidisDuzeltYetkisi } from '#paylasilan/sozlesme/fason-gidis-duzelt-sabitleri.ts';
import type { UretimAkisiYerleriCevabi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { Bant, Dugme, Girdi, Menu, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { KapanisKilidiBandi } from './UretimAkisiKayitDuzelt.tsx';

type IsEmri = AdimliEmirCevabi['emir']['isEmirleri'][number];
type FasonHareketi = NonNullable<IsEmri['fason']>['hareketler'][number];

export interface GidisSecenegi { hareketId: number; zaman: string; adet: number; net: number }
export interface YerSecenegi { deger: string; ad: string }
// Önceki adımın istasyonu: gövdede hedef gönderilmez, sunucu aynı yeri kendi bulur (tek kural sunucuda).
export const ONCEKI_ADIM = 'onceki';

// Düzeltilebilir gidiş: ters satır, aktarım ve tamamı düzeltilmiş gidiş seçilmez; net = adet + terslerinin (eksi) toplamı.
export function gidisSecenekleri(hareketler: readonly FasonHareketi[]): GidisSecenegi[] {
  const ters = new Map<number, number>();
  for (const h of hareketler) if (h.tersHareketId != null) ters.set(h.tersHareketId, (ters.get(h.tersHareketId) ?? 0) + h.adet);
  return hareketler
    .filter((h) => h.yon === 'gidis' && h.kaynak !== 'aktarim' && h.tersHareketId == null)
    .map((h) => ({ hareketId: h.id, zaman: h.zaman, adet: h.adet, net: h.adet + (ters.get(h.id) ?? 0) }))
    .filter((g) => g.net > 0);
}

// Parçanın döneceği yerler: önceki adımın istasyonu varsa ilk ve varsayılan; listedeki aynı istasyon tekrar gösterilmez. Firma ve
// seçilemeyen yer listede yoktur.
export function yerSecenekleri(onceki: IsEmri | null, yerler: UretimAkisiYerleriCevabi['yerler']): YerSecenegi[] {
  const ist = onceki?.istasyon ?? null;
  const bas: YerSecenegi[] = ist === null ? [] : [{ deger: ONCEKI_ADIM, ad: `${ist.ad} (önceki adım)` }];
  return [...bas, ...yerler
    .filter((y) => y.konumId !== null && y.pasif === null && y.tur !== 'fason' && (ist === null || y.istasyonId !== ist.id))
    .map((y) => ({ deger: String(y.konumId), ad: y.ad }))];
}

export interface DuzeltmeHesabi { ters: number | null; adetHatasi: string | undefined; ozet: string | null; nedenHatasi: string | undefined; hazir: boolean }
export function duzeltmeHesabi(
  g: { net: number; acik: number; gonderilen: number }, dogru: string, yer: string, yerAdi: string | undefined, neden: string,
): DuzeltmeHesabi {
  const d = /^\s*\d{1,9}\s*$/.test(dogru) ? Number(dogru) : null;
  const ters = d === null ? null : g.net - d;
  const sinir = Math.min(g.net, Math.max(g.acik, 0));
  const adetHatasi = dogru.trim() === '' ? undefined
    : d === null ? 'Doğru adedi tam sayı olarak yazın.'
      : d >= g.net ? `Doğru adet kayıtlıdan (${String(g.net)}) küçük olmalı; eksik gönderilen için Gönder kullanılır.`
        : ters! > sinir ? `Firmada açık ${String(g.acik)} adet var; en çok ${String(sinir)} düşülür (doğru adet en az ${String(g.net - sinir)}).` : undefined;
  const gecerli = ters !== null && ters > 0 && adetHatasi === undefined;
  const ozet = gecerli && yerAdi !== undefined
    ? `${String(ters)} adet ${yerAdi} konumuna döner; gönderilen ${String(g.gonderilen)} → ${String(g.gonderilen - ters)}, firmada açık ${String(g.acik)} → ${String(g.acik - ters)}.`
    : null;
  const nedenHatasi = neden.trim() !== '' && neden.trim().length < 3 ? 'Neden en az 3 harf olmalı.' : undefined;
  return { ters, adetHatasi, ozet, nedenHatasi, hazir: gecerli && yer !== '' && neden.trim().length >= 3 };
}

export function FasonGidisMenusu({ etiket, emirId, isEmriId, hareketId, pasifNedeni }: {
  etiket: string; emirId: number; isEmriId: number; hareketId: number; pasifNedeni: string | null;
}) {
  const [acik, setAcik] = useState(false);
  return (
    <>
      <Menu etiket={`Diğer düzeltmeler: ${etiket}`} ipucu="Diğer düzeltmeler" ogeler={[
        { anahtar: 'gidis', baslik: 'Gidişi düzelt (fazla gönderilen adet)', simge: 'rotate', sec: () => { setAcik(true); },
          pasif: pasifNedeni !== null, pasifNedeni: pasifNedeni ?? undefined },
      ]} />
      {acik && <FasonGidisDuzeltPenceresi emirId={emirId} isEmriId={isEmriId} hareketId={hareketId} kapat={() => { setAcik(false); }} />}
    </>
  );
}

// 4410: fasona fazla yazılmış gidiş silinmez; fark kadar ters satır yazılır, parça firmadan seçilen yere döner. Akıştan açılınca satırın
// gidişi, Dış operasyonlar'dan (adresle, Üretim emirleri sayfasında) açılınca son gidiş seçili gelir.
export function FasonGidisDuzeltPenceresi({ emirId, isEmriId, hareketId, kapat }: { emirId: number; isEmriId: number; hareketId: number | null; kapat: () => void }) {
  const emir = useQuery({
    queryKey: anahtarlar.adimli(emirId),
    queryFn: () => api.get<AdimliEmirCevabi>(`/adimli-emirler/${String(emirId)}`),
  });
  const yerler = useQuery({
    queryKey: [...anahtarlar.hepsi, 'fason-gidis-duzelt', 'yerler', isEmriId] as const,
    queryFn: () => api.get<UretimAkisiYerleriCevabi>(`/akis/uretim-akisi/yerler?isEmriId=${String(isEmriId)}&yon=nereye`),
  });
  const e = emir.data?.emir;
  const sira = e?.isEmirleri.findIndex((i) => i.id === isEmriId) ?? -1;
  const ie = e === undefined || sira < 0 ? null : e.isEmirleri[sira]!;
  const gidisler = ie?.fason == null ? [] : gidisSecenekleri(ie.fason.hareketler);
  const acik = ie?.fason == null ? 0 : ie.fason.gonderilen - ie.fason.donenSaglam - ie.fason.donenHurda;
  const engel = e === undefined || yerler.data === undefined ? null
    : ie?.fason == null ? 'Fason adımı bulunamadı.'
      : gidisler.length === 0 ? 'Düzeltilecek gidiş yok; gidişlerin tamamı düzeltilmiş.'
        : hareketId !== null && !gidisler.some((g) => g.hareketId === hareketId) ? 'Bu gidiş tamamen düzeltildi.'
          : acik <= 0 ? 'Firmada açık adet yok; dönen parça düzeltilmez.' : null;
  if (e !== undefined && ie?.fason != null && yerler.data !== undefined && engel === null) {
    const onceki = [...e.isEmirleri].filter((i) => i.sira < ie.sira).sort((a, b) => b.sira - a.sira)[0] ?? null;
    return (
      <Form emirId={emirId} emirNo={e.emirNo} ie={ie} firma={ie.kaynak?.ad ?? 'Fason firması'} acik={acik} gidisler={gidisler}
        yerler={yerSecenekleri(onceki, yerler.data.yerler)} hareketId={hareketId} kapat={kapat} />
    );
  }
  const hata = emir.isError ? emir.error : yerler.isError ? yerler.error : null;
  return (
    <Pencere acik kapat={kapat} baslik="Gidişi düzelt" alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      <div className="tc-emir-form">
        {hata !== null && <Bant ton="hata" rol="alert">{hataIletisi(hata, 'Gidişin bilgisi okunamadı.')}</Bant>}
        {engel !== null && <Bant ton="uyari">{engel}</Bant>}
        {hata === null && engel === null && <p>Gidişin bilgisi okunuyor…</p>}
      </div>
    </Pencere>
  );
}

// Kapanış kilidi sunucunun 409 iletisidir; pencere bunu tanıyıp "Kapanışı geri aç" bağlantısını gösterir.
const kapanisKilidiMi = (h: unknown): boolean => h instanceof ApiHatasi && h.durum === 409 && h.message.startsWith('Emrin kapanışı tamamlandı');

function Form({ emirId, emirNo, ie, firma, acik, gidisler, yerler, hareketId, kapat }: {
  emirId: number; emirNo: string; ie: IsEmri; firma: string; acik: number; gidisler: GidisSecenegi[]; yerler: YerSecenegi[]; hareketId: number | null; kapat: () => void;
}) {
  const f = ie.fason!;
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const eksiOnaylar = useYetki().var('stok.eksi-onayla');
  const [gidisId, setGidisId] = useState(String(hareketId ?? gidisler.at(-1)!.hareketId));
  const gidis = gidisler.find((g) => String(g.hareketId) === gidisId) ?? gidisler.at(-1)!;
  const [dogru, setDogru] = useState('');
  const [yer, setYer] = useState(yerler[0]?.deger === ONCEKI_ADIM ? ONCEKI_ADIM : '');
  const [neden, setNeden] = useState('');
  const [hata, setHata] = useState<{ metin: string; alan?: string; kapanis?: boolean } | null>(null);
  const [eksiSorusu, setEksiSorusu] = useState<string | null>(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const kilit = useRef(false);
  const yerAdi = yerler.find((y) => y.deger === yer)?.ad.replace(/ \(önceki adım\)$/, '');
  const h = duzeltmeHesabi({ net: gidis.net, acik, gonderilen: f.gonderilen }, dogru, yer, yerAdi, neden);
  const degisti = () => { setHata(null); setEksiSorusu(null); };
  const kaydet = async (eksiOnay: boolean) => {
    if (!h.hazir || kilit.current) return;
    kilit.current = true;
    setGonderiliyor(true);
    const govde = { dogruAdet: Number(dogru), ...(yer === ONCEKI_ADIM ? {} : { hedefKonumId: Number(yer) }), gerekce: neden.trim(), ...(eksiOnay ? { eksiOnay } : {}) };
    try {
      const c = await tekrarKorumaliGonder((x) => api.post<FasonGidisDuzeltCevabi>(
        `/adimli-emirler/${String(emirId)}/is-emirleri/${String(ie.id)}/fason-gidis/${String(gidis.hareketId)}/duzelt`, govde, x), { istekKimligi: kimlik });
      bildirim.bildir('tamam', `Gidiş düzeltildi: ${String(h.ters)} adet ${yerAdi ?? ''} konumuna döndü; gidiş silinmedi, düzeltme satırı yazıldı.`);
      for (const u of c.uyarilar) bildirim.bildir('uyari', u);
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      kapat();
    } catch (x) {
      // Aynı istek kimliği yalnız aynı gövdeyle yinelenir; reddedilen istekten sonra yeni gövde yeni kimlikle gider.
      setKimlik(yeniIstekKimligi());
      if (x instanceof ApiHatasi && x.govde.kod === 'ONAY_GEREKLI') {
        setEksiSorusu(eksiOnaylar ? 'Firmanın konumunda bu kadar parça görünmüyor. Onaylarsanız eksik kısım Yolda konumundan eksiye düşerek taşınır.'
          : 'Firmanın konumunda bu kadar parça görünmüyor; stoğu eksiye düşürme onayını müdür verir.');
      } else {
        setHata({ metin: hataIletisi(x, 'Gidiş düzeltilemedi.'), alan: x instanceof ApiHatasi ? x.govde.alan : undefined, kapanis: kapanisKilidiMi(x) });
      }
    } finally {
      kilit.current = false;
      setGonderiliyor(false);
    }
  };
  const alanHatasi = (alan: string) => (hata?.alan === alan ? hata.metin : undefined);
  return (
    <Pencere acik kapat={kapat} baslik={`Gidişi düzelt: ${emirNo} · OP ${String(ie.opNo)}`} alt={(
      <>
        <Dugme onClick={kapat} disabled={gonderiliyor}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" yukleniyor={gonderiliyor} disabled={!h.hazir || eksiSorusu !== null} onClick={() => { void kaydet(false); }}>Düzelt</Dugme>
      </>
    )}>
      <div className="tc-emir-form">
        <p>
          {firma}: giden {f.gonderilen}, dönen {f.donenSaglam}, hurda {f.donenHurda}, firmada açık {acik}. Fazla yazılan adet kadar düzeltme satırı yazılır;
          gidiş silinmez. Eksik gönderilen için Gönder kullanılır.
        </p>
        <div className="tc-ua-form-iki">
          <Secim etiket="Gidiş" value={gidisId} disabled={gidisler.length === 1}
            secenekler={gidisler.map((g) => ({ deger: String(g.hareketId), baslik: `${zamanMetni(g.zaman) ?? ''} · ${String(g.net)} adet${g.net !== g.adet ? ` (yazılan ${String(g.adet)})` : ''}` }))}
            onChange={(o) => { setGidisId(o.target.value); degisti(); }} />
          <Girdi etiket="Kayıtlı adet" value={String(gidis.net)} readOnly />
          <Girdi etiket="Doğru adet" inputMode="numeric" value={dogru} required autoFocus hata={h.adetHatasi ?? alanHatasi('dogruAdet')}
            ipucu="0 = gidişin tamamı geri alınır" onChange={(o) => { setDogru(o.target.value); degisti(); }} />
          <Secim etiket="Parça nereye döner" value={yer} bosSecenek="Seçin" required hata={alanHatasi('hedefKonumId')}
            secenekler={yerler.map((y) => ({ deger: y.deger, baslik: y.ad }))}
            onChange={(o) => { setYer(o.target.value); degisti(); }} />
          {h.ozet !== null && <div className="tc-ua-form-tam"><Bant ton="bilgi">{h.ozet}</Bant></div>}
          <div className="tc-ua-form-tam">
            <Girdi etiket="Düzeltme nedeni" value={neden} maxLength={200} required hata={h.nedenHatasi ?? alanHatasi('gerekce')}
              onChange={(o) => { setNeden(o.target.value); degisti(); }} />
          </div>
        </div>
        {eksiSorusu !== null && (
          <Bant ton="uyari" eylem={eksiOnaylar ? <Dugme simge="check" yukleniyor={gonderiliyor} onClick={() => { void kaydet(true); }}>Yine de düzelt</Dugme> : undefined}>
            {eksiSorusu}
          </Bant>
        )}
        {hata !== null && hata.alan === undefined && (hata.kapanis === true
          ? <KapanisKilidiBandi emirId={emirId} engel={hata.metin} />
          : <Bant ton="hata" rol="alert">{hata.metin}</Bant>)}
      </div>
    </Pencere>
  );
}
