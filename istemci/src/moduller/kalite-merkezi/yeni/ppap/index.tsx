import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  PpapDosyaCevabi, PpapDosyaOzeti, PpapPaketOzeti, PpapElleDurumu, PpapMusteriGeregi, PpapMusteriKarari, PpapNedeni, PpapOgesi, PpapPswDurumu,
} from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import {
  AramaKutusu, CokSatir, DurumKutusu, Dugme, Girdi, Pencere, Rozet, SayfaBasligi, Secim, Tablo, kayitIziSutunu, onaylayanSutunu, useBildirim, useTelefon, type Sutun, type TabloAraci,
} from '../../../../ortak/arayuz/index.ts';
import { useAcilisParcasi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle, ikiliOku, kaydet } from '../../../../ortak/veri/dosya-aktarimi.ts';
import { useKurumLogosu } from '../../../../ortak/veri/kurum-logosu.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { pdfDosyaAdi, pdfIndir } from '../../../../ortak/pdf/index.ts';
import { trd, zamanKisa } from '../bicim.ts';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { YENI_KAYIT } from '../tipler.ts';
import {
  DURUM_ADI, GEREK_ADI, KARAR_NOTU_SINIRI, MUSTERI_KARARLARI, NEDEN_ADI, NEDENLER, PSW_ADI, SEVIYE_ACIKLAMASI, SEVIYE_VARSAYILAN, ayracGruplari,
  dosyaBasligi, agirlikGirdisi, agirlikMetni, ekTuru, gonderimEngeli, icerikYazilir, kararNotuGerekir, kisiUnvanMetni, ogeKaynakMetni, ppapPdfIzni,
} from './ppap-kurallari.ts';
import { eksikOgeSayisi, logoBelgesi, paketDosyasi, ppapPdf, type PpapPaketIcerigi } from './pdf.ts';
import { EK_OGELERI, ICERIKLI_OGELER, OgeIcerigi } from './OgeIcerigi.tsx';
import {
  musteriPswYolu, paketOku, ppapPaketYolu, usePaketHazirla, usePaketOnayla, usePaketPdfYaz, usePpapAdaylari, usePpapDosyasi, usePpapKomutu, usePpapListesi,
  usePpapMusterileri, usePpapPaketleri, type PpapKomutu,
} from './veri.ts';
import { DosyaHatasiKutusu, type ReddedilenDeneme } from './DosyaHatasiKutusu.tsx';
import './ppap.css';

// PPAP dosyaları (3975-1; 1 b Klasör): liste, açılan dosyada solda ayraçlar (gereğe göre gruplu), sağda seçilen öğenin kanıtı.
// Telefonda ayraç listesi ve öğe ayrıntısı ayrı ekrandır. Okuma herkese; açma, seviye ve işaret yazana; PSW onaylayana.

// Durum yoksa: elle öğe işaretlenmemiştir, kaynaklı öğenin kaynağı okunamamıştır (sıfır uydurulmaz).
const durumRozeti = (o: Pick<PpapOgesi, 'durum' | 'kaynak'>) => (o.durum === null
  ? <Rozet ton="pasif" gorunum="cizgi">{o.kaynak === 'elle' ? 'İşaretsiz' : 'Bilinmiyor'}</Rozet>
  : <Rozet ton={DURUM_ADI[o.durum].ton}>{DURUM_ADI[o.durum].metin}</Rozet>);
export const pswRozeti = (p: PpapPswDurumu) => <Rozet ton={PSW_ADI[p].ton}>{PSW_ADI[p].metin}</Rozet>;

function useKomut() {
  const komut = usePpapKomutu();
  const { bildir } = useBildirim();
  // hata: ileti bildirim yerine formun kutusunda gösterilir.
  const yap = async (k: PpapKomutu, tamam?: string, hata?: (ileti: string) => void): Promise<PpapDosyaCevabi | null> => {
    try {
      const c = await komut.mutateAsync(k);
      if (tamam) bildir('tamam', tamam);
      return c;
    } catch (e) {
      const ileti = hataIletisi(e, 'Kaydedilemedi.');
      if (hata) hata(ileti);
      else bildir('hata', ileti);
      return null;
    }
  };
  return { yap, mesgul: komut.isPending };
}

export function PpapAcPenceresi({ acik, malzemeNo, kapat, acildi }: { acik: boolean; malzemeNo?: number; kapat: () => void; acildi: (id: number, parcaKodu: string | null) => void }) {
  const adaylar = usePpapAdaylari(acik);
  const { yap, mesgul } = useKomut();
  const [secilen, resimIdYaz] = useState('');
  const [seviye, seviyeYaz] = useState(String(SEVIYE_VARSAYILAN));
  const [neden, nedenYaz] = useState<PpapNedeni>('yeni-parca');
  const [aciklama, aciklamaYaz] = useState('');
  const secenekler = (adaylar.data?.resimler ?? []).filter((r) => r.acikDosyaId === null && (malzemeNo === undefined || r.malzemeNo === malzemeNo)).map((r) => ({
    deger: String(r.resimId), baslik: `${[r.parcaKodu, r.parcaAdi].filter(Boolean).join(' ')}${r.revizyon === null ? '' : `, Rev ${r.revizyon}`}`,
  }));
  // Parça sayfasında tek uygun resim varsa sorulmaz.
  const resimId = secilen || (malzemeNo !== undefined && secenekler.length === 1 ? secenekler[0]!.deger : '');
  const ac = async () => {
    const c = await yap({ tur: 'ac', govde: { resimId: Number(resimId), seviye: Number(seviye), neden, aciklama } }, 'PPAP dosyası açıldı');
    if (c !== null) { kapat(); acildi(c.dosya.id, c.dosya.parcaKodu); }
  };
  return (
    <Pencere acik={acik} kapat={kapat} yaziSorusu={false} baslik="PPAP dosyası aç" alt={(
      <>
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="plus" disabled={resimId === '' || mesgul} yukleniyor={mesgul} onClick={() => void ac()}>Dosyayı aç</Dugme>
      </>
    )}>
      <div className="km-ppap-form">
        {adaylar.isPending ? <DurumKutusu durum="yukleniyor" /> : malzemeNo !== undefined && adaylar.isSuccess && secenekler.length === 0 ? <p className="km-ppap-not">Bu parçanın güncel revizyonda, açık PPAP dosyası olmayan teknik resmi yok.</p> : (
          <Secim etiket="Parça ve resim revizyonu" bosSecenek="Seçiniz" secenekler={secenekler} value={resimId}
            ipucu="Yalnız güncel revizyondaki, açık dosyası olmayan teknik resimler." onChange={(e) => resimIdYaz(e.target.value)} />
        )}
        <Secim etiket="Sunum seviyesi" secenekler={[1, 2, 3, 4, 5].map((n) => ({ deger: String(n), baslik: `Seviye ${String(n)}${n === SEVIYE_VARSAYILAN ? ' (varsayılan)' : ''}` }))}
          value={seviye} ipucu={SEVIYE_ACIKLAMASI[Number(seviye)]} onChange={(e) => seviyeYaz(e.target.value)} />
        <Secim etiket="Sunum nedeni" secenekler={NEDENLER.map((n) => ({ deger: n, baslik: NEDEN_ADI[n] }))} value={neden}
          onChange={(e) => nedenYaz(e.target.value as PpapNedeni)} />
        <CokSatir etiket="Açıklama" value={aciklama} maxLength={500} onChange={(e) => aciklamaYaz(e.target.value)} />
      </div>
    </Pencere>
  );
}

