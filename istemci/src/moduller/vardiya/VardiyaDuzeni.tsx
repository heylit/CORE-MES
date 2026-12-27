import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TakvimCevabi, Vardiya } from '#paylasilan/sozlesme/vardiya.ts';
import { AcKapa, Dugme, Pencere, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BosVardiya } from './BosVardiya.tsx';
import { SaatGirdisi, TarihGirdisi } from './ZamanAlani.tsx';
import { GUNLER, baslangicSirali, kisaAdlar, saat, tarihMetni, yeniVardiyaAdi } from './gosterim.ts';
import { IkiAdimli } from './IkiAdimli.tsx';
import { OfisMesaisi } from './OfisMesaisi.tsx';
import type { Yazici } from './komut.ts';
import { aramaUyar, degistir, hepsiniDegistir } from './secim.ts';
import { TopluMatris } from './TopluMatris.tsx';

type Mola = { baslangic: string; bitis: string };

type Hucre = { merkez: number; gun: number };

// Hücrede yalnız açık vardiyalar durur; açma ve kapama hücreye basınca gelen pencerededir. Yedi gün ve haftalık toplam böyle yana
// kaymadan sığar, yanlış vardiyaya basılmaz.
function HucrePenceresi({ t, hucre, acik, y, kapat }: {
  t: TakvimCevabi; hucre: Hucre; acik: (m: number, g: number, vid: number) => boolean; y: Yazici; kapat: () => void;
}) {
  const m = t.isMerkezleri.find((x) => x.id === hucre.merkez);
  if (m === undefined) return null;
  return (
    <Pencere acik baslik={`${m.kod} ${m.ad} · ${GUNLER[hucre.gun - 1] ?? ''}`} kapat={kapat} alt={<Dugme tur="birincil" onClick={kapat}>Tamam</Dugme>}>
      <ul className="tc-vr-hucre-liste">
        {baslangicSirali(t.vardiyalar.filter((v) => v.aktif)).map((v) => (
          <li key={v.id}>
            <span><b>{v.ad}</b> <span className="tc-vr-sayi">{v.baslangic}–{v.bitis}</span></span>
            <AcKapa etiket={`${m.kod} ${GUNLER[hucre.gun - 1] ?? ''} ${v.ad}`} acik={acik(m.id, hucre.gun, v.id)} disabled={y.isPending}
              degistir={(yeni) => y.mutate({ yol: '/vardiya-matrisi/degistir', govde: { isMerkeziId: m.id, gun: hucre.gun, vardiyaId: v.id, acik: yeni } })} />
          </li>
        ))}
      </ul>
      <p className="tc-vr-ipucu">{y.taslak ? 'Değişiklik taslağa eklenir, kaydedince geçerli olur.' : 'Değişiklik hemen kaydedilir ve bugünün tamamına işler; dün ve öncesi değişmez.'} Yalnız seçilen günde başlayan vardiyalar listelenir.</p>
    </Pencere>
  );
}

