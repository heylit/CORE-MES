// Sevkiyatın 4. adımı, Yükle (3348 a): onaylı planın araçları sırasıyla; her durakta kalemin depo durumu, son çıkış ve irsaliye no.
// Kalem plan onayıyla depoya düşer (ayrı "Sevk et" yoktur). Çıkış stok ucudur (stok.cikis); kabul mal kabul ekranında açılır.
// 4935: aynı adrese art arda giden işler tek duraktır; aynı firmanın aynı türdeki malı tek irsaliye no alır. Logo satış irsaliyesi okunurken
// bu numarayla eşleşir (3345).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { KontrolListesiCevabi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import type { GunPlaniCevabi, Is, Nokta, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, Girdi, Pencere, Rozet, Simge, useBildirim, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { durakYukMetinleri, miktarMetni } from './bicim.ts';
import { durakBasligi, durakIrsaliyeleri, durakKalemleri, duzeltilecekIsler, isAdi, malliDurak, malsizIs, onayliYukler, oncekiMetni, type Durak, type Irsaliye, type IsKalemleri } from './duraklar.ts';
import { deposuzMu } from './isler.ts';
import { durakListesi, listeRozeti, useGunKontrolu, type DurakListesi } from './kontrol-listesi.ts';
import { KontrolPenceresi } from './KontrolListesi.tsx';
import { LogoIrsaliyeAciklamasi, LogoIrsaliyeRozeti, logoIrsaliyeSatiri } from './LogoIrsaliyeDurumu.tsx';
import { SoforKimligiAlani } from './SoforKimligiAlani.tsx';
import { kabulYolu, useDepoCikisi, useIrsaliyeNolari, useLogoIrsaliyeDurumu } from './veri.ts';

export interface YukDurumu { ton: RozetTonu; metin: string; cikis: TumIsSatiri | null; kabul: TumIsSatiri | null; bitti: boolean }

// Durağın yük durumu: kalemsiz iş elle açılmıştır (depo kalemi yok); firma taşıması bu listede değildir.
export function yukDurumu(kalemler: readonly TumIsSatiri[] | undefined): YukDurumu {
  const hepsi = kalemler ?? [], k = hepsi.filter((x) => !deposuzMu(x));
  if (!hepsi.length) return { ton: 'pasif', metin: 'Kalemsiz iş', cikis: null, kabul: null, bitti: true };
  if (!k.length) return { ton: 'pasif', metin: 'Depo işi yok', cikis: null, kabul: null, bitti: true };
  const cikis = k.find((x) => x.yon === 'gidis' && x.asama === 'depoda') ?? null;
  const kabul = k.find((x) => x.yon === 'gelis' && x.asama === 'depoda') ?? null;
  if (k.every((x) => x.asama === 'tamamlandi')) return { ton: 'tamam', metin: k.every((x) => x.yon === 'gelis') ? 'Kabul edildi' : 'Çıktı', cikis, kabul, bitti: true };
  if (cikis) return { ton: 'uyari', metin: 'Çıkış bekliyor', cikis, kabul, bitti: false };
  if (kabul) return { ton: 'bilgi', metin: 'Dönüşte kabul', cikis, kabul, bitti: true };
  const hazirDegil = k.find((x) => !x.is?.tetiklendi);
  return hazirDegil ? { ton: 'hata', metin: `Hazır değil${hazirDegil.ilerleme ? ` · ${hazirDegil.ilerleme}` : ''}`, cikis, kabul, bitti: false }
    : { ton: 'pasif', metin: 'Depoda', cikis, kabul, bitti: false };
}

// Aracın yükleme özeti: çıkış bekleyen, kalemi hazır olmayan durak ve numarası eksik irsaliye ayrı sayılır (Arayüz ön bakışı, 3348).
// Hazır olmayan durak da sayılır: yoksa araç "Yola hazır" derken durağın kalemi "Hazır değil" görünürdü.
export function aracOzeti(duraklar: readonly Durak[], kalemler: IsKalemleri, kontrol?: KontrolListesiCevabi): { cikis: number; hazirDegil: number; irsaliye: number; liste: number } {
  let cikis = 0, hazirDegil = 0, irsaliye = 0, liste = 0;
  for (const durak of duraklar) {
    const d = yukDurumu(durakKalemleri(durak, kalemler));
    if (d.cikis) cikis += 1;
    else if (!d.bitti) hazirDegil += 1;
    irsaliye += durakIrsaliyeleri(durak, kalemler).filter((x) => x.eksik).length;
    if (durakListesi(malliDurak(durak, kalemler), kontrol)?.durum === 'bekliyor') liste += 1;
  }
  return { cikis, hazirDegil, irsaliye, liste };
}