interface OgeAlanlari { durum: PpapElleDurumu | ''; gerek: PpapMusteriGeregi | ''; aciklama: string }
const ogeAlanlari = (o: PpapOgesi): OgeAlanlari => ({ durum: o.elleDurum ?? '', gerek: o.musteriGeregi ?? '', aciklama: o.aciklama ?? '' });
// Dosyanın sürümü her öğede ortaktır: yazılan durur, yalnız bu öğe değiştiyse reddedilir.
function OgeAyrintisi({ c, o, yazar, geri }: { c: PpapDosyaCevabi; o: PpapOgesi; yazar: boolean; geri: (() => void) | null }) {
  const { yap, mesgul } = useKomut();
  const [taslak, taslakYaz] = useState<OgeAlanlari | null>(null);
  const [hata, hataYaz] = useState<ReddedilenDeneme | null>(null);
  const canli = useMemo(() => ({ surum: c.dosya.surum, alanlar: ogeAlanlari(o) }), [c.dosya.surum, o]);
  const acilis = useAcilisParcasi(canli, (x) => x.alanlar, taslak !== null);
  const { durum, gerek, aciklama } = taslak ?? acilis.kayit.alanlar;
  const yaz = (alan: Partial<OgeAlanlari>) => taslakYaz({ durum, gerek, aciklama, ...alan });
  const kaynakli = o.kaynak !== 'elle';
  const ekOgesi = EK_OGELERI.has(o.oge);
  const kaynakMetni = ogeKaynakMetni(o.kaynak, ICERIKLI_OGELER.has(o.oge), ekOgesi);
  // 4206 D2c: ek öğesinde "gerekmez" gerekçe ister; sunucu da reddeder, burada Kaydet kapanır ve nedeni yazılır.
  const gerekceEksik = ekOgesi && durum === 'gerekmez' && aciklama.trim() === '';
  const durumSecenekleri = kaynakli
    ? [{ deger: '', baslik: 'Kaynaktan oku' }, { deger: 'gerekmez', baslik: 'Gerekmez' }]
    : [{ deger: '', baslik: 'İşaretsiz' }, { deger: 'bekliyor', baslik: 'Bekliyor' }, { deger: 'tamam', baslik: 'Tamam' }, { deger: 'gerekmez', baslik: 'Gerekmez' }];
  const degisti = JSON.stringify({ durum, gerek, aciklama }) !== JSON.stringify(acilis.kayit.alanlar);
  const kaydet = async () => {
    const { surum } = acilis.kayit;
    hataYaz(null);
    const yazilan = await yap({ tur: 'oge', id: c.dosya.id, oge: o.oge, govde: {
      durum: durum === '' ? null : durum, musteriGeregi: gerek === '' ? null : gerek, aciklama, surum,
    } }, 'Öğe kaydedildi', (ileti) => hataYaz({ ileti, surum }));
    if (yazilan !== null) taslakYaz(null);
  };
  const yazilir = yazar && icerikYazilir(c.dosya);
  return (
    <section className="km-ppap-ayrinti" aria-labelledby={`km-ppap-oge-${String(o.oge)}`}>
      {geri && <Dugme simge="back" onClick={geri}>Öğeler</Dugme>}
      <header className="km-ppap-ayrinti-bas">
        <h3 id={`km-ppap-oge-${String(o.oge)}`}>{o.oge}. {o.ad}</h3>
        <Rozet ton={o.gerek === 'gonder' ? 'bilgi' : 'pasif'} gorunum={o.gerek === 'musteri' ? 'cizgi' : 'dolu'}>{GEREK_ADI[o.gerek]}</Rozet>
      </header>
      <dl className="km-ppap-kunye">
        <div><dt>Kaynak</dt><dd>{kaynakMetni.kaynak}</dd></div>
        <div><dt>Durum</dt><dd>{durumRozeti(o)}</dd></div>
        <div><dt>Özet</dt><dd>{o.ozet ?? '—'}</dd></div>
        {o.guncelleyenAd && <div><dt>Son işaret</dt><dd>{o.guncelleyenAd}{o.guncelleme ? ` · ${trd(o.guncelleme)}` : ''}</dd></div>}
      </dl>
      {o.yol && <Link className="km-ppap-kaynak" to={o.yol}>Kaynağı aç</Link>}
      {ekOgesi && o.elleDurum === 'gerekmez' && !o.aciklama && <p className="km-ppap-uyari" role="status">Gerekçe yazılmamış: bu öğe gerekçesiz "gerekmez" işaretli.</p>}
      <OgeIcerigi dosyaId={c.dosya.id} oge={o.oge} surum={c.dosya.surum} yazilir={yazilir} />
      <p className="km-ppap-not">
        {kaynakMetni.not}
      </p>
      {yazilir && (
        <div className="km-ppap-form">
          <DosyaHatasiKutusu hata={hata} surum={c.dosya.surum} yenile={acilis.yeni === null ? undefined : () => { taslakYaz(null); hataYaz(null); }} />
          <Secim etiket="İşaret" secenekler={durumSecenekleri} value={durum} onChange={(e) => yaz({ durum: e.target.value as PpapElleDurumu | '' })} />
          {c.dosya.seviye === 4 && (
            <Secim etiket="Müşterinin istediği" secenekler={[{ deger: '', baslik: 'Belirlenmedi' }, { deger: 'gonder', baslik: 'Gönder' }, { deger: 'sakla', baslik: 'Sakla' }]}
              value={gerek} onChange={(e) => yaz({ gerek: e.target.value as PpapMusteriGeregi | '' })} />
          )}
          <CokSatir etiket="Açıklama ve kanıt" value={aciklama} maxLength={500} onChange={(e) => yaz({ aciklama: e.target.value })} />
          {gerekceEksik && <p className="km-ppap-uyari" role="status">"Gerekmez" için gerekçe yazın: müşteri neden istemiyor ya da neden uygulanmıyor.</p>}
          <div><Dugme tur="birincil" simge="check" disabled={!degisti || mesgul || gerekceEksik} yukleniyor={mesgul} onClick={() => void kaydet()}>Kaydet</Dugme></div>
        </div>
      )}
    </section>
  );
}

