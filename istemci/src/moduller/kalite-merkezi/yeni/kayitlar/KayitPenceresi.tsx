import { useState } from 'react';
import { BilgiListesi, Dugme, Menu, OnayPenceresi, Pencere, Rozet, useBildirim, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { sayiMetni, trd, zamanKisa } from '../bicim.ts';
import { Ekler } from '../Ekler.tsx';
import { eskiDurumEtiketiMi } from '../formlar/durum-etiketi.ts';
import { durumOf, ONAY_BEKLIYOR, ONAYLANDI, TASLAK } from '../formlar/durum.ts';
import { EtiketMerkezindeBas } from '../formlar/FormBelgesi.tsx';
import type { FormIsleri } from '../formlar/isler.tsx';
import { GecmisPenceresi } from '../GecmisPenceresi.tsx';
import { gkkPdfAdresi } from '../giris/GkkFormu.tsx';
import { miktarMetni } from '../giris/ortak.ts';
import { hataliPdfAdresi } from '../hatali/ortak.ts';
import { aqlMetni, retAciklamasi } from '../lot/hesap.ts';
import { LotBelgesi } from '../lot/LotBelgesi.tsx';
import { FaiPaketi, faiIcerigi } from '../muayene/FaiPaketi.tsx';
import { MuayeneBelgesi } from '../muayene/MuayeneBelgesi.tsx';
import { useOnizleme } from '../Onizleme.tsx';
import type { KmKoleksiyonu, Lot, Muayene } from '../tipler.ts';
import { useKmKomutu, type KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import { TUR_ADI, type KaliteKaydi, type KayitKaynagi } from './satirlar.ts';

const YAKIN_SINIRI = 5;
const KOL: Readonly<Partial<Record<KayitKaynagi['tur'], KmKoleksiyonu>>> = { muayene: 'insp', fai: 'insp', lot: 'lot', form: 'frm' };
const dolu = (v: unknown): string | null => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
type Bilgi = readonly (readonly [string, string | null])[];

function ozelBilgi(k: KayitKaynagi): Bilgi {
  switch (k.tur) {
    case 'muayene': case 'fai': {
      const ch = k.r.chars ?? [], ret = ch.filter((c) => c.sonuc === 'NOK').length;
      return [['Muayeneci', dolu(k.r.muayeneci)], ['Revizyon', dolu(k.r.rev)], ['Numune', k.r.numune == null ? null : sayiMetni(k.r.numune)], ['Ölçüm', `${String(ch.length)} karakteristik${ret > 0 ? `, ${String(ret)} ret` : ''}`]];
    }
    case 'lot': return [['Muayeneci', dolu(k.r.muayeneci)], ['Parti', k.r.N == null ? null : sayiMetni(k.r.N)], ['Plan', [k.r.seviye, k.r.siddet || 'Normal', k.r.mj ? `majör AQL ${aqlMetni(k.r.mj)}` : null].filter(Boolean).join(', ')],
      ['Bulunan', [['kritik', k.r.bKr], ['majör', k.r.bMj], ['minör', k.r.bMn]].flatMap(([ad, n]) => (n == null ? [] : [`${String(n)} ${String(ad)}`])).join(', ') || null], ...(k.r.karar === 'Ret' ? [['Ret nedeni', dolu(retAciklamasi(k.r))] as const] : [])];
    case 'form': return [['Dolduran', dolu(k.r.dolduran)], ['Sonuç', dolu(k.r.sonuc)], ['Revizyon', dolu(k.r.rev)], ['Onaylayan', durumOf(k.r) === ONAYLANDI ? dolu(k.r.onaylayan) : null]];
    case 'giris': return [['Mal kabul', k.r.malKabulNo], ['Sipariş', dolu(k.r.siparisNo)], ['Gelen', `${miktarMetni(k.r.miktar)} ${k.r.birim ?? ''}`.trim()], ['Kabul', miktarMetni(k.r.kabulMiktar)], ['Hatalı', miktarMetni(k.r.hataliMiktar)], ['Uygunsuzluk', dolu(k.r.ncrNo)]];
    case 'fason': return [['Operasyon', `OP ${String(k.r.opNo)}`], ['Miktar', miktarMetni(k.r.miktar)]];
    case 'hatali': return [['Operasyon', `OP ${String(k.r.opNo)}`], ['Adet', String(k.r.adet)], ['Neden', k.r.neden]];
    case 'emir': return [['Miktar', k.r.miktar == null ? null : sayiMetni(k.r.miktar)], ['Termin', k.r.termin ? trd(k.r.termin) : null], ['Proje', dolu(k.r.proje)], ['Not', dolu(k.r.not)]];
    case 'belge': return [];
  }
}

interface Ozellikler {
  veri: KmVerisi; yetki: KmYetkisi; k: KaliteKaydi; yakinlar: readonly KaliteKaydi[]; isler: FormIsleri; dosya: MenuOgesi[]; kapat: () => void;
  ac: (k: KaliteKaydi) => void; formuAc: () => void; duzelt: (r: Muayene) => void; ncrAc: (kimlik: string) => void; lottanBildir: (l: Lot) => void;
}

// Sonuçlanmış kaydın özeti ve işlemleri. Kayıt kilitlidir: yanlışı yeni kayıtla düzeltilir.
export function KayitPenceresi({ veri, yetki, k, yakinlar, isler, dosya, kapat, ac, formuAc, duzelt, ncrAc, lottanBildir }: Ozellikler) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const onizle = useOnizleme();
  const [gecmis, gecmisYaz] = useState(false);
  // Kişi, soruyu gördüğü kaydı siler; soru dururken kayıt değişirse silme reddedilir.
  const [siliniyor, siliniyorYaz] = useState<KayitKaynagi | null>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const { kaynak } = k, kol = KOL[kaynak.tur], durum = kaynak.tur === 'form' ? durumOf(kaynak.r) : null;
  const eskiEtiket = kaynak.tur === 'form' && eskiDurumEtiketiMi(kaynak.r);
  const muayene = kaynak.tur === 'muayene' || kaynak.tur === 'fai' ? kaynak.r : null;
  const rapor = () => {
    if (muayene) onizle(`${k.no} raporu`, `Muayene_${k.no}`, <MuayeneBelgesi veri={veri} i={muayene} />);
    else if (kaynak.tur === 'lot') onizle(`${k.no} lot kabul kaydı`, `LotKabul_${k.no}`, <LotBelgesi veri={veri} l={kaynak.r} />);
    else if (kaynak.tur === 'form') isler.goruntule(kaynak.r);
  };
  const faiPaketi = (i: Muayene) => {
    onizle(`FAI paketi: ${k.no}`, `FAI_paketi_${k.no}`, <FaiPaketi veri={veri} icerik={faiIcerigi(veri, i)} komut={komut} />);
    void komut.faiPaketiIzi(i._id, i.no);
  };
  const sil = async () => {
    if (kol === undefined || siliniyor === null || siliniyor.tur === 'giris' || siliniyor.tur === 'fason' || siliniyor.tur === 'hatali') return;
    mesgulYaz(true);
    try { await komut.sil(kol, siliniyor.r); bildir('tamam', 'Kayıt silindi'); kapat(); } catch (e) { bildir('hata', hataIletisi(e, 'Kayıt silinemedi.')); siliniyorYaz(null); } finally { mesgulYaz(false); }
  };
  const ncr = kaynak.tur === 'hatali' && kaynak.r.ncrKimlik !== null ? veri.ncr.find((n) => n._id === kaynak.r.ncrKimlik) : kaynak.tur === 'giris' && kaynak.r.ncrNo ? veri.ncr.find((n) => n.no === kaynak.r.ncrNo) : undefined;
  const ogeler: MenuOgesi[] = [
    ...(kaynak.tur === 'fai' ? [{ anahtar: 'fai', baslik: 'FAI paketi', simge: 'file' as const, sec: () => { faiPaketi(kaynak.r); } }] : []),
    ...(yetki.yaz && muayene ? [{ anahtar: 'duzelt', baslik: 'Düzeltme kaydı aç', simge: 'edit' as const, sec: () => { duzelt(muayene); } }] : []),
    ...(yetki.yaz && kaynak.tur === 'lot' ? [{ anahtar: 'lottan-ncr', baslik: 'Uygunsuzluk bildir', simge: 'alert' as const, sec: () => { lottanBildir(kaynak.r); } }] : []),
    ...(kaynak.tur === 'form' ? [
      ...(durum !== ONAYLANDI && yetki.yaz && !eskiEtiket ? [{ anahtar: 'duzenle', baslik: 'Düzenle', simge: 'edit' as const, sec: () => { isler.duzenle(kaynak.r); } }] : []),
      ...(durum === ONAYLANDI && yetki.onayla ? [{ anahtar: 'geri-al', baslik: 'Onayı geri al', simge: 'back' as const, sec: () => { isler.onayiGeriAl(kaynak.r); } }] : []),
    ] : []),
    ...dosya,
    ...(ncr ? [{ anahtar: 'ncr', baslik: `Uygunsuzluk ${ncr.no ?? ''}`.trim(), simge: 'alert' as const, sec: () => { ncrAc(ncr._id); } }] : []),
    ...(kol !== undefined ? [{ anahtar: 'gecmis', baslik: 'Geçmiş: kim, neyi değiştirdi', simge: 'clock' as const, sec: () => { gecmisYaz(true); } }] : []),
    ...(kol !== undefined && yetki.silebilir(kol) ? [{ anahtar: 'sil', baslik: 'Sil', simge: 'trash' as const, ton: 'tehlike' as const, sec: () => { siliniyorYaz(kaynak); } }] : []),
  ];
  const pdf = kaynak.tur === 'giris' ? gkkPdfAdresi(kaynak.r.malKabulSatirId, false) : kaynak.tur === 'hatali' ? hataliPdfAdresi(kaynak.r.id) : null;
  const kilit = kaynak.tur === 'lot' ? (kaynak.r.karar ? 'Karar değişmez; yanlışsa uygunsuzluk bildirin.' : 'Kararı yazılmamış eski kayıt.')
    : muayene ? 'Sonuçlanmış kayıt değişmez; düzeltme yeni kayıtla yapılır.' : kaynak.tur !== 'form' || durum === ONAYLANDI ? 'Kayıt kapalı; değiştirilemez.' : null;
  return (
    <>
      <Pencere acik tur="yan" baslik={`${TUR_ADI[k.tur]} · ${k.no}`} kapat={kapat} yaziSorusu={false}
        alt={(
          <>
            {ogeler.length > 0 && <Menu etiket="Kayıt işlemleri" metin="İşlemler" ogeler={ogeler} />}
            {pdf !== null && <a className="tc-dugme tc-dugme-ikincil tc-dugme-normal" href={pdf} target="_blank" rel="noopener">PDF</a>}
            {(muayene || kaynak.tur === 'lot') && <Dugme simge="printer" onClick={rapor}>Rapor</Dugme>}
            {kaynak.tur === 'form' && <><EtiketMerkezindeBas r={kaynak.r} /><Dugme simge="printer" onClick={rapor}>Formu göster</Dugme></>}
            {pdf !== null && <Dugme tur="birincil" onClick={formuAc}>Formu aç</Dugme>}
            {kaynak.tur === 'form' && durum === TASLAK && yetki.yaz && <Dugme tur="birincil" onClick={() => { void isler.onayaGonder(kaynak.r); }}>Onaya gönder</Dugme>}
            {kaynak.tur === 'form' && durum === ONAY_BEKLIYOR && yetki.kapat && <Dugme tur="birincil" onClick={() => { isler.onayla(kaynak.r); }}>Onayla</Dugme>}
          </>
        )}>
        <div className="tc-km-u-kart">
          <div className="tc-km-u-ayir"><p className="tc-km-u-konu"><strong>{k.ad || TUR_ADI[k.tur]}</strong></p>{k.sonuc && <Rozet ton={k.ton}>{k.sonuc}</Rozet>}</div>
          <div className="tc-km-u-cift">
            <BilgiListesi satirlar={[['Parça', dolu([k.parcaNo, k.parcaAdi].filter(Boolean).join(' '))], ['İş emri', dolu(k.emir)], ['Lot', dolu(k.lot)], ['Firma', dolu(k.firma)], ...ozelBilgi(kaynak)]} />
            <BilgiListesi satirlar={[['Tarih', k.gun ? trd(k.gun) : null], [kaynak.tur === 'hatali' || kaynak.tur === 'fason' ? 'Karar veren' : 'Açan', k.iz?.acan.ad ? [k.iz.acan.ad, zamanKisa(k.iz.acan.zaman)].join(', ') : null],
              ...(k.iz?.duzenleyen ? [[kaynak.tur === 'giris' ? 'Karar veren' : 'Düzenleyen', [k.iz.duzenleyen.ad, zamanKisa(k.iz.duzenleyen.zaman)].filter(Boolean).join(', ')] as const] : [])]} />
          </div>
          {kilit !== null && <p className="tc-km-soluk">{kilit}</p>}
          {yakinlar.length > 0 && (
            <section className="tc-km-u-bolum" aria-label="Aynı iş emrinin öteki kayıtları">
              <header><h3>Aynı iş emrinin öteki kayıtları</h3>{yakinlar.length > YAKIN_SINIRI && <span className="tc-km-soluk">{YAKIN_SINIRI} / {yakinlar.length}</span>}</header>
              <ul className="tc-km-kay-formlar">
                {yakinlar.slice(0, YAKIN_SINIRI).map((y) => (
                  <li key={y.id}><button type="button" className="tc-km-kay-form" onClick={() => { ac(y); }}><span><span className="mono">{y.no}</span><small>{[TUR_ADI[y.tur], y.ad, y.gun && trd(y.gun)].filter(Boolean).join(' · ')}</small></span>{y.sonuc && <Rozet ton={y.ton}>{y.sonuc}</Rozet>}</button></li>
                ))}
              </ul>
            </section>
          )}
          {(kol !== undefined || kaynak.tur === 'emir') && kaynak.tur !== 'giris' && kaynak.tur !== 'fason' && kaynak.tur !== 'hatali' && (
            <div className="tc-km-u-bolum"><Ekler veri={veri} yetki={yetki} kol={kol ?? 'emir'} kimlik={kaynak.r._id} no={k.no} parcaNo={k.parcaNo} /></div>
          )}
        </div>
      </Pencere>
      {gecmis && kol !== undefined && kaynak.tur !== 'giris' && kaynak.tur !== 'fason' && kaynak.tur !== 'hatali' && <GecmisPenceresi kol={kol} kimlik={kaynak.r._id} kapat={() => { gecmisYaz(false); }} />}
      <OnayPenceresi acik={siliniyor !== null} baslik="Kaydı sil" tehlikeli onayMetni="Sil" yukleniyor={mesgul} onayla={() => { void sil(); }} vazgec={() => { siliniyorYaz(null); }}>
        <p><b>{k.no}</b> kalıcı olarak silinecek. Bağlı kayıtlardaki referanslar kalır.</p>
      </OnayPenceresi>
    </>
  );
}
