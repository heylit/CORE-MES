import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import type { CevapGovdesi, CevapSonucu, FotografEkleGovdesi, FotografKaldirGovdesi, IcDenetimCevabi, IcDenetimSorusu } from '#paylasilan/sozlesme/ic-denetimler.ts';
import { eskiSurumMu } from '#paylasilan/hata.ts';
import { AramaliSecim, Bant, CokSatir, Dugme, Girdi, Ilerleme, Kart, OnayPenceresi, Rozet, Secim, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle } from '../../../../ortak/veri/dosya-aktarimi.ts';
import { FOTO_KABUL, fotografHazirla } from '../../../../ortak/veri/foto-hazirla.ts';
import { useKorumaliKomut, useTekGonderim } from '../../../../ortak/veri/korumali-komut.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { useDenetim } from '../baglam.tsx';
import { maddeMetni } from '../sorular/kurallar.ts';
import { bosForm, cevaptanForm, govde, gunMetni, hatalari, SEVIYELER, siradakiCevapsiz, SONUCLAR, sonucBilgisi, tarihiGecenler, taslaklariOku, taslaklariSakla, UC, taslaksiz, type CevapFormu, type Taslaklar } from './kurallar.ts';

type Cevap = NonNullable<IcDenetimSorusu['cevap']>;
interface Ozellikler { d: IcDenetimCevabi; bugun: string; yazar: boolean; yazildi: (d: IcDenetimCevabi) => void; yenile: () => Promise<IcDenetimCevabi | undefined> }
const fotografAdresi = (denetimId: number, soruId: number, ozet: string): string => `/api${UC}/${String(denetimId)}/fotograf/${String(soruId)}/${ozet}`;

function Fotograflar({ denetimId, soruId, liste, kaldir }: { denetimId: number; soruId: number; liste: Cevap['fotograflar']; kaldir?: (ozet: string) => void }) {
  if (liste.length === 0) return null;
  return (
    <ul className="tc-dhv-fotograflar" aria-label="Fotoğraflar">
      {liste.map((f, i) => (
        <li key={f.ozet}>
          <a href={fotografAdresi(denetimId, soruId, f.ozet)} target="_blank" rel="noopener">
            <img src={fotografAdresi(denetimId, soruId, f.ozet)} alt={`Fotoğraf ${String(i + 1)}`} loading="lazy" />
          </a>
          {kaldir && <Dugme simge="trash" aria-label={`Fotoğraf ${String(i + 1)} kaldır`} onClick={() => { kaldir(f.ozet); }} />}
        </li>
      ))}
    </ul>
  );
}

function DofDurumu({ dof }: { dof: NonNullable<Cevap['dof']> }) {
  if (dof.durum === 'silinmis') return <p>Düzeltici faaliyetin kaydı silinmiş.</p>;
  return (
    <p className="tc-dhv-dof">
      <span>Düzeltici faaliyet: {dof.kimlik === null ? dof.no : <Link to={`/kalite-merkezi/dof?ac=${encodeURIComponent(dof.kimlik)}`}>{dof.no}</Link>}</span>
      <Rozet ton={dof.durum === 'kapali' ? 'tamam' : 'uyari'}>{dof.durum === 'kapali' ? 'Kapalı' : 'Açık'}</Rozet>
    </p>
  );
}

function CevapOzeti({ c }: { c: Cevap }) {
  const s = sonucBilgisi(c.sonuc);
  return (
    <div className="tc-dhv-ozet">
      <Rozet ton={s.ton}>{c.seviye ? `${s.ad}, ${SEVIYELER.find((x) => x.deger === c.seviye)?.baslik ?? ''}` : s.ad}</Rozet>
      {c.gorulen && <p>{c.gorulen}</p>}
      {c.bakilmamaNedeni && <p>{`Neden bakılmadı: ${c.bakilmamaNedeni}`}</p>}
      {c.sorumlu && c.takipTarihi && <p>{`Sorumlu: ${c.sorumlu.ad} · Takip: ${gunMetni(c.takipTarihi)}`}</p>}
      {c.dof && <DofDurumu dof={c.dof} />}
      <small>{`${c.cevaplayan.ad}, ${gunMetni(c.zaman)}`}</small>
    </div>
  );
}