// 4206 D3a: paket şeridi. Hazırlanan her paket dosyanın o anki içeriğinin donmuş sürümüdür (P1, P2...); son paket ve sayısı görünür.
// Hazırlama yalnız yazana ve dosya hazırlanırken; PDF D3c'de gelir.
function PaketSeridi({ d, yazar, onaylar }: { d: PpapDosyaCevabi['dosya']; yazar: boolean; onaylar: boolean }) {
  const paketler = usePpapPaketleri(d.id);
  const hazirla = usePaketHazirla(d.id);
  const { bildir } = useBildirim();
  const liste = paketler.data?.paketler ?? [];
  const son = liste[0];
  const gonderilen = liste.find((p) => p.gonderme !== null);
  const yap = async () => {
    try {
      const c = await hazirla.mutateAsync({ surum: d.surum });
      const yeni = c.paketler[0];
      bildir('tamam', yeni ? `P${String(yeni.no)} hazırlandı` : 'Paket hazırlandı');
    } catch (e) {
      bildir('hata', hataIletisi(e, 'Paket hazırlanamadı.'));
    }
  };
  return (
    <section className="km-ppap-paket" aria-label="Gönderim paketleri">
      <span className="km-ppap-etiket">Paket</span>
      {paketler.isError ? <span className="km-ppap-not">Paketler okunamadı</span>
        : son ? (
          <span className="km-ppap-paket-son">
            <Rozet ton="bilgi">{`P${String(son.no)}`}</Rozet>
            <span>{zamanKisa(son.hazirlama)}</span>
            <span>{`hazırlayan: ${kisiUnvanMetni(son.hazirlayanAd, son.hazirlayanUnvan) ?? '—'}`}</span>
            {liste.length > 1 && <span className="km-ppap-etiket">{`${String(liste.length)} paket`}</span>}
          </span>
        ) : <span className="km-ppap-etiket">{paketler.isPending ? 'Yükleniyor' : 'Henüz paket yok'}</span>}
      {son && <PaketOnayi d={d} p={son} onaylar={onaylar} />}
      {son && <PaketPdfi d={d} p={son} yazar={yazar} />}
      {/* Paket kalıcıdır (silinemez): düğmenin yanında ne yapacağı yazılır; istek sürerken düğme kapalı ve "Hazırlanıyor…" der. */}
      {yazar && (
        <span className="km-ppap-paket-hazirla">
          <span className="km-ppap-not" id={`ppap-paket-ipucu-${String(d.id)}`}>{`Geçerli içeriği P${String((son?.no ?? 0) + 1)} olarak dondurur; silinemez.`}</span>
          <Dugme simge="box" yukleniyor={hazirla.isPending} disabled={hazirla.isPending} aria-describedby={`ppap-paket-ipucu-${String(d.id)}`}
            onClick={() => void yap()}>{hazirla.isPending ? 'Hazırlanıyor…' : 'Paketi hazırla'}</Dugme>
        </span>
      )}
      {gonderilen && <GonderimSatiri d={d} p={gonderilen} />}
    </section>
  );
}

// 4206 D5: son gönderilen paket: gönderen ve zaman; müşteri kararı (rozet, karar veren, zaman, not) ve imzalı PSW indirmesi.
function GonderimSatiri({ d, p }: { d: PpapDosyaCevabi['dosya']; p: PpapPaketOzeti }) {
  const { bildir } = useBildirim();
  const [iniyor, iniyorYaz] = useState(false);
  const indir = async () => {
    iniyorYaz(true);
    try {
      const veri = await ikiliOku(musteriPswYolu(d.id, p.no));
      const t = ekTuru(veri);
      kaydet(veri, `PPAP-${String(d.id)} P${String(p.no)} imzalı PSW.${t.uzanti}`, t.mime);
    } catch (e) {
      bildir('hata', hataIletisi(e, 'İmzalı PSW indirilemedi.'));
    } finally {
      iniyorYaz(false);
    }
  };
  return (
    <div className="km-ppap-gonderim" role="group" aria-label="Gönderim">
      <span>{`P${String(p.no)} gönderildi: ${p.gonderenAd ?? '—'} · ${p.gonderme === null ? '—' : zamanKisa(p.gonderme)}`}</span>
      {p.musteriKarari === null ? <Rozet ton="pasif" gorunum="cizgi">Müşteri kararı bekleniyor</Rozet> : (
        <>
          <Rozet ton={PSW_ADI[p.musteriKarari].ton}>{PSW_ADI[p.musteriKarari].metin}</Rozet>
          <span>{`${p.kararVerenAd ?? '—'} · ${p.kararZamani === null ? '—' : zamanKisa(p.kararZamani)}`}</span>
          {p.musteriKararNotu && <span className="km-ppap-gonderim-not">{`Müşteri notu: ${p.musteriKararNotu}`}</span>}
          {p.musteriPswVar && <Dugme simge="download" disabled={iniyor} yukleniyor={iniyor} onClick={() => void indir()}>İmzalı PSW</Dugme>}
        </>
      )}
    </div>
  );
}