function Matris({ t, yaz, y }: { t: TakvimCevabi; yaz: boolean; y: Yazici }) {
  const [secili, seciliYaz] = useState<ReadonlySet<number>>(new Set());
  const [reddedilen, reddedilenYaz] = useState<ReadonlySet<number>>(new Set());
  const [arama, aramaYaz] = useAdresAramasi();
  const [hucre, hucreYaz] = useState<Hucre | null>(null);
  const acik = (m: number, g: number, vid: number) => t.matris.some((x) => x.isMerkeziId === m && x.gun === g && x.vardiyaId === vid);
  const merkezler = t.isMerkezleri.filter((m) => m.aktif);
  const gorunen = merkezler.filter((m) => aramaUyar(arama, m.kod, m.ad));
  const vardiyalar = t.vardiyalar.filter((v) => v.aktif);
  const kisa = kisaAdlar(vardiyalar.map((v) => v.ad));
  const hepsiSecili = gorunen.length > 0 && gorunen.every((m) => secili.has(m.id));
  // Seçim yalnız aktif merkezlerde tutulur: bu arada pasife alınan merkez komuta gitmez.
  const seciliIdler = merkezler.filter((m) => secili.has(m.id)).map((m) => m.id);
  return (
    <section className="tc-vr-panel" aria-label="Haftalık vardiya matrisi">
      <div className="tc-vr-baslik-satiri">
        <h3>Haftalık vardiya matrisi</h3>
        {merkezler.length > 1 && (
          <div className="tc-vr-satir">
            {yaz && (
              <label className="tc-vr-sec">
                <input type="checkbox" className="tc-vr-kutu" checked={hepsiSecili} disabled={gorunen.length === 0} aria-label="Görünen iş merkezlerinin hepsini seç"
                  onChange={() => seciliYaz(hepsiniDegistir(secili, gorunen.map((m) => m.id)))} />
                Hepsini seç
              </label>
            )}
            <input className="tc-alan-kutu tc-vr-arama" type="search" aria-label="İş merkezi ara" placeholder="İş merkezi ara" value={arama}
              onChange={(e) => aramaYaz(e.target.value)} />
          </div>
        )}
      </div>
      {merkezler.length === 0 ? <p className="tc-vr-ipucu">Aktif iş merkezi yok.</p> : (
        <div className="tc-vr-matris-kap">
          <table className="tc-vr-matris tc-vr-haftalik tc-vr-duzen">
            <thead>
              <tr>
                <th>İş merkezi</th>
                {GUNLER.map((g) => <th key={g}>{g}</th>)}{!y.taslak && <th>Hafta</th>}{yaz && <th><span className="tc-vr-gizli">Kopyala</span></th>}
              </tr>
            </thead>
            <tbody>
              {gorunen.length === 0 && <tr><td colSpan={GUNLER.length + 3} className="tc-vr-ipucu">Aramaya uyan iş merkezi yok.</td></tr>}
              {gorunen.map((m) => (
                <tr key={m.id} data-secili={secili.has(m.id) || undefined}>
                  <th>
                    {yaz ? (
                      <label className="tc-vr-sec">
                        <input type="checkbox" checked={secili.has(m.id)} aria-label={`${m.kod} seç`} onChange={() => seciliYaz(degistir(secili, m.id))} />
                        <span className="tc-vr-merkez"><span>{m.kod}</span> <small>{m.ad}</small></span>
                      </label>
                    ) : <span className="tc-vr-merkez"><span>{m.kod}</span> <small>{m.ad}</small></span>}
                    {reddedilen.has(m.id) && <Rozet ton="hata">Yetkin yok, değişmedi</Rozet>}
                  </th>
                  {GUNLER.map((g, i) => {
                    const acikler = vardiyalar.map((v, j) => ({ v, kisa: kisa[j] })).filter(({ v }) => acik(m.id, i + 1, v.id));
                    const icerik = acikler.length === 0 ? <span className="tc-vr-yok">–</span>
                      : acikler.map(({ v, kisa: k }) => <span key={v.id} className="tc-vr-acik" title={`${v.ad} ${v.baslangic}-${v.bitis}`}>{k}</span>);
                    const ad = `${m.kod} ${g}: ${acikler.length === 0 ? 'vardiya yok' : acikler.map(({ v }) => v.ad).join(', ')}`;
                    return (
                      <td key={g} data-gun={g}>
                        {yaz
                          ? <button type="button" className="tc-vr-hucre tc-vr-hucre-ac" aria-haspopup="dialog" aria-label={ad} onClick={() => hucreYaz({ merkez: m.id, gun: i + 1 })}>{icerik}</button>
                          : <div className="tc-vr-hucre" role="img" aria-label={ad}>{icerik}</div>}
                      </td>
                    );
                  })}
                  {!y.taslak && <td className="tc-vr-sayi tc-vr-hafta">{saat(m.haftalikDakika)} sa</td>}
                  {yaz && (
                    <td className="tc-vr-kopya">
                      {merkezler.length > 1 && (
                        <IkiAdimli simge="layers" etiket="Bu düzeni diğerlerine kopyala" onayEtiketi="Emin misin? Tüm iş merkezlerine uygula"
                          gonder={() => y.mutate({ yol: '/vardiya-matrisi/hafta-uygula', govde: { kaynakIsMerkeziId: m.id } })} />
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {yaz && seciliIdler.length > 0 && (
        <TopluMatris t={t} secili={seciliIdler} y={y} bitti={() => { seciliYaz(new Set()); reddedilenYaz(new Set()); }}
          reddedildi={(idler) => reddedilenYaz(new Set(idler))} />
      )}
      {yaz && hucre !== null && <HucrePenceresi t={t} hucre={hucre} acik={acik} y={y} kapat={() => hucreYaz(null)} />}
      <p className="tc-vr-ipucu">
        {vardiyalar.map((v, j) => `${kisa[j] ?? ''}: ${v.ad} ${v.baslangic}–${v.bitis}`).join(' · ')}
      </p>
      <p className="tc-vr-ipucu">
        {yaz && 'Vardiya açmak ya da kapatmak için güne bas. Birden çok iş merkezini birlikte değiştirmek için satırlarını işaretle; altta toplu düzenleme açılır. '}
        {yaz && !y.taslak && 'Değişiklik bugünün tamamına işler; dün ve öncesi değişmez. '}
        {!y.taslak && 'Hafta sütunu molalar düşülmüş net saattir. '}Resmî tatil ve kapalı günler tüm iş merkezlerinde vardiyayı sıfırlar.
      </p>
    </section>
  );
}

function SaatAlani({ etiket, deger, disabled, kaydet }: { etiket: string; deger: string; disabled: boolean; kaydet: (s: string) => void }) {
  return <SaatGirdisi aria-label={etiket} deger={deger} disabled={disabled} degistir={kaydet} />;
}

function AdAlani({ v, disabled, kaydet }: { v: Vardiya; disabled: boolean; kaydet: (ad: string) => void }) {
  const [metin, metinYaz] = useState(v.ad);
  useEffect(() => { metinYaz(v.ad); }, [v.ad]);
  return (
    <input className="tc-alan-kutu" aria-label={`${v.ad} adı`} value={metin} maxLength={40} disabled={disabled}
      onChange={(e) => metinYaz(e.target.value)}
      onBlur={() => { const t = metin.trim(); if (t && t !== v.ad) kaydet(t); else metinYaz(v.ad); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
}

// Mola yokken boş satır gösterilmez: düğmeye basılınca saat alanları açılır, eklenince ya da vazgeçilince kapanır.
function MolaEkle({ ekle }: { ekle: (m: Mola) => void }) {
  const [acik, acikYaz] = useState(false);
  const [b, bYaz] = useState('');
  const [s, sYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const kapat = () => { acikYaz(false); bYaz(''); sYaz(''); hataYaz(null); };
  if (!acik) return <div className="tc-vr-satir"><Dugme simge="plus" onClick={() => acikYaz(true)}>Mola ekle</Dugme></div>;
  return (
    <div className="tc-vr-satir">
      <SaatGirdisi aria-label="Mola başlangıç" deger={b} degistir={(d) => { bYaz(d); hataYaz(null); }} bosOlabilir />
      <SaatGirdisi aria-label="Mola bitiş" deger={s} degistir={(d) => { sYaz(d); hataYaz(null); }} bosOlabilir />
      <Dugme tur="birincil" simge="plus" onClick={() => {
        if (!b || !s) { hataYaz('Molanın başlangıç ve bitiş saatini SS:DD biçiminde yaz.'); return; }
        ekle({ baslangic: b, bitis: s }); kapat();
      }}>Ekle</Dugme>
      <Dugme onClick={kapat}>Vazgeç</Dugme>
      {hata && <p className="tc-vr-alan-hata" role="alert"><Simge ad="alert" boyut="k" />{hata}</p>}
    </div>
  );
}

function Saatler({ t, yaz, y }: { t: TakvimCevabi; yaz: boolean; y: Yazici }) {
  const istemci = useQueryClient();
  const sira = useRef<Promise<unknown>>(Promise.resolve());
  // Güncelleme okunan sürümü taşır; gönderilmeyen alan boşalacağı için kaydın bütün alanları gider. Kayıtlar sırayla gider ve gövde
  // gönderim anındaki son hâlden kurulur: art arda iki alan değişince ikincisi eski sürümle 409 almaz, ilkini eski değerle ezmez.
  const guncelle = (v: Vardiya, p: Partial<{ ad: string; baslangic: string; bitis: string; molalar: Mola[]; aktif: boolean }>) => {
    sira.current = sira.current.then(() => {
      const son = y.taslak ? v : istemci.getQueryData<TakvimCevabi>(anahtarlar.takvim)?.vardiyalar.find((x) => x.id === v.id) ?? v;
      return y.mutateAsync({ yol: `/vardiyalar/${v.id}/guncelle`, govde: { ad: son.ad, baslangic: son.baslangic, bitis: son.bitis, molalar: son.molalar, aktif: son.aktif, surum: son.surum, ...p } })
        .catch(() => undefined);
    });
  };
  return (
    <section className="tc-vr-panel" aria-label="Vardiya saatleri ve molalar">
      <h3>Vardiya saatleri ve molalar</h3>
      <p className="tc-vr-ipucu">Başlangıç ve bitiş saatini değiştir, molaları ekle. Kapasite molalar düşülmüş net süreyle hesaplanır. Bitiş başlangıçtan önceyse vardiya gece yarısını geçer ve başladığı güne sayılır.{y.taslak ? '' : ' Değişiklik bugünün tamamına işler; dün ve öncesi değişmez.'}</p>
      {t.vardiyalar.length === 0 && <p className="tc-vr-ipucu">Vardiya tanımlanmadı.</p>}
      <div className="tc-vr-kartlar">
        {baslangicSirali(t.vardiyalar).map((v) => (
          <div key={v.id} className="tc-vr-kart" aria-label={`${v.ad} vardiyası`}>
            <AdAlani v={v} disabled={!yaz || y.taslak === true} kaydet={(ad) => guncelle(v, { ad })} />
            <div className="tc-vr-satir">
              <SaatAlani etiket={`${v.ad} başlangıç`} deger={v.baslangic} disabled={!yaz} kaydet={(baslangic) => guncelle(v, { baslangic })} />
              <SaatAlani etiket={`${v.ad} bitiş`} deger={v.bitis} disabled={!yaz} kaydet={(bitis) => guncelle(v, { bitis })} />
              {!y.taslak && <span className="tc-vr-sayi">{saat(v.netDakika)} sa net</span>}
            </div>
            {v.molalar.map((m, i) => (
              <div key={`${m.baslangic}-${String(i)}`} className="tc-vr-satir">
                <Simge ad="coffee" boyut="k" /><span>Mola {m.baslangic} – {m.bitis}</span>
                {yaz && (
                  <button type="button" className="tc-vr-sil" aria-label={`${v.ad} ${m.baslangic} molasını kaldır`}
                    onClick={() => guncelle(v, { molalar: v.molalar.filter((_, j) => j !== i) })}><Simge ad="x" boyut="k" /></button>
                )}
              </div>
            ))}
            {yaz && <MolaEkle ekle={(m) => guncelle(v, { molalar: [...v.molalar, m] })} />}
            <div className="tc-vr-satir tc-vr-kullanim">
              <span>Kullanımda</span>
              <AcKapa etiket={`${v.ad} kullanımda`} acik={v.aktif} disabled={!yaz} degistir={(aktif) => guncelle(v, { aktif })} />
            </div>
          </div>
        ))}
      </div>
      {yaz && !y.taslak && (
        <div>
          <Dugme simge="plus" onClick={() => y.mutate({ yol: '/vardiyalar', tekrar: true, govde: { ad: yeniVardiyaAdi(t.vardiyalar.map((v) => v.ad)), baslangic: '08:00', bitis: '16:00', molalar: [] } })}>
            Vardiya
          </Dugme>
        </div>
      )}
    </section>
  );
}

// Soru 142 b, 160 a: resmî tatilin sahibi İK'dır; burada görünür ama değişmez. Vardiya yalnız kapalı gün ekler; kendi günlerini (142'den önce
// girilmiş tatil dahil) siler.
function Tatiller({ t, yaz, y }: { t: TakvimCevabi; yaz: boolean; y: Yazici }) {
  const [tarih, tarihYaz] = useState('');
  const [ad, adYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const ikMi = (g: TakvimCevabi['gunler'][number]): boolean => g.kaynak === 'ik';
  const kendiVar = t.gunler.some((g) => !ikMi(g));
  return (
    <section className="tc-vr-panel" aria-label="Tatiller ve kapalı günler">
      <h3>Tatiller ve kapalı günler ({t.gunler.length})</h3>
      {yaz && (
        <div className="tc-vr-satir">
          <TarihGirdisi aria-label="Kapalı gün tarihi" deger={tarih} degistir={(d) => { tarihYaz(d); hataYaz(null); }} bosOlabilir />
          <input className="tc-alan-kutu" aria-label="Kapalı gün adı" placeholder="Ad (isteğe bağlı)" maxLength={80} value={ad} onChange={(e) => adYaz(e.target.value)} />
          <Dugme simge="plus" onClick={() => {
            if (!tarih) { hataYaz('Kapalı gün tarihini GG.AA.YYYY biçiminde yaz.'); return; }
            y.mutate({ yol: '/takvim-gunleri', govde: { tarih, tur: 'kapali', ad: ad.trim() || null } }); tarihYaz(''); adYaz('');
          }}>Tarih ekle</Dugme>
          {hata && <p className="tc-vr-alan-hata" role="alert"><Simge ad="alert" boyut="k" />{hata}</p>}
        </div>
      )}
      {t.gunler.length === 0 ? <p className="tc-vr-ipucu">Tatil ya da kapalı gün yok.</p> : (
        <ul className="tc-vr-gunler">
          {t.gunler.map((g) => (
            <li key={g.tarih} className={`tc-vr-gun${g.tarih < t.bugun ? ' tc-vr-gecmis' : ''}`}>
              {ikMi(g) && <Simge ad="flag" boyut="k" />}
              <span>{tarihMetni(g.tarih)}{ikMi(g) ? ' · Resmî tatil' : g.tur === 'kapali' ? ' · Kapalı' : ' · Tatil'}{g.ad ? ` · ${g.ad}` : ''}</span>
              {yaz && !ikMi(g) && (
                <button type="button" className="tc-vr-sil" aria-label={`${g.tarih} gününü kaldır`}
                  onClick={() => y.mutate({ yol: `/takvim-gunleri/${g.tarih}/kaldir` })}><Simge ad="x" boyut="k" /></button>
              )}
            </li>
          ))}
        </ul>
      )}
      {/* Toplu silme ekleme düğmelerinden ayrı, listenin altında durur: yanlışlıkla dokunulmasın. */}
      {yaz && kendiVar && (
        <div className="tc-vr-satir">
          <IkiAdimli tehlike etiket="Tümünü temizle" onayEtiketi="Emin misin? Buradaki günlerin hepsini sil" gonder={() => y.mutate({ yol: '/takvim-gunleri/temizle' })} />
        </div>
      )}
      <p className="tc-vr-ipucu">Resmî tatiller İK ayarlarından girilir; burada yalnız kapalı gün eklenir. Geçmiş tarihli günler ayrı yetkiyle değişir.</p>
    </section>
  );
}

// Rota sayfasının Kaynaklar > Vardiyalar sekmesi de bu düzeni gösterir (bağlamada rota buradan alır). yaz: vardiya tanımı ve kapalı gün
// (`vardiya.yaz` ya da `vardiya.tanim-yaz`); matrisYaz: iş merkezi matrisi (yalnız `vardiya.yaz`, 2452-1 a). Ofis bölümü İK adresindedir.
export function VardiyaDuzeni({ t, yaz, y, matrisYaz = yaz, ofis = false }: { t: TakvimCevabi; yaz: boolean; y: Yazici; matrisYaz?: boolean; ofis?: boolean }) {
  if (t.vardiyalar.length === 0) {
    return (
      <div className="tc-vr-sayfa">
        <BosVardiya />
        <Tatiller t={t} yaz={yaz} y={y} />
      </div>
    );
  }
  return (
    <div className="tc-vr-sayfa">
      <Matris t={t} yaz={matrisYaz} y={y} />
      <Saatler t={t} yaz={yaz} y={y} />
      {ofis && <OfisMesaisi t={t} yaz={yaz} y={y} />}
      {/* Kapalı günler zaten tarihlidir; geçmiş düzeltmede gösterilmez. */}
      {!y.taslak && <Tatiller t={t} yaz={yaz} y={y} />}
    </div>
  );
}