export function YukleAdimi({ veri, isler, noktalar, kalemler, aracsiz, onayli, isYazabilir }: {
  veri: GunPlaniCevabi; isler: ReadonlyMap<number, Is>; noktalar: ReadonlyMap<number, Nokta>; kalemler: ReadonlyMap<number, TumIsSatiri[]>;
  // Firmanın aldığı ya da getirdiği, o gün depoda bekleyen kalemler.
  aracsiz: readonly TumIsSatiri[]; onayli: boolean; isYazabilir: boolean;
}) {
  const islemler: readonly string[] = useOturum().data?.islemler ?? [];
  const cikisYapar = islemler.includes('stok.cikis'), kabulYapar = islemler.includes('stok.giris');
  const cikis = useDepoCikisi();
  const yazim = useIrsaliyeNolari();
  const { bildir } = useBildirim();
  // Pencere: irsaliyenin değişecek işleri; ayri iken her işin kendi numarası yazılır.
  const [irsaliye, setIrsaliye] = useState<{ baslik: string; isler: Is[]; onceki: { belgeNo: string; metin: string } | null; tekKalem: string | null; ayri: boolean; nolar: string[] } | null>(null);
  // 3694: Logo irsaliye durumu. Ayar ve ölçüm kapısı kapalıyken acik=false: rozet, açıklama ve kimlik alanı hiç çizilmez.
  const araclar = onayliYukler(veri, isler), sevkIsIdleri = araclar.flatMap((a) => a.duraklar.flatMap((x) => x.isler.flatMap((is) => (is.tur === 'alim' || malsizIs(is, kalemler) ? [] : [is.id]))));
  const logoDurumu = useLogoIrsaliyeDurumu(onayli ? [...new Set(sevkIsIdleri)] : []);
  const logoAcik = logoDurumu.data?.acik === true;
  const kontrol = useGunKontrolu(veri.tarih, onayli).data;
  const [liste, setListe] = useState<{ baslik: string; liste: DurakListesi } | null>(null);
  if (!onayli) {
    return <p className="tc-sevkiyat-bos">Yükleme araç onaylanınca başlar: onayla birlikte araçtaki kalemler depoya düşer.</p>;
  }
  // Tek birincil düğme: ilk çıkış bekleyen satırınki.
  let birincilVerildi = false;
  const cikisYap = (k: TumIsSatiri) => {
    if (k.kalemId === null) return;
    cikis.mutate(k.kalemId, {
      onSuccess: (c) => { if (c === null) return; bildir('tamam', 'Son çıkış yapıldı.'); for (const u of c.uyarilar ?? []) bildir('bilgi', u); },
      onError: (h) => bildir('hata', hataIletisi(h, 'Çıkış yapılamadı')),
    });
  };
  const [kimlikBekliyor, setKimlikBekliyor] = useState(false);
  const irsaliyeYaz = () => {
    if (!irsaliye) return;
    // Yazılıp "Kimliği kaydet"e basılmamış kimlik sessizce kaybolmasın: pencere açık kalır, kullanıcı uyarılır.
    if (kimlikBekliyor) { bildir('hata', 'Yazdığınız kimlik numarası henüz kaydedilmedi. "Kimliği kaydet"e basın ya da alanı boşaltın.'); return; }
    yazim.mutate(irsaliye.isler.map((is, i) => ({ id: is.id, belgeNo: irsaliye.nolar[irsaliye.ayri ? i : 0]?.trim() || null, surum: is.surum })), {
      onSuccess: () => { bildir('tamam', 'İrsaliye no yazıldı.'); setIrsaliye(null); },
      onError: (h) => bildir('hata', hataIletisi(h, 'İrsaliye no yazılamadı')),
    });
  };
  const irsaliyeAc = (durak: Durak, x: Irsaliye) => {
    const hedef = duzeltilecekIsler(x);
    setIrsaliye({ baslik: durakBasligi(durak, noktalar), isler: hedef, onceki: x.onceki && { belgeNo: x.onceki.belgeNo, metin: oncekiMetni(x, kalemler)! },
      tekKalem: hedef.length === 1 && durak.isler.length > 1 ? isAdi(hedef[0]!, kalemler) : null, ayri: false, nolar: [x.onceki ? '' : x.belgeNo ?? ''] });
  };
  const noDegis = (i: number, no: string) => setIrsaliye((x) => (x ? { ...x, nolar: x.nolar.map((n, j) => (j === i ? no : n)) } : x));
  const ayir = () => setIrsaliye((x) => (x ? { ...x, ayri: !x.ayri, nolar: x.ayri ? [x.nolar[0] ?? ''] : x.isler.map((is) => is.belgeNo ?? '') } : x));
  return (
    <div className="tc-sevkiyat-yukle">
      {araclar.map((a) => {
        const ozet = aracOzeti(a.duraklar, kalemler, kontrol);
        const hazir = ozet.cikis === 0 && ozet.hazirDegil === 0 && ozet.irsaliye === 0 && ozet.liste === 0;
        return (
          <section key={a.aracId} className="tc-sevkiyat-yukle-arac" aria-label={a.ad}>
            <header>
              <Simge ad="truck" />
              <b>{a.ad}</b>
              <span className="tc-sevkiyat-ince">{a.duraklar.length} durak</span>
              <Rozet ton={hazir ? 'tamam' : 'uyari'}>
                {hazir ? 'Yola hazır' : [ozet.cikis ? `${ozet.cikis} çıkış bekliyor` : '', ozet.hazirDegil ? `${ozet.hazirDegil} durak hazır değil` : '', ozet.irsaliye ? `${ozet.irsaliye} irsaliye no eksik` : '', ozet.liste ? `${ozet.liste} kontrol listesi bekliyor` : ''].filter(Boolean).join(' · ')}
              </Rozet>
            </header>
            <ol className="tc-sevkiyat-duraklar">
              {a.duraklar.flatMap((durak, i) => { const yukler = durakYukMetinleri(durak.isler); const dl = durakListesi(malliDurak(durak, kalemler), kontrol); return durak.isler.map((is, n) => {
                const kalemi = durak.alis && is.tur === 'aktarma' ? [] : kalemler.get(is.id) ?? [];
                const d = yukDurumu(kalemi);
                const birincil = !birincilVerildi && d.cikis !== null && cikisYapar;
                if (birincil) birincilVerildi = true;
                // İrsaliyenin düğmesi ilk işinin satırındadır; pencere hepsini birlikte yazar.
                const grup = durakIrsaliyeleri(durak, kalemler).find((x) => x.isler.includes(is));
                const dugmeli = grup !== undefined && grup.isler[0] === is && duzeltilecekIsler(grup).length > 0;
                const yuku = yukler[n];
                return (
                  <li key={`${durak.anahtar}:${is.id}`} className="tc-sevkiyat-durak" data-tur={is.tur} data-devam={n > 0 || undefined}>
                    <span className="tc-sevkiyat-durak-no">{n === 0 ? i + 1 : ''}</span>
                    {n === 0
                      ? <span className="tc-sevkiyat-durak-adi">{durakBasligi(durak, noktalar)}<em>{[is.aciklama ?? (durak.isler.length > 1 ? isAdi(is, kalemler) : ''), yuku].filter(Boolean).join(' · ')}</em></span>
                      : <span className="tc-sevkiyat-durak-adi">{is.aciklama ?? isAdi(is, kalemler)}<em>{['aynı durak', yuku].filter(Boolean).join(' · ')}</em></span>}
                    {/* Kalemsiz işte depo işi yoktur; rozet satırı kalabalıklaştırmasın. */}
                    {kalemi.length ? <Rozet ton={d.ton}>{d.metin}</Rozet> : null}
                    {grup && is.belgeNo && <Rozet ton="pasif">İrs. {is.belgeNo}</Rozet>}
                    {grup && !is.belgeNo && grup.belgeNo && <Rozet ton="uyari">İrs. eksik</Rozet>}
                    {logoAcik && grup && <LogoIrsaliyeRozeti satir={logoIrsaliyeSatiri(logoDurumu.data, is.id)} />}
                    {d.cikis && cikisYapar && (
                      <Dugme tur={birincil ? 'birincil' : 'ikincil'} simge="upload" yukleniyor={cikis.isPending && cikis.variables === d.cikis.kalemId} onClick={() => cikisYap(d.cikis!)}>Çıkış yap</Dugme>
                    )}
                    {d.kabul && kabulYapar && d.kabul.kalemId !== null && <Link className="tc-sevkiyat-baglanti-yazisi" to={kabulYolu(d.kabul.kalemId)}>Kabul et</Link>}
                    {isYazabilir && dugmeli && <Dugme simge="file" onClick={() => irsaliyeAc(durak, grup)}>{grup.eksik ? 'İrsaliye no' : 'Değiştir'}</Dugme>}
                    {/* Liste durağındır; bir kez, ilk işinin satırında. Açılabilen listenin durumu düğmede yazar. */}
                    {n === 0 && dl && (dl.kayit || cikisYapar || isYazabilir
                      ? <Dugme data-liste simge="clipboard-check" onClick={() => setListe({ baslik: durakBasligi(durak, noktalar), liste: dl })}>{listeRozeti(dl).metin}</Dugme>
                      : <Rozet ton={listeRozeti(dl).ton}>{listeRozeti(dl).metin}</Rozet>)}
                    {logoAcik && grup && <LogoIrsaliyeAciklamasi satir={logoIrsaliyeSatiri(logoDurumu.data, is.id)} />}
                  </li>
                );
              }); })}
            </ol>
          </section>
        );
      })}
      {aracsiz.length > 0 && (
        <section className="tc-sevkiyat-yukle-arac" data-aracsiz aria-label="Araçsız">
          <header><Simge ad="building" /><b>Araçsız</b><span className="tc-sevkiyat-ince">firma alıyor ya da getiriyor</span></header>
          <ul className="tc-sevkiyat-duraklar">
            {aracsiz.map((k) => (
              <li key={k.anahtar} className="tc-sevkiyat-durak" data-tur={k.yon === 'gelis' ? 'alim' : 'teslimat'}>
                <span className="tc-sevkiyat-durak-no">{k.yon === 'gelis' ? '↑' : '↓'}</span>
                <span className="tc-sevkiyat-durak-adi">{k.malzemeAd ?? k.aciklama ?? 'Kalem'}<em>{[k.adet === null ? '' : miktarMetni(k.adet, k.birim), k.firmaAd ?? ''].filter(Boolean).join(' · ')}</em></span>
                <Rozet ton={k.asama === 'tamamlandi' ? 'tamam' : 'uyari'}>{k.asama === 'tamamlandi' ? (k.yon === 'gelis' ? 'Kabul edildi' : 'Çıktı') : (k.yon === 'gelis' ? 'Depo kabulü bekliyor' : 'Depo çıkışı bekliyor')}</Rozet>
                {k.asama === 'depoda' && k.yon === 'gidis' && cikisYapar && <Dugme simge="upload" onClick={() => cikisYap(k)}>Çıkış yap</Dugme>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="tc-sevkiyat-ince"><Link to="/stok/depo-sevk">Stok › Depo sevk</Link> bütün günlerin çıkış ve kabullerini gösterir.</p>
      {cikis.pencere}
      {liste && <KontrolPenceresi baslik={liste.baslik} maddeler={kontrol?.maddeler ?? []} hedef={{ isIdleri: liste.liste.isIdleri, kalemIdleri: [] }} kayit={liste.liste.kayit} yazar={cikisYapar || isYazabilir} kapat={() => setListe(null)} />}
      <Pencere acik={irsaliye !== null} kapat={() => setIrsaliye(null)} baslik="İrsaliye no"
        alt={<><Dugme onClick={() => setIrsaliye(null)}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={yazim.isPending} onClick={irsaliyeYaz}>Kaydet</Dugme></>}>
        <div className="tc-sevkiyat-irs">
          <p><b>{irsaliye?.baslik}</b> durağının irsaliye numarası. Logo'daki satış irsaliyesiyle bu numarayla eşleşir.</p>
          {irsaliye && irsaliye.isler.length > 1 && !irsaliye.ayri && (
            <p className="tc-sevkiyat-irs-kalemler">{`${irsaliye.isler.length} kalemin numarası birlikte ${irsaliye.isler.some((is) => is.belgeNo !== null) ? 'değişir' : 'yazılır'}: ${irsaliye.isler.map((is) => isAdi(is, kalemler)).join('; ')}.`}</p>
          )}
          {irsaliye?.tekKalem && <p className="tc-sevkiyat-irs-kalemler">{`Yazılacak kalem: ${irsaliye.tekKalem}.`}</p>}
          {irsaliye?.nolar.map((no, i) => (
            <Girdi key={irsaliye.ayri ? irsaliye.isler[i]!.id : 'ortak'} etiket={irsaliye.ayri ? `İrsaliye no: ${isAdi(irsaliye.isler[i]!, kalemler)}` : 'İrsaliye no'} maxLength={60} value={no} autoFocus={i === 0}
              onChange={(e) => noDegis(i, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') irsaliyeYaz(); }} />
          ))}
          {irsaliye?.onceki && !irsaliye.ayri && (
            <div className="tc-sevkiyat-ty-onceki">
              <span>{irsaliye.onceki.metin}</span>
              <Dugme onClick={() => noDegis(0, irsaliye.onceki!.belgeNo)}>Aynı numarayı kullan</Dugme>
            </div>
          )}
          {irsaliye && irsaliye.isler.length > 1 && <Dugme onClick={ayir}>{irsaliye.ayri ? 'Tek numara yaz' : 'Kalemlere ayrı numara yaz'}</Dugme>}
          {logoAcik && irsaliye && <SoforKimligiAlani isIdleri={irsaliye.isler.map((is) => is.id)} yazabilir={isYazabilir} okuyabilir={islemler.includes('sevkiyat.sofor-kimlik-oku')} bekleyenDegisti={setKimlikBekliyor} />}
        </div>
      </Pencere>
    </div>
  );
}