// 4206 D5 (KURGU 23): PSW durumu elle seçilmez. Hazırlanıyor: "Müşteriye gönder" (son paket onaylı, PDF'li, eksiksiz ve güncel);
// Gönderildi: "Müşteri kararı" ve "Geri çek"; Şartlı onay: "Yeniden sunum" (Hazırlanıyor'a; düzeltilip yeni paket gönderilir).
// Yalnız onay yetkisine ve kapanmamış dosyaya; sunucu kapıyı yeniden denetler.
function PswEylemi({ d }: { d: PpapDosyaCevabi['dosya'] }) {
  const { yap, mesgul } = useKomut();
  const paketler = usePpapPaketleri(d.id);
  const { bildir } = useBildirim();
  const [soru, soruYaz] = useState<{ no: number; eksik: number | null; eski: boolean } | 'geri' | null>(null);
  const [okunuyor, okunuyorYaz] = useState(false);
  const [karar, kararYaz] = useState(false);
  const liste = paketler.data?.paketler ?? [];
  const gonderilen = liste.find((p) => p.gonderme !== null) ?? null;
  if (d.pswDurumu === 'sartli') {
    return (
      <Dugme simge="rotate" disabled={mesgul} yukleniyor={mesgul}
        onClick={() => void yap({ tur: 'psw', id: d.id, durum: 'hazirlaniyor', surum: d.surum }, 'Yeniden sunum: dosya Hazırlanıyor\'a alındı')}>Yeniden sunum</Dugme>
    );
  }
  if (d.pswDurumu === 'gonderildi') {
    if (soru === 'geri') {
      return (
        <span className="km-ppap-psw-soru" role="group" aria-label="Gönderimi geri çek">
          <span className="km-ppap-not">Dosya Hazırlanıyor'a döner; yeniden göndermek için yeni paket hazırlanır. Gönderim izi kalır.</span>
          <Dugme simge="back" tur="birincil" disabled={mesgul} yukleniyor={mesgul} onClick={() => void (async () => {
            await yap({ tur: 'psw', id: d.id, durum: 'hazirlaniyor', surum: d.surum }, 'Gönderim geri çekildi');
            soruYaz(null);
          })()}>Geri çek</Dugme>
          <Dugme simge="x" disabled={mesgul} onClick={() => soruYaz(null)}>Vazgeç</Dugme>
        </span>
      );
    }
    return (
      <>
        <Dugme simge="clipboard-check" tur="birincil" disabled={mesgul || paketler.isPending} onClick={() => kararYaz(true)}>Müşteri kararı</Dugme>
        <Dugme simge="back" disabled={mesgul} onClick={() => soruYaz('geri')}>Geri çek</Dugme>
        {karar && <KararPenceresi d={d} paket={gonderilen} kapat={() => kararYaz(false)} />}
      </>
    );
  }
  if (paketler.isPending) return null;
  if (paketler.isError) return <span className="km-ppap-not">Paketler okunamadı</span>;
  const son = liste[0];
  const engel = gonderimEngeli(son);
  if (engel !== null || son === undefined) return <span className="km-ppap-not">{engel}</span>;
  const ac = async () => {
    okunuyorYaz(true);
    try {
      const { icerik } = await paketOku(d.id, son.no);
      const donmus = paketDosyasi(icerik);
      soruYaz({ no: son.no, eksik: eksikOgeSayisi(icerik), eski: donmus === null || donmus.dosya.surum !== d.surum });
    } catch (e) {
      bildir('hata', hataIletisi(e, 'Paket okunamadı.'));
    } finally {
      okunuyorYaz(false);
    }
  };
  if (soru !== null && soru !== 'geri') {
    const p = `P${String(soru.no)}`;
    const engelMetni = soru.eksik === null ? `${p} içeriği okunamadı; yeni paket hazırlayın.`
      : soru.eksik > 0 ? `${p} içinde ${String(soru.eksik)} öğe eksik (PDF'te EKSİK sayfası): öğeyi tamamlayıp yeni paket hazırlayın.`
        : soru.eski ? `${p} hazırlandıktan sonra dosya değişti: göndermeden önce yeni paket hazırlayın.` : null;
    return (
      <span className="km-ppap-psw-soru" role="group" aria-label="Müşteriye gönderim">
        <span className={engelMetni === null ? 'km-ppap-not' : 'km-ppap-uyari'} role={engelMetni === null ? undefined : 'status'}>
          {engelMetni ?? `${p} müşteriye gönderilir; gönderilen dosyanın seviye ve öğeleri değişmez.`}
        </span>
        {engelMetni === null && (
          <Dugme simge="mail" tur="birincil" disabled={mesgul} yukleniyor={mesgul} onClick={() => void (async () => {
            await yap({ tur: 'gonder', id: d.id, surum: d.surum }, `${p} müşteriye gönderildi`);
            soruYaz(null);
          })()}>{mesgul ? 'Gönderiliyor…' : 'Gönder'}</Dugme>
        )}
        <Dugme simge="x" disabled={mesgul} onClick={() => soruYaz(null)}>Vazgeç</Dugme>
      </span>
    );
  }
  return <Dugme simge="mail" disabled={okunuyor} yukleniyor={okunuyor} onClick={() => void ac()}>Müşteriye gönder</Dugme>;
}