function Okuma({ d }: { d: IcDenetimCevabi }) {
  return (
    <Kart baslik="Sorular ve cevaplar">
      <ol className="tc-dhv-okuma" aria-label="Sorular ve cevaplar">
        {d.sorular.map((s) => (
          <li key={s.id}>
            <b>{s.metin}</b>
            {s.maddeler.length > 0 && <small>{maddeMetni(s.maddeler)}</small>}
            {s.cevap === null ? <p>Cevap yok</p> : <><CevapOzeti c={s.cevap} /><Fotograflar denetimId={d.id} soruId={s.id} liste={s.cevap.fotograflar} /></>}
          </li>
        ))}
      </ol>
    </Kart>
  );
}

function FotografEkle({ d, soruId, yazildi, kapandi }: { d: IcDenetimCevabi; soruId: number; yazildi: (d: IcDenetimCevabi) => void; kapandi: () => void }) {
  // Kamera girişi bazı telefonlarda galeriyi açmaz; çekilmiş fotoğraf ayrı düğmeden seçilir.
  const kamera = useRef<HTMLInputElement>(null);
  const secici = useRef<HTMLInputElement>(null);
  const [oran, oranYaz] = useState<number | null>(null);
  const [hata, hataYaz] = useState<{ ileti: string; dosya: File } | null>(null);
  const bagla = useKorumaliKomut<FotografEkleGovdesi, IcDenetimCevabi>({ gonder: (g, deneme) => api.post(`${UC}/${String(d.id)}/fotograf`, g, deneme) });
  const yukle = async (dosya: File) => {
    hataYaz(null);
    oranYaz(0);
    try {
      const { veri, ad } = await fotografHazirla(dosya);
      yazildi(await bagla.mutateAsync({ soruId, ozet: await dosyaYukle(veri, oranYaz), ad }));
    } catch (e) {
      hataYaz({ ileti: e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'Fotoğraf yüklenemedi.'), dosya });
      if (e instanceof ApiHatasi && e.durum === 409) kapandi();
    } finally {
      oranYaz(null);
    }
  };
  const secildi = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void yukle(f); };
  return (
    <div className="tc-dhv-fotograf-ekle">
      <input ref={kamera} type="file" hidden accept={FOTO_KABUL} capture="environment" aria-label="Fotoğraf çek" onChange={secildi} />
      <input ref={secici} type="file" hidden accept={FOTO_KABUL} aria-label="Fotoğraf seç" onChange={secildi} />
      <div className="tc-dhv-dugmeler">
        <Dugme simge="camera" yukleniyor={oran !== null} onClick={() => kamera.current?.click()}>Fotoğraf çek</Dugme>
        <Dugme simge="upload" disabled={oran !== null} onClick={() => secici.current?.click()}>Fotoğraf seç</Dugme>
      </div>
      {hata && <Bant ton="hata" rol="alert" eylem={<Dugme simge="rotate" onClick={() => { void yukle(hata.dosya); }}>Yeniden dene</Dugme>}>{hata.ileti}</Bant>}
    </div>
  );
}

