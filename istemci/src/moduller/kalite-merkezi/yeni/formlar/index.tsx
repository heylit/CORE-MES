import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import { kapananForm, type KapananForm } from '#paylasilan/kapanan-kalite-formlari.ts';
import { Girdi, Secim } from '../../../../ortak/arayuz/Alan.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { IkiSeriKarti } from '../../../../ortak/arayuz/PanoGrafikleri.tsx';
import { Rozet } from '../../../../ortak/arayuz/Rozet.tsx';
import { SayfaBasligi } from '../../../../ortak/arayuz/SayfaBasligi.tsx';
import type { Sutun } from '../../../../ortak/arayuz/Tablo.tsx';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { useKurumAdi } from '../../../../ortak/veri/kurum.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { trd } from '../bicim.ts';
import { arsivlikMi } from '../arsiv.ts';
import { Damga, KayitListesi } from '../KayitListesi.tsx';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { FORM_BASLIGI_AYARI } from '../tasinan.ts';
import { YENI_KAYIT, type FormKaydi } from '../tipler.ts';
import type { KmVerisi } from '../veri.ts';
import { sonucTonu } from './dsl.ts';
import { durumOf, ONAY_BEKLIYOR, ONAYLANDI, TASLAK } from './durum.ts';
import { eskiDurumEtiketiMi } from './durum-etiketi.ts';
import { EtiketMerkezindeBas } from './FormBelgesi.tsx';
import { useFormIsleri } from './isler.tsx';
import { FORM_KATEGORILERI, formBul, type ListedekiForm } from './sablonlar.ts';
import '../ncr/ncr.css';
import './formlar.css';

const ONAY_DURUMLARI = [TASLAK, ONAY_BEKLIYOR, ONAYLANDI];
const SONUC_TONU = { hata: 'kotu', tamam: 'iyi', uyari: 'uyari' } as const;
// Modül formlarının kayıt sayısı: muayene formları türüne göre.
const MUAYENE_TURU: Record<string, readonly string[]> = { 'KF-03': ['Giriş'], 'KF-04': ['FAI'], 'KF-05': ['Proses', 'Final'] };


function kayitSayisi(veri: KmVerisi, f: ListedekiForm): number {
  if (!f.bagli) return veri.frm.filter((r) => r.kod === f.kod).length;
  if (f.bagli.kol === 'insp') return veri.insp.filter((i) => (MUAYENE_TURU[f.kod] ?? []).includes(i.tur ?? '')).length;
  if (f.bagli.kol === 'lot') return veri.lot.filter((l) => l.tip !== 'reset').length;
  return veri[f.bagli.kol].length;
}

// Kapanan formun bilgisi bugün nerede: sayfayı açabilen kişiye düğme görünüşlü bağlantı, ötekine yalnız adı.
function KapananYer({ f }: { f: KapananForm }) {
  const { var: gorur } = useYetki();
  const acar = gorur(f.islem as Islem);
  const kararYerleri = (f.karar ?? []).filter((k) => gorur(k.islem as Islem));
  return (
    <>
      <p className="tc-km3-kart-metin">Yeni kayıt açılmaz, eskileri aşağıda okunur.{f.karar ? '' : ` Yerine:${acar ? '' : ` ${f.yer}`}`}</p>
      {f.karar && <p className="tc-km3-kart-metin">Etiket: {f.yer}</p>}
      {f.karar && <p className="tc-km3-kart-metin">Karar: {f.karar.map((k) => `${k.ne} ${k.yer}`).join(', ')}</p>}
      {(acar || kararYerleri.length > 0) && (
        <div className="tc-km3-eylemler">
          {acar && <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={f.yol}>{f.yer}</Link>}
          {kararYerleri.map((k) => <Link key={k.yol} className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={k.yol}>{k.yer}</Link>)}
        </div>
      )}
    </>
  );
}