// Müşteri kararı gönderilen son pakete bir kez yazılır; şartlı onay ve ret not ister. İmzalı PSW isteğe bağlıdır ve yalnız gönderilmiş
// paketi olan dosyada eklenir (D5 öncesi gönderilmiş dosyada karar yalnız dosyaya yazılır).
function KararPenceresi({ d, paket, kapat }: { d: PpapDosyaCevabi['dosya']; paket: PpapPaketOzeti | null; kapat: () => void }) {
  const { yap, mesgul } = useKomut();
  const { bildir } = useBildirim();
  const secici = useRef<HTMLInputElement>(null);
  const [karar, kararYaz] = useState<PpapMusteriKarari>('onaylandi');
  const [not, notYaz] = useState('');
  const [ek, ekYaz] = useState<File | null>(null);
  const [yukleniyor, yukleniyorYaz] = useState<number | null>(null);
  const notTemiz = not.trim();
  const notEksik = kararNotuGerekir(karar) && notTemiz === '';
  const kaydet = async () => {
    let ekGovde: { ozet: string; ad: string } | null = null;
    if (ek !== null) {
      yukleniyorYaz(0);
      try {
        ekGovde = { ozet: await dosyaYukle(new Uint8Array(await ek.arrayBuffer()), (oran) => { yukleniyorYaz(oran); }), ad: ek.name || 'imzali-psw.pdf' };
      } catch (e) {
        bildir('hata', e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'İmzalı PSW yüklenemedi.'));
        return;
      } finally {
        yukleniyorYaz(null);
      }
    }
    const c = await yap({ tur: 'musteri-karari', id: d.id, govde: { karar, not: notTemiz === '' ? null : notTemiz, ek: ekGovde, surum: d.surum } },
      `Müşteri kararı yazıldı: ${PSW_ADI[karar].metin}`);
    if (c !== null) kapat();
  };
  const isliyor = mesgul || yukleniyor !== null;
  return (
    <Pencere acik kapat={kapat} baslik="Müşteri kararı" alt={(
      <>
        <Dugme onClick={kapat} disabled={isliyor}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={notEksik || isliyor} yukleniyor={isliyor} onClick={() => void kaydet()}>Kaydet</Dugme>
      </>
    )}>
      <div className="km-ppap-form">
        <Secim etiket="Karar" secenekler={MUSTERI_KARARLARI.map((k) => ({ deger: k, baslik: PSW_ADI[k].metin }))} value={karar}
          onChange={(e) => kararYaz(e.target.value as PpapMusteriKarari)} />
        <CokSatir etiket={kararNotuGerekir(karar) ? 'Müşterinin notu' : 'Müşterinin notu (isteğe bağlı)'} value={not} maxLength={KARAR_NOTU_SINIRI}
          required={kararNotuGerekir(karar)} onChange={(e) => notYaz(e.target.value)}
          hata={notEksik && not !== '' ? 'Şartlı onay ve retde müşterinin notunu yazın.' : undefined}
          ipucu={kararNotuGerekir(karar) ? 'Şartlı onay ve retde zorunlu: müşterinin şartı ya da ret gerekçesi.' : undefined} />
        {paket !== null ? (
          <div className="km-ppap-ek-ekle">
            <span className="km-ppap-etiket">İmzalı PSW (isteğe bağlı; PDF ya da resim)</span>
            <input ref={secici} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" aria-label="İmzalı PSW seç"
              onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ''; ekYaz(f); }} />
            <Dugme simge="upload" disabled={isliyor} onClick={() => secici.current?.click()}>{ek === null ? 'İmzalı PSW ekle' : 'Başka dosya seç'}</Dugme>
            {ek !== null && <span className="km-ppap-not">{ek.name}</span>}
            {ek !== null && <Dugme simge="x" disabled={isliyor} aria-label="İmzalı PSW'yi çıkar" onClick={() => ekYaz(null)}>Çıkar</Dugme>}
            {yukleniyor !== null && <span className="km-ppap-not" role="status">Yükleniyor %{Math.round(yukleniyor * 100)}</span>}
          </div>
        ) : <p className="km-ppap-not">Bu dosya önceki sürümde gönderildi, gönderilen paketi yok: karar yalnız dosyaya yazılır, imzalı PSW eklenmez.</p>}
        <p className="km-ppap-not">
          {`Karar ${paket === null ? 'dosyaya' : `P${String(paket.no)} paketine`} bir kez yazılır, geri alınmaz. Onaylandı ve Reddedildi dosyayı kapatır; şartlı onayda düzeltip yeniden sunulur.`}
        </p>
      </div>
    </Pencere>
  );
}

// 4206 D4 (karar 11): son paketin elektronik onayı. Onaylayan adı, görevi ve zamanı pakete bir kez yazılır, geri alınmaz; PDF onaydan
// sonra üretilir ve PSW'ye bu bilgiyle basılır. Onaylamak onay yetkisine ve yazılabilir dosyaya açıktır (sunucu da denetler).
function PaketOnayi({ d, p, onaylar }: { d: PpapDosyaCevabi['dosya']; p: PpapPaketOzeti; onaylar: boolean }) {
  const onayla = usePaketOnayla(d.id);
  const { bildir } = useBildirim();
  const [soru, soruYaz] = useState(false);
  if (p.onaylandi !== null) {
    return (
      <span className="km-ppap-paket-onay">
        <Rozet ton="tamam">Onaylı</Rozet>
        <span>{`Onaylayan: ${kisiUnvanMetni(p.onaylayanAd, p.onaylayanUnvan) ?? '—'} · ${zamanKisa(p.onaylandi)}`}</span>
      </span>
    );
  }
  // D4'ten önce onaysız PDF'lenmiş paket onaylanamaz (onay PDF'ten önce gelir); yol yeni paket.
  if (p.pdfOzeti !== null) return <span className="km-ppap-not">{`P${String(p.no)} onaysız; onay için yeni paket hazırlanır`}</span>;
  // Gönderilmiş ya da kapalı dosyada onay yazılmaz: bekleyen bir onay yok, paket onaysız kalmıştır (D5 öncesi gönderim).
  if (!icerikYazilir(d)) return <Rozet ton="pasif" gorunum="cizgi">Onaysız</Rozet>;
  if (!onaylar) return <Rozet ton="pasif" gorunum="cizgi">Onay bekliyor</Rozet>;
  const yap = async () => {
    try {
      await onayla.mutateAsync(p.no);
      soruYaz(false);
      bildir('tamam', `P${String(p.no)} onaylandı`);
    } catch (e) {
      soruYaz(false);
      bildir('hata', hataIletisi(e, 'Paket onaylanamadı.'));
    }
  };
  if (soru) {
    return (
      <span className="km-ppap-paket-onay" role="group" aria-label="Paket onayı">
        <span className="km-ppap-not">{`P${String(p.no)} onaylanır; onaydan sonra PDF üretilir, onay geri alınmaz.`}</span>
        <Dugme simge="clipboard-check" tur="birincil" disabled={onayla.isPending} yukleniyor={onayla.isPending} onClick={() => void yap()}>
          {onayla.isPending ? 'Onaylanıyor…' : 'Onayla'}
        </Dugme>
        <Dugme simge="x" disabled={onayla.isPending} onClick={() => soruYaz(false)}>Vazgeç</Dugme>
      </span>
    );
  }
  return <Dugme simge="clipboard-check" onClick={() => soruYaz(true)}>{`P${String(p.no)} onayla`}</Dugme>;
}