// Tek soru: sonuç düğmesine dokunulur. İlk kez "Uygun" tek dokunuşla kaydedilir; öteki sonuçlar ve düzeltme formu açar.
function SoruKarti({ d, i, bugun, taslak, taslakYaz, yazildi, yenile, kapandi, git }: {
  d: IcDenetimCevabi; i: number; bugun: string; taslak: CevapFormu | undefined; taslakYaz: (f: CevapFormu | null) => void;
  yazildi: (d: IcDenetimCevabi) => void; yenile: () => Promise<IcDenetimCevabi | undefined>; kapandi: () => void; git: (i: number) => void;
}) {
  const { kisiler } = useDenetim();
  const { bildir } = useBildirim();
  const s = d.sorular[i]!;
  const c = s.cevap;
  const [denendi, denendiYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const metin = useRef<HTMLParagraphElement>(null);
  // Soru açılınca odak ve görünen yer ona geçer (telefonda sayfa başı soruyu örterdi): ekran okuyucu onu okur, klavye sonuç düğmelerinden sürer.
  useEffect(() => {
    metin.current?.focus({ preventScroll: true });
    metin.current?.scrollIntoView?.({ block: 'center' });
  }, []);

  const cevapla = useKorumaliKomut<CevapGovdesi, IcDenetimCevabi>({
    gonder: (g, deneme) => api.post(`${UC}/${String(d.id)}/cevapla`, g, deneme),
    onSuccess: (y, g) => {
      yazildi(y);
      taslakYaz(null);
      hataYaz(null);
      // Bulguya fotoğraf eklenebilsin diye "Uygun değil" aynı soruda kalır.
      const sonraki = siradakiCevapsiz(y.sorular, i);
      if (g.sonuc !== 'uygun_degil' && sonraki !== null) git(sonraki);
      else bildir('tamam', 'Cevap kaydedildi');
    },
    onError: (e) => {
      if (e instanceof ApiHatasi && e.durum === 409) {
        if (!eskiSurumMu(e.govde)) kapandi();
        else void yenile().then((y) => { if (!y) hataYaz('Siz yazarken bu soru cevaplandı ama yeni cevap alınamadı. Yeniden deneyin.'); });
        return;
      }
      hataYaz(e instanceof ApiHatasi && e.durum < 500 ? hataIletisi(e, 'Cevap kaydedilemedi.') : 'Kaydedilmedi. Bağlantıyı denetleyip yeniden deneyin; yazdığınız ekranda duruyor.');
    },
  });
  const gonder = (f: CevapFormu) => {
    denendiYaz(true);
    if (Object.keys(hatalari(f)).length > 0) return;
    taslakYaz(f);
    hataYaz(null);
    cevapla.mutate(govde(s.id, f));
  };
  const sec = (sonuc: CevapSonucu) => {
    if (cevapla.isPending) return;
    denendiYaz(false);
    if (sonuc === 'uygun' && c === null && (taslak === undefined || taslak.gorulen.trim() === '')) { gonder(bosForm('uygun', bugun)); return; }
    taslakYaz({ ...(taslak ?? (c ? cevaptanForm(c, bugun) : bosForm(sonuc, bugun))), sonuc });
  };
  const [silinecek, silinecekYaz] = useState<string | null>(null);
  const kaldir = useTekGonderim<FotografKaldirGovdesi, IcDenetimCevabi>({
    mutationFn: (g) => api.post(`${UC}/${String(d.id)}/fotograf/kaldir`, g), 
    onSuccess: (y) => { silinecekYaz(null); yazildi(y); },
    onError: (e) => { silinecekYaz(null); bildir('hata', hataIletisi(e, 'Fotoğraf kaldırılamadı.')); if (e instanceof ApiHatasi && e.durum === 409) kapandi(); },
  });

  const f = taslak;
  // Yazmaya başlandıktan sonra başkası cevapladıysa kişi seçmeden üstüne yazılmaz.
  const arayaGirdi = f !== undefined && c !== null && c.surum !== f.surum && !cevapla.isPending;
  const h = denendi && f ? hatalari(f) : {};
  const degistir = (yama: Partial<CevapFormu>) => { if (f) taslakYaz({ ...f, ...yama }); };
  const secili = f?.sonuc ?? c?.sonuc;
  const son = siradakiCevapsiz(d.sorular, i);
  return (
    <Kart baslik={`Soru ${String(i + 1)} / ${String(d.sorular.length)}`} baslikEki={s.maddeler.length > 0 ? <small className="tc-dhv-not">{maddeMetni(s.maddeler)}</small> : undefined}>
      <div className="tc-dhv-icerik">
        <p className="tc-dhv-soru" ref={metin} tabIndex={-1}>{s.metin}</p>
        <div className="tc-dhv-sonuclar" role="group" aria-label="Sonuç">
          {SONUCLAR.map((x) => (
            <button key={x.anahtar} type="button" aria-pressed={secili === x.anahtar} data-ton={x.ton} disabled={cevapla.isPending} onClick={() => { sec(x.anahtar); }}>{x.ad}</button>
          ))}
        </div>
        {arayaGirdi && (
          <Bant
            ton="uyari" rol="alert"
            eylem={(
              <>
                <Dugme onClick={() => { hataYaz(null); taslakYaz(null); }}>Kayıttakini bırak</Dugme>
                <Dugme tur="birincil" onClick={() => { gonder({ ...f, surum: c.surum }); }}>Benimkini yaz</Dugme>
              </>
            )}
          >
            {`Siz yazarken ${c.cevaplayan.ad} bu soruyu cevapladı: ${sonucBilgisi(c.sonuc).ad}${c.gorulen ? `, "${c.gorulen}"` : ''}. Hangisi kalsın?`}
          </Bant>
        )}
        {hata && <Bant ton="hata" rol="alert" eylem={f ? <Dugme simge="rotate" onClick={() => { gonder(f); }}>Yeniden dene</Dugme> : undefined}>{hata}</Bant>}
        {f && (
          <form className="tc-dhv-form" aria-label="Cevap" noValidate onSubmit={(e) => { e.preventDefault(); gonder(f); }}>
            {f.sonuc === 'bakilmadi'
              ? <CokSatir etiket="Neden bakılmadı" required maxLength={500} value={f.bakilmamaNedeni} hata={h.bakilmamaNedeni} onChange={(e) => { degistir({ bakilmamaNedeni: e.target.value }); }} />
              : <CokSatir etiket={f.sonuc === 'uygun' ? 'Ne görüldü (isteğe bağlı)' : 'Ne görüldü'} required={f.sonuc !== 'uygun'} maxLength={2000} value={f.gorulen} hata={h.gorulen} onChange={(e) => { degistir({ gorulen: e.target.value }); }} />}
            {f.sonuc === 'uygun_degil' && (
              <div className="tc-dhv-bulgu">
                <div className="tc-alan">
                  <span className="tc-alan-etiket">Sorumlu<span className="tc-alan-zorunlu" aria-hidden="true"> *</span></span>
                  <AramaliSecim etiket="Sorumlu" secenekler={kisiler.map((k) => ({ deger: String(k.id), baslik: k.ad }))} deger={f.sorumluId} sec={(sorumluId) => { degistir({ sorumluId }); }} />
                  {h.sorumluId && <small className="tc-dhv-hata" role="alert">{h.sorumluId}</small>}
                </div>
                <Girdi
                  etiket="Takip tarihi" type="date" required value={f.takipTarihi} hata={h.takipTarihi}
                  ipucu={f.takipTarihi !== '' && f.takipTarihi < bugun ? 'Bu tarih geçmiş; denetim bu tarihle bitirilemez.' : undefined}
                  onChange={(e) => { degistir({ takipTarihi: e.target.value }); }} />
                <Secim etiket="Seviye" secenekler={SEVIYELER} value={f.seviye} onChange={(e) => { degistir({ seviye: e.target.value as CevapFormu['seviye'] }); }} />
              </div>
            )}
            <div className="tc-dhv-dugmeler">
              <Dugme type="submit" tur="birincil" yukleniyor={cevapla.isPending}>Kaydet</Dugme>
              <Dugme disabled={cevapla.isPending} onClick={() => { taslakYaz(null); hataYaz(null); }}>Vazgeç</Dugme>
            </div>
          </form>
        )}
        {!f && c && (
          <>
            <CevapOzeti c={c} />
            <Fotograflar denetimId={d.id} soruId={s.id} liste={c.fotograflar} kaldir={silinecekYaz} />
            <div className="tc-dhv-dugmeler">
              <Dugme simge="edit" onClick={() => { denendiYaz(false); taslakYaz(cevaptanForm(c, bugun)); }}>Cevabı düzelt</Dugme>
              <FotografEkle d={d} soruId={s.id} yazildi={yazildi} kapandi={kapandi} />
              {son !== null && <Dugme tur="birincil" simge="chev-right" onClick={() => { git(son); }}>Sıradaki soru</Dugme>}
            </div>
          </>
        )}
      </div>
      <OnayPenceresi
        acik={silinecek !== null} baslik="Fotoğraf kaldırılsın mı?" onayMetni="Kaldır" yukleniyor={kaldir.isPending}
        onayla={() => { if (silinecek !== null) kaldir.mutate({ soruId: s.id, ozet: silinecek }); }} vazgec={() => { silinecekYaz(null); }}
      >
        <p>Fotoğraf bu cevaptan kalkar; geri almak için yeniden eklemeniz gerekir.</p>
      </OnayPenceresi>
    </Kart>
  );
}

export function Yurutme({ d, bugun, yazar, yazildi, yenile }: Ozellikler) {
  const { bildir } = useBildirim();
  const [i, iYaz] = useState(() => siradakiCevapsiz(d.sorular, -1) ?? 0);
  // Kaydedilmemiş cevaplar soru başına durur: başka soruya geçmek, ara vermek ya da denetimin kapanması yazılanı silmez.
  const kisiId = useOturum().data?.id ?? 0;
  const [taslaklar, taslaklarYaz] = useState<Taslaklar>(() => taslaklariOku(kisiId, d.id));
  const kapali = d.durum !== 'suruyor';
  // Kapanan denetimin yazılmamış cevabı bir kez gösterilir, saklanmaz.
  useEffect(() => { taslaklariSakla(kisiId, d.id, kapali ? {} : taslaklar); }, [kisiId, d.id, kapali, taslaklar]);
  const taslakYaz = (soruId: number, f: CevapFormu | null) => {
    // Kayıt sürerken "Ara ver"e basıldıysa ekran kapanmıştır; kaydedilenin taslağı yine de silinir ki dönünce kendi cevabı sorulmasın.
    if (f === null) taslaklariSakla(kisiId, d.id, taslaksiz(taslaklariOku(kisiId, d.id), soruId));
    taslaklarYaz((t) => (f === null ? taslaksiz(t, soruId) : { ...t, [soruId]: f }));
  };
  const [kapanis, kapanisYaz] = useState(false);
  const [onay, onayYaz] = useState(false);
  const taslakSayisi = Object.keys(taslaklar).length;
  useEffect(() => {
    if (taslakSayisi === 0) return undefined;
    const sor = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', sor);
    return () => { window.removeEventListener('beforeunload', sor); };
  }, [taslakSayisi]);
  const bitir = useTekGonderim<void, IcDenetimCevabi>({
    mutationFn: () => api.post(`${UC}/${String(d.id)}/bitir`, undefined),
    onSuccess: (y) => { onayYaz(false); yazildi(y); bildir('tamam', `${y.no} bitti`); },
    onError: (e) => { onayYaz(false); bildir('hata', hataIletisi(e, 'Denetim bitirilemedi.')); void yenile(); },
  });

  if (d.durum !== 'suruyor' || !yazar) {
    const yazilmayan = d.sorular.flatMap((s, k) => { const t = taslaklar[s.id]; return t ? [`Soru ${String(k + 1)}: ${sonucBilgisi(t.sonuc).ad}${t.gorulen || t.bakilmamaNedeni ? `, "${t.gorulen || t.bakilmamaNedeni}"` : ''}`] : []; });
    return (
      <>
        {yazilmayan.length > 0 && (
          <Bant ton="uyari" rol="alert">
            {`${d.durum === 'bitti' ? `${d.bitiren?.ad ?? 'Başka biri'} denetimi bitirdi` : d.durum === 'iptal' ? `${d.iptal?.kisi.ad ?? 'Başka biri'} denetimi iptal etti` : 'Bu denetime artık yazamazsınız'}. Yazdığınız kaydedilmedi: ${yazilmayan.join('; ')}`}
          </Bant>
        )}
        <Okuma d={d} />
      </>
    );
  }
  const cevapsiz = d.sorular.filter((s) => s.cevap === null).length;
  const gecmis = tarihiGecenler(d.sorular, bugun);
  const s = d.sorular[i];
  const say = (sonuc: CevapSonucu) => d.sorular.filter((x) => x.cevap?.sonuc === sonuc).length;
  return (
    <>
      {kapanis && <Bant ton="uyari" rol="status">Denetim başka biri tarafından kapatıldı.</Bant>}
      {s && (
        <SoruKarti
          key={s.id} d={d} i={i} bugun={bugun} taslak={taslaklar[s.id]} yazildi={yazildi} yenile={yenile} git={iYaz}
          taslakYaz={(f) => { taslakYaz(s.id, f); }}
          kapandi={() => { kapanisYaz(true); void yenile(); }}
        />
      )}
      <Kart baslik="Sorular">
        <div className="tc-dhv-icerik">
          <Ilerleme deger={d.sorular.length - cevapsiz} en={d.sorular.length} etiket={`${String(d.sorular.length - cevapsiz)} / ${String(d.sorular.length)} soru cevaplandı`} />
          <div className="tc-dhv-numaralar" role="group" aria-label="Sorular">
            {d.sorular.map((x, k) => (
              <button
                key={x.id} type="button" aria-current={k === i ? 'step' : undefined} data-sonuc={taslaklar[x.id] ? 'taslak' : x.cevap?.sonuc}
                aria-label={`Soru ${String(k + 1)}: ${taslaklar[x.id] ? 'kaydedilmedi' : x.cevap ? sonucBilgisi(x.cevap.sonuc).ad : 'cevapsız'}`} onClick={() => { iYaz(k); }}
              >
                {k + 1}
              </button>
            ))}
          </div>
          <div className="tc-dhv-dugmeler">
            <Dugme tur={cevapsiz === 0 ? 'birincil' : 'ikincil'} simge="check" disabled={cevapsiz > 0 || taslakSayisi > 0 || gecmis.length > 0} onClick={() => { onayYaz(true); }}>Denetimi bitir</Dugme>
            {cevapsiz > 0 ? <small className="tc-dhv-not">{`${String(cevapsiz)} soru cevapsız`}</small> : taslakSayisi > 0 && <small className="tc-dhv-not">Kaydedilmemiş cevap var</small>}
            {gecmis.length > 0 && <small className="tc-dhv-not">{`Takip tarihi geçmiş, ileri alın: soru ${gecmis.join(', ')}`}</small>}
          </div>
        </div>
      </Kart>
      <OnayPenceresi acik={onay} baslik="Denetimi bitir" onayMetni="Bitir" yukleniyor={bitir.isPending} onayla={() => { bitir.mutate(); }} vazgec={() => { onayYaz(false); }}>
        <p>{`${SONUCLAR.map((x) => `${x.ad}: ${String(say(x.anahtar))}`).join(', ')}.`}</p>
        <p>Bitince cevaplar ve fotoğraflar değiştirilemez, denetim yeniden açılamaz.</p>
        {say('uygun_degil') > 0 && <p><b>{`${String(say('uygun_degil'))} düzeltici faaliyet açılacak`}</b>; her biri sorumlusuna takip tarihiyle görev olarak gider.</p>}
      </OnayPenceresi>
    </>
  );
}