export function Formlar({ veri, yetki, gecis, gecisTamam, git }: EkranOzellikleri) {
  const adreseGit = useNavigate();
  const kurumAdi = useKurumAdi();
  const ayarAcar = useYetki().var('ayarlar.yaz') && yetki.ayar;
  const [ara, araYaz] = useAdresAramasi('form-ara');
  const [kategori, kategoriYaz] = useState('');
  const [kayitFormu, kayitFormuYaz] = useState('');
  const [onayDurumu, onayDurumuYaz] = useState('');
  const isler = useFormIsleri({ veri, yetki, git });
  const { liste, doldur, goruntule } = isler;
  useEffect(() => {
    if (!gecis?.ac) return;
    if (gecis.ac === YENI_KAYIT) {
      const f = typeof gecis.on?.kod === 'string' ? formBul(liste, gecis.on.kod) : undefined;
      if (f && yetki.yaz) doldur(f, typeof gecis.on?.emir === 'string' ? { emir: gecis.on.emir } : undefined);
    } else {
      const r = veri.frm.find((x) => x._id === gecis.ac);
      if (r) goruntule(r);
    }
    gecisTamam();
  // Geçiş bir kez işlenir.
  }, [gecis]);

  const filtreli = liste.filter((f) => (!kategori || f.kat === kategori) && (!ara || [f.kod, f.ad, f.std, f.ne].join(' ').toLocaleLowerCase('tr').includes(ara.toLocaleLowerCase('tr'))));
  const gruplar = [...FORM_KATEGORILERI.map((k) => [k, filtreli.filter((f) => f.kat === k)] as const), ['Diğer', filtreli.filter((f) => !(FORM_KATEGORILERI as readonly string[]).includes(f.kat))] as const]
    .filter(([, l]) => l.length > 0);

  const kayitlar = useMemo(() => {
    let R = [...veri.frm].sort((a, b) => (b.tarih ?? '').localeCompare(a.tarih ?? ''));
    if (kayitFormu) R = R.filter((r) => r.kod === kayitFormu);
    if (onayDurumu) R = R.filter((r) => durumOf(r) === onayDurumu);
    return R;
  }, [veri.frm, kayitFormu, onayDurumu]);
  const bekleyen = veri.frm.filter((r) => r.durum === ONAY_BEKLIYOR).length;

  const grafik = useMemo(() => {
    const m = new Map<string, { birinci: number; ikinci: number }>();
    for (const r of veri.frm) {
      const k = r.kod ?? '';
      const o = m.get(k) ?? { birinci: 0, ikinci: 0 };
      if (sonucTonu(r.sonuc) === 'hata') o.ikinci++; else o.birinci++;
      m.set(k, o);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b, 'tr', { numeric: true })).map(([etiket, o]) => ({ etiket, ...o }));
  }, [veri.frm]);

  const sutunlar: Sutun<FormKaydi>[] = [
    { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, hucre: (r) => trd(r.tarih) },
    { anahtar: 'kod', baslik: 'Form', hucre: (r) => <><span className="mono">{r.kod}</span> <span className="tc-km-soluk">rev {r.rev || '00'}</span><span className="tc-km-iki">{r.ad ?? ''}</span></> },
    { anahtar: 'dolduran', baslik: 'Dolduran', hucre: (r) => r.dolduran ?? '' },
    { anahtar: 'bolum', baslik: 'Alan', hucre: (r) => (typeof r.bolum === 'string' ? r.bolum : '') },
    { anahtar: 'sonuc', baslik: 'Sonuç', hucre: (r) => { const s = typeof r.sonuc === 'string' && r.sonuc ? r.sonuc : '—'; return <Damga ton={SONUC_TONU[sonucTonu(s)]}>{s}</Damga>; } },
    { anahtar: 'durum', baslik: 'Onay', hucre: (r) => {
      const d = durumOf(r);
      return <><Damga ton={d === ONAYLANDI ? 'iyi' : d === ONAY_BEKLIYOR ? 'uyari' : ''}>{d}</Damga>{r.onaylayan && d === ONAYLANDI && <span className="tc-km-iki">{r.onaylayan}</span>}</>;
    } },
    { anahtar: 'islem', baslik: 'İşlem', csv: false, hucre: (r) => {
      const d = durumOf(r);
      return (
        <span className="tc-km3-eylemler" onClick={(o) => o.stopPropagation()} onKeyDown={(o) => o.stopPropagation()}>
          <Dugme simge="eye" onClick={() => goruntule(r)}>Görüntüle</Dugme>
          <EtiketMerkezindeBas r={r} />
          {d !== ONAYLANDI && yetki.yaz && !eskiDurumEtiketiMi(r) && <Dugme simge="edit" onClick={() => isler.duzenle(r)}>Düzenle</Dugme>}
          {d === ONAY_BEKLIYOR && yetki.kapat && <Dugme simge="check" onClick={() => isler.onayla(r)}>Onayla</Dugme>}
          {d === TASLAK && yetki.yaz && <Dugme simge="next" onClick={() => void isler.onayaGonder(r)}>Onaya gönder</Dugme>}
          {d === ONAYLANDI && yetki.onayla && <Dugme simge="back" onClick={() => isler.onayiGeriAl(r)}>Onayı geri al</Dugme>}
          {yetki.silebilir('frm') && <Dugme tur="tehlike" simge="trash" onClick={() => isler.kaydiSil(r)}>Sil</Dugme>}
        </span>
      );
    } },
  ];

  return (
    <div className="tc-km3">
      <SayfaBasligi
        baslik="Formlar ve kontrol listeleri" simge="clipboard-check"
        alt="Muayene, kabul, uygunsuzluk ve tedarikçi kalitesi formları. Doldurun, boş olarak yazdırın, kendi kontrol listenizi tasarlayın."
        birincil={yetki.kaynak('tpl') ? { etiket: 'Yeni form tasarla', simge: 'plus', yap: () => isler.tasarla() } : undefined}
        eylemler={ayarAcar ? [{ anahtar: 'ayarlar', baslik: 'Form başlığı ayarı', simge: 'gear', sec: () => void adreseGit(FORM_BASLIGI_AYARI) }] : []}
      />
      {!veri.ayarlar.firma?.trim() && kurumAdi === null && (
        <div className="tc-km-not">
          <span>Form başlıklarında firma adınızın görünmesi için Sistem Ayarları'nda firma adını girin.</span>
          {ayarAcar && <Dugme simge="gear" onClick={() => void adreseGit(FORM_BASLIGI_AYARI)}>Form başlığı ayarı</Dugme>}
        </div>
      )}
      <div className="tc-km3-arac">
        <Girdi etiket="Ara" type="search" placeholder="Form, kod veya standart ara" value={ara} onChange={(o) => araYaz(o.target.value)} />
        <Secim etiket="Kategori" value={kategori} onChange={(o) => kategoriYaz(o.target.value)} bosSecenek="Tüm kategoriler"
          secenekler={FORM_KATEGORILERI.map((k) => ({ deger: k, baslik: k }))} />
        <span className="tc-km-soluk">{filtreli.length} form</span>
      </div>
      {gruplar.length === 0 && <p className="tc-km-soluk">Aramaya uyan form yok</p>}
      {gruplar.map(([k, L]) => (
        <section key={k} className="tc-km3-grup" aria-label={k}>
          <h3 className="tc-km3-grup-baslik">{k}</h3>
          <div className="tc-km3-kartlar">
            {L.map((f) => (
              <article key={f.kod} className="tc-km3-kart">
                <div className="tc-km3-kart-ust">
                  <span className="mono">{f.kod}</span>
                  <span className="tc-km-soluk">rev {f.rev || '00'}</span>
                  {kapananForm(f.kod) ? <Rozet ton="pasif">kapandı</Rozet> : f.tip === 'bagli' ? <Rozet ton="pasif">modül</Rozet> : f.ozel === 'degistirildi' ? <Rozet ton="uyari">özelleştirildi</Rozet> : f.ozel === 'kullanici' ? <Rozet ton="bilgi">özel</Rozet> : null}
                  <span className="tc-km3-kart-sayi" title="Kayıt sayısı">{kayitSayisi(veri, f)} kayıt</span>
                </div>
                <h4 className="tc-km3-kart-ad">
                  {(yetki.yaz || f.gkk) && !kapananForm(f.kod) ? <button type="button" className="tc-km3-kart-dugme" onClick={() => doldur(f)}>{f.ad}</button> : f.ad}
                </h4>
                {f.ne && <p className="tc-km3-kart-metin">{f.ne}</p>}
                {f.std && <p className="tc-km-soluk tc-km-kucuk">{f.std}</p>}
                {kapananForm(f.kod) ? <KapananYer f={kapananForm(f.kod)!} /> : <div className="tc-km3-eylemler">
                  {f.gkk
                    ? <Dugme tur="birincil" simge="clipboard-check" onClick={() => doldur(f)}>GKK listesi</Dugme>
                    : yetki.yaz && <Dugme tur="birincil" simge="edit" onClick={() => doldur(f)}>Doldur</Dugme>}
                  <Dugme simge="printer" onClick={() => isler.bosForm(f)}>Boş form</Dugme>
                  {f.tip === 'dsl' && yetki.kaynak('tpl') && <Dugme simge="tool" onClick={() => isler.tasarla(f)}>Düzenle</Dugme>}
                  {f.kayit && yetki.silebilir('tpl') && (
                    <Dugme tur="tehlike" simge={f.ozel === 'degistirildi' ? 'rotate' : 'trash'} onClick={() => isler.sablonuSil(f)}>
                      {f.ozel === 'degistirildi' ? 'Varsayılana dön' : 'Sil'}
                    </Dugme>
                  )}
                </div>}
              </article>
            ))}
          </div>
        </section>
      ))}

      <div className="tc-km3-kayit-ust">
        <h3 className="tc-km3-grup-baslik">Doldurulmuş formlar</h3>
        {bekleyen > 0 && <Rozet ton="uyari">{bekleyen} onay bekliyor</Rozet>}
      </div>
      <KayitListesi<FormKaydi>
        etiket="Doldurulmuş formlar"
        satirlar={kayitlar}
        sutunlar={sutunlar}
        arsivlik={(f) => arsivlikMi('frm', f)}
        ac={goruntule}
        bos={veri.frm.length ? 'Filtreye uyan kayıt yok.' : 'Henüz doldurulmuş form yok. Listeden bir formu "Doldur" ile açın; taslak kaydedip daha sonra onaya gönderebilirsiniz.'}
        sag={(
          <>
            <div className="tc-km3-secim">
              <Secim etiket="Form" value={kayitFormu} onChange={(o) => kayitFormuYaz(o.target.value)} bosSecenek="Tüm formlar"
                secenekler={liste.filter((f) => f.tip === 'dsl').map((f) => ({ deger: f.kod, baslik: `${f.kod} ${f.ad}` }))} />
            </div>
            <div className="tc-km3-secim">
              <Secim etiket="Onay durumu" value={onayDurumu} onChange={(o) => onayDurumuYaz(o.target.value)} bosSecenek="Tüm durumlar"
                secenekler={ONAY_DURUMLARI.map((d) => ({ deger: d, baslik: d }))} />
            </div>
          </>
        )}
      />
      {kayitlar.length > 0 && (
        <IkiSeriKarti baslik="Form bazında kayıt ve uygunsuzluk" simge="chart" seriAdlari={['Uygun / tamamlandı', 'Uygunsuzluk / ret']}
          altMetin={'Kontrol listelerinde "Hayır" yanıtı veya ret kararı içeren kayıtlar ikinci seride'} noktalar={grafik} />
      )}
      {isler.ekran}
    </div>
  );
}

export const FormlarSayaci: KmSayaci = (veri) => ({ n: veri.frm.filter((r) => r.durum === ONAY_BEKLIYOR).length, kotu: false });