// 4206 D3c: son paketin PDF'i. Üretmek yazana (yazılabilir dosyada, PDF yokken), indirmek ve iç kopya okura; ikisi de PDF süzülmemiş
// içerik taşıdığı için stok ve değişiklik okuma izni ister (sunucu da aynısını denetler). İç kopya sunucuya yazılmaz.
function PaketPdfi({ d, p, yazar }: { d: PpapDosyaCevabi['dosya']; p: PpapPaketOzeti; yazar: boolean }) {
  const { no } = p;
  const pdfVar = p.pdfOzeti !== null;
  const izin = ppapPdfIzni(useOturum().data?.islemler ?? []);
  const logo = useKurumLogosu(izin).data?.logo;
  const yaz = usePaketPdfYaz(d.id);
  const { bildir } = useBildirim();
  const [is, isYaz] = useState<'uret' | 'ic' | 'indir' | 'hazirla' | null>(null);
  // PDF pakete bir kez saklanır ve yeniden üretilmez: üretmeden önce eksik öğe sayısıyla onay istenir.
  const [onay, onayYaz] = useState<{ icerik: PpapPaketIcerigi; eksik: number | null } | null>(null);
  const ad = `PPAP-${String(d.id)} P${String(no)}`;
  const uret = async (icKopya: boolean, icerik?: PpapPaketIcerigi): Promise<Uint8Array> => ppapPdf({
    dosyaId: d.id, paketNo: no, paket: p, icerik: icerik ?? (await paketOku(d.id, no)).icerik, icKopya, logo: logoBelgesi(logo),
    ek: (oge, ozet) => ikiliOku(`${ppapPaketYolu(d.id, no)}/ekler/${String(oge)}/${ozet}`),
  });
  const calis = async (tur: 'uret' | 'ic' | 'indir' | 'hazirla'): Promise<void> => {
    isYaz(tur);
    try {
      if (tur === 'indir') pdfIndir(await ikiliOku(`${ppapPaketYolu(d.id, no)}/pdf`), pdfDosyaAdi(ad));
      else if (tur === 'ic') pdfIndir(await uret(true), pdfDosyaAdi(`${ad} iç kopya`));
      else if (tur === 'hazirla') {
        const { icerik } = await paketOku(d.id, no);
        onayYaz({ icerik, eksik: eksikOgeSayisi(icerik) });
      } else {
        const veri = await uret(false, onay?.icerik);
        const ozet = await dosyaYukle(veri, () => undefined);
        await yaz.mutateAsync({ no, govde: { ozet } });
        onayYaz(null);
        bildir('tamam', `P${String(no)} PDF'i üretildi`);
      }
    } catch (e) {
      if (tur === 'uret') onayYaz(null);
      bildir('hata', e instanceof ApiHatasi && e.durum === 409 ? 'Bu paketin PDF\'i bu arada üretildi; liste yenilendi.' : hataIletisi(e, 'PDF hazırlanamadı.'));
    } finally {
      isYaz(null);
    }
  };
  if (!izin) return <span className="km-ppap-not">{pdfVar ? `P${String(no)} PDF'i var; ` : ''}PDF için stok ve değişiklik okuma izni gerekir</span>;
  if (onay !== null && !pdfVar) {
    return (
      <span className="km-ppap-paket-pdf" role="group" aria-label="PDF onayı">
        <span className="km-ppap-not">
          {`P${String(no)} PDF'i pakete bir kez saklanır, sonra yeniden üretilmez.`}
          {onay.eksik !== null && onay.eksik > 0 ? ` ${String(onay.eksik)} öğe EKSİK sayfası olarak girer.` : ''}
        </span>
        <Dugme simge="file" tur="birincil" disabled={is !== null} yukleniyor={is === 'uret'} onClick={() => void calis('uret')}>{is === 'uret' ? 'PDF üretiliyor…' : 'Üret ve sakla'}</Dugme>
        <Dugme simge="x" disabled={is !== null} onClick={() => onayYaz(null)}>Vazgeç</Dugme>
      </span>
    );
  }
  return (
    <span className="km-ppap-paket-pdf">
      {pdfVar
        ? <Dugme simge="download" disabled={is !== null} yukleniyor={is === 'indir'} onClick={() => void calis('indir')}>PDF indir</Dugme>
        : yazar && (p.onaylandi === null
          ? <span className="km-ppap-not">PDF için önce paket onaylanır</span>
          : <Dugme simge="file" disabled={is !== null} yukleniyor={is === 'hazirla'} onClick={() => void calis('hazirla')}>PDF üret</Dugme>)}
      <Dugme simge="lock" disabled={is !== null} yukleniyor={is === 'ic'} onClick={() => void calis('ic')}>İç kopya (müşteriye verilmez)</Dugme>
    </span>
  );
}

// 4206 D4: PSW bilgileri (müşteri, sipariş no, parça ağırlığı). Paket hazırlanınca içerikle donar; PDF'in kapağına ve PSW'ye basılır.
// Okuma herkese; düzenleme yazana ve yazılabilir dosyada (gönderilmiş ya da kapalı dosyada salt okuma).
function PswBilgileri({ d, yazar }: { d: PpapDosyaCevabi['dosya']; yazar: boolean }) {
  const [acik, acikYaz] = useState(false);
  return (
    <section className="km-ppap-psw-bilgi" aria-label="PSW bilgileri">
      <span className="km-ppap-etiket">PSW bilgileri</span>
      <dl>
        <div><dt>Müşteri</dt><dd>{d.musteriAd ?? '—'}</dd></div>
        <div><dt>Sipariş no</dt><dd>{d.siparisNo ?? '—'}</dd></div>
        <div><dt>Parça ağırlığı</dt><dd>{agirlikMetni(d.parcaAgirligiKg) ?? '—'}</dd></div>
      </dl>
      {yazar && <Dugme simge="edit" onClick={() => acikYaz(true)}>Düzenle</Dugme>}
      {acik && <PswPenceresi d={d} kapat={() => acikYaz(false)} />}
    </section>
  );
}

const BEKLEME_MS = 250;
type SeciliMusteri = { id: number; baslik: string } | null;
interface PswAlanlari { musteri: SeciliMusteri; siparis: string; agirlik: string }
const pswAlanlari = (d: PpapDosyaCevabi['dosya']): PswAlanlari => ({
  musteri: d.musteriFirmaId === null ? null : { id: d.musteriFirmaId, baslik: d.musteriAd ?? `#${String(d.musteriFirmaId)}` },
  siparis: d.siparisNo ?? '', agirlik: d.parcaAgirligiKg === null ? '' : String(Number(d.parcaAgirligiKg)).replace('.', ','),
});
// Müşteri sunucuda aranır (aktif müşteriler, en çok 20); seçili müşteri aramada çıkmasa da listede kalır.
function PswPenceresi({ d, kapat }: { d: PpapDosyaCevabi['dosya']; kapat: () => void }) {
  const { yap, mesgul } = useKomut();
  const [ara, araYaz] = useState('');
  const [aranan, arananYaz] = useState('');
  useEffect(() => {
    const z = window.setTimeout(() => arananYaz(ara.trim()), BEKLEME_MS);
    return () => window.clearTimeout(z);
  }, [ara]);
  const musteriler = usePpapMusterileri(aranan, true);
  const [taslak, taslakYaz] = useState<PswAlanlari | null>(null);
  const [hata, hataYaz] = useState<ReddedilenDeneme | null>(null);
  const acilis = useAcilisParcasi(d, (x) => [x.musteriFirmaId, x.siparisNo, x.parcaAgirligiKg], taslak !== null), k = acilis.kayit;
  const { musteri, siparis, agirlik } = taslak ?? pswAlanlari(k);
  const yaz = (alan: Partial<PswAlanlari>) => taslakYaz({ musteri, siparis, agirlik, ...alan });
  const sonuc = (musteriler.data?.musteriler ?? []).map((m) => ({ id: m.id, baslik: m.kod ? `${m.ad} (${m.kod})` : m.ad }));
  const secenekler = [
    { deger: '', baslik: 'Müşteri yok' },
    ...(musteri !== null && !sonuc.some((m) => m.id === musteri.id) ? [{ deger: String(musteri.id), baslik: musteri.baslik }] : []),
    ...sonuc.map((m) => ({ deger: String(m.id), baslik: m.baslik })),
  ];
  const kg = agirlikGirdisi(agirlik);
  const siparisNo = siparis.trim() === '' ? null : siparis.trim();
  const degisti = (musteri?.id ?? null) !== k.musteriFirmaId || siparisNo !== k.siparisNo
    || (kg !== 'hata' && (kg === null ? k.parcaAgirligiKg !== null : k.parcaAgirligiKg === null || Number(kg) !== Number(k.parcaAgirligiKg)));
  const kaydet = async () => {
    if (kg === 'hata') return;
    hataYaz(null);
    const c = await yap({ tur: 'psw-alanlari', id: d.id, govde: { musteriFirmaId: musteri?.id ?? null, siparisNo, parcaAgirligiKg: kg, surum: k.surum } },
      'PSW bilgileri kaydedildi', (ileti) => hataYaz({ ileti, surum: k.surum }));
    if (c !== null) kapat();
  };
  return (
    <Pencere acik kapat={kapat} baslik="PSW bilgileri" alt={(
      <>
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={!degisti || kg === 'hata' || mesgul} yukleniyor={mesgul} onClick={() => void kaydet()}>Kaydet</Dugme>
      </>
    )}>
      <div className="km-ppap-form">
        <DosyaHatasiKutusu hata={hata} surum={d.surum} yenile={acilis.yeni === null ? undefined : () => { taslakYaz(null); hataYaz(null); }} />
        <span className="km-ppap-etiket" aria-hidden="true">Müşteri ara</span>
        <AramaKutusu etiket="Müşteri ara" deger={ara} degistir={araYaz} yerTutucu="Müşteri adı ya da kodu" />
        <Secim etiket="Müşteri" secenekler={secenekler} value={musteri === null ? '' : String(musteri.id)}
          ipucu={musteriler.isError ? 'Müşteriler okunamadı.' : 'Yalnız aktif müşteriler; en çok 20 sonuç, daraltmak için arayın.'}
          onChange={(e) => {
            const id = Number(e.target.value);
            yaz({ musteri: e.target.value === '' ? null : sonuc.find((m) => m.id === id) ?? musteri });
          }} />
        <Girdi etiket="Sipariş no" value={siparis} maxLength={60} onChange={(e) => yaz({ siparis: e.target.value })} />
        <Girdi etiket="Parça ağırlığı (kg)" value={agirlik} inputMode="decimal" onChange={(e) => yaz({ agirlik: e.target.value })}
          hata={kg === 'hata' ? 'Sıfırdan büyük bir sayı yazın; en çok 4 ondalık (ör. 1,25).' : undefined} />
        <p className="km-ppap-not">Bu bilgiler paket hazırlanınca pakete donar; hazırlanmış paketin PDF'i değişmez.</p>
      </div>
    </Pencere>
  );
}

export function PpapKlasoru({ id, yetki, kapat }: { id: number; yetki: EkranOzellikleri['yetki']; kapat: () => void }) {
  const sorgu = usePpapDosyasi(id);
  const telefon = useTelefon();
  const { yap, mesgul } = useKomut();
  const [secili, seciliYaz] = useState<number | null>(null);
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => void sorgu.refetch()} />;
  const c = sorgu.data;
  const d = c.dosya;
  const gruplar = ayracGruplari(c.ogeler, d.seviye);
  const ilk = gruplar[0]?.ogeler[0]?.oge ?? 1;
  const acikOge = c.ogeler.find((o) => o.oge === (secili ?? ilk)) ?? null;
  const ayrintiGoster = !telefon || secili !== null;
  const listeGoster = !telefon || secili === null;
  const oran = d.gonderilecek === 0 ? 0 : Math.round((d.hazir / d.gonderilecek) * 100);
  const yazar = yetki.yaz && icerikYazilir(d);
  return (
    <div className="km-ppap">
      <SayfaBasligi baslik={dosyaBasligi(d)} simge="file" geri={{ etiket: 'PPAP dosyaları', yap: kapat }}
        alt={`${NEDEN_ADI[d.neden]} · açan ${d.acanAd ?? '—'} · ${trd(d.acilis)}${d.aciklama ? ` · ${d.aciklama}` : ''}`} />
      <section className="km-ppap-ust" aria-label="Dosya özeti">
        <div className="km-ppap-seviye" role="group" aria-label="Sunum seviyesi">
          <span className="km-ppap-etiket">Seviye</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-pressed={d.seviye === n} disabled={!yazar || mesgul} title={SEVIYE_ACIKLAMASI[n]}
              onClick={() => { if (n !== d.seviye) void yap({ tur: 'seviye', id: d.id, seviye: n, surum: d.surum }, `Seviye ${String(n)}`); }}>{n}</button>
          ))}
        </div>
        <div className="km-ppap-hazirlik">
          <span>Gönderilecek {d.gonderilecek} öğeden {d.hazir} hazır</span>
          <progress max={Math.max(d.gonderilecek, 1)} value={d.hazir} aria-label={`Hazırlık yüzde ${String(oran)}`} />
        </div>
        <div className="km-ppap-psw">
          <span className="km-ppap-etiket">PSW</span>{pswRozeti(d.pswDurumu)}
          {yetki.onayla && !d.kapali && <PswEylemi d={d} />}
        </div>
      </section>
      <PswBilgileri d={d} yazar={yazar} />
      <PaketSeridi d={d} yazar={yazar} onaylar={yetki.onayla && icerikYazilir(d)} />
      {d.kapali && <p className="km-ppap-not">Dosya kapalı: onaylanan ya da reddedilen dosya değişmez. Yeniden sunum için yeni dosya açın.</p>}
      {d.pswDurumu === 'gonderildi' && (
        <p className="km-ppap-not">Dosya gönderildi: seviye ve öğeler gönderilen hâliyle kalır. Düzeltmek için gönderimi geri çekin.</p>
      )}
      <div className="km-ppap-klasor">
        {listeGoster && (
          <nav className="km-ppap-ayraclar" aria-label="PPAP öğeleri">
            {gruplar.map((g) => (
              <div key={g.anahtar}>
                <h3 className="km-ppap-grup">{g.baslik}</h3>
                <ul>
                  {g.ogeler.map((o) => (
                    <li key={o.oge}>
                      <button type="button" aria-current={!telefon && acikOge?.oge === o.oge ? 'true' : undefined} onClick={() => seciliYaz(o.oge)}>
                        <span className="km-ppap-no">{o.oge}</span>
                        <span className="km-ppap-ad">{o.ad}</span>
                        {durumRozeti(o)}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        )}
        {ayrintiGoster && acikOge && (
          <OgeAyrintisi key={acikOge.oge} c={c} o={acikOge} yazar={yetki.yaz} geri={telefon ? () => seciliYaz(null) : null} />
        )}
      </div>
    </div>
  );
}

const LISTE_ARACI: TabloAraci<PpapDosyaOzeti> = { gorunum: { anahtar: 'kalite-merkezi-ppap' } };

export function PpapDosyalari({ yetki, gecis, gecisTamam }: EkranOzellikleri) {
  const liste = usePpapListesi();
  // Telefon kartında onaylayan yoktur; seçenek düğmesi orada yalnız yer kaplardı.
  const telefon = useTelefon();
  const [acik, acikYaz] = useState<number | null>(null);
  const [yeni, yeniYaz] = useState(false);
  useEffect(() => {
    if (!gecis?.ac) return;
    const n = Number(gecis.ac);
    if (Number.isInteger(n) && n > 0) acikYaz(n);
    else if (gecis.ac === YENI_KAYIT && yetki.yaz) yeniYaz(true);
    gecisTamam();
  // Geçiş bir kez işlenir.
  }, [gecis]);
  if (acik !== null) return <PpapKlasoru id={acik} yetki={yetki} kapat={() => acikYaz(null)} />;
  const sutunlar: Sutun<PpapDosyaOzeti>[] = [
    { anahtar: 'no', baslik: 'Dosya', kirilmaz: true, mono: true, hucre: (d) => `PPAP-${String(d.id)}` },
    { anahtar: 'parca', baslik: 'Parça', hucre: (d) => [d.parcaKodu, d.parcaAdi].filter(Boolean).join(' ') || '—', kartta: true },
    { anahtar: 'rev', baslik: 'Revizyon', kirilmaz: true, hucre: (d) => d.revizyon ?? '—', kartta: true },
    { anahtar: 'seviye', baslik: 'Seviye', kirilmaz: true, hucre: (d) => String(d.seviye), kartta: true },
    { anahtar: 'neden', baslik: 'Neden', hucre: (d) => NEDEN_ADI[d.neden] },
    { anahtar: 'durum', baslik: 'PSW', csv: (d) => PSW_ADI[d.pswDurumu].metin, hucre: (d) => pswRozeti(d.pswDurumu) },
    kayitIziSutunu((d) => d.iz), ...(telefon ? [] : [{ ...onaylayanSutunu<PpapDosyaOzeti>((d) => d.onaylar), ilkGizli: true }]),
  ];
  return (
    <div className="km-ppap">
      <SayfaBasligi baslik="PPAP dosyaları" simge="file"
        alt="Parça revizyonu başına müşteri sunum dosyası. Seviye hangi kaydın gönderileceğini belirler; durumlar kaynaklarından okunur."
        birincil={yetki.yaz ? { etiket: 'PPAP dosyası aç', simge: 'plus', yap: () => yeniYaz(true) } : undefined} />
      {liste.isError ? <DurumKutusu durum="hata" hata={liste.error} yenile={() => void liste.refetch()} /> : (
        <Tablo<PpapDosyaOzeti> etiket="PPAP dosyaları" kip="kayit" sutunlar={sutunlar} satirlar={liste.data?.dosyalar ?? []} yukleniyor={liste.isPending}
          satirAnahtari={(d) => d.id} satirSec={(d) => acikYaz(d.id)} arac={telefon ? undefined : LISTE_ARACI}
          bosMesaj="Henüz PPAP dosyası yok. Bir parçanın güncel resim revizyonu için dosya açın." />
      )}
      <PpapAcPenceresi acik={yeni} kapat={() => yeniYaz(false)} acildi={(id) => { acikYaz(id); }} />
    </div>
  );
}

export const PpapDosyalariSayaci: KmSayaci = null;
